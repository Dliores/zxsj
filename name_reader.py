# -*- coding: utf-8 -*-
"""截图左下角「角色名」读屏 + 与 UID 对应角色做双验（纯本地 OpenCV + PIL 字库渲染，无 OCR、无网络）

界面里左下角有一行「等级 (线) 角色名」，角色名是浅绿色小字（基准 1920×1112 下约 11px 高）。
角色名只可能是存档库（data.json）里建过的名字 —— 候选集很小（几十个），所以不用通用 OCR：
  1) 在左下角横条里按颜色（亮且偏绿 > 红/蓝）取出绿色文字像素，膨胀合并同一行的字，取最大的字块；
  2) 用系统自带中文字体把每个候选名字渲染成字形模板（多字体 + 多高度 ±1px）；
  3) 与截图里被取出的字块做归一化互相关 TM_CCOEFF_NORMED，取最高分；
  4) 最高分够高、且比第二名拉开余量 → 认作该名字；否则返回 None（不猜）。

双验（闭环）：
  - 剪贴板复制的 UID → 在 data.json 查到角色 X（auto_role / bound_uid）；
  - 截图左下角读出的角色名 → 必须是 X；
  - 两者一致 = 双验通过（UID ↔ 画面角色名 闭环）；不一致 = 阻断本次数据归属（防串号）。

返回（recognize_name）：
  {'state': 'pass'|'mismatch'|'unknown'|'absent',
   'name': 读出的名字或 None, 'expected': 传入的期望名或 None,
   'score': 最高分, 'second': 第二高分, 'secondName': 第二名名字,
   'bbox': [x0,y0,x1,y1]（原图坐标）, 'reason': 文字说明}
"""
import os

import cv2
import numpy as np

_BASE_W, _BASE_H = 1920, 1112
_FONTS = (
    "C:/Windows/Fonts/simhei.ttf",     # 黑体，与界面字形最接近
    "C:/Windows/Fonts/msyhbd.ttc",     # 微软雅黑粗体
    "C:/Windows/Fonts/Deng.ttf",       # 等线
)
_FONT_SIZE = 40                        # 先大字号渲染再缩到字块高度，抗锯齿更接近实拍
SC_MIN = 0.40                          # 最高分下限（实测真名 0.46 / 干扰名 ≤0.39）
MARGIN_MIN = 0.03                      # 与第二名的分差下限

_RENDER_CACHE = {}


def _render(name, font_path):
    """把候选名渲染成白字黑底的灰度位图（裁到墨迹外接框）。"""
    key = (name, font_path)
    hit = _RENDER_CACHE.get(key)
    if hit is not None:
        return hit
    try:
        from PIL import Image, ImageDraw, ImageFont
        f = ImageFont.truetype(font_path, _FONT_SIZE)
        img = Image.new("L", (max(200, _FONT_SIZE * len(name) + 80), _FONT_SIZE * 2), 0)
        ImageDraw.Draw(img).text((20, 20), name, font=f, fill=255)
        a = np.array(img)
        ys, xs = np.where(a > 25)
        if len(xs) == 0:
            _RENDER_CACHE[key] = False
            return False
        out = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
        _RENDER_CACHE[key] = out
        return out
    except Exception:
        _RENDER_CACHE[key] = False
        return False


def _strip_roi(h, w):
    """左下角「等级 (线) 角色名」横条（按宽度/底部比例换算，兼容 1080/1112 高度）。"""
    sx = w / float(_BASE_W)
    sy = h / float(_BASE_H)
    x0 = int(round(100 * sx))
    x1 = int(round(340 * sx))
    y0 = max(0, int(round(h - 42 * sy)))
    y1 = min(h, int(round(h - 4 * sy)))
    return x0, y0, x1, y1


