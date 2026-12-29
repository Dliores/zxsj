# -*- coding: utf-8 -*-
"""物品悬浮提示框读屏识别（纯本地 OpenCV/NumPy，无 OCR、无网络）

只认一种提示框：物品详情浮窗里那行「包裹/仓库：a / b」：
  - 锚点 tt_anchor.png（「包裹/仓库：」标签）多尺度定位，悬浮窗随鼠标跑，所以靠锚点不靠固定坐标；
  - tt_title.png（「清辉寻珍玉」标题）在锚点上方做确认，确认不到就不写（防止把别的东西读成它）；
  - 数字用提示框自己的字形组 tt_digits.pkl 做二值 Dice + DP 解码（提示框字体比包裹页细，
    包裹页的 bin100 字形套不上，这里单列一套）；
  - 只接受 `数字/数字` 结构，读不全就不猜（宁可不写）：模板目前有 0/1/2/4/6 与斜杠，
    若解码后还有墨迹列没被任何字形覆盖（说明缺该数字的字形，如 3/5/7/8/9），直接判未读全。

返回：
  {'panel': False, ...}                             画面里没有提示框
  {'panel': True, 'name': '清辉寻珍玉', 'bag': 64, 'store': 0, 'raw': '64/0', 'score': .., 'titleScore': ..}
"""
import os
import pickle

import cv2
import numpy as np

import bag_reader as BR

_TPL_DIR = BR._TPL_DIR
GH = 16
_DP_FLOOR = 0.72     # 字形 Dice 下限（当前模板 0/1/2/4/6/斜杠；缺的字形宁可漏读不猜）

_LOADED = False
_ANCHOR = _TITLE = None
_DIGITS = None


def _load():
    global _LOADED, _ANCHOR, _TITLE, _DIGITS
    if _LOADED:
        return
    _ANCHOR = BR._imread(os.path.join(_TPL_DIR, "tt_anchor.png"))
    _TITLE = BR._imread(os.path.join(_TPL_DIR, "tt_title.png"))
    with open(os.path.join(_TPL_DIR, "tt_digits.pkl"), "rb") as f:
        _DIGITS = pickle.load(f)
    _LOADED = True


def _match_roi(gray, tpl_bgr, s, roi, thresh=0.60):
    tg = cv2.cvtColor(tpl_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    tt = cv2.resize(tg, None, fx=s, fy=s,
                    interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    x0, y0, x1, y1 = [int(round(v)) for v in roi]
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(gray.shape[1], x1), min(gray.shape[0], y1)
    sub = gray[y0:y1, x0:x1]
    if sub.shape[0] < tt.shape[0] or sub.shape[1] < tt.shape[1]:
        return None
    res = cv2.matchTemplate(sub, tt, cv2.TM_CCOEFF_NORMED)
    _, mx, _, loc = cv2.minMaxLoc(res)
    return float(mx), x0 + loc[0], y0 + loc[1]


def _read_values(gray, x0, y0, x1, y1):
    """读提示框值区（锚点右侧）：返回 (bag, store, raw) 或 (None, None, '')"""
    x0, y0 = max(0, int(x0)), max(0, int(y0))
    x1, y1 = min(gray.shape[1], int(x1)), min(gray.shape[0], int(y1))
    sub = gray[y0:y1, x0:x1]
    if sub.size == 0:
        return None, None, ""
    # 数字只有 11px 高、笔画 1px，固定阈值在缩放到别的分辨率时会断笔：
    # 按本块底色/亮度做相对阈值（底色取 35 分位，峰值取 99.5 分位），0.90~1.04 倍缩放都稳
    bg = float(np.percentile(sub, 35))
    pk = float(np.percentile(sub, 99.5))
    m = sub > (bg + 0.45 * (pk - bg))
    band = BR._pick_text_band(m, 6, 22)
    if not band:
        return None, None, ""
    a, b = band
    m = m[a:b + 1]
    cols = np.where(m.sum(axis=0) > 0)[0]
    if not len(cols):
        return None, None, ""
    m = m[:, cols.min():cols.max() + 1]
    raw, spans = BR._dp_decode(m.astype(np.uint8), _DIGITS, _DP_FLOOR, return_spans=True)
    # 有墨迹的列必须都被识别出的字形覆盖：缺模板的数字（如 24 里的 2）会被 DP 直接跳过，
    # 只读出「4」→ 宁可判读不全，也不能把 24 当成 4 写进存档
    covered = np.zeros(m.shape[1], bool)
    for st, _ch, tw in spans or []:
        covered[int(st):int(st) + int(tw)] = True
    if int(((m.sum(axis=0) > 0) & ~covered).sum()) >= 2:
        return None, None, raw + "?"
    if "/" not in raw:
        return None, None, raw
    parts = raw.split("/")
    if len(parts) != 2 or not (parts[0].isdigit() and parts[1].isdigit()):
        return None, None, raw
    return int(parts[0]), int(parts[1]), raw


def recognize_tooltip(bgr):
    _load()
    gray = BR._gray(bgr)
    sc, s, ax, ay = BR._find_anchor(gray, _ANCHOR)
    thr = 0.68
    if sc < thr:
        return {"panel": False, "score": round(sc, 3), "reason": "no_anchor"}
    ax, ay = int(round(ax)), int(round(ay))
    aw = int(round(_ANCHOR.shape[1] * s))
    ah = int(round(_ANCHOR.shape[0] * s))
    # 标题确认：提示框左上角「清辉寻珍玉」一行
    t = _match_roi(gray, _TITLE, s,
                   (ax - 20 * s, ay - 200 * s, ax + 200 * s, ay - 10 * s), 0.60)
    tsc = t[0] if t else 0.0
    bag, store, raw = _read_values(gray, ax + aw + 1, ay - 4 * s,
                                   ax + aw + 220 * s, ay + ah + 4 * s)
    name = "清辉寻珍玉" if tsc >= 0.60 else None
    return {"panel": True, "name": name, "bag": bag, "store": store, "raw": raw,
            "score": round(sc, 3), "titleScore": round(tsc, 3), "scale": round(s, 3)}


def summary(res):
    if not res or not res.get("panel"):
        return ""
    if res.get("bag") is None:
        return "提示框（%s）读数未识别" % (res.get("name") or "未知物品")
    return "%s 包裹 %s / 仓库 %s" % (res.get("name") or "未知物品", res["bag"], res["store"])
