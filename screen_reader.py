# -*- coding: utf-8 -*-
"""星历 · 本周要务 读屏识别（纯图色 + 数字模板 + 任务指纹，零常驻模型）

针对 1920x1112 的「诛仙世界 · 星历」窗口标定，任意分辨率先归一化。
识别内容：
  - 左侧当前选中的分类（斩妖诛邪 / 浮生闲趣 / 问道试龙 / 群雄争锋）
  - 每行任务进度 (n/m)：多阈值投票（100/120/140/160），抗背景灰度变化
  - 每行状态：行底色灰度 + 徽章颜色两套判据交叉容错（接受任务/进行中/已领取）
  - 本周修炼点（活跃）：底部橙色进度条长度反推，不跑 OCR
  - 任务名指纹：局部背景归一化 + 屏蔽进度数字后的位图 Dice 相似度，
    用于校验「这批任务是否与基底一致」，赛季更新时指出需人工重匹配的行

资源数字（琥珀宝匣 / 右上资源）仍按旧入口按需跑短命 EasyOCR 子进程，
默认不进入 F8 快路径。
"""

import json
import os

import cv2
import numpy as np

try:
    cv2.setNumThreads(1)   # 峰值控制：小 ROI 识别只用单核，避免低配机瞬间拉满
except Exception:
    pass

BASE_W, BASE_H = 1920, 1112   # 标定基准；所有尺寸输入统一归一化到此分辨率
NORM_W, NORM_H = BASE_W, BASE_H

# 多阈值投票：背景变亮/变灰只影响哪档阈值正好切中字形核心，
# 四档一致才采信，分歧判存疑不写。
THRESHOLDS = (100, 120, 140, 160)
VOTE_MIN_CONF = 0.70
FP_W, FP_H = 96, 20
FP_OK = 0.70          # 任务名指纹 Dice 通过线；实测同任务 0.85~0.98、跨任务 0.12~0.40
STATUS_BG_DONE = 185  # 行底色中位值低于此 = 已领取暗底（实拍约 166~174）
STATUS_BG_LIGHT = 195 # 高于此 = 未完成亮底（实拍 207~208）
# 面板校验：星历任务行底色实测 127~207（亮底 207 / 已领取暗底 127~128）；
# 截到包裹 / 世界等其它画面时行区域底色实测 32~96 → 低于此值的行判「不是星历画面」。
PANEL_BG_MIN = 110
# 多特征核验（标题 / 顶部页签 / 左侧分类卡 / 行底色）：
# 真实星历页：标题模板相关 1.00、页签 ≥0.979、4 张分类卡平均灰度 184~213、行底色 127~207；
# 包裹 / 世界 / 其它画面：标题 ≤0.31、页签 ≤0.33、分类卡最多 1 张 ≥160、行底色 ≤96。
PANEL_HDR_MIN = 0.60       # 「星历」标题区模板相关下限
PANEL_TAB_MIN = 0.60       # 顶部「赛季旅程 / 本周要务 / 全部活动」页签模板相关下限
PANEL_CARD_MIN = 160.0     # 左侧分类按钮卡片区平均灰度下限（亮底卡片）
PANEL_CARD_NEED = 3        # 4 张卡片至少 3 张达标
PANEL_CARD_Y = [(284, 380), (390, 486), (495, 592), (600, 694)]   # 4 张分类卡片的 y 范围（x 115~450）
PANEL_TPL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "screen_tpl")
_PANEL_TPL = None


def _panel_tpl():
    """加载面板特征模板（screen_tpl/star_header.png / star_tab.png）；缺失时返回 None 项。"""
    global _PANEL_TPL
    if _PANEL_TPL is None:
        out = {}
        for key, fn, sbox in (("header", "star_header.png", (0, 190, 0, 340)),
                              ("tabs", "star_tab.png", (0, 190, 360, 820))):
            p = os.path.join(PANEL_TPL_DIR, fn)
            tpl = None
            try:
                if os.path.isfile(p):
                    tpl = cv2.imdecode(np.fromfile(p, dtype=np.uint8), cv2.IMREAD_GRAYSCALE)
            except Exception:
                tpl = None
            out[key] = (tpl, sbox)
        _PANEL_TPL = out
    return _PANEL_TPL


def panel_features(gray):
    """星历页面多特征核验（归一化后的灰度图）：标题模板 / 顶部页签模板 / 左侧 4 张分类卡。

    行底色由 recognize 在逐行识别后补进 rowBgOk；返回 dict 可直接放进识别结果做诊断。
    """
    out = {"header": 0.0, "tabs": 0.0, "cards": [], "cardsOk": 0, "tpl": False}
    for key, (tpl, (y0, y1, x0, x1)) in _panel_tpl().items():
        if tpl is None or tpl.size == 0:
            continue
        out["tpl"] = True
        h, w = gray.shape[:2]
        roi = gray[min(y0, h):min(y1, h), min(x0, w):min(x1, w)]
        if roi.shape[0] >= tpl.shape[0] and roi.shape[1] >= tpl.shape[1]:
            sc = cv2.matchTemplate(roi, tpl, cv2.TM_CCOEFF_NORMED).max()
            out[key] = round(float(sc), 3)
    cards = []
    for a, b in PANEL_CARD_Y:
        roi = gray[a:b, 115:min(450, gray.shape[1])]
        cards.append(round(float(roi.mean()), 1) if roi.size else 0.0)
    out["cards"] = cards
    out["cardsOk"] = sum(1 for m in cards if m >= PANEL_CARD_MIN)
    return out


