# -*- coding: utf-8 -*-
"""包裹页读屏识别（纯本地 OpenCV/NumPy，无 OCR、无网络）

支持两种页面（以左上角高亮标签为锚点，自动判断当前是哪一页）：
  - 资源代币页：7 项「资源获取上限」(a/b)、12 项代币数值（含「18.89万」写法）、
    底部货币「银两」「诛仙古玉」；
  - 普通页：只读底部货币「银两」「诛仙古玉」。

定位思路（不依赖固定坐标）：
  1) 以「资源代币 / 普通」高亮标签模板做多尺度匹配（0.86~1.10），得到界面缩放 s 与锚点位置；
  2) 资源页用图标模板定位网格（玄冥石=上限第4项定上限网格；帮贡/通仙令/游仙玉定代币网格），
     逐格用本格图标模板精核存在性，再按相对偏移读下方数值行；
  3) 底部货币用银锭 / 古玉图标模板直接定位（包裹窗高度、位置变化都不影响）；
  4) 数值字形用二值 Dice + DP 解码，内置 1.00 与 0.96（全屏 1080）两套字形模板；
  5) 小数点单独按小圆点 run 检测后在数字间插回。

实测（2026-12-28）：窗口 1080 三张、全屏 1080 一张、拖动/不同窗口尺寸若干张，
上限 7 项、代币 12 项、银两、诛仙古玉（含 35.13万 / 18.89万）全部正确，单张约 300~400ms。
"""

import os
import pickle

import cv2
import numpy as np

try:
    import badge_reader
except Exception:                      # cv2/模板缺失时降级：不读角标
    badge_reader = None

_TPL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bag_tpl")

CAP_NAMES = ["无常玄铁袋", "月露凝珠袋", "每周银两袋", "玄冥石",
             "冥沼魂晶", "机巧囊·一·限", "机巧囊·二·限"]
COIN_NAMES = ["帮贡", "试龙玉", "云赏点", "净魔玉", "通仙令", "仙园币",
              "武勋币", "九霄令牌", "游仙玉", "璇玑令", "神通钱", "金魂晶"]
GH = 16
_CHAR_COST = 0.35          # 每插入一个字符的固定代价：压掉「拿 1 去填缝」这类无意义切分
_SKIP_COST = 0.15          # 跳过「有墨的列」的代价：防止丢最左一列把 6 削成 5（56948→55948）

def _imread(path):
    """OpenCV 自带的 imread 在 Windows 中文路径下会失败，用 numpy 读字节再解码。"""
    try:
        return cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR)
    except Exception:
        return None


_LOADED = False
_ANCHOR_RES = _ANCHOR_NRM = None
_MONEY_SIL = _MONEY_JADE = None
_ICONS = None
_GLYPHS = None
_QH_ICON = None


def _load():
    global _LOADED, _ANCHOR_RES, _ANCHOR_NRM, _MONEY_SIL, _MONEY_JADE, _ICONS, _GLYPHS, _QH_ICON
    if _LOADED:
        return
    _ANCHOR_RES = _imread(os.path.join(_TPL_DIR, "anchor_res.png"))
    _ANCHOR_NRM = _imread(os.path.join(_TPL_DIR, "anchor_normal.png"))
    _MONEY_SIL = _imread(os.path.join(_TPL_DIR, "money_silver.png"))
    _MONEY_JADE = _imread(os.path.join(_TPL_DIR, "money_jade.png"))
    _QH_ICON = _imread(os.path.join(_TPL_DIR, "qhxzy_icon.png"))
    _ICONS = {}
    idir = os.path.join(_TPL_DIR, "icons")
    for fn in os.listdir(idir):
        if fn.startswith("_") or not fn.endswith(".png"):
            continue
        kind, idx = fn[:-4].split("_")
        _ICONS[(kind, int(idx))] = _imread(os.path.join(idir, fn))
    _GLYPHS = {}
    for name, key in (("bin100.pkl", "100"), ("bin096.pkl", "096")):
        with open(os.path.join(_TPL_DIR, name), "rb") as f:
            _GLYPHS[key] = pickle.load(f)
    _LOADED = True


