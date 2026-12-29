# -*- coding: utf-8 -*-
"""左下角「职业（门派）图标」识别（纯本地 OpenCV 模板匹配，无 OCR、无网络）

界面左下角一行是「[职业图标] 等级 (线) 角色名」，图标在等级数字左侧（1920 宽下约 18~19px 圆徽）。
做法：
  1) 取左下角横条 ROI（按宽高比例换算，兼容 1920×1112 窗口 / 1920×1080 全屏 / 缩放窗口）；
  2) 用 class_tpl/<职业>_<序号>.png 灰模做多尺度（0.78~1.25）TM_CCOEFF_NORMED 匹配，
     取最高分位置，再用彩色零均值相关复核（排除「灰度形状像、颜色不像」的图标）；
  3) 灰分 ≥ 0.80 且彩色相关 ≥ 0.78 才认作该职业，否则返回 job=None（不猜、不覆盖已有职业）。

当前模板：青云 3 个样本；其它门派（鬼王 / 灵汐 / 天音 / 焚香 / 合欢 / 青丘）
待补充真实截图后放入 class_tpl/ 即自动生效（文件名前缀 = 存档里的职业名，如「青云_1.png」）。
"""

import os

import cv2
import numpy as np

_TPL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "class_tpl")
_BASE_W, _BASE_H = 1920.0, 1112.0
MIN_SCORE = 0.80      # 灰模相关下限（真实图标 ≈0.99，非图标区 ≤0.63）
MIN_COLOR = 0.78      # 彩色零均值相关下限（真实 ≈0.99，非图标区 ≤0.45）
_SCALES = np.arange(0.78, 1.2501, 0.02)

_LOADED = False
_TPL = {}             # {job: [bgr, ...]}


def _imread(path):
    try:
        return cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    except Exception:
        return None


def _load():
    global _LOADED, _TPL
    if _LOADED:
        return
    tpl = {}
    if os.path.isdir(_TPL_DIR):
        for fn in sorted(os.listdir(_TPL_DIR)):
            if not fn.lower().endswith(".png"):
                continue
            job = fn[:-4].split("_")[0]
            im = _imread(os.path.join(_TPL_DIR, fn))
            if im is None or im.size == 0:
                continue
            tpl.setdefault(job, []).append(im)
    _TPL = tpl
    _LOADED = True


def _color_corr(a, b):
    """彩色零均值相关：窗口内 BGR 三通道整体去均值后做余弦相似。"""
    if a.shape != b.shape:
        return -1.0
    x = a.astype(np.float32).reshape(-1)
    y = b.astype(np.float32).reshape(-1)
    x = x - x.mean()
    y = y - y.mean()
    return float((x * y).sum() / (np.sqrt((x * x).sum() * (y * y).sum()) + 1e-6))


def _bottom_roi(h, w):
    """左下角图标横条：宽 140 比例、底部 62 比例（1920×1080 下 y≈1020..1080，图标在 1052..1070）。"""
    sx, sy = w / _BASE_W, h / _BASE_H
    x0 = 0
    x1 = min(w, int(round(140 * sx)))
    y0 = max(0, int(round(h - 62 * sy)))
    y1 = h
    return x0, y0, x1, y1


def read_class(bgr, min_score=MIN_SCORE, min_color=MIN_COLOR):
    """识别画面左下角的职业图标。

    返回 dict：
      job     匹配到的职业名（如 '青云'），没匹配到为 None
      score   最高灰模相关分
      color   对应位置彩色相关分
      box     命中框 [x, y, w, h]（原图坐标），没匹配到为 None
      scores  {职业: 灰分} 各职业最高灰分（调试用）
      reason  '' / 'low_score' / 'low_color' / 'no_template' / 'no_image'
    """
    res = {"job": None, "score": 0.0, "color": 0.0, "box": None, "scores": {}, "reason": ""}
    if bgr is None or getattr(bgr, "size", 0) == 0:
        res["reason"] = "no_image"
        return res
    _load()
    if not _TPL:
        res["reason"] = "no_template"
        return res
    h, w = bgr.shape[:2]
    x0, y0, x1, y1 = _bottom_roi(h, w)
    roi = bgr[y0:y1, x0:x1]
    if roi.size == 0:
        res["reason"] = "empty_roi"
        return res
    g = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY).astype(np.float32)
    best = None                       # (gray, color, job, x, y, tw, th)
    best_gray = 0.0
    color_gate = min_score * 0.92     # 灰分明显不够的位置不算彩色相关（省时间）
    for job, lst in _TPL.items():
        jbest = 0.0
        for tpl in lst:
            tg0 = cv2.cvtColor(tpl, cv2.COLOR_BGR2GRAY).astype(np.float32)
            for sc in _SCALES:
                interp = cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC
                tg = cv2.resize(tg0, None, fx=sc, fy=sc, interpolation=interp)
                if tg.shape[0] > g.shape[0] or tg.shape[1] > g.shape[1]:
                    continue
                r = cv2.matchTemplate(g, tg, cv2.TM_CCOEFF_NORMED)
                _, mx, _, loc = cv2.minMaxLoc(r)
                mx = float(mx)
                if mx > jbest:
                    jbest = mx
                if mx > best_gray:
                    best_gray = mx
                if mx < color_gate:
                    continue
                tt = cv2.resize(tpl, None, fx=sc, fy=sc, interpolation=interp)
                lx, ly = int(loc[0]), int(loc[1])
                crop = roi[ly:ly + tt.shape[0], lx:lx + tt.shape[1]]
                cc = _color_corr(crop, tt)
                if best is None or (mx, cc) > (best[0], best[1]):
                    best = (mx, cc, job, lx, ly, tt.shape[1], tt.shape[0])
        res["scores"][job] = round(float(jbest), 3)
    res["score"] = round(float(best[0] if best else best_gray), 3)
    if best is None or best[0] < min_score:
        res["reason"] = "low_score"
        return res
    res["color"] = round(float(best[1]), 3)
    if best[1] < min_color:
        res["reason"] = "low_color"
        return res
    sc, cc, job, lx, ly, tw, th = best
    res.update({"job": job, "box": [int(x0 + lx), int(y0 + ly), int(tw), int(th)]})
    return res


def summary(res):
    if not res or not res.get("job"):
        return ""
    return "职业图标：%s（形状 %.2f · 颜色 %.2f）" % (
        res.get("job"), res.get("score") or 0, res.get("color") or 0)
