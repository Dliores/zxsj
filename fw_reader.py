# -*- coding: utf-8 -*-
"""风云箱子（破雾玄视 / 破雾灵视）浮层读屏：读「每日可获取1个，当前累积剩余可领 N/3」。

纯本地 OpenCV/NumPy，无 OCR。思路：
  1) 用整行前缀「每日可获取1个，当前累积剩余可领」当锚点，多尺度匹配（0.86~1.10）
     拿到界面缩放 s 与锚点位置；分数不够（<0.72）就当画面里没有这个浮层；
  2) 锚点右侧的数值区里用「/3」尾巴模板（tail.png）精确找数字右边界；
  3) 尾巴左边那一小块就是要读的数字 N（只会是 0~3 的单字），二值化后按 16 行归一，
     与 fw_tpl/digits.pkl 里的 0~3 字形做 Dice（±1 像素位移）比对，取最高分。

模板来源见 build_fw.py（2026-12-28 20:21 截图真值：2/3；9 张同批截图另见 README）。
"""

import os
import pickle

import cv2
import numpy as np

import bag_reader as br

_TPL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fw_tpl")

_ANCHOR = None
_TAIL = None
_TAIL_G = None
_DIGITS = None
_DIGITS10 = None
_LOADED = False

GH = 16

# 锚点在标准尺度下的几何（相对锚点左上角，单位 px，s=1.0 时）
# 锚点裁的是 x 1587..1819 的整行前缀；数字 N 在 1820..1826，/3 在 1829..1841。
_NUM_X0 = 229        # 数值区左界
_NUM_X1 = 262        # 数值区右界
_NUM_Y0 = -2
_NUM_Y1 = 21
_TAIL_LEFT = 240     # tail.png 左边界相对锚点的偏移（=1827-1587）
_TAIL_W = 17         # tail.png 宽（1827..1843）
_TAIL_H = 20

_ANCHOR_MIN = 0.72
_TAIL_MIN = 0.55
_DIGIT_MIN = 0.58
_CANDS = "0123"      # 上限固定 3，可领数只有 0~3


def _load():
    global _ANCHOR, _TAIL, _TAIL_G, _DIGITS, _DIGITS10, _LOADED
    if _LOADED:
        return
    _ANCHOR = br._imread(os.path.join(_TPL_DIR, "anchor.png"))
    _TAIL = br._imread(os.path.join(_TPL_DIR, "tail.png"))
    _TAIL_G = cv2.cvtColor(_TAIL, cv2.COLOR_BGR2GRAY).astype(np.float32)
    with open(os.path.join(_TPL_DIR, "digits.pkl"), "rb") as f:
        _DIGITS = pickle.load(f)
    # 统一归一到 16×10 再比：原始模板只有 2~7 列宽（同一字在不同截图里 2 列/7 列都有），
    # 只按「同宽才比、否则 ±1 列平移」的 Dice 分数空间太窄（2 只有 0.796、0 有 0.552），
    # 一旦截图被缩放/压缩，2/3 就会被判成 1/3 或 0/3。横向拉齐到 10 列后区分度明显变大。
    _DIGITS10 = {ch: [_norm10(t) for t in lst] for ch, lst in _DIGITS.items() if lst}
    _LOADED = True


def _norm10(mb):
    """把 16×w（或任意高×w）的二值字形横向归一到 16×10 再二值化。"""
    if mb.shape[0] != GH:
        mb = br._norm_bin(mb)
    r = cv2.resize(mb.astype(np.float32), (10, GH), interpolation=cv2.INTER_AREA)
    return (r > 0.42).astype(np.float32)


def _binarize(gray):
    """按本块自身的背景/峰值做相对阈值：浮层半透明，底下场景亮度会变。"""
    bg = float(np.median(gray))
    pk = float(np.percentile(gray, 99.5))
    if pk - bg < 25:
        return None
    return gray > bg + 0.5 * (pk - bg)


def _match_digit(seg, glyphs, cands=_CANDS):
    """单字 Dice（16×10 归一化后整幅比），只在 cands 里挑。返回 (字符, 分数)。"""
    mb = _norm10(seg)
    best = ("?", -1.0)
    for ch in cands:
        for tp in glyphs.get(ch) or []:
            inter = float((mb * tp).sum())
            d = 2 * inter / (float(mb.sum()) + float(tp.sum()) + 1e-6)
            if d > best[1]:
                best = (ch, float(d))
    return best