def normalize(bgr):
    """把截图对齐到标定基准 1920x1112，保证后续坐标全部一致。

    实测两件事：
    1) 窗口截图（Alt+PrtSc / 全屏裁剪）含标题栏，高 1112，布局锚定左上角 1:1；
       宽 1922 是左右各 1px 边框，直接裁掉即可，绝不能整体缩放（缩放会糊字形、漂坐标）；
       宽 < 1920 是窗口被屏幕右边裁掉（如 1643x1112），右侧补边、坐标保持 1:1。
    2) 其余分辨率（缩放过的截图）才按比例缩放到 1920x1112。
    """
    h, w = bgr.shape[:2]
    if w == NORM_W and h == NORM_H:
        return bgr
    if 1200 <= w <= NORM_W + 16 and NORM_H - 8 <= h <= NORM_H + 8:
        out = bgr[:NORM_H, :min(w, NORM_W)]
        if out.shape[0] < NORM_H or out.shape[1] < NORM_W:
            out = cv2.copyMakeBorder(out, 0, max(0, NORM_H - out.shape[0]),
                                     0, max(0, NORM_W - out.shape[1]),
                                     cv2.BORDER_REPLICATE)
        return np.ascontiguousarray(out)
    interp = cv2.INTER_AREA if (w > NORM_W or h > NORM_H) else cv2.INTER_CUBIC
    return cv2.resize(bgr, (NORM_W, NORM_H), interpolation=interp)


# 来自实机截图的暗色核心字形（'#' = 像素 < 100）
GLYPHS_RAW = {
    '(': ["..#", ".#.", ".#.", ".#.", "#..", "#..", "#..", "#..", "#..", ".#.", ".#.", ".#.", "..#"],
    ')': ["#..", ".#.", ".#.", ".#.", "..#", "..#", "..#", "..#"],
    '/': ["...#", "...#", "...#", "..#.", "..#.", "..#.", ".#..", ".#..", ".#..", "#...", "#..."],
    '0': ["..####.", ".#...#.", "#.....#", "#.....#", "#.....#", "#.....#", "#.....#", "#.....#", "#.....#", ".#...#.", "..###.."],
    '1': ["...#", "...#", ".###", "#..#", "...#", "...#", "...#", "...#", "...#", "...#", "...#"],
    '2': ["..####.", ".#....#", "#.....#", "......#", "......#", ".....#.", "...##..", "..##...", ".##....", ".#.....", "#######"],
    '3': ["..####.", ".#....#", ".#....#", "......#", ".....#.", "...###.", "......#", "......#", "#.....#", ".#....#", "..####."],
    '4': [".......#", "......##", ".....###", "....####", "....#..#", "...##..#", "..##...#", "..#....#", ".##....#", "##....##", "########"],
    '6': ["..####..", ".#....#.", ".#......", "#.......", "#.####..", "##....#.", "#.....#.", "#......#", "#.....#.", ".#....#.", "..####.."],
}


def _glyph(rows):
    return np.array([[1 if c == '#' else 0 for c in r] for r in rows], dtype=np.uint8)


def _synth_digit(ch, h=11):
    """用系统雅黑合成缺失字形，尺寸对齐到实机 7x11。"""
    from PIL import Image, ImageDraw, ImageFont
    font_path = r"C:\Windows\Fonts\msyh.ttc"
    if not os.path.isfile(font_path):
        return np.zeros((h, 7), dtype=np.uint8)
    im = Image.new("L", (40, 40), 255)
    ImageDraw.Draw(im).text((2, 0), ch, fill=0, font=ImageFont.truetype(font_path, 20))
    a = np.array(im)
    ys, xs = np.where(a < 100)
    if not len(ys):
        return np.zeros((h, 7), dtype=np.uint8)
    g = (a[ys.min():ys.max() + 1, xs.min():xs.max() + 1] < 100).astype(np.uint8)
    return cv2.resize(g, (7, h), interpolation=cv2.INTER_NEAREST)


GLYPHS = {k: _glyph(v) for k, v in GLYPHS_RAW.items()}
for _ch in "5789":
    GLYPHS[_ch] = _synth_digit(_ch)

# 游戏内 4 个分类 -> 应用 tracks id 与默认每行 max（实际识别优先取基线里的 max）
# 问道试龙实拍 4 行，其中第 4 行（合计获胜 5 次）不显示 (n/m)，只记前 3 行
TRACKS = [
    ("斩妖诛邪", "zx", [3, 3, 3]),
    ("浮生闲趣", "fs", [2, 3, 10, 20]),
    ("问道试龙", "wd", [10, 10, 5]),
    ("群雄争锋", "qx", [3, 1, 5, 1]),
]
TRACK_BY_ID = {tid: (name, tid, maxes) for name, tid, maxes in TRACKS}

