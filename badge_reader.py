# -*- coding: utf-8 -*-
"""包裹格子角标（叠放数量）数字识别 —— 纯本地 OpenCV/NumPy，无 OCR、无网络。

背景：包裹「普通」页每格右下角会叠一个白芯黑描边的小数字（如清辉寻珍玉格子的 17），
字号只有 8~9px、笔画 1px，JPEG 截图后笔画经常断成几截，直接 OCR 不可用。

做法（针对 52×52 格子的固定排版）：
  1) 角标只出现在格子「右下角」：取格子底部 14 行 × 右侧 34 列；
  2) 放大 4 倍后做「相对阈值」二值化（背景取 30 分位、亮峰取 99.5 分位，k=0.42）；
  3) 连通域筛选：高 5~13px、宽 1.5~15px、且底边贴着格子底（距底 1~5px，数字是底对齐的）；
     以最“重”的那个字为基线锚，收拢同基线的字；
  4) 按列投影切字，每个字横向归一到 16×7（数字 1 归一到 16×4），
     与 bag_tpl/badge_tpl.pkl 里的字形模板做二值 Dice，取最高分；
  5) 任一字符分数 < 0.62、或角标框不贴格子右边（距右边 1~6px）、或框内最高亮度 < 215
     （图标高光没有白芯）→ 标 ok=False（调用方别写，宁可让用户手填/按 1 处理）。

模板来源：从同版游戏截图的「包裹·普通」页按人工核对过的真值采集（720 窗口截图 8 行 + 627
截图 8 行，共 164 个字形样本），两批互为独立样本，混在一起后留一自检 82/89 ≈ 92%。
实测整页 61 个带角标的格子：约 2/3 完整读对，其余多为合并/漏切（如 3377→3 位），
所以产品里只把「清辉寻珍玉」这一格的读数当参考填入，低分不写。
"""

import os
import pickle

import cv2
import numpy as np

_TPL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bag_tpl")

_TPL = None

# 角标区（相对格子；格子 52×52，窗口/全屏都是这个像素尺寸）
_ROW_CUT = (16, 2)          # 取格子底部：y0+h-16 .. y0+h-2
_COL_CUT = (36, 2)          # 右侧：x0+w-36 .. x0+w-2
_SCALE = 4                  # 放大倍数：4x 时 1px 笔画有 4px 宽，二值化更稳
_K = 0.42                   # 相对阈值：bg + k*(pk-bg)
_MIN_SCORE = 0.62           # 单字 Dice 低于此值判为不可信
_MAX_CHARS = 4              # 角标最多 4 位（游戏里最大见过 6870 这种 4 位数）


def _load():
    global _TPL
    if _TPL is not None:
        return
    with open(os.path.join(_TPL_DIR, "badge_tpl.pkl"), "rb") as f:
        _TPL = pickle.load(f)