def _pick_glyph(m):
    """从字块二值图里取出数字本体：按 8 连通域取面积最大者，碎点/<6px 的残边丢掉。"""
    if m.sum() == 0:
        return None
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8), connectivity=8)
    if n <= 2:
        return m
    best_i, best_key = None, None
    for i in range(1, n):
        a = int(stats[i, cv2.CC_STAT_AREA])
        if a < 6:
            continue
        key = (a, int(stats[i, cv2.CC_STAT_LEFT]))
        if best_key is None or key > best_key:
            best_key, best_i = key, i
    if best_i is None:
        return m
    return lab == best_i


def recognize_fengyun(bgr):
    """识别画面上有没有「破雾玄视」浮层，并读「当前累积剩余可领 N/3」。

    返回 dict：
      panel=False → 没看到浮层（score 为锚点最高分，供调试）
      panel=True  → {'panel': True, 'val': 2, 'max': 3, 'score': 锚点分, 'digitScore': 数字分}
                    val 可能为 None（浮层在，但数字没读出来，调用方别写）
    """
    _load()
    if bgr is None or _ANCHOR is None:
        return {"panel": False, "reason": "no_image"}
    g = br._gray(bgr)
    sc, s, ax, ay = br._find_anchor(g, _ANCHOR)
    if sc < _ANCHOR_MIN:
        return {"panel": False, "score": round(float(sc), 3)}
    ax, ay = float(ax), float(ay)
    H, W = g.shape
    # 数值区（含 /3 尾巴），按 s 缩放
    x0 = max(0, int(round(ax + _NUM_X0 * s)))
    x1 = min(W, int(round(ax + _NUM_X1 * s)))
    y0 = max(0, int(round(ay + _NUM_Y0 * s)))
    y1 = min(H, int(round(ay + _NUM_Y1 * s)))
    roi = g[y0:y1, x0:x1]
    # 尾巴模板按 s 缩放后匹配：/3 的形状比间距稳定，用来卡数字右边界
    tw = max(4, int(round(_TAIL_G.shape[1] * s)))
    th = max(4, int(round(_TAIL_G.shape[0] * s)))
    tail_t = cv2.resize(_TAIL_G, (tw, th),
                        interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    if roi.shape[0] < th or roi.shape[1] < tw:
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "reason": "roi_small"}
    res = cv2.matchTemplate(roi, tail_t, cv2.TM_CCOEFF_NORMED)
    _, tsc, _, loc = cv2.minMaxLoc(res)
    if tsc < _TAIL_MIN:
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "reason": "no_tail"}
    tx, ty = int(loc[0]), int(loc[1])
    # 数字 N 就在「/」左边：tail 左界=1827（含 2 列空白），N 占 tail 左侧 8 列内。
    # 窗口小（s<0.9）时 tail 定位会往左偏 1~2px，左界可能扫到前面「领」字的笔画残边，
    # 所以多留 2 列再按连通域只取数字本体，避免把残边算进字宽。
    dx1 = tx
    dx0 = max(0, tx - 10)
    seg = roi[ty:ty + th, dx0:dx1]
    if seg.size == 0:
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "reason": "empty_seg"}
    m = _binarize(seg)
    if m is None:
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "reason": "low_contrast"}
    m = _pick_glyph(m)
    if m is None:
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "reason": "no_ink"}
    rows = np.where(m.sum(axis=1) > 0)[0]
    cols = np.where(m.sum(axis=0) > 0)[0]
    if not len(rows) or not len(cols):
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "reason": "no_ink"}
    m = m[rows.min():rows.max() + 1, cols.min():cols.max() + 1]
    if m.shape[0] < 7 or m.shape[1] > 14:
        # 形状不像一个数字（粘连/切坏），不猜
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "shape": [int(m.shape[0]), int(m.shape[1])],
                "reason": "shape"}
    ch, dsc = _match_digit(m.astype(np.float32), _DIGITS10)
    if ch == "?" or dsc < _DIGIT_MIN:
        return {"panel": True, "val": None, "max": 3, "score": round(float(sc), 3),
                "tailScore": round(float(tsc), 3), "digitScore": round(float(dsc), 3),
                "reason": "digit_low"}
    return {"panel": True, "val": int(ch), "max": 3, "score": round(float(sc), 3),
            "tailScore": round(float(tsc), 3), "digitScore": round(float(dsc), 3)}


def summary(r):
    """给悬浮窗/读屏页用的一句话（浮层是「剩余可领」，任务完成度 = 上限 - 剩余）。"""
    if not r or not r.get("panel"):
        return ""
    if r.get("val") is None:
        return "风云箱子：看到浮层但没读出数字（%s）" % (r.get("reason") or "")
    mx = int(r.get("max") or 3)
    remain = int(r["val"])
    return "风云箱子：浮层剩余可领 %d/%d → 完成度 %d/%d" % (remain, mx, max(0, min(mx, mx - remain)), mx)