# 以 1920x1112 为基准的标定坐标（按 2026-12-28 实机窗口截图逐像素重标；
# 注意截图含标题栏，所有 y 比重画前的旧标定低 32px 左右，旧坐标会裁掉每行上半句）
CAT_BOX = (103, 284, 462, 690)       # 左侧 4 个分类按钮整体
# 四个任务行面板实测纵向范围：296-386 / 398-490 / 502-592 / 602-694（行距 103.5）
ROW_BANDS = [(296, 386), (398, 490), (502, 592), (602, 694)]
DESC_X = (540, 1100)                 # 任务名指纹范围（保持与历史基线一致，不动）
PROG_X = (470, 1120)                 # 进度括号搜索范围：行首换行后 (n/m) 可能靠到 x≈570
BADGE_X = (1280, 1390)               # 右侧「进行中(橙) / 接受任务(白) / 已领取(红)」徽章
AMBER_BOX = (1585, 558, 1675, 594)   # 琥珀宝匣 3/15 白字（旧 OCR 入口用）
TOP_RES_BOX = (1645, 60, 1765, 95)   # 右上 500/10000 白字
STAR_BOX = (238, 850, 282, 875)      # 底部「本周修炼点 400」
ACT_BAR_Y = 889                      # 活跃进度条所在行（实测条体 y 879~899）
ACT_BAR_LEFT = 160                   # 活跃进度条起点 x（实测）
ACT_BAR_RIGHT = 1812                 # 活跃进度条满值 x（实测）
ACT_MAX = 2000                       # 本周修炼点满值


def _scale(box, sx, sy):
    return tuple(int(round(v * (sx if i % 2 == 0 else sy))) for i, v in enumerate(box))


def _char_at(band, ch, x, y):
    """在 (x, y) 附近 ±6px 内找单字形的最佳匹配，返回 (得分, 命中x, 命中y)。"""
    tpl = GLYPHS[ch]
    th, tw = tpl.shape
    best = (-1.0, x, y)
    for dx in range(1, 7):
        for dy in (-2, -1, 0, 1, 2):
            xx, yy = x + dx, y + dy
            if xx + tw > band.shape[1] or yy + th > band.shape[0] or yy < 0:
                continue
            roi = band[yy:yy + th, xx:xx + tw]
            num = float((roi * tpl).sum())
            den = float(np.sqrt((roi * roi).sum() * (tpl * tpl).sum()))
            sc = num / den if den else 0.0
            if sc > best[0]:
                best = (sc, xx, yy)
    return best


def _char_maps(band):
    """一次用 OpenCV C++ 算出所有字形在该 ROI 的相似度图，避免 Python 逐点循环。"""
    return {ch: cv2.matchTemplate(band, g, cv2.TM_CCOEFF_NORMED)
            for ch, g in GLYPHS.items()}


def _char_at_map(maps, ch, x, y):
    """在 (x, y) 附近 ±6px 内取字形最佳匹配，返回 (得分, 命中x, 命中y)。"""
    m = maps[ch]
    x0, x1 = max(0, x + 1), min(m.shape[1], x + 7)
    y0, y1 = max(0, y - 2), min(m.shape[0], y + 3)
    if x1 <= x0 or y1 <= y0:
        return -1.0, x, y
    _, mx, _, loc = cv2.minMaxLoc(m[y0:y1, x0:x1])
    return float(mx), x0 + loc[0], y0 + loc[1]


def match_progress(gray, y0, y1, x0, x1, max_val, threshold=140):
    """单阈值匹配 (n/m)，返回 (值, 置信度)。"""
    band = (gray[y0:y1, x0:x1] < threshold).astype(np.uint8)
    if band.size == 0:
        return None, 0.0
    maps = _char_maps(band)
    lres = maps['(']
    best = (None, 0.0)
    # 候选按相似度从高到低取前 28 个（旧写法 np.argwhere 取扫描顺序前 12 个，
    # 搜索范围放宽后可能被前面行里零散的 '(' 假候选挤掉真进度，导致整行漏检）
    cand = np.argwhere(lres > 0.55)
    if not len(cand):
        return best
    order = np.argsort([-float(lres[y, x]) for y, x in cand])[:28]
    starts = [tuple(cand[k]) for k in order]
    lp_w = GLYPHS['('].shape[1]
    for sy, sx in starts:
        sy, sx = int(sy), int(sx)
        for n in range(max_val + 1):
            s = "(%d/%d)" % (n, max_val)
            cx, cy, pw = sx, sy, lp_w
            scores = [float(lres[sy, sx])]
            ok = True
            for ch in s[1:]:
                sc, nx, ny = _char_at_map(maps, ch, cx + pw - 1, cy)
                scores.append(sc)
                cx, cy, pw = nx, ny, GLYPHS[ch].shape[1]
                if sc < 0.50:
                    ok = False
                    break
            if ok:
                avg = sum(scores) / len(scores)
                if avg > best[1]:
                    best = (n, avg)
    return best