def _cell_mask(gray, x0, y0, w, h, scale, k):
    """取出角标带的二值图（含 ROI 左上角坐标）。返回 (mask, left, top) 或 None。"""
    top = int(round(y0 + h - _ROW_CUT[0]))
    bottom = int(round(y0 + h - _ROW_CUT[1]))
    left = int(round(x0 + w - _COL_CUT[0]))
    right = int(round(x0 + w - _COL_CUT[1]))
    top, left = max(0, top), max(0, left)
    bottom, right = min(gray.shape[0], bottom), min(gray.shape[1], right)
    if bottom - top < 6 or right - left < 10:
        return None
    sub = gray[top:bottom, left:right]
    up = cv2.resize(sub, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
    bgv = float(np.percentile(up, 30))
    pk = float(np.percentile(up, 99.5))
    if pk - bgv < 45:                     # 这一块几乎没有亮的东西 → 没角标
        return None
    m = (up > bgv + k * (pk - bgv)).astype(np.uint8)
    # 去掉整行超过一半是墨的横带（格底高亮线/图标亮边）
    rf = m.mean(axis=1)
    for r in range(m.shape[0]):
        if rf[r] > 0.55:
            m[r] = 0
    return m, left, top


def _glyph_mask(m, scale):
    """从角标带二值图里挑出数字并拼成条带。返回 (mm, xs0, ys0) 或 None。"""
    H = m.shape[0]
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    comps = []
    for i in range(1, n):
        x, y, bw, bh, area = stats[i]
        if not (5.5 * scale <= bh <= 13.0 * scale):
            continue
        if not (1.0 * scale <= bw <= 15.0 * scale):
            continue
        if area < 2.5 * scale:
            continue
        if not (0.5 <= (H - (y + bh)) / scale <= 5.0):      # 数字底边贴格子底
            continue
        comps.append((i, x, y, bw, bh, area))
    if not comps:
        return None
    comps.sort(key=lambda c: -(c[2] + c[4]))                 # 底边最低的当锚
    ref_bot = comps[0][2] + comps[0][4]
    grp = [c for c in comps if abs((c[2] + c[4]) - ref_bot) <= 3.0 * scale]
    ys0 = min(c[2] for c in grp)
    ys1 = max(c[2] + c[4] - 1 for c in grp)
    xs0 = min(c[1] for c in grp)
    xs1 = max(c[1] + c[3] - 1 for c in grp)
    keep = np.zeros_like(m)
    for c in grp:
        keep[lab == c[0]] = 1
    return keep[ys0:ys1 + 1, xs0:xs1 + 1], xs0, ys0


def _split_runs(mm, scale):
    cols = mm.any(axis=0)
    runs, st = [], None
    for i, b in enumerate(cols):
        if b and st is None:
            st = i
        if not b and st is not None:
            runs.append((st, i - 1))
            st = None
    if st is not None:
        runs.append((st, len(cols) - 1))
    # 相邻字之间 0.5px 以内的缝算同一个字（防止把一格内的 1 拆成两段）
    merged = []
    for a, b in runs:
        if merged and a - merged[-1][1] - 1 < 0.5 * scale:
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    return merged


def _classify(g, tpl):
    """单个字：按候选字宽归一到 16×W 后做二值 Dice，返回 (字, 分数, 第二名 [(字, 分)])。"""
    per = {}
    for ch, lst in tpl.items():
        W = 4 if ch == "1" else 7
        r = cv2.resize(g.astype(np.float32) * 255.0, (W, 16), interpolation=cv2.INTER_AREA)
        rr = (r > 110).astype(np.float32)
        mx = -1.0
        for t in lst:
            if t.shape != rr.shape:
                continue
            d = float(2 * np.minimum(rr, t).sum() / (rr.sum() + t.sum() + 1e-6))
            if d > mx:
                mx = d
        per[ch] = mx
    order = sorted(per.items(), key=lambda kv: -kv[1])
    if not order or order[0][1] < 0:
        return "?", -1.0, []
    return order[0][0], float(order[0][1]), [(c, round(float(s), 3)) for c, s in order[1:3]]


def read_badge(gray, x0, y0, w=52, h=52, scale=_SCALE, k=_K):
    """读一个包裹格子右下角的叠放数字。

    gray: 灰度图（float32 / uint8 均可，H×W）；x0,y0,w,h: 格子框（像素）。
    返回 None（没看到角标）或 dict：
      text: 识别文本（可能为空串），chars: [(字, 分数, 次名)]，
      minScore: 最低单字分，ok: 全字分数 ≥ _MIN_SCORE 且 1~4 位，
      box: [left, top, width, height]（角标像素框，供标注/调试）。
    """
    _load()
    if gray is None or gray.ndim != 2 or _TPL is None:
        return None
    gray = gray.astype(np.float32) if gray.dtype != np.float32 else gray
    cm = _cell_mask(gray, x0, y0, w, h, scale, k)
    if cm is None:
        return None
    m, left, top = cm
    gm = _glyph_mask(m, scale)
    if gm is None:
        return None
    mm, xs0, ys0 = gm
    runs = _split_runs(mm, scale)
    if not runs or len(runs) > _MAX_CHARS + 2:
        return None
    chars, text, mins = [], [], 1.0
    for a, b in runs:
        ch, sc, nxt = _classify(mm[:, a:b + 1], _TPL)
        chars.append((ch, round(sc, 3), nxt))
        text.append(ch)
        mins = min(mins, sc)
    txt = "".join(text)
    bx = int(round(left + xs0 / scale))
    by = int(round(top + ys0 / scale))
    bw = int(round(mm.shape[1] / scale))
    bh = int(round(mm.shape[0] / scale))
    # 两条硬约束（实测真角标全部满足，图标高光误报全部违反）：
    #   1) 角标右边缘贴着格子右边（距右边 1~6px）；
    #   2) 框内必须有「白芯」——最高亮度 ≥ 215（图标高光/紫底反光只有 170~190）。
    right_gap = (x0 + w) - (bx + bw)
    peak = float(gray[max(0, by):by + bh, max(0, bx):bx + bw].max()) if bw > 0 and bh > 0 else 0.0
    anchor_ok = (1.0 <= right_gap <= 6.5) and (peak >= 215.0)
    ok = bool(txt) and len(txt) <= _MAX_CHARS and "?" not in txt and mins >= _MIN_SCORE \
        and txt.isdigit() and anchor_ok
    return {"text": txt, "chars": chars, "minScore": round(float(mins), 3), "ok": ok,
            "peak": int(round(peak)), "rightGap": round(float(right_gap), 1),
            "box": [bx, by, bw, bh]}


if __name__ == "__main__":
    import sys
    import bag_reader as br
    if len(sys.argv) > 1:
        im = br._imread(sys.argv[1])
        r = br.recognize_bag(im)
        print(r.get("tab"), r.get("anchor"), r.get("scale"), r.get("money"), r.get("qhxzy"))