def _name_block(roi):
    """在横条里找绿色角色名块，返回 (bbox, sig)；找不到返回 (None, None)。"""
    b, g, r = [c.astype(np.float32) for c in cv2.split(roi)]
    mask = ((g > 130) & (g - r > 25) & (g - b > 25)).astype(np.uint8)
    if int(mask.sum()) < 20:
        mask = ((g > 115) & (g - r > 18) & (g - b > 18)).astype(np.uint8)
    if int(mask.sum()) < 20:
        return None, None
    # 横向膨胀把同一行相邻的字粘成一块
    dil = cv2.dilate(mask, np.ones((1, 7), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(dil, 8)
    best = None
    for i in range(1, n):
        x, y, ww, hh, a = st[i]
        if 8 <= hh <= 24 and 16 <= ww <= 170 and a >= 25:
            if best is None or ww > best[0]:
                best = (ww, x, y, ww, hh, i)
    if best is None:
        return None, None
    _, x, y, ww, hh, i = best
    # 用未膨胀 mask 收紧外接框
    sub = (lab[y:y + hh, x:x + ww] == i) & (mask[y:y + hh, x:x + ww] > 0)
    ys, xs = np.where(sub)
    if len(xs) < 20:
        return None, None
    bx0, bx1 = x + int(xs.min()), x + int(xs.max())
    by0, by1 = y + int(ys.min()), y + int(ys.max())
    # 文字信号：亮且偏绿的程度，归一化到 0~1
    sig = np.clip((np.minimum(g - r, g - b) * 0.5 + (g - 100) * 0.5) / 70.0, 0, 1).astype(np.float32)
    return (bx0, by0, bx1, by1), sig


def recognize_name(bgr, candidates, expected=None):
    """读左下角角色名并与 expected 比对。candidates 是可选的存档角色名列表。"""
    res = {"state": "absent", "name": None, "expected": expected,
           "score": 0.0, "second": 0.0, "secondName": "", "bbox": None, "reason": ""}
    if bgr is None or not candidates:
        res["reason"] = "no_image_or_candidates"
        return res
    h, w = bgr.shape[:2]
    x0, y0, x1, y1 = _strip_roi(h, w)
    roi = bgr[y0:y1, x0:x1]
    if roi.size == 0:
        res["reason"] = "empty_roi"
        return res
    box, sig = _name_block(roi)
    if box is None:
        res["reason"] = "no_name_block"
        return res
    bx0, by0, bx1, by1 = box
    th = by1 - by0 + 1
    pad = 4
    cy0, cy1 = max(0, by0 - pad), min(sig.shape[0], by1 + pad + 1)
    cx0, cx1 = max(0, bx0 - pad), min(sig.shape[1], bx1 + pad + 1)
    crop = sig[cy0:cy1, cx0:cx1]
    res["bbox"] = [int(x0 + bx0), int(y0 + by0), int(x0 + bx1), int(y0 + by1)]

    seen = []
    for c in candidates:
        if c and c not in seen:
            seen.append(c)
    scored = []
    for name in seen:
        best = 0.0
        for fp in _FONTS:
            tpl = _render(name, fp)
            if tpl is False or tpl is None:
                continue
            for dh in (-1, 0, 1):
                sc = (th + dh) / float(tpl.shape[0])
                if sc <= 0:
                    continue
                tt = cv2.resize(tpl, None, fx=sc, fy=sc, interpolation=cv2.INTER_AREA).astype(np.float32) / 255.0
                tt = cv2.GaussianBlur(tt, (0, 0), 0.5)
                if tt.shape[0] > crop.shape[0] or tt.shape[1] > crop.shape[1]:
                    continue
                r = cv2.matchTemplate(crop, tt, cv2.TM_CCOEFF_NORMED)
                v = float(r.max())
                if v > best:
                    best = v
        scored.append((best, name))
    if not scored:
        res["reason"] = "no_templates"
        return res
    scored.sort(reverse=True)
    s1, n1 = scored[0]
    s2, n2 = (scored[1] if len(scored) > 1 else (0.0, ""))
    res.update({"score": round(s1, 3), "second": round(s2, 3), "secondName": n2})
    if s1 < SC_MIN or (s1 - s2) < MARGIN_MIN:
        res["state"] = "unknown"
        res["reason"] = "low_score_or_margin"
        return res
    res["name"] = n1
    if not expected:
        res["state"] = "unknown"
        res["reason"] = "no_expected"
    elif n1 == expected:
        res["state"] = "pass"
        res["reason"] = "ok"
    else:
        res["state"] = "mismatch"
        res["reason"] = "name_mismatch"
    return res


def summary(res):
    st = res.get("state") if res else ""
    if st == "pass":
        return "✓ 双验通过：画面角色名「%s」" % res.get("name")
    if st == "mismatch":
        return "✗ 角色名不符：画面「%s」≠ 记录「%s」" % (res.get("name"), res.get("expected") or "?")
    if st == "unknown":
        return "⚠ 左下角角色名未能确认（score %.2f / 次名 %.2f %s）" % (
            res.get("score", 0), res.get("second", 0), res.get("secondName") or "")
    return "未发现左下角角色名区域"


if __name__ == "__main__":
    import sys
    p = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        os.path.dirname(os.path.abspath(__file__)), "shots_png", "shot_0001.png")
    exp = sys.argv[2] if len(sys.argv) > 2 else None
    im = cv2.imdecode(np.fromfile(p, dtype=np.uint8), 1)
    cands = [exp] if exp else ["演示角色·青云", "示例角色 1", "示例角色 2", "示例角色 3"]
    print(recognize_name(im, cands, expected=exp))