def match_progress_vote(gray, y0, y1, x0, x1, max_val):
    """四阈值投票：各阈值独立匹配，只收置信度达标的票，取多数一致值。

    返回 (值, 置信度, 票数)。无票或票分散 → (None, 0.0, 0)，由上层判存疑不写。
    """
    valid = []
    for th in THRESHOLDS:
        v, c = match_progress(gray, y0, y1, x0, x1, max_val, th)
        if v is not None and c >= VOTE_MIN_CONF:
            valid.append((v, c))
    if not valid:
        return None, 0.0, 0
    scores = {}
    for v, c in valid:
        scores[v] = scores.get(v, 0.0) + c
    best_v = max(scores, key=scores.get)
    votes = sum(1 for v, _ in valid if v == best_v)
    if len(valid) >= 2 and votes < 2:
        return None, 0.0, votes          # 各阈值分歧，判存疑不写
    conf = scores[best_v] / votes
    return best_v, round(conf, 3), votes


def find_progress_box(gray, y0, y1, x0=PROG_X[0], x1=PROG_X[1]):
    """定位行内进度括号区域，供任务指纹屏蔽动态数字用。"""
    roi = gray[y0:y1, x0:x1].astype(np.float32)
    if roi.size == 0:
        return None
    bg = float(np.percentile(roi, 80))
    band = (roi < bg - 30).astype(np.uint8)
    res = cv2.matchTemplate(band, GLYPHS['('], cv2.TM_CCOEFF_NORMED)
    ys, xs = np.where(res > 0.58)
    if not len(ys):
        return None
    sy, sx = int(ys[0]), int(xs[0])
    return (x0 + sx - 4, y0 + sy - 4, x0 + sx + 96, y0 + sy + 20)


def row_fingerprint(gray, y0, y1, x0=DESC_X[0], x1=DESC_X[1], progress_box=None):
    """任务名区域指纹：局部背景归一化后二值化，屏蔽动态进度数字。

    返回 bool 数组（FP_W*FP_H），只表达「这行文字长什么样」，与完成度无关。
    """
    roi = gray[y0:y1, x0:x1].astype(np.float32)
    if roi.size == 0:
        return np.zeros(FP_W * FP_H, dtype=bool)
    bg = float(np.percentile(roi, 80))
    bw = (roi < bg - 22).astype(np.uint8) * 255
    if progress_box:
        mx0, my0, mx1, my1 = progress_box
        ay0, ay1 = max(0, my0 - y0), min(bw.shape[0], my1 - y0)
        ax0, ax1 = max(0, mx0 - x0), min(bw.shape[1], mx1 - x0)
        if ay1 > ay0 and ax1 > ax0:
            bw[ay0:ay1, ax0:ax1] = 0
    small = cv2.resize(bw, (FP_W, FP_H), interpolation=cv2.INTER_AREA)
    return (small > 80).ravel()


def fp_to_hex(fp):
    """把布尔指纹压成十六进制串，便于放进基线 JSON。"""
    bits = np.packbits(np.asarray(fp, dtype=np.uint8))
    return bits.tobytes().hex()


def fp_from_hex(s):
    try:
        raw = bytes.fromhex(s or "")
        return np.unpackbits(np.frombuffer(raw, dtype=np.uint8), count=FP_W * FP_H).astype(bool)
    except (ValueError, TypeError):
        return np.zeros(FP_W * FP_H, dtype=bool)


def fp_dice(a, b):
    """Dice 相似度：只比前景笔画重合度，不被大块空白背景稀释。"""
    a, b = np.asarray(a, dtype=bool), np.asarray(b, dtype=bool)
    den = int(a.sum() + b.sum())
    if not den:
        return 1.0
    return round(float(2 * int((a & b).sum()) / den), 3)


def row_status(bgr, y0, y1):
    """红章为准：右侧「已领取」红章存在才算完成（底色仅作辅助标记）。

    返回 (status, detail)；status ∈ done / active / accept / unknown。
    - done：徽章区检测到「已领取」红章（只认红章，不再要求暗底；红章是完成与否的唯一依据）
    - active / accept：没有红章，亮底 + 橙/白徽章
    - unknown：没有红章、底色也不是正常亮底（被遮挡 / 截到别的窗口）→ 上层不采信
    底色取整行面板内部的中位灰度（任务文字只占少数像素，不影响中位值；
    实测未完成亮底 207、已领取暗底 166、空行占位 166）。
    """
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape[:2]
    x0, x1 = min(470, w - 1), min(1350, w)
    patch = gray[max(0, y0):min(h, y1), x0:x1]
    bg = round(float(np.median(patch)), 1) if patch.size else 200.0

    bx0, bx1 = min(BADGE_X[0], w), min(BADGE_X[1], w)
    by0, by1 = max(0, y0 - 5), min(h, y1)
    roi = bgr[by0:by1, bx0:bx1]
    if roi.size == 0:
        return "unknown", {"bg": bg, "redStamp": False}
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    hh, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    orange = int(((hh >= 12) & (hh <= 35) & (s > 100) & (v > 140)).sum())
    red = int((((hh < 12) | (hh > 170)) & (s > 70) & (v > 90)).sum())
    white = int(((v > 220) & (s < 60)).sum())
    stamp = bool(red > 300 and red > orange * 2)     # 「已领取」红章
    detail = {"bg": bg, "orange": orange, "red": red, "white": white, "redStamp": stamp}

    bg_dark = bg < STATUS_BG_DONE
    bg_light = bg > STATUS_BG_LIGHT
    badge_active = orange > 300 and orange > red * 2
    badge_accept = white > 300 and orange <= 300 and red <= 300

    if stamp:
        return "done", detail                         # 红章存在 = 完成（唯一判据）
    if bg_light and badge_active:
        return "active", detail
    if bg_light and badge_accept:
        return "accept", detail
    return "unknown", detail