def _gray(im):
    return cv2.cvtColor(im, cv2.COLOR_BGR2GRAY).astype(np.float32)


# ---------- 锚点定位 ----------

def _find_anchor(gray, tpl_bgr):
    tg0 = cv2.cvtColor(tpl_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    H, W = gray.shape
    half = cv2.resize(gray, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    best = (-1.0, 1.0, 0, 0)
    for s in np.arange(0.86, 1.101, 0.02):
        t = cv2.resize(tg0, None, fx=s * 0.5, fy=s * 0.5, interpolation=cv2.INTER_AREA)
        if t.shape[0] > half.shape[0] or t.shape[1] > half.shape[1]:
            continue
        res = cv2.matchTemplate(half, t, cv2.TM_CCOEFF_NORMED)
        _, mx, _, loc = cv2.minMaxLoc(res)
        if mx > best[0]:
            best = (float(mx), float(s), loc[0] * 2, loc[1] * 2)
    s0 = best[1]
    best2 = (-1.0, s0, best[2], best[3])
    for s in np.arange(max(0.8, s0 - 0.02), s0 + 0.0201, 0.005):
        t = cv2.resize(tg0, None, fx=s, fy=s, interpolation=cv2.INTER_AREA)
        if t.shape[0] > H or t.shape[1] > W:
            continue
        x0, y0 = max(0, best[2] - 12), max(0, best[3] - 12)
        x1, y1 = min(W, best[2] + t.shape[1] + 12), min(H, best[3] + t.shape[0] + 12)
        res = cv2.matchTemplate(gray[y0:y1, x0:x1], t, cv2.TM_CCOEFF_NORMED)
        _, mx, _, loc = cv2.minMaxLoc(res)
        if mx > best2[0]:
            best2 = (float(mx), float(s), x0 + loc[0], y0 + loc[1])
    return best2


# ---------- 数值行：行带选择 + 字形解码 ----------

def _runs(cols_mask):
    runs = []
    st = None
    for i, v in enumerate(cols_mask):
        if v and st is None:
            st = i
        if not v and st is not None:
            runs.append((st, i))
            st = None
    if st is not None:
        runs.append((st, len(cols_mask)))
    return runs


def _norm_bin(m):
    if m.dtype != np.uint8:
        m = m.astype(np.uint8)
    r = cv2.resize(m * 255, (m.shape[1], GH), interpolation=cv2.INTER_AREA)
    return (r > 110).astype(np.float32)


def _band_density(m, a, b):
    """带内「实心」程度：墨迹 / (带宽 × 带高)。数字串约 0.15~0.45，
    绿色高亮/品质条这类实心色块约 0.7+，用来剔除被误当成文字行的色条。"""
    seg = m[a:b + 1]
    cols = np.where(seg.sum(axis=0) > 0)[0]
    if not len(cols):
        return 1.0
    ncol = int(cols.max() - cols.min() + 1)
    return float(seg[:, cols.min():cols.max() + 1].sum()) / float(ncol * (b - a + 1))


def _pick_text_band(m, min_h=8, max_h=20):
    rows = np.where(m.sum(axis=1) > 0)[0]
    if not len(rows):
        return None
    runs = []
    st = pr = rows[0]
    for r in rows[1:]:
        if r - pr <= 1:
            pr = r
        else:
            runs.append((st, pr))
            st = pr = r
    runs.append((st, pr))
    cand = [(int(m[a:b + 1].sum()), a, b) for a, b in runs if min_h <= b - a + 1 <= max_h]
    if not cand:
        cand = [(int(m[a:b + 1].sum()), a, b) for a, b in runs if 6 <= b - a + 1 <= 24]
    if not cand:
        return None
    # 先剔除实心色条（如包裹格下方绿色高亮条），剩下的候选再按墨量取最大
    solid = [c for c in cand if _band_density(m, c[1], c[2]) >= 0.60]
    rest = [c for c in cand if c not in solid]
    if rest:
        cand = rest
    _, a, b = max(cand)
    return a, b


def _single_char(m, glyphs):
    mb = _norm_bin(m)
    w = mb.shape[1]
    lc_m = _lc(mb)          # 与 DP 同一套左列形状先验：0/6 左列满格、9 左列半格
    best = ("?", -1.0)
    for ch, lst in glyphs.items():
        if len(ch) != 1:
            continue
        for tp in lst:
            if abs(tp.shape[1] - w) > 1:
                continue
            if tp.shape[1] == w:
                inter = float((mb * tp).sum())
                d = 2 * inter / (float(mb.sum()) + float(tp.sum()) + 1e-6)
            else:
                W = max(w, tp.shape[1]) + 2
                A = np.zeros((GH, W), np.float32)
                Bm = np.zeros((GH, W), np.float32)
                A[:, 1:1 + w] = mb
                Bm[:, 1:1 + tp.shape[1]] = tp
                d = 0.0
                for dx in (0, 1, 2):
                    P = A[:, dx:dx + tp.shape[1]]
                    dd = 2 * float((P * tp).sum()) / (float(P.sum()) + float(tp.sum()) + 1e-6)
                    d = max(d, dd)
            # 形状先验：只靠 Dice 时 单字「0」会被 9 以 0.82 vs 0.78 抢走（N3/N4 古玉 0→9）
            d = d + (_LC_BIAS if abs(lc_m - _lc(tp)) <= _LC_TOL else -_LC_BIAS)
            if d > best[1]:
                best = (ch, d)
    return best


def _lc(seg):
    """左列笔画连续性：字形最左 1~2 列在 y=4..12 行的占空比。

    小字号二值化后，5/6、3/8、0/8 这些最容易混的字，差别几乎全在「左边有没有连成一条竖笔」：
    6/8/0 的左列几乎满格（≈1.0），5/9/4 约 0.4~0.8，3/2/1/7 基本没有（≤0.33）。
    拿它当形状先验，与候选模板自身的 lc 比对，可把 Dice 只差 0.02 的误判拨回来。
    """
    if seg.shape[1] < 4:
        return 0.0
    return float(seg[4:13, 0:2].max(axis=1).mean())


_LC_TOL = 0.22             # 允许的形状偏差（左列特征）
_LC_BIAS = 0.04            # 形状一致 / 不一致时的加减分（0.06 在 0.96 组会压过头，实测 0.04 最稳）


def _dp_decode(m, tpl, floor=0.48, return_spans=False):
    mb = _norm_bin(m)
    # 右侧补 2 列空白：给「末字比模板窄 1~2 列」留出落位空间（如窄行里的「万」13 列 vs 模板 14 列，
    # 以前贴着末尾放不下，DP 会把它拆成 1+5）
    mb = np.hstack([mb, np.zeros((mb.shape[0], 2), np.float32)])
    H, W = mb.shape
    cs = np.concatenate([[0.0], np.cumsum(mb.sum(axis=0))])
    _lc_at = {}            # 宽度 -> 每个落点的左列特征
    mats = []
    for ch, lst in tpl.items():
        if ch == ".":
            continue
        for tp in lst:
            tw = tp.shape[1]
            if tw > W:
                continue
            tsum = float(tp.sum())
            if tsum <= 0:
                continue
            inter = cv2.matchTemplate(mb, tp, cv2.TM_CCORR)[0]
            ps = cs[tw:] - cs[:-tw]
            dice = 2.0 * inter / (ps + tsum + 1e-6)
            if tw not in _lc_at:
                _lc_at[tw] = np.array([_lc(mb[:, x:x + tw]) for x in range(W - tw + 1)],
                                      np.float32)
            tlc = _lc(tp)
            bias = np.where(np.abs(_lc_at[tw] - tlc) <= _LC_TOL, _LC_BIAS, -_LC_BIAS)
            mats.append((ch, tw, dice, bias.astype(np.float32)))
    dp = np.full(W + 1, -1e9)
    bk = [None] * (W + 1)
    dp[0] = 0.0
    col_ink = [float(mb[:, x].sum()) > 0 for x in range(W)]
    for x in range(W):
        if dp[x] < -1e8:
            continue
        # 跳列：空列免费，有墨的列要付代价（否则会丢一列墨去凑更窄的模板）
        pen = 0.0 if not col_ink[x] else _SKIP_COST
        if dp[x] - pen > dp[x + 1]:
            dp[x + 1] = dp[x] - pen
            bk[x + 1] = (x, None, 1)
        # 字形左边界首列必有墨：空列处不允许起新字符，否则会「吞几列空白再去凑」成别的字
        # （如「25/100」里的 1 前有空列，被 4 的 8 列窗口连同空白一起匹配成 4 → 25/400）
        if not col_ink[x]:
            continue
        for ch, tw, sc, bs in mats:
            if x + tw > W:
                continue
            s = float(sc[x]) + float(bs[x])
            if s < floor:
                continue
            gain = (s - floor) * tw - _CHAR_COST
            if dp[x] + gain > dp[x + tw]:
                dp[x + tw] = dp[x] + gain
                bk[x + tw] = (x, ch, tw)
    out = []
    i = W
    while i > 0 and bk[i] is not None:
        j, ch, tw = bk[i]
        if ch:
            out.append((j, ch, tw))
        i = j
    out.reverse()
    s = "".join(ch for _, ch, _ in out)
    return (s, out) if return_spans else s


def _dot_runs_low(m, low):
    """强阈值掩码 m 里被吃掉的淡小数点：从低阈值掩码 low 的「m 无墨」列里找小圆点。"""
    if low is None:
        return []
    mb = m.astype(bool)
    H = mb.shape[0]
    extra = low.astype(bool) & ~mb
    out = []
    for a, b in _runs(extra.sum(axis=0) > 0):
        if b - a > 3:
            continue
        ys = np.where(extra[:, a:b].any(axis=1))[0]
        if not len(ys):
            continue
        h = ys.max() - ys.min() + 1
        if h < 2 or h > 6 or ys.mean() < H * 0.6:
            continue
        if int(extra[:, a:b].sum()) < 3:
            continue
        if mb[:, a:b].any():
            continue
        # 左右各 16px 内都要有真墨（数字），保证是「数字之间的基线小点」而非背景噪点
        lo = max(0, a - 16)
        hi = min(mb.shape[1], b + 16)
        if not (mb[:, lo:a].any() and mb[:, b:hi].any()):
            continue
        out.append((a, b))
    return out


def _decode_with_dots(m, tpl, floor=0.48, low=None):
    mb = m.astype(bool)
    if mb.sum() == 0:
        return ""
    H, W = mb.shape
    dots = []
    dot_runs = []
    for a, b in _runs(mb.sum(axis=0) > 0):
        if b - a > 3:
            continue
        ys = np.where(mb[:, a:b].any(axis=1))[0]
        if not len(ys):
            continue
        if ys.max() - ys.min() + 1 <= 5 and ys.mean() >= H * 0.5:
            dot_runs.append((a, b))
            dots.append((a + b) / 2.0)
    for a, b in _dot_runs_low(m, low):
        if any(abs((a + b) / 2.0 - d) < 1.5 for d in dots):
            continue
        dot_runs.append((a, b))
        dots.append((a + b) / 2.0)
    if not dots:
        return _dp_decode(m, tpl, floor)
    m2 = m.copy()
    for a, b in dot_runs:
        m2[:, a:b] = 0
    txt, spans = _dp_decode(m2, tpl, floor, return_spans=True)
    chars = [(x + tw / 2.0, ch) for x, ch, tw in spans]
    res = []
    di = 0
    dots.sort()
    for cx, ch in chars:
        while di < len(dots) and dots[di] < cx:
            res.append(".")
            di += 1
        res.append(ch)
    while di < len(dots):
        res.append(".")
        di += 1
    return "".join(res)


def _read_line(gray, cx, cy, kind, s, glyphs, floor=0.48):
    cx, cy = int(round(cx)), int(round(cy))
    if kind == "cap":
        hw, y0o, y1o, th = 58, 50, 86, 135
    else:
        hw, y0o, y1o, th = 42, 28, 58, 120
    hw = int(round(hw * s))
    x0, x1 = max(0, cx - hw), min(gray.shape[1], cx + hw)
    y0 = int(round(cy + y0o * s))
    y1 = int(round(cy + y1o * s))
    g = gray[y0:y1, x0:x1]
    if g.size == 0:
        return None
    m = g > th
    low = g > max(60.0, th * 0.55)
    band = _pick_text_band(m)
    if not band:
        return None
    a, b = band
    m = m[a:b + 1]
    low = low[a:b + 1]
    cols = np.where(m.sum(axis=0) > 0)[0]
    if not len(cols):
        return None
    m = m[:, cols.min():cols.max() + 1]
    low = low[:, cols.min():cols.max() + 1]
    if m.shape[1] <= 11:
        ch, sc = _single_char(m, glyphs)
        if ch != "?" and sc >= 0.52:
            return ch
    return _decode_with_dots(m.astype(np.uint8), glyphs, floor, low)


# ---------- 图标定位 ----------

def _match_icon(gray, key, s, roi, thresh=0.80):
    t = _ICONS[key]
    tt = cv2.resize(t, None, fx=s, fy=s,
                    interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    tg = cv2.cvtColor(tt, cv2.COLOR_BGR2GRAY).astype(np.float32)
    x0, y0, x1, y1 = [int(v) for v in roi]
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(gray.shape[1], x1), min(gray.shape[0], y1)
    sub = gray[y0:y1, x0:x1]
    if sub.shape[0] < tg.shape[0] or sub.shape[1] < tg.shape[1]:
        return None
    res = cv2.matchTemplate(sub, tg, cv2.TM_CCOEFF_NORMED)
    _, mx, _, loc = cv2.minMaxLoc(res)
    if mx < thresh:
        return None
    return float(mx), x0 + loc[0] + tt.shape[1] // 2, y0 + loc[1] + tt.shape[0] // 2


def _icon_present(gray, key, s, cx, cy, thresh=0.72, rad=9):
    t = _ICONS[key]
    tt = cv2.resize(t, None, fx=s, fy=s,
                    interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    tg = cv2.cvtColor(tt, cv2.COLOR_BGR2GRAY).astype(np.float32)
    hw, hh = int(round((24 + rad) * s)), int(round((24 + rad) * s))
    x0, y0 = max(0, int(cx - hw)), max(0, int(cy - hh))
    x1, y1 = min(gray.shape[1], int(cx + hw)), min(gray.shape[0], int(cy + hh))
    sub = gray[y0:y1, x0:x1]
    if sub.shape[0] < tg.shape[0] or sub.shape[1] < tg.shape[1]:
        return False
    res = cv2.matchTemplate(sub, tg, cv2.TM_CCOEFF_NORMED)
    return float(res.max()) >= thresh


# ---------- 底部货币 ----------

def _find_money_icon(gray, tpl_bgr, s, ax, ay):
    tg = cv2.cvtColor(tpl_bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    tt = cv2.resize(tg, None, fx=s, fy=s,
                    interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    H, W = gray.shape
    x0 = max(0, int(round(ax - 330 * s)))
    x1 = min(W, int(round(ax + 340 * s)))
    y0 = max(0, int(round(ay + 480 * s)))
    y1 = min(H, int(round(ay + 930 * s)))
    if x1 - x0 < tt.shape[1] or y1 - y0 < tt.shape[0]:
        return None
    res = cv2.matchTemplate(gray[y0:y1, x0:x1], tt, cv2.TM_CCOEFF_NORMED)
    _, mx, _, loc = cv2.minMaxLoc(res)
    if mx < 0.72:
        return None
    return float(mx), x0 + loc[0] + tt.shape[1] // 2, y0 + loc[1] + tt.shape[0] // 2


def _read_money_value(gray, cx, cy, s, dx0, dx1, glyphs):
    x0 = max(0, int(round(cx + dx0 * s)))
    x1 = min(gray.shape[1], int(round(cx + dx1 * s)))
    y0 = max(0, int(round(cy - 20 * s)))
    y1 = min(gray.shape[0], int(round(cy + 16 * s)))
    sub = gray[y0:y1, x0:x1]
    if sub.size == 0:
        return ""
    m = sub > 135
    low = sub > 75
    band = _pick_text_band(m, 8, 20)
    if not band:
        return ""
    a, b = band
    m = m[a:b + 1]
    low = low[a:b + 1]
    cols = np.where(m.sum(axis=0) > 0)[0]
    if not len(cols):
        return ""
    m = m[:, cols.min():cols.max() + 1]
    low = low[:, cols.min():cols.max() + 1]
    if m.shape[1] <= 11:
        ch, sc = _single_char(m, glyphs)
        if ch != "?" and sc >= 0.52:
            return ch
    return _decode_with_dots(m.astype(np.uint8), glyphs, 0.45, low).strip(".")


def _read_money(gray, ax, ay, s, glyphs):
    out = {}
    f = _find_money_icon(gray, _MONEY_SIL, s, ax, ay)
    if f:
        _, cx, cy = f
        v = _read_money_value(gray, cx, cy, s, -98, -22, glyphs)
        if v:
            out["银两"] = v
    f = _find_money_icon(gray, _MONEY_JADE, s, ax, ay)
    if f:
        _, cx, cy = f
        v = _read_money_value(gray, cx, cy, s, -82, -22, glyphs)
        if v:
            out["诛仙古玉"] = v
    return out


# ---------- 普通页：按图标找「清辉寻珍玉」并读角标数量 ----------

def _color_score(crop, tpl_bgr):
    """彩色零均值相关：排除「灰度形状像、颜色不像」的图标。"""
    a = crop.astype(np.float32).reshape(-1)
    b = tpl_bgr.astype(np.float32).reshape(-1)
    a = a - a.mean()
    b = b - b.mean()
    return float((a * b).sum() / (np.sqrt((a * a).sum() * (b * b).sum()) + 1e-6))


def _find_qhxzy(gray, bgr, ax, ay, s):
    """在包裹「普通」页网格里找清辉寻珍玉图标（灰模多尺度 0.92~1.08 + 彩色复核）。

    返回 {'x','y','w','h','scale','score','color'}（格子框像素坐标）或 None。
    """
    tpl = _QH_ICON
    if tpl is None or bgr is None:
        return None
    tg0 = cv2.cvtColor(tpl, cv2.COLOR_BGR2GRAY).astype(np.float32)
    H, W = gray.shape
    x0 = max(0, int(round(ax - 60 * s)))
    x1 = min(W, int(round(ax + 700 * s)))
    y0 = max(0, int(round(ay + 80 * s)))
    y1 = min(H, int(round(ay + 900 * s)))
    sub = gray[y0:y1, x0:x1]
    if sub.size == 0:
        return None
    best = None
    for sc in np.arange(0.92, 1.0801, 0.02):
        t = cv2.resize(tg0, None, fx=sc, fy=sc,
                       interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC)
        if t.shape[0] > sub.shape[0] or t.shape[1] > sub.shape[1]:
            continue
        res = cv2.matchTemplate(sub, t, cv2.TM_CCOEFF_NORMED)
        _, mx, _, loc = cv2.minMaxLoc(res)
        if best is None or mx > best[0]:
            best = (float(mx), float(sc), x0 + int(loc[0]), y0 + int(loc[1]))
    if best is None or best[0] < 0.80:
        return None
    # 细调尺度（±0.015，步长 0.005），只在最佳位置附近搜
    sc0 = best[1]
    for sc in np.arange(max(0.80, sc0 - 0.015), sc0 + 0.0151, 0.005):
        t = cv2.resize(tg0, None, fx=sc, fy=sc,
                       interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC)
        tx0, ty0 = max(0, best[2] - 6), max(0, best[3] - 6)
        tx1, ty1 = min(W, best[2] + t.shape[1] + 6), min(H, best[3] + t.shape[0] + 6)
        sub2 = gray[ty0:ty1, tx0:tx1]
        if sub2.shape[0] < t.shape[0] or sub2.shape[1] < t.shape[1]:
            continue
        res = cv2.matchTemplate(sub2, t, cv2.TM_CCOEFF_NORMED)
        _, mx, _, loc = cv2.minMaxLoc(res)
        if mx >= best[0] - 1e-6:
            best = (float(mx), float(sc), tx0 + int(loc[0]), ty0 + int(loc[1]))
    sc, ix, iy = best[1], best[2], best[3]
    tt = cv2.resize(tpl, None, fx=sc, fy=sc,
                    interpolation=cv2.INTER_AREA if sc < 1 else cv2.INTER_CUBIC)
    if iy + tt.shape[0] > bgr.shape[0] or ix + tt.shape[1] > bgr.shape[1]:
        return None
    crop = bgr[iy:iy + tt.shape[0], ix:ix + tt.shape[1]]
    csc = _color_score(crop, tt)
    if csc < 0.82:
        return None
    return {"x": ix, "y": iy, "w": tt.shape[1], "h": tt.shape[0], "scale": round(sc, 3),
            "score": round(best[0], 3), "color": round(csc, 3)}


def _read_qhxzy(gray, bgr, ax, ay, s):
    """普通页：定位清辉寻珍玉格 → 读右下角叠放数量。找不到图标返回 None。"""
    qh = _find_qhxzy(gray, bgr, ax, ay, s)
    if not qh:
        return None
    info = {"cell": [qh["x"], qh["y"], qh["w"], qh["h"]], "scale": qh["scale"],
            "iconScore": qh["score"], "colorScore": qh["color"],
            "count": None, "text": "", "conf": 0.0, "chars": [], "box": None}
    bd = None
    if badge_reader is not None:
        try:
            bd = badge_reader.read_badge(gray, qh["x"], qh["y"], qh["w"], qh["h"])
        except Exception:
            bd = None
    if bd:
        info["text"] = bd["text"]
        info["conf"] = bd["minScore"]
        info["chars"] = bd["chars"]
        info["box"] = bd["box"]
        if bd["ok"]:
            info["count"] = int(bd["text"])
    return info


# ---------- 入口 ----------

def recognize_bag(bgr):
    """识别包裹页（资源代币页 / 普通页）。

    返回 dict；panel=False 表示画面里没有包裹窗口。
    面板=True 时：
      tab: 'res'（资源代币页）或 'normal'（普通页）
      cap: {品名: {'got': int, 'max': int}}（仅 res 页）
      coin: {代币名: '数值文本'}（仅 res 页，保留「18.89万」这种写法）
      money: {'银两': '35839', '诛仙古玉': '0'}
      qhxzy: 仅普通页且找到清辉寻珍玉图标时：{'cell','count','text','conf','iconScore','colorScore',...}
             （count=None 表示看到格子但角标没读准/没有角标，调用方别写）
    """
    _load()
    gray = _gray(bgr)
    ar = _find_anchor(gray, _ANCHOR_RES)
    an = _find_anchor(gray, _ANCHOR_NRM)
    if ar[0] >= an[0]:
        tab, (sc, s, ax, ay) = "res", ar
    else:
        tab, (sc, s, ax, ay) = "normal", an
    if sc < 0.72:
        return {"panel": False, "reason": "no_anchor",
                "scores": {"res": round(ar[0], 3), "normal": round(an[0], 3)}}
    ax, ay = int(round(ax)), int(round(ay))
    glyphs = _GLYPHS["096"] if s < 0.98 else _GLYPHS["100"]
    res = {"panel": True, "tab": tab, "scale": round(s, 3), "score": round(sc, 3),
           "anchor": [ax, ay], "cap": {}, "coin": {}, "money": {}}
    if tab == "res":
        roi = (ax - 270 * s, ay - 20 * s, ax + 210 * s, ay + 830 * s)
        c3 = _match_icon(gray, ("cap", 3), s, roi, 0.80)
        if c3:
            _, x3, y3 = c3
            for i in range(7):
                row, col = i // 3, i % 3
                cx = x3 + col * 139 * s
                cy = y3 + (row - 1) * 149 * s
                if cy < roi[1] + 30 * s or cy > roi[3] - 30 * s:
                    continue
                if not _icon_present(gray, ("cap", i), s, cx, cy):
                    continue
                txt = _read_line(gray, cx, cy, "cap", s, glyphs)
                if txt and "/" in txt:
                    parts = txt.split("/")
                    if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                        res["cap"][CAP_NAMES[i]] = {"got": int(parts[0]), "max": int(parts[1])}
        anchor_coin = None
        for key, idx in ((("coin", 0), 0), (("coin", 4), 4), (("coin", 8), 8)):
            mres = _match_icon(gray, key, s, roi, 0.80)
            if mres:
                sc2, cx, cy = mres
                anchor_coin = (idx // 4, idx % 4, cx, cy)
                break
        if anchor_coin:
            r0, c0, cx0, cy0 = anchor_coin
            for i in range(12):
                row, col = i // 4, i % 4
                cx = cx0 + (col - c0) * 98.5 * s
                cy = cy0 + (row - r0) * 128 * s
                if cy < roi[1] + 20 * s or cy > roi[3] - 10 * s:
                    continue
                if not _icon_present(gray, ("coin", i), s, cx, cy):
                    continue
                txt = _read_line(gray, cx, cy, "coin", s, glyphs)
                txt = (txt or "").strip(".")
                if txt:
                    res["coin"][COIN_NAMES[i]] = txt
    res["money"] = _read_money(gray, ax, ay, s, glyphs)
    if tab == "normal":
        # 普通页：按图标模板定位「清辉寻珍玉」那一格，再读它右下角的叠放数量
        qh = _read_qhxzy(gray, bgr, ax, ay, s)
        if qh:
            res["qhxzy"] = qh
    return res


def summary(res):
    """把识别结果压成一句短摘要，供悬浮窗显示。"""
    if not res or not res.get("panel"):
        return ""
    parts = []
    if res.get("tab") == "res":
        for nm in CAP_NAMES:
            v = (res.get("cap") or {}).get(nm)
            if v:
                parts.append("%s %s/%s" % (nm, v["got"], v["max"]))
        for nm in COIN_NAMES:
            v = (res.get("coin") or {}).get(nm)
            if v:
                parts.append("%s %s" % (nm, v))
    m = res.get("money") or {}
    if m.get("银两"):
        parts.append("银两 %s" % m["银两"])
    if m.get("诛仙古玉"):
        parts.append("诛仙古玉 %s" % m["诛仙古玉"])
    qh = res.get("qhxzy")
    if qh:
        if qh.get("count") is not None:
            parts.append("清辉寻珍玉 %d" % qh["count"])
        elif qh.get("text"):
            parts.append("清辉寻珍玉 读到 %s（置信 %.2f，未写入）" % (qh["text"], qh.get("conf") or 0))
    return "、".join(parts)