def read_activity(bgr):
    """本周修炼点（活跃）：从底部进度条长度反推，<2ms，零 OCR。

    进度条轨道固定 y 879~899、x 160~1812（实测）；未完成时整条是灰褐色轨道，
    所以先用「长条低饱和轨道」判存在（找到即代表 0 起步），再量橙色填充右端。
    找不到进度条返回 None（截到别的画面时）。
    """
    h, w = bgr.shape[:2]
    if w < NORM_W - 20:
        return None                    # 右侧被裁掉的截图：进度条右端不完整，宁可不报
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    y_from, y_to = ACT_BAR_Y - 14, ACT_BAR_Y + 14
    best = None
    for y in range(max(0, y_from), min(h, y_to)):
        row = gray[y, ACT_BAR_LEFT:ACT_BAR_RIGHT + 1].astype(int)
        cnt = int(((row >= 88) & (row <= 130)).sum())
        if best is None or cnt > best[0]:
            best = (cnt, y)
    if not best or best[0] < (ACT_BAR_RIGHT - ACT_BAR_LEFT) * 0.6:
        return None
    bar_y = best[1]

    hsv = cv2.cvtColor(bgr[max(0, bar_y - 6):min(h, bar_y + 7), ACT_BAR_LEFT:ACT_BAR_RIGHT + 1],
                       cv2.COLOR_BGR2HSV)
    hh, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    orange = ((hh >= 12) & (hh <= 35) & (s > 90) & (v > 130))
    xs = np.where(orange.any(axis=0))[0]
    if not len(xs) or int(orange.sum()) < 60:
        return 0                       # 轨道存在但没填充 = 0 点
    right = ACT_BAR_LEFT + int(xs.max())
    ratio = (right - ACT_BAR_LEFT) / float(ACT_BAR_RIGHT - ACT_BAR_LEFT)
    val = max(0, min(ACT_MAX, ratio * ACT_MAX))
    return int(round(val / 50.0) * 50)


def _badge_state(bgr, box):
    """兼容旧接口：橙/红徽章判定。"""
    x0, y0, x1, y1 = box
    roi = bgr[y0:y1, x0:x1]
    if roi.size == 0:
        return "unknown"
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    red = ((h < 12) | (h > 170)) & (s > 70) & (v > 90)
    orange = (h >= 12) & (h <= 35) & (s > 100) & (v > 140)
    if red.sum() > orange.sum() and red.sum() > 60:
        return "done"
    if orange.sum() > 60:
        return "active"
    return "none"


def _selected_cat(bgr, sx, sy):
    """左侧分类按钮选中时的金色高亮：亮金像素数远高于未选中按钮。

    实拍得分：选中项 941~2073，未选中项 0~12；没有哪项明显高亮（比如截到了
    别的窗口）返回 -1，由上层判「不是星历页」，避免硬猜成第一个分类。
    """
    x0, y0, x1, y1 = _scale(CAT_BOX, sx, sy)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    step = (y1 - y0) / 4.0
    scores = []
    for i in range(4):
        ay0, ay1 = int(y0 + i * step), int(y0 + (i + 1) * step)
        roi = hsv[ay0:ay1, x0:x1]
        s, v = roi[:, :, 1], roi[:, :, 2]
        scores.append(int(((v > 220) & (s > 60)).sum()))
    if not scores:
        return -1, scores
    order = sorted(scores, reverse=True)
    if order[0] < 150 or (len(order) > 1 and order[0] < order[1] * 1.5):
        return -1, scores
    return int(np.argmax(scores)), scores


def load_baseline(path):
    """读取任务指纹基线文件；不存在时返回空基线。"""
    try:
        with open(path, "r", encoding="utf-8") as f:
            d = json.load(f)
        if isinstance(d, dict) and isinstance(d.get("tracks"), dict):
            return d
    except (OSError, ValueError):
        pass
    return {"version": 0, "updatedAt": "", "tracks": {}}


def save_baseline(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def recognize(image, threshold=0.55, baseline=None, with_activity=True):
    """任意分辨率 BGR 数组 → 归一化后识别，返回 dict。

    baseline 为 load_baseline() 的返回值；传入后逐行校验任务名指纹，
    并把基线里的 max / taskId 作为优先映射。

    返回里的 panel=False 表示画面里找不到星历面板（截到了别的窗口/残图），
    此时 category 为「未知」、rows 为空，由上层提示「不是星历页」而不是报数字。
    """
    orig_w = image.shape[1]
    image = normalize(image)
    h, w = image.shape[:2]
    sx, sy = w / float(BASE_W), h / float(BASE_H)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    pf = panel_features(gray)
    cat_idx, cat_scores = _selected_cat(image, sx, sy)
    if cat_idx < 0:
        return {
            "size": [w, h], "panel": False, "error": "no_panel",
            "category": "未知", "track": "", "catScores": cat_scores,
            "rows": [], "panelCheck": pf,
            "check": {"ok": True, "mismatches": [],
                      "baselineVersion": (baseline or {}).get("version", 0)},
        }
    cat_name, track_id, maxes = TRACKS[cat_idx]

    bt = (baseline or {}).get("tracks", {}).get(track_id) or {}
    brows = bt.get("rows", [])
    rows = []
    mismatches = []
    for i, mx in enumerate(maxes):
        if i >= len(ROW_BANDS):
            break
        by0, by1 = ROW_BANDS[i]
        dx0, dx1 = DESC_X
        px0, px1 = PROG_X
        bfp = brows[i] if i < len(brows) else {}
        mx = int(bfp.get("max") or mx)
        task_id = bfp.get("taskId") or ("wk_%s%d" % (track_id, i + 1))

        val, conf, votes = match_progress_vote(gray, by0, by1, px0, px1, mx)
        status, detail = row_status(image, by0, by1)
        pb = find_progress_box(gray, by0, by1)
        src = "digit"
        seen_val = val          # 数字识别到的原始进度（满额但没红章时用于提示「已完成未领取」）
        badge_raw = status      # 红章/底色原始结论（diagnose 用，不被 unclaimed 覆盖）
        # 行里读不到数字、也找不到「(n/m)」括号 → 这类任务（如 群雄争锋（四）帮派）游戏不显示数字进度。
        # 完成与否统一只看右侧「已领取」红章：
        #   红章存在 → 完成，计数记满额；
        #   没有红章 → 不算完成；即使数字已满额（前置条件达成）也只提示「已完成未领取」并按 0 记。
        badge_only = (pb is None) and (val is None)
        if status == "done":
            val, conf = mx, max(conf, 0.99)
            src = "badge"
        elif status == "unknown":
            val = None          # 没有红章且底色异常（遮挡 / 非星历画面）→ 不采信，不写入
            conf = 0.0
            src = ""
        elif badge_only:
            # 无进度数字的任务：按徽章结论记 0（未完成）
            val, conf, src = 0, 0.85, "badge"
        elif val is not None and val >= mx:
            # 数字满额但没有「已领取」红章 → 已完成未领取，不算完成 → 按 0 记
            val, conf, src = 0, max(conf, 0.85), "unclaimed"
            status = "unclaimed"
        elif val is None and mx == 1:
            # 有 (n/m) 但读不出、且上限 1：按未完成兜底（低置信，只暂存）
            val, conf, src = 0, 0.60, "badge"
        fp = row_fingerprint(gray, by0, by1, dx0, dx1, pb)
        fp_sim, fp_ok = None, True
        if bfp.get("fp"):
            fp_sim = fp_dice(fp, fp_from_hex(bfp["fp"]))
            fp_ok = fp_sim >= FP_OK
            if not fp_ok:
                mismatches.append({"row": i + 1, "taskId": task_id, "sim": fp_sim})
        rows.append({
            "row": i + 1, "track": track_id, "taskId": task_id,
            "val": val, "max": mx, "conf": round(conf, 3), "votes": votes,
            "badge": badge_raw, "status": status, "statusDetail": detail,
            "redStamp": bool(detail.get("redStamp")), "seenVal": seen_val,
            "badgeOnly": bool(badge_only), "src": src,
            "fpMatch": fp_sim, "fpOk": fp_ok, "fpHex": fp_to_hex(fp),
        })
    # 面板校验（防误统计）：包裹面板 / 世界画面里左侧分类按钮区恰好也有金色像素，
    # 单靠 _selected_cat 会误判成星历页；甚至背包格子里的红色图标会被当成「已领取」红章。
    # 多特征核验：① 标题「星历」模板相关 ② 顶部页签模板相关 ③ 4 张分类卡亮底数量 ④ 行底色，
    # 任一不过就判「不是星历页」（panel=False / rows=[]），宁可不写也不误统计。
    bg_ok = sum(1 for x in rows
                if (x.get("statusDetail") or {}).get("bg", 0) >= PANEL_BG_MIN)
    st_ok = sum(1 for x in rows if x.get("status") != "unknown")
    pf["rowBgOk"] = bg_ok
    pf["rowBgTotal"] = len(rows)
    pf["statusOk"] = st_ok
    pf["headerOk"] = pf.get("header", 0.0) >= PANEL_HDR_MIN
    pf["tabsOk"] = pf.get("tabs", 0.0) >= PANEL_TAB_MIN
    pf["cardsPass"] = pf.get("cardsOk", 0) >= PANEL_CARD_NEED
    pf["rowsBgPass"] = bool(rows) and bg_ok * 2 >= len(rows)
    pf["statusPass"] = bool(rows) and st_ok * 2 >= len(rows)
    pf["ok"] = bool((not pf.get("tpl") or (pf["headerOk"] and pf["tabsOk"]))
                    and pf["cardsPass"] and pf["rowsBgPass"] and pf["statusPass"])
    if not pf["ok"]:
        return {
            "size": [w, h], "panel": False, "error": "no_panel",
            "category": "未知", "track": "", "catScores": cat_scores,
            "rows": [], "panelCheck": pf,
            "check": {"ok": True, "mismatches": [],
                      "baselineVersion": (baseline or {}).get("version", 0)},
        }
    res = {
        "size": [w, h],
        "panel": True,
        "category": cat_name,
        "track": track_id,
        "catScores": cat_scores,
        "panelCheck": pf,
        "rows": rows,
        "check": {
            "ok": not mismatches,
            "mismatches": mismatches,
            "baselineVersion": (baseline or {}).get("version", 0),
        },
    }
    if with_activity:
        res["activity"] = read_activity(image) if orig_w >= NORM_W - 20 else None
    return res


def capture_fingerprints(bgr, track_id, base_rows=None):
    """F11 用：截取指定分类页的逐行任务指纹与当前状态，供人工比对并更新基线。"""
    if track_id not in TRACK_BY_ID:
        return None
    idx = TRACKS.index(TRACK_BY_ID[track_id])
    _, _, default_maxes = TRACKS[idx]
    image = normalize(bgr)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    out = []
    for i, mx in enumerate(default_maxes):
        y0, y1 = ROW_BANDS[i]
        bfp = (base_rows or [])[i] if base_rows and i < len(base_rows) else {}
        mx = int(bfp.get("max") or mx)
        val, conf, _ = match_progress_vote(gray, y0, y1, PROG_X[0], PROG_X[1], mx)
        status, _ = row_status(image, y0, y1)
        if status == "done":
            val = mx
        elif val is not None and val >= mx:
            status, val = "unclaimed", 0     # 数字满额但没有红章：已完成未领取，不算完成
        pb = find_progress_box(gray, y0, y1)
        fp = row_fingerprint(gray, y0, y1, DESC_X[0], DESC_X[1], pb)
        sim = fp_dice(fp, fp_from_hex(bfp["fp"])) if bfp.get("fp") else None
        out.append({
            "row": i + 1,
            "fpHex": fp_to_hex(fp),
            "sim": sim,
            "changed": (sim is not None and sim < FP_OK),
            "taskId": bfp.get("taskId") or ("wk_%s%d" % (track_id, i + 1)),
            "name": bfp.get("name", ""),
            "max": mx,
            "val": val,
            "status": status,
        })
    return {"track": track_id, "category": TRACK_BY_ID[track_id][0], "rows": out}


_OCR = None


def _read_resources_local(bgr):
    """（子进程内执行）按需加载小图 OCR 识别 3 处资源，退出后模型内存全部归还系统。"""
    global _OCR
    if _OCR is None:
        import easyocr
        _OCR = easyocr.Reader(["ch_sim", "en"], gpu=False, verbose=False)
    bgr = normalize(bgr)
    h, w = bgr.shape[:2]
    sx, sy = w / float(BASE_W), h / float(BASE_H)
    out = {}
    for key in ("star", "amber", "top"):
        box = _scale({"star": STAR_BOX, "amber": AMBER_BOX, "top": TOP_RES_BOX}[key], sx, sy)
        x0, y0, x1, y1 = box
        crop = bgr[max(0, y0):min(h, y1), max(0, x0):min(w, x1)]
        if crop.size == 0:
            out[key] = ""
            continue
        up = cv2.resize(crop, None, fx=4, fy=4, interpolation=cv2.INTER_CUBIC)
        res = _OCR.readtext(up, detail=0)
        out[key] = "".join(str(x) for x in res)
    return out


def _clean_resources(res):
    """过滤 OCR 乱码：只有像数字（修炼点）/ 数字比（3/15、500/10000）的才采信。

    截到非星历画面时 OCR 仍可能从杂图里读出一串字（如「灵屙+十」），
    这种不能当资源值，统一清空让上层提示「没读到」。
    """
    if not isinstance(res, dict) or res.get("error"):
        return res
    import re
    out = {}
    raw = re.sub(r"\s+", "", str(res.get("star") or ""))
    nums = re.findall(r"\d+", raw)
    out["star"] = nums[0] if len(nums) == 1 and 1 <= len(nums[0]) <= 4 and len(raw) <= len(nums[0]) + 6 else ""
    for key in ("amber", "top"):
        raw = re.sub(r"\s+", "", str(res.get(key) or "")).replace("／", "/")
        m = re.fullmatch(r"(\d{1,6})/(\d{1,7})", raw)
        out[key] = m.group(0) if m else ""
    return out


def read_resources(bgr):
    """在独立短命子进程里跑 OCR：约 7 秒、约 570MB 峰值，结束后主程序内存零增长。"""
    import subprocess
    import sys as _sys
    import tempfile
    fd, tmp = tempfile.mkstemp(suffix=".png")
    os.close(fd)
    try:
        cv2.imwrite(tmp, bgr)
        env = os.environ.copy()
        for k in ("OMP_NUM_THREADS", "OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS"):
            env[k] = "1"
        cmd = [_sys.executable, os.path.abspath(__file__), "--ocr-json", tmp]
        flags = getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0)
        p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                           timeout=90, text=True, encoding="utf-8", errors="replace",
                           env=env, creationflags=flags)
        line = (p.stdout or "").strip().splitlines()[-1] if (p.stdout or "").strip() else ""
        return _clean_resources(json.loads(line)) if line else {"error": "OCR 子进程无输出"}
    except Exception as e:
        return {"error": str(e)}
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass


_MSS = None


def _get_mss():
    """主线程复用同一个 mss 实例，避免每次截屏重建 GDI 句柄。"""
    global _MSS
    if _MSS is None:
        import mss
        _MSS = mss.mss()
    return _MSS


def _game_rect(mon):
    """返回「诛仙世界」窗口在主屏内的 (l,t,r,b)，找不到返回 None。"""
    try:
        import win32gui
        found = []
        def cb(hwnd, _):
            if win32gui.IsWindowVisible(hwnd):
                title = win32gui.GetWindowText(hwnd)
                if "诛仙世界" in title:
                    found.append((hwnd, title))
        win32gui.EnumWindows(cb, None)
        if found:
            l, t, r, b = win32gui.GetWindowRect(found[0][0])
            l, t = max(l, mon["left"]), max(t, mon["top"])
            r, b = min(r, mon["left"] + mon["width"]), min(b, mon["top"] + mon["height"])
            if r - l > 300 and b - t > 200:
                return (l, t, r, b)
    except Exception:
        pass
    return None


def capture_game_window():
    """优先截取「诛仙世界」窗口，找不到则截主屏，返回 BGR 数组或 None。"""
    sct = _get_mss()
    mon = sct.monitors[1]
    rect = _game_rect(mon) or (mon["left"], mon["top"],
                               mon["left"] + mon["width"], mon["top"] + mon["height"])
    l, t, r, b = rect
    raw = sct.grab({"left": l, "top": t, "width": r - l, "height": b - t})
    return cv2.cvtColor(np.array(raw), cv2.COLOR_BGRA2BGR)


def capture_panel_probe():
    """只截取星历任务列表区域的小图，用于自动读屏差分（约 560x348 @ 基准）。

    找不到「诛仙世界」窗口时返回 None：游戏没开就不截屏、不识别，零开销。
    """
    sct = _get_mss()
    mon = sct.monitors[1]
    rect = _game_rect(mon)
    if not rect:
        return None
    l, t, r, b = rect
    w, h = r - l, b - t
    sx, sy = w / float(BASE_W), h / float(BASE_H)
    x0 = max(0, int(DESC_X[0] * sx))
    x1 = min(w, int(DESC_X[1] * sx))
    y0 = max(0, int(ROW_BANDS[0][0] * sy))
    y1 = min(h, int(ROW_BANDS[-1][1] * sy))
    if x1 - x0 < 40 or y1 - y0 < 40:
        return None
    raw = sct.grab({"left": l + x0, "top": t + y0, "width": x1 - x0, "height": y1 - y0})
    return cv2.cvtColor(np.array(raw), cv2.COLOR_BGRA2BGR)


if __name__ == "__main__":
    import sys, time
    if "--ocr-json" in sys.argv:
        idx = sys.argv.index("--ocr-json")
        if idx + 1 < len(sys.argv):
            print(json.dumps(_read_resources_local(cv2.imread(sys.argv[idx + 1])), ensure_ascii=False))
        sys.exit(0)
    args = [a for a in sys.argv[1:] if a != "--baseline"]
    bl = None
    if "--baseline" in sys.argv:
        bi = sys.argv.index("--baseline") + 1
        if bi < len(sys.argv):
            bl = load_baseline(sys.argv[bi])
            args = [a for a in args if a != sys.argv[bi]]
    for p in args:
        if p.startswith("-"):
            continue
        bgr = cv2.imread(p)
        t0 = time.perf_counter()
        r = recognize(bgr, baseline=bl)
        print(os.path.basename(p), "%.1f ms" % ((time.perf_counter() - t0) * 1000))
        print(" 分类:", r["category"], "活跃:", r.get("activity"), "校验:", r["check"])
        for row in r["rows"]:
            print(" 行%d: %s/%s conf=%.2f votes=%d status=%s fp=%s" % (
                row["row"], row["val"], row["max"], row["conf"], row["votes"],
                row["status"], row["fpMatch"]))
        if "--ocr" in sys.argv:
            print("  资源(OCR):", read_resources(bgr))
