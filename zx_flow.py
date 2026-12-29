# -*- coding: utf-8 -*-
"""星历读屏流程 + 剪贴板 UID 绑定 + 全屏悬浮提示窗

当前方案（2026-12-28 17:35 起，2026-12-29 03:50 更新）：
  - 不用任何全局热键：先复制角色 UID（剪贴板事件驱动，WM_CLIPBOARDUPDATE 即时读取 + 1 秒兜底轮询），
    再按系统截图键 **PrtSc**（全屏）或 **Alt+PrtSc**（当前窗口），
    Windows 会把截图放进剪贴板，程序发现剪贴板出现新图片就读取它：
    自动对齐成「游戏窗口取景」→ 临时存图 → 图色识别整图内容 + 指纹校验（只暂存不写盘）
    → 结果标注「UID 尾号 X 后第 N 张（第 T 秒）」。
  - 全屏 PrtSc 会按游戏窗口矩形裁剪，因此和原有识别的坐标基准一致；
    Alt+PrtSc 截的本来就是游戏窗口，直接识别。
  - UID + 文字昵称：复制 UID 后 20 秒内复制角色文字昵称（PAIR_SEC=20），按昵称匹配存档角色
    自动绑定「UID ↔ 角色」；超时不配对。复制到与上次不同的 UID 时，清空上一轮剪贴板
    文字/图片缓存与未写入暂存，开始新一轮。截图锚点超过 CLIP_IMG_WINDOW 秒作废。

旧方案 F8/F9/F10/F11 全局热键（已停用，代码全部保留，用 HOTKEYS_ENABLED 开关控制）：
  - F8 采集（手动截游戏窗口）
  - F9 重置：把暂存按绑定 UID 增量写入 data.json
  - F10 绑定：剪贴板 UID + 昵称（10 秒内配对）绑定到存档角色 uid 字段
  - F11 任务匹配：两段式引导截图，输出与基底的逐行指纹差异
  停用原因：游戏内这些按键既收不到（权限/反作弊屏蔽），又容易和游戏按键冲突。
  要恢复旧方案，把下面的 HOTKEYS_ENABLED 改成 True 即可（相关监听/分发函数都在）。
"""

import ctypes
import ctypes.wintypes
import hashlib
import json
import os
import re
import tempfile
import time

try:
    import cv2
    import numpy as np
except ImportError:
    cv2, np = None, None

from PyQt5.QtCore import (QAbstractNativeEventFilter, QObject, QRectF, QSize,
                          QThread, QTimer, Qt, pyqtSignal, pyqtSlot)
from PyQt5.QtGui import QColor, QFont, QFontMetrics, QLinearGradient, QPainter, QPainterPath, QPen, QPixmap
from PyQt5.QtWidgets import (QApplication, QCheckBox, QFrame, QHBoxLayout, QLabel, QPushButton,
                             QScrollArea, QVBoxLayout, QWidget)

import screen_reader as sr
try:
    import bag_reader as br
except Exception:          # 模板缺失 / 依赖不全都不能让主流程起不来
    br = None
try:
    import fw_reader as fwr     # 风云箱子（破雾玄视浮层「当前累积剩余可领 N/3」）
except Exception:
    fwr = None
try:
    import tt_reader as ttr     # 物品提示框（清辉寻珍玉「包裹/仓库 a / b」）
except Exception:
    ttr = None
try:
    import name_reader as nmr   # 左下角角色名读屏（与剪贴板 UID 对应角色做双验）
except Exception:
    nmr = None
try:
    import class_reader as clsr  # 左下角职业（门派）图标识别（昵称识别时自动匹配职业）
except Exception:
    clsr = None


class _AutoScanWorker(QObject):
    """自动读屏的纯识别工作线程：只做 OpenCV 图色识别，不碰任何 QWidget / data.json。

    主线程只负责截屏、画面差分签名与结果应用（暂存 / 写盘 / 悬浮窗刷新），
    这样连续动态画面下识别耗时不再占用 Qt GUI 线程，悬浮窗不会卡顿或点不动。
    """

    request = pyqtSignal(object)
    result = pyqtSignal(object)

    @pyqtSlot(object)
    def analyze(self, job):
        bgr = job.get("bgr")
        out = {"sig": job.get("sig"), "at": time.time(), "gen": job.get("gen")}
        if bgr is None:
            self.result.emit(out)
            return
        star = None
        if sr is not None:
            try:
                star = sr.recognize(bgr, baseline=job.get("baseline"))
                out["star"] = star
            except Exception as e:
                out["star_err"] = str(e)
        panel_ok = bool(star and star.get("panel", True)
                        and (star.get("panelCheck") or {}).get("ok") is not False)
        if not panel_ok:
            if br is not None:
                try:
                    out["bag"] = br.recognize_bag(bgr)
                except Exception as e:
                    out["bag"] = {}
                    out["bag_err"] = str(e)
            if fwr is not None:
                try:
                    out["fw"] = fwr.recognize_fengyun(bgr)
                except Exception as e:
                    out["fw"] = {}
                    out["fw_err"] = str(e)
            if job.get("do_job") and nmr is not None:
                try:
                    res = nmr.recognize_name(bgr, job.get("cands") or [],
                                            expected=job.get("expected") or None)
                    res["uid"] = job.get("uid") or ""
                    res["at"] = time.time()
                    nojob = job.get("nojob_names") or ()
                    if res.get("name") in nojob and clsr is not None:
                        cls = clsr.read_class(bgr)
                        if cls:
                            res["job"] = cls.get("job")
                            res["jobScore"] = cls.get("score") or 0
                            res["jobColor"] = cls.get("color") or 0
                            res["jobBox"] = cls.get("box")
                            res["jobReason"] = cls.get("reason") or ""
                    out["name"] = res
                except Exception as e:
                    out["name_err"] = str(e)
        self.result.emit(out)


UID_RE = re.compile(r'(?<!\d)(\d{14})(?!\d)')  # 角色 UID 固定 14 位，避免误认手机号/订单等其他数字
TEXT_RE = re.compile(r'[\u4e00-\u9fffA-Za-z_·]{2,16}')
WINDOW_SEC = 60
PAIR_SEC = 20        # 未绑定 UID 的昵称提示 / 自动绑定时限（秒）：超时清空系统剪贴板，转人工绑定
DEBOUNCE_MS = 300
POLL_MS = 50  # GetAsyncKeyState 轮询间隔，主线程低频、近乎零 CPU
CLIP_MS = 1000       # 剪贴板兜底轮询间隔：正常情况下由 WM_CLIPBOARDUPDATE 事件即时触发
CLIP_IMG_WINDOW = 300  # 读到 UID 后这么久内，剪贴板里新出现的图片才当成本组截图（秒）
MAX_CLIP_TEXT = 0      # 0 = 不限制，完整读取剪贴板文本
AUTO_SCAN_MS = 1200  # 自动读屏差分间隔；画面未变则不跑图色识别
FRAME_DIFF_RATIO = 0.0002   # 缩略灰度差分判变阈值（0.02% 像素明显变化即视为画面有变）
FRAME_DIFF_FORCE_SEC = 5.0  # 连续静止超过 5 秒强制识别一次，防止缓慢变化漏读


def _frame_sig(bgr):
    """轻量画面签名：320x180 灰度缩略图（约 4ms），仅用于静止帧差分跳过识别。"""
    if cv2 is None or bgr is None:
        return None
    try:
        g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        return cv2.resize(g, (320, 180), interpolation=cv2.INTER_AREA)
    except Exception:
        return None


WM_CLIPBOARDUPDATE = 0x031D  # 剪贴板内容变化通知（AddClipboardFormatListener）
SHOT_DIR_NAME = "zx_uid_shots"  # 手动截图的临时保存目录（系统 temp）

# ---------------------------------------------------------------- 任务匹配模式：功能说明（给 AI 的理解材料 / 可选协助入口）
# 本地能做的计算全部本地完成；此处与页面「功能说明」同源，写明功能用途、玩家操作步骤，
# 以及给需要 AI 介入的玩家预留的便利入口（导出特征 / 导入匹配建议，仍由人工确认保存）。
MATCH_FEATURE_SPEC = {
    "purpose": "赛季更新后，星历任务文字/字数/上限变化时，重新建立「游戏画面第 N 行 ↔ 设置中键入的周常任务」的对应关系，并更新本地指纹基底（baseline.json）",
    "humanSteps": [
        "在读屏页点「任务匹配」：其它识别截图与自动读屏停止、系统剪贴板清空，进入等待状态",
        "把游戏切到星历的目标分类页，按 Alt+PrtSc（或 PrtSc）截图，程序自动加载剪贴板图片",
        "本地特征计算：归一化取景、逐行提取任务名区域二值笔画指纹（屏蔽进度数字），按行号列出与基底相似度",
        "人工在每行下拉框中选择设置中已键入的周常任务；只有手动改任务名/上限才会覆盖设置值",
        "点「确定保存更改」：更新 baseline.json（指纹+taskId+name+max，版本号+1）并同步编辑页周常任务，自动退出匹配模式",
    ],
    "localCompute": "纯本地 OpenCV 图色 + 数字模板 + Dice 指纹比对，无网络请求、无内置任务名 OCR；默认全程本地人工完成；每次保存前自动留旧档，可在「旧档 / 回滚」弹窗按时间与改动选项恢复",
    "aiAssist": {
        "understand": "AI 先据此理解功能用途与玩家应做的 5 步操作，必要时指导玩家切页、按 Alt+PrtSc、解释相似度与如何按行选择任务",
        "optionalHook": "需要 AI 协助计算对应关系的玩家：可点「导出特征 JSON」拿到各行特征与设置任务池，AI 给出每行对应 taskId/name/max 后点「导入匹配 JSON」回填人工表，人工核对后再保存",
        "offline": "全程本机，不需要 AI 也能完成；AI 只是便利与理解，最终写入仍需人工点「确定保存更改」",
    },
}
SHOT_KEEP = 60       # 手动截图临时目录里滚动保留最近 60 张
BASELINE_BACKUP_DIR = "baseline_backups"  # 任务匹配保存前的旧档目录（与 screen_baseline.json 同级）
MAX_BASELINE_BACKUPS = 10                 # 滚动保留最近 10 份旧档
ASYNC_MODS = (
    ("Ctrl", 0xA2), ("Ctrl", 0xA3),
    ("Alt", 0xA4), ("Alt", 0xA5),
    ("Shift", 0xA0), ("Shift", 0xA1),
    ("Win", 0x5B), ("Win", 0x5C),
)

ACTIONS = (
    ("capture", "F8", "采集"),
    ("reset", "F9", "重置并写入"),
    ("bind", "F10", "UID 绑定"),
    ("match", "F11", "任务匹配"),
)
DEFAULT_KEYS = {"capture": ["F8"], "reset": ["F9"], "bind": ["F10"], "match": ["F11"]}

# ---- 旧方案开关：F8/F9/F10/F11 全局热键（2026-12-28 17:35 停用）----
# False = 不注册系统热键、不启低级钩子、不启按键轮询、不注册 Raw Input；F8~F11 全部不响应。
# 现在的采集方式是 PrtSc / Alt+PrtSc 系统截图 → 截图进剪贴板 → _on_clip_image() 读取识别。
# 旧热键的注册/分发/处理代码（_start_listener / refresh_system_hotkeys / handle_system_hotkey /
# register_raw_input / handle_raw_input / _poll_keys / dispatch / _do_capture / _do_reset /
# _do_bind / _do_match）都原样保留，需要时把这里改回 True 即可恢复。
HOTKEYS_ENABLED = False

MOD_MAP = {
    "CTRL_L": "Ctrl", "CTRL_R": "Ctrl", "CONTROL": "Ctrl",
    "ALT_L": "Alt", "ALT_R": "Alt", "ALT_GR": "Alt", "OPTION": "Alt",
    "SHIFT_L": "Shift", "SHIFT_R": "Shift",
    "CMD_L": "Win", "CMD_R": "Win", "SUPER_L": "Win", "SUPER_R": "Win",
}
MOD_ORDER = ("Ctrl", "Alt", "Shift", "Win")

# Windows RegisterHotKey 用的修饰位与虚拟键码
HOTKEY_MOD = {"Ctrl": 0x0002, "Alt": 0x0001, "Shift": 0x0004, "Win": 0x0008}
HOTKEY_VK = {}
for _i in range(1, 25):
    HOTKEY_VK["F%d" % _i] = 0x6F + _i
for _c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
    HOTKEY_VK[_c] = ord(_c)
for _i in range(10):
    HOTKEY_VK[str(_i)] = 0x30 + _i
HOTKEY_VK.update({
    "SPACE": 0x20, "ENTER": 0x0D, "TAB": 0x09, "ESC": 0x1B, "BACKSPACE": 0x08,
    "INSERT": 0x2D, "DELETE": 0x2E, "HOME": 0x24, "END": 0x23,
    "PAGE_UP": 0x21, "PAGE_DOWN": 0x22,
    "NUMPAD0": 0x60, "NUMPAD1": 0x61, "NUMPAD2": 0x62, "NUMPAD3": 0x63,
    "NUMPAD4": 0x64, "NUMPAD5": 0x65, "NUMPAD6": 0x66, "NUMPAD7": 0x67,
    "NUMPAD8": 0x68, "NUMPAD9": 0x69,
})
VK_NAME = {vk: name for name, vk in HOTKEY_VK.items()}

# Windows Raw Input (WM_INPUT) 结构：RIDEV_INPUTSINK 收系统原始键盘输入，
# 与低级钩子 (WH_KEYBOARD_LL) 走不同内核路径，便于分辨反作弊屏蔽层。
class RAWINPUTHEADER(ctypes.Structure):
    _fields_ = [("dwType", ctypes.wintypes.DWORD), ("dwSize", ctypes.wintypes.DWORD),
                ("hDevice", ctypes.wintypes.HANDLE), ("wParam", ctypes.wintypes.WPARAM)]


class RAWKEYBOARD(ctypes.Structure):
    _fields_ = [("MakeCode", ctypes.wintypes.USHORT), ("Flags", ctypes.wintypes.USHORT),
                ("Reserved", ctypes.wintypes.USHORT), ("VKey", ctypes.wintypes.USHORT),
                ("Message", ctypes.wintypes.UINT), ("ExtraInformation", ctypes.wintypes.ULONG)]


class RAWINPUTDEVICE(ctypes.Structure):
    _fields_ = [("usUsagePage", ctypes.wintypes.USHORT), ("usUsage", ctypes.wintypes.USHORT),
                ("dwFlags", ctypes.wintypes.DWORD), ("hwndTarget", ctypes.wintypes.HANDLE)]


RID_INPUT = 0x10000003
RIM_TYPEKEYBOARD = 1
RIDEV_REMOVE = 0x00000001
RIDEV_INPUTSINK = 0x00000100
RI_KEY_BREAK = 0x00000001


def combo_to_vk(combo):
    """把标准组合键转成 RegisterHotKey 的 (mod_bits, vk)；不支持的键返回 None。"""
    parts = [p.strip().upper() for p in re.split(r'\+', str(combo or '')) if p.strip()]
    if not parts:
        return None
    mods = 0
    mains = []
    for p in parts:
        if p in ("CTRL", "CONTROL"):
            mods |= HOTKEY_MOD["Ctrl"]
        elif p in ("ALT", "OPTION"):
            mods |= HOTKEY_MOD["Alt"]
        elif p == "SHIFT":
            mods |= HOTKEY_MOD["Shift"]
        elif p in ("WIN", "CMD", "SUPER", "META"):
            return None  # Win 键由系统保留，RegisterHotKey 不接受，交给 pynput 兜底
        else:
            mains.append(p)
    if len(mains) != 1 or mains[0] not in HOTKEY_VK:
        return None
    return mods, HOTKEY_VK[mains[0]]


def norm_combo(combo):
    """统一组合键写法：Ctrl+Alt+F8 / F8。"""
    parts = [p.strip() for p in re.split(r'\+', str(combo or '')) if p.strip()]
    mods, mains = [], []
    for p in parts:
        up = p.upper()
        if up in ("CTRL", "CONTROL"):
            mods.append("Ctrl")
        elif up in ("ALT", "OPTION"):
            mods.append("Alt")
        elif up == "SHIFT":
            mods.append("Shift")
        elif up in ("WIN", "CMD", "SUPER", "META"):
            mods.append("Win")
        else:
            mains.append(up if len(up) > 1 else up)
    if not mains:
        return ""
    mods = [m for m in MOD_ORDER if m in mods]
    return "+".join(mods + mains[:1])


def key_name(key, held_mods):
    """把 pynput 的按键对象转成 (是否修饰键, 标准名)。"""
    try:
        name = key.name.upper()          # Key.f8 -> F8, Key.ctrl_l -> CTRL_L
    except AttributeError:
        name = ""
        ch = getattr(key, "char", None)
        if ch:
            name = ch.upper()
        else:
            vk = getattr(key, "vk", None)
            if vk is not None:
                try:
                    name = chr(vk).upper()
                except (ValueError, TypeError):
                    name = "VK%d" % vk
    if name in MOD_MAP:
        mod = MOD_MAP[name]
        held = set(held_mods)
        held.add(mod)
        return True, sorted(held, key=MOD_ORDER.index)
    return False, "+".join([m for m in MOD_ORDER if m in held_mods] + [name])


class _BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [("biSize", ctypes.wintypes.DWORD), ("biWidth", ctypes.wintypes.LONG),
                ("biHeight", ctypes.wintypes.LONG), ("biPlanes", ctypes.wintypes.WORD),
                ("biBitCount", ctypes.wintypes.WORD), ("biCompression", ctypes.wintypes.DWORD),
                ("biSizeImage", ctypes.wintypes.DWORD)]


class _BITMAP(ctypes.Structure):
    _fields_ = [("bmType", ctypes.wintypes.LONG), ("bmWidth", ctypes.wintypes.LONG),
                ("bmHeight", ctypes.wintypes.LONG), ("bmWidthBytes", ctypes.wintypes.LONG),
                ("bmPlanes", ctypes.wintypes.WORD), ("bmBitsPixel", ctypes.wintypes.WORD),
                ("bmBits", ctypes.c_void_p)]


def clear_system_clipboard():
    """清空 Windows 系统剪贴板（文本/图片一并清掉），给「添加角色」复制 UID + 昵称用。"""
    if os.name != "nt":
        return False
    u = ctypes.WinDLL("user32", use_last_error=True)
    u.OpenClipboard.argtypes = [ctypes.c_void_p]; u.OpenClipboard.restype = ctypes.c_int
    u.EmptyClipboard.argtypes = []; u.EmptyClipboard.restype = ctypes.c_int
    u.CloseClipboard.argtypes = []; u.CloseClipboard.restype = ctypes.c_int
    for _ in range(8):
        if u.OpenClipboard(None):
            try:
                return bool(u.EmptyClipboard())
            finally:
                u.CloseClipboard()
        time.sleep(0.02)
    return False


def fmt_bytes(n):
    if n is None:
        return "?"
    if n < 1024:
        return "%d B" % int(n)
    if n < 1024 * 1024:
        return "%.1f KB" % (n / 1024.0)
    return "%.2f MB" % (n / 1024.0 / 1024.0)


def clipboard_probe(max_text=MAX_CLIP_TEXT):
    """只读剪贴板格式与大小；超上限文本只取字节数，图片只取 DIB 头/尺寸，不解码整图。"""
    empty = {"kind": "empty", "size": 0, "text": "", "truncated": False,
             "w": 0, "h": 0, "files": 0, "formats": [], "seq": 0}
    if os.name != "nt":
        return empty
    u = ctypes.WinDLL("user32", use_last_error=True)
    g = ctypes.WinDLL("gdi32", use_last_error=True)
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    sh = ctypes.WinDLL("shell32", use_last_error=True)
    u.GetClipboardSequenceNumber.argtypes = []; u.GetClipboardSequenceNumber.restype = ctypes.c_uint
    u.OpenClipboard.argtypes = [ctypes.c_void_p]; u.OpenClipboard.restype = ctypes.c_int
    u.CloseClipboard.argtypes = []; u.CloseClipboard.restype = ctypes.c_int
    u.EnumClipboardFormats.argtypes = [ctypes.c_uint]; u.EnumClipboardFormats.restype = ctypes.c_uint
    u.GetClipboardData.argtypes = [ctypes.c_uint]; u.GetClipboardData.restype = ctypes.c_void_p
    sh.DragQueryFileW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_wchar_p, ctypes.c_uint]
    sh.DragQueryFileW.restype = ctypes.c_uint
    g.GetObjectW.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
    g.GetObjectW.restype = ctypes.c_int
    k.GlobalSize.argtypes = [ctypes.c_void_p]; k.GlobalSize.restype = ctypes.c_size_t
    k.GlobalLock.argtypes = [ctypes.c_void_p]; k.GlobalLock.restype = ctypes.c_void_p
    k.GlobalUnlock.argtypes = [ctypes.c_void_p]; k.GlobalUnlock.restype = ctypes.c_int

    opened = False
    for _ in range(3):
        if u.OpenClipboard(None):
            opened = True
            break
        time.sleep(0.01)
    if not opened:
        return empty
    try:
        fmts, f = [], 0
        while True:
            f = u.EnumClipboardFormats(f)
            if not f or len(fmts) >= 32:
                break
            fmts.append(f)
        out = dict(empty, formats=fmts, seq=int(u.GetClipboardSequenceNumber()))
        # 文本优先：CF_UNICODETEXT = 13
        if 13 in fmts:
            h = u.GetClipboardData(13)
            if h:
                sz = k.GlobalSize(h)
                out["kind"], out["size"] = "text", sz
                if max_text <= 0 or sz <= max_text:
                    p = k.GlobalLock(h)
                    if p:
                        try:
                            out["text"] = ctypes.string_at(p, sz).decode("utf-16-le", "replace").rstrip("\x00")
                        finally:
                            k.GlobalUnlock(h)
                else:
                    out["truncated"] = True
                return out
        # 图片：DIB(8/17) 只读头部拿宽高，BITMAP(2) 用 GetObjectW，不拷贝像素
        for fmt in (17, 8, 2):
            if fmt not in fmts:
                continue
            h = u.GetClipboardData(fmt)
            if not h:
                continue
            out["kind"] = "image"
            if fmt in (17, 8):
                out["size"] = k.GlobalSize(h)
                p = k.GlobalLock(h)
                if p:
                    try:
                        bi = _BITMAPINFOHEADER.from_address(p)
                        out["w"], out["h"] = abs(int(bi.biWidth)), abs(int(bi.biHeight))
                    finally:
                        k.GlobalUnlock(h)
            else:
                bm = _BITMAP()
                if g.GetObjectW(h, ctypes.sizeof(bm), ctypes.byref(bm)):
                    out["w"], out["h"] = int(bm.bmWidth), int(bm.bmHeight)
                    out["size"] = int(bm.bmWidthBytes) * int(bm.bmHeight)
            return out
        # 文件列表：CF_HDROP = 15
        if 15 in fmts:
            h = u.GetClipboardData(15)
            if h:
                out["kind"] = "files"
                out["files"] = int(sh.DragQueryFileW(h, 0xFFFFFFFF, None, 0))
                out["size"] = k.GlobalSize(h)
                return out
        out["kind"] = "other"
        return out
    finally:
        u.CloseClipboard()


class _ClipboardEventFilter(QAbstractNativeEventFilter):
    """WM_CLIPBOARDUPDATE 事件过滤器：剪贴板一变就回调（省掉 1 秒轮询的漏读窗口）。"""

    def __init__(self, cb):
        super().__init__()
        self._cb = cb

    def nativeEventFilter(self, eventType, message):
        try:
            if eventType in (b"windows_generic_MSG", b"windows_dispatcher_MSG"):
                msg = ctypes.wintypes.MSG.from_address(int(message))
                if msg.message == WM_CLIPBOARDUPDATE:
                    self._cb()
        except Exception:
            pass
        return False, 0


class RoleCardWidget(QWidget):
    """悬浮窗「当前角色」富卡片：用 QPainter 画成和读屏页角色卡一致的样式
    （地区/职业标签、周活跃大字+进度条、梯度奖励宝箱、日常/周常勾选行、资源），
    不再用纯文字平铺。数据来自网页端 zxCurRoleCardData() 的 JSON；纯文本则退回换行显示。
    页签 全部 / 日常 / 周常 / 资源 可点击切换。"""

    SPANS = (("all", "全部"), ("daily", "日常"), ("weekly", "周常"), ("res", "资源"))
    C_BG = "#131e28"
    C_CARD = "#17242f"
    C_BORDER = "#2b3e4f"
    C_TEXT = "#dce8f2"
    C_MUTED = "#8ea7ba"
    C_GREEN = "#62d8a6"
    C_GREEN_BG = "#1b3d33"
    C_GREEN_BD = "#2f7a55"
    C_TEAL = "#49d0ad"
    C_GOLD = "#e8c06a"
    C_RED = "#ef9083"
    C_TRACK = "#223443"

    def __init__(self, parent=None):
        super().__init__(parent)
        self.data = None
        self.plain = ""
        self.span = "all"
        self.detail_folded = False   # 角色明细（日常/周常/资源卡）是否折叠，只影响展示
        self._tabs = []
        self._fold_rect = None
        self._pix_cache = None
        self.on_layout = None
        self.setMouseTracking(True)

    # ---- 数据 ----
    def set_payload(self, obj):
        if isinstance(obj, dict):
            self.data = obj if obj.get("role") else {}
            self.plain = ""
        else:
            self.data = None
            self.plain = str(obj or "").strip() or "当前角色：未识别（复制 UID 自动识别）"
        self.relayout()

    def set_data(self, obj):
        self.set_payload(obj)

    def set_plain(self, text):
        self.set_payload(str(text or ""))

    def set_span(self, key):
        if key not in dict(self.SPANS) or key == self.span:
            return False
        self.span = key
        self.relayout()
        return True

    def span_of(self):
        return self.span

    def toggle_detail(self):
        """折叠 / 展开角色明细区（日常 / 周常 / 资源），头部与周活跃始终保留。"""
        self.detail_folded = not self.detail_folded
        self.relayout()
        return self.detail_folded

    def relayout(self):
        w = self.width() if self.width() > 60 else 360
        h = int(self._render(None, w, False)) + 4
        self._h = max(30, h)
        self._pix_cache = None
        self.resize(w, self._h)
        self.updateGeometry()
        self.update()
        if callable(self.on_layout):
            try:
                self.on_layout()
            except Exception:
                pass

    def sizeHint(self):
        w = self.width() if self.width() > 60 else 360
        return QSize(w, max(30, int(self._render(None, w, False)) + 4))

    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            pos = e.pos()
            fr = self._fold_rect
            if fr is not None and fr.contains(pos):
                self.toggle_detail()
                e.accept()
                return
            for k, r in self._tabs:
                if r.contains(pos):
                    if self.set_span(k):
                        e.accept()
                        return
        super().mousePressEvent(e)

    def paintEvent(self, e):
        # 卡片是纯静态绘制：缓存成位图，窗口移动/置顶/局部刷新时只做一次 blit，显著降低 CPU
        if self._pix_cache is None or self._pix_cache.size() != self.size():
            pm = QPixmap(self.size())
            pm.fill(Qt.transparent)
            pp = QPainter(pm)
            try:
                pp.setRenderHint(QPainter.Antialiasing, True)
                pp.setRenderHint(QPainter.TextAntialiasing, True)
                pp.fillRect(self.rect(), QColor(18, 26, 34, 232))
                self._tabs = []
                self._fold_rect = None
                self._render(pp, self.width(), True)
            finally:
                pp.end()
            self._pix_cache = pm
        p = QPainter(self)
        try:
            p.drawPixmap(0, 0, self._pix_cache)
        finally:
            p.end()

    # ---- 绘制（draw=False 只量高度） ----
    def _render(self, p, w, draw):
        def fnt(pt, bold=False):
            f = QFont("Microsoft YaHei")
            f.setPointSizeF(float(pt))
            f.setBold(bool(bold))
            return f

        def tw(f, s):
            return QFontMetrics(f).horizontalAdvance(str(s))

        def txt(x, y, ww, hh, f, col, s, align=Qt.AlignLeft | Qt.AlignVCenter):
            if not draw or not str(s):
                return
            p.setFont(f)
            p.setPen(QColor(col))
            p.drawText(QRectF(x, y, ww, hh), align, str(s))

        def wrap_h(f, s, ww):
            if not str(s):
                return 0
            r = QFontMetrics(f).boundingRect(0, 0, max(20, int(ww)), 4000,
                                             Qt.TextWordWrap | Qt.AlignLeft | Qt.AlignTop, str(s))
            return int(r.height()) + 2

        def wrap_txt(x, y, ww, hh, f, col, s):
            if not draw or not str(s):
                return
            p.setFont(f)
            p.setPen(QColor(col))
            p.drawText(QRectF(x, y, ww, hh), Qt.TextWordWrap | Qt.AlignLeft | Qt.AlignTop, str(s))

        def rrect(x, y, ww, hh, bg=None, bd=None, r=8, bw=1):
            if not draw:
                return
            if bd:
                p.setPen(QPen(QColor(bd), bw))
            else:
                p.setPen(Qt.NoPen)
            if bg:
                p.setBrush(QColor(bg))
            else:
                p.setBrush(Qt.NoBrush)
            p.drawRoundedRect(QRectF(x, y, ww, hh), r, r)

        f_tiny = fnt(7)
        f_small = fnt(7.5)
        f_base = fnt(8.5)
        f_bold = fnt(9, True)
        f_name = fnt(10.5, True)
        f_big = fnt(16, True)
        f_chip = fnt(7.5, True)
        f_tab_on = fnt(8.5, True)
        x0 = 2
        W = w - 4
        y = 2

        if self.data is None:
            hh = wrap_h(f_base, self.plain, W - 8)
            wrap_txt(x0 + 4, y + 2, W - 8, hh, f_base, self.C_MUTED, self.plain)
            return y + hh + 8

        d = self.data
        if not d:
            msg = "还没有当前角色：复制已绑定的 14 位 UID 即开始自动识别（星历3步/背包3步/风云1步）；未绑定时 %d 秒内复制文字昵称，超时清空剪贴板并转人工绑定。" % PAIR_SEC
            hh = wrap_h(f_base, msg, W - 8)
            wrap_txt(x0 + 4, y + 2, W - 8, hh, f_base, self.C_MUTED, msg)
            return y + hh + 8

        role = d.get("role") or {}
        act = d.get("act") or {}

        # ---------- 头部：地区 / 职业标签 + 昵称 + UID（右） ----------
        hx = x0
        hy = y
        for kind, label in (("region", role.get("region")), ("job", role.get("job"))):
            if not label:
                continue
            label = str(label)
            cw = tw(f_chip, label) + 14
            if kind == "job":
                rrect(hx, hy + 1, cw, 20, bg=self.C_GREEN_BG, bd=self.C_GREEN_BD, r=4)
                txt(hx, hy + 1, cw, 20, f_chip, "#8ce6bd", label, Qt.AlignCenter)
            else:
                rrect(hx, hy + 1, cw, 20, bg="#243646", bd="#31465a", r=4)
                txt(hx, hy + 1, cw, 20, f_chip, "#bcd2e2", label, Qt.AlignCenter)
            hx += cw + 5
        name = str(role.get("name") or "")
        uid = str(role.get("uid") or "")
        uid_txt = ("UID " + uid) if uid else ""
        uid_w = (tw(f_tiny, uid_txt) + 4) if uid_txt else 0
        nmax = max(40, W - (hx - x0) - uid_w - 4)
        nm = QFontMetrics(f_name).elidedText(name, Qt.ElideRight, int(nmax))
        txt(hx, y, nmax, 23, f_name, "#f4f8fb", nm)
        if uid_txt:
            txt(x0, y, W, 23, f_tiny, self.C_MUTED, uid_txt, Qt.AlignRight | Qt.AlignVCenter)
        y += 25

        # ---------- 次行：ID / 账号 / 读屏时间（左）+ 周活跃（右） ----------
        sub = []
        if role.get("id"):
            sub.append("ID " + str(role["id"]))
        if role.get("account"):
            sub.append(str(role["account"]))
        if d.get("readAt"):
            sub.append("读屏 " + str(d["readAt"]))
        sub_txt = " · ".join(sub)
        total = act.get("total", 0)
        target = act.get("target", 0)
        gap = act.get("gap", 0)
        wtxt = "周活跃 " + str(total)
        ww = tw(f_tiny, wtxt) + 4
        txt(x0 + 2, y, W - ww - 4, 16, f_tiny, self.C_MUTED, sub_txt)
        txt(x0, y, W - 2, 16, f_tiny, self.C_GREEN, wtxt, Qt.AlignRight | Qt.AlignVCenter)
        y += 20

        # ---------- 周活跃卡片 ----------
        pad = 10
        inner = W - pad * 2
        tiers = d.get("tiers") or []
        chip_h = 20
        chip_gy = 4
        chip_rows = []
        cur_row = []
        cur_w = 0
        for t in tiers:
            label = (("✓ " if t.get("hit") else "") + str(t.get("name") or "") +
                     "（" + str(t.get("range") or "") + "）")
            cwv = min(inner, tw(f_tiny, label) + 14)
            if cur_row and cur_w + 4 + cwv > inner:
                chip_rows.append(cur_row)
                cur_row = []
                cur_w = 0
            cur_row.append((t, label, cwv))
            cur_w += (4 if len(cur_row) > 1 else 0) + cwv
        if cur_row:
            chip_rows.append(cur_row)

        act_sub = "日常活跃 %s（满 %s）· 周常活跃 %s（满 %s）· 今日活跃 %s/%s" % (
            act.get("dGot", 0), act.get("dFull", 0), act.get("wGot", 0), act.get("wFull", 0),
            act.get("todayGot", 0), act.get("todayFull", 0))
        row1_h = 28
        bar_h = 8
        sub_gap = 8
        h_sub = wrap_h(f_tiny, act_sub, inner)
        tiers_block = (2 + 16 + len(chip_rows) * (chip_h + chip_gy)) if tiers else 0
        ch = pad + row1_h + bar_h + sub_gap + h_sub + tiers_block + pad - 2
        rrect(x0, y, W, ch, bg=self.C_CARD, bd=self.C_BORDER, r=10)
        ly = y + pad
        # 周活跃 1500 / 2000 还差 500
        lbl = "周活跃"
        lblw = tw(f_base, lbl) + 6
        txt(x0 + pad, ly, lblw, row1_h, f_base, self.C_MUTED, lbl)
        tx = x0 + pad + lblw
        tot_s = str(total)
        totw = tw(f_big, tot_s) + 4
        txt(tx, ly - 3, totw + 8, row1_h + 6, f_big, self.C_GREEN, tot_s)
        tx += totw + 4
        tgt_s = "/ " + str(target)
        txt(tx, ly + 4, tw(f_base, tgt_s) + 4, 22, f_base, self.C_MUTED, tgt_s)
        tx += tw(f_base, tgt_s) + 8
        gap_s = ("还差 " + str(gap)) if gap else "已达标 ✓"
        txt(tx, ly + 4, max(20, x0 + W - pad - tx), 22, f_base,
            (self.C_GOLD if gap else self.C_GREEN), gap_s)
        # 进度条
        bar_y = ly + row1_h
        bx = x0 + pad
        rrect(bx, bar_y, inner, bar_h, bg=self.C_TRACK, r=4)
        pct = max(0.0, min(1.0, (float(total) / float(target)) if target else 0.0))
        if draw and pct > 0:
            path = QPainterPath()
            path.addRoundedRect(QRectF(bx, bar_y, max(4.0, inner * pct), bar_h), 4, 4)
            g = QLinearGradient(bx, 0, bx + inner, 0)
            g.setColorAt(0.0, QColor("#2f9e8a"))
            g.setColorAt(1.0, QColor("#7ae7bb"))
            p.fillPath(path, g)
        # 细分活跃
        sub_y = bar_y + bar_h + sub_gap
        wrap_txt(x0 + pad, sub_y, inner, h_sub, f_tiny, self.C_MUTED, act_sub)
        if tiers:
            ty = sub_y + h_sub + 2
            txt(x0 + pad, ty, inner, 16, f_tiny, self.C_MUTED, "梯度奖励：")
            cy = ty + 16
            for row in chip_rows:
                cx = x0 + pad
                for t, label, cwv in row:
                    hit = bool(t.get("hit"))
                    rrect(cx, cy, cwv, chip_h, bg=(self.C_GREEN_BG if hit else "#1a2835"),
                          bd=(self.C_GREEN_BD if hit else "#33485a"), r=5)
                    txt(cx, cy, cwv, chip_h, f_tiny,
                        (self.C_GREEN if hit else self.C_MUTED), label, Qt.AlignCenter)
                    cx += cwv + 4
                cy += chip_h + chip_gy
        y += ch + 8

        # ---------- 页签：全部 / 日常 / 周常 / 资源 ----------
        tab_h = 26
        n = len(self.SPANS)
        gap_t = 4
        fold_w = 66
        tw_all = (W - gap_t * (n - 1) - fold_w - 4) / float(n)
        for i, (k, label) in enumerate(self.SPANS):
            tx0 = x0 + i * (tw_all + gap_t)
            rect = QRectF(tx0, y, tw_all, tab_h)
            on = (k == self.span)
            if draw:
                self._tabs.append((k, rect))
            rrect(tx0, y, tw_all, tab_h, bg=(self.C_TEAL if on else "#1a2835"),
                  bd=(self.C_TEAL if on else self.C_BORDER), r=5)
            txt(tx0, y, tw_all, tab_h, (f_tab_on if on else f_base),
                ("#06231c" if on else self.C_MUTED), label, Qt.AlignCenter)
        # 「明细」折叠按钮：收起日常/周常/资源明细，只留头部+周活跃+页签
        fx = x0 + W - fold_w
        fr = QRectF(fx, y, fold_w, tab_h)
        if draw:
            self._fold_rect = fr
        rrect(fx, y, fold_w, tab_h, bg="#243646", bd=self.C_BORDER, r=5)
        txt(fx, y, fold_w, tab_h, f_tab_on, "#bcd2e2",
            ("▸ 明细" if self.detail_folded else "▾ 明细"), Qt.AlignCenter)
        y += tab_h + 8

        # ---------- 任务卡片（日常 / 周常） ----------
        def task_card(yy, title, block):
            rows_t = block.get("rows") or []
            date_s = str(block.get("date") or "")
            row_h = 26
            h = pad + 22 + (16 if date_s else 0) + 4
            h += (len(rows_t) * (row_h + 2)) if rows_t else row_h
            h += pad - 4
            rrect(x0, yy, W, h, bg=self.C_CARD, bd=self.C_BORDER, r=10)
            iy = yy + pad
            txt(x0 + pad, iy, inner, 20, f_bold, self.C_TEAL, title)
            iy += 22
            if date_s:
                txt(x0 + pad, iy, inner, 14, f_tiny, self.C_MUTED, date_s)
                iy += 16
            iy += 4
            if not rows_t:
                txt(x0 + pad, iy, inner, row_h, f_base, self.C_MUTED, "（无任务）")
                return yy + h + 8
            for r in rows_t:
                done = bool(r.get("done"))
                val = r.get("val", 0)
                mx = r.get("max", 1)
                if done:
                    rrect(x0 + pad - 4, iy, inner + 8, row_h, bg="#173a31", bd="#235445", r=5)
                cbx = x0 + pad
                cby = iy + (row_h - 14) // 2
                if done:
                    rrect(cbx, cby, 14, 14, bg=self.C_TEAL, bd=self.C_TEAL, r=3)
                    txt(cbx, cby - 1, 14, 14, fnt(8, True), "#06231c", "✓", Qt.AlignCenter)
                else:
                    rrect(cbx, cby, 14, 14, bg=None, bd="#4b6376", r=3)
                nx = cbx + 14 + 8
                val_s = "✓" if done else ("%s / %s" % (val, mx))
                vw = tw(f_bold, val_s) + 8
                nmax2 = inner - (nx - (x0 + pad)) - vw
                nm2 = QFontMetrics(f_base).elidedText(str(r.get("name") or ""), Qt.ElideRight,
                                                      max(40, int(nmax2)))
                txt(nx, iy, nmax2, row_h, f_base, ("#c8f0e0" if done else self.C_TEXT), nm2)
                txt(x0 + pad, iy, inner - 2, row_h, f_bold,
                    (self.C_GREEN if done else self.C_RED), val_s, Qt.AlignRight | Qt.AlignVCenter)
                iy += row_h + 2
            return yy + h + 8

        # ---------- 资源卡片 ----------
        def res_card(yy):
            res = d.get("res") or {}
            rows_r = []
            qing = res.get("qing")
            if qing:
                b = qing.get("bag")
                s_ = qing.get("store")
                rows_r.append(("row", "清辉寻珍玉",
                               "包裹 %s · 仓库 %s" % ("—" if b is None else b, "—" if s_ is None else s_),
                               self.C_TEXT))
            bcap = int(res.get("bagCap") or 0)
            bgot = int(res.get("bagGot") or 0)
            if bcap > 0 or bgot > 0:
                full = bcap > 0 and bgot >= bcap
                rows_r.append(("row", str(res.get("bagName") or "银两袋"),
                               "%s / %s" % (bgot, bcap if bcap else "∞"),
                               (self.C_GREEN if full else self.C_GOLD)))
            if res.get("silverText"):
                rows_r.append(("row", "包裹银两", str(res["silverText"]), self.C_TEXT))
            if res.get("jadeText"):
                rows_r.append(("row", "诛仙古玉", str(res["jadeText"]), self.C_TEXT))
            items = res.get("items") or []
            body_h = 0
            for r in rows_r:
                body_h += 22
            for it in items:
                body_h += 34
            if not rows_r and not items:
                body_h = 22
            h = pad + 22 + 4 + body_h + pad - 4
            rrect(x0, yy, W, h, bg=self.C_CARD, bd=self.C_BORDER, r=10)
            iy = yy + pad
            txt(x0 + pad, iy, inner, 20, f_bold, self.C_TEAL, "资源")
            iy += 22 + 4
            if not rows_r and not items:
                txt(x0 + pad, iy, inner, 22, f_base, self.C_MUTED, "未录入资源上限（到「资源」里填 已获取/上限）")
                return yy + h + 8
            for _k, label, val, col in rows_r:
                vs = tw(f_bold, val) + 6
                nxw = inner - vs - 6
                nm3 = QFontMetrics(f_base).elidedText(label, Qt.ElideRight, max(40, int(nxw)))
                txt(x0 + pad, iy, nxw, 22, f_base, self.C_TEXT, nm3)
                txt(x0 + pad, iy, inner - 2, 22, f_bold, col, val, Qt.AlignRight | Qt.AlignVCenter)
                iy += 22
            for it in items:
                nm4 = str(it.get("name") or "")
                got = it.get("got", 0)
                mxv = it.get("max")
                full = bool(it.get("full"))
                val_s = "%s / %s" % (got, "—" if mxv is None else mxv)
                vs = tw(f_bold, val_s) + 6
                nxw = inner - vs - 6
                nm_s = QFontMetrics(f_base).elidedText(nm4, Qt.ElideRight, max(40, int(nxw)))
                txt(x0 + pad, iy, nxw, 20, f_base, self.C_TEXT, nm_s)
                txt(x0 + pad, iy, inner - 2, 20, f_bold,
                    (self.C_GREEN if full else self.C_GOLD), val_s, Qt.AlignRight | Qt.AlignVCenter)
                # 细进度条
                try:
                    frac = (float(got) / float(mxv)) if (mxv and float(mxv) > 0) else 0.0
                except Exception:
                    frac = 0.0
                frac = max(0.0, min(1.0, frac))
                rrect(x0 + pad, iy + 22, inner, 4, bg=self.C_TRACK, r=2)
                if draw and frac > 0:
                    rrect(x0 + pad, iy + 22, max(3.0, inner * frac), 4,
                          bg=(self.C_GREEN if full else "#e0a95a"), r=2)
                iy += 34
            return yy + h + 8

        if not self.detail_folded:
            sp = self.span
            if sp in ("all", "daily"):
                y = task_card(y, "日常", d.get("daily") or {})
            if sp in ("all", "weekly"):
                y = task_card(y, "周常", d.get("weekly") or {})
            if sp in ("all", "res"):
                y = res_card(y)
        return y + 2


class OverlayWin(QWidget):
    """原生无边框悬浮提示窗：可拖动、可置顶、不进任务栏、不抢焦点。"""

    def __init__(self, cfg, on_moved=None, on_fill=None, on_start=None, on_pause=None, on_clear=None,
                 on_auto_expand=None, on_expand=None, on_cfg_change=None):
        super().__init__(None)
        self.cfg = cfg
        self.on_moved = on_moved
        self.on_fill = on_fill
        self.on_start = on_start
        self.on_pause = on_pause
        self.on_clear = on_clear
        self.on_auto_expand = on_auto_expand
        self.on_expand = on_expand
        self.on_cfg_change = on_cfg_change
        self._recordable = bool(cfg.get("overlayRecordable", False))   # 调试选项：允许录屏/截图看到悬浮窗
        self.setWindowTitle("牛马打工日记 · 悬浮提示")
        self.setWindowFlags(Qt.Tool | Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint)
        self.setAttribute(Qt.WA_TranslucentBackground, True)
        self._drag = None
        root = QVBoxLayout(self)
        root.setContentsMargins(0, 0, 0, 0)
        root.setSpacing(0)
        self.frame = QWidget(self)
        self.frame.setObjectName("zxOverlayFrame")
        self.frame.setStyleSheet(
            "#zxOverlayFrame{background:rgba(18,26,34,232);border:1px solid #475b6b;"
            "border-radius:10px;padding:9px 12px;}")
        lay = QVBoxLayout(self.frame)
        lay.setContentsMargins(0, 0, 0, 0)
        lay.setSpacing(4)
        # 最上侧常驻栏：命中角色名 + UID + 「填入」按钮（不随操作日志滚动消失）
        self.bar = QWidget(self.frame)
        self.bar.setObjectName("zxBannerBar")
        self.bar.setStyleSheet(
            "#zxBannerBar{border:none;background:transparent;border-bottom:1px solid #3a4a57;}")
        hb = QHBoxLayout(self.bar)
        hb.setContentsMargins(0, 0, 0, 4)
        hb.setSpacing(6)
        self.banner = QLabel("剪贴板 UID：待检测", self.bar)
        self.banner.setFont(QFont("Microsoft YaHei", 10))
        self.banner.setWordWrap(True)
        self.banner.setStyleSheet("color:#f0d08a;font-weight:700;border:none;background:transparent;")
        hb.addWidget(self.banner, 1)
        # UID 后面的「填入」：把暂存里的周常任务直接写进当前 UID 对应角色
        self.btn_fill = QPushButton("填入", self.bar)
        self.btn_fill.setCursor(Qt.PointingHandCursor)
        self.btn_fill.setFixedHeight(24)
        self.btn_fill.setToolTip("把识别到的周常任务写入当前 UID 对应角色")
        self.btn_fill.setStyleSheet(
            "QPushButton{background:#2b6cb0;color:#fff;border:none;border-radius:4px;padding:2px 10px;font-weight:700;}"
            "QPushButton:hover{background:#3182ce;}"
            "QPushButton:pressed{background:#245a94;}")
        self.btn_fill.clicked.connect(self._on_fill_clicked)
        hb.addWidget(self.btn_fill, 0)
        # 「挂起」：靠边缩回成小标签，复制 UID 触发时自动弹出
        self.btn_hang = QPushButton("挂起", self.bar)
        self.btn_hang.setCursor(Qt.PointingHandCursor)
        self.btn_hang.setFixedHeight(24)
        self.btn_hang.setToolTip("挂起：悬浮窗靠边缩回成小标签；复制到角色 UID 时自动弹出")
        self.btn_hang.setStyleSheet(
            "QPushButton{background:#3a4a57;color:#cfe3f0;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
            "QPushButton:hover{background:#4a5f70;}"
            "QPushButton:pressed{background:#2e3c47;}")
        self.btn_hang.clicked.connect(lambda: self.set_suspended(True))
        hb.addWidget(self.btn_hang, 0)
        # 「整体收起」：保留最上方按钮与角色信息 + 进展 + 两条实时数据记录，空出游戏识别区域
        self.btn_compact = QPushButton("▴ 收起", self.bar)
        self.btn_compact.setCursor(Qt.PointingHandCursor)
        self.btn_compact.setFixedHeight(24)
        self.btn_compact.setToolTip(
            "整体折叠：保留顶部按钮/角色信息、进展与两条实时记录；复制 UID 会自动收起，收录完数据页面后按「自动展开」选项处理")
        self.btn_compact.setStyleSheet(
            "QPushButton{background:#3a4a57;color:#cfe3f0;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
            "QPushButton:hover{background:#4a5f70;}"
            "QPushButton:pressed{background:#2e3c47;}")
        self.btn_compact.clicked.connect(lambda: self.set_compact(True, manual=True))
        hb.addWidget(self.btn_compact, 0)
        # 「自动展开」：收录完所有需要统计的数据页面后，是否自动展开悬浮窗
        self.chk_auto_expand = QCheckBox("自动展开", self.bar)
        self.chk_auto_expand.setCursor(Qt.PointingHandCursor)
        self.chk_auto_expand.setToolTip(
            "选中：复制 UID 自动收起后，读完星历 / 包裹资源 / 风云 / 寻珍玉等需要统计的页面即自动展开；"
            "不选中：收录完仍保持收起，需手动点「▾ 展开」")
        self.chk_auto_expand.setStyleSheet(
            "QCheckBox{color:#7fd4a0;border:none;background:transparent;font-weight:700;font-size:9px;}"
            "QCheckBox::indicator{width:12px;height:12px;border-radius:2px;border:1px solid #5b8c72;background:#16222e;}"
            "QCheckBox::indicator:checked{background:#2f7a55;border:1px solid #7fd4a0;}")
        self.chk_auto_expand.setChecked(bool(cfg.get("autoExpandAfterRead", True)))
        hb.addWidget(self.chk_auto_expand, 0)
        # 「可录」：调试选项，开启后取消 WDA_EXCLUDEFROMCAPTURE，录屏/PrtSc 能看到悬浮窗；
        # 自动读屏抓图仍由 _grab_no_overlay 临时隐藏兜底，不影响识别
        self.btn_record = QPushButton("录屏", self.bar)
        self.btn_record.setCursor(Qt.PointingHandCursor)
        self.btn_record.setFixedHeight(24)
        self.btn_record.clicked.connect(self._on_record_clicked)
        hb.addWidget(self.btn_record, 0)
        self.sync_record_button()
        lay.addWidget(self.bar)
        # 整体折叠后保留的「进展条」：角色/活跃/日常·周常/资源摘要 + 「▾ 展开」
        self.compact_bar = QWidget(self.frame)
        self.compact_bar.setObjectName("zxCompactBar")
        self.compact_bar.setStyleSheet("border:none;background:transparent;")
        hc = QHBoxLayout(self.compact_bar)
        hc.setContentsMargins(2, 3, 2, 3)
        hc.setSpacing(6)
        self.progress_lbl = QLabel("进展：待识别", self.compact_bar)
        self.progress_lbl.setFont(QFont("Microsoft YaHei", 8))
        self.progress_lbl.setStyleSheet("color:#7fd4a0;border:none;background:transparent;font-weight:700;")
        hc.addWidget(self.progress_lbl, 1)
        self.btn_expand = QPushButton("▾ 展开", self.compact_bar)
        self.btn_expand.setCursor(Qt.PointingHandCursor)
        self.btn_expand.setFixedHeight(22)
        self.btn_expand.setToolTip("展开悬浮窗完整面板")
        self.btn_expand.setStyleSheet(
            "QPushButton{background:#2f7a55;color:#fff;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
            "QPushButton:hover{background:#369166;}"
            "QPushButton:pressed{background:#276345;}")
        self.btn_expand.clicked.connect(lambda: self.set_compact(False, manual=True))
        hc.addWidget(self.btn_expand, 0)
        self.compact_bar.hide()
        lay.addWidget(self.compact_bar)
        # 录入会话控制（与读屏页「开始 / 暂停 / 清空」同一套逻辑）：悬浮窗上直接点
        self.sess_bar = QWidget(self.frame)
        self.sess_bar.setStyleSheet("border:none;background:transparent;")
        hs = QHBoxLayout(self.sess_bar)
        hs.setContentsMargins(0, 2, 0, 2)
        hs.setSpacing(6)
        self.session_lbl = QLabel("○ 未开始录入", self.sess_bar)
        self.session_lbl.setFont(QFont("Microsoft YaHei", 8))
        self.session_lbl.setStyleSheet("color:#9fb4c4;border:none;background:transparent;")
        hs.addWidget(self.session_lbl, 1)
        _sbtn = ("QPushButton{background:#2f4858;color:#dce6ee;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
                 "QPushButton:hover{background:#3c5b70;}"
                 "QPushButton:pressed{background:#243a48;}")
        self.btn_start = QPushButton("▶ 开始", self.sess_bar)
        self.btn_start.setCursor(Qt.PointingHandCursor)
        self.btn_start.setFixedHeight(22)
        self.btn_start.setToolTip("开始读取和录入：关联当前 UID，开启自动读屏 + 自动填入")
        self.btn_start.setStyleSheet(
            "QPushButton{background:#2f7a55;color:#fff;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
            "QPushButton:hover{background:#369166;}"
            "QPushButton:pressed{background:#276345;}")
        self.btn_start.clicked.connect(self._on_start_clicked)
        hs.addWidget(self.btn_start, 0)
        self.btn_pause = QPushButton("⏸ 暂停", self.sess_bar)
        self.btn_pause.setCursor(Qt.PointingHandCursor)
        self.btn_pause.setFixedHeight(22)
        self.btn_pause.setToolTip("暂停录入：继续读取并暂存，不写入 data.json")
        self.btn_pause.setStyleSheet(
            "QPushButton{background:#8a6a2a;color:#fff;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
            "QPushButton:hover{background:#a17c33;}"
            "QPushButton:pressed{background:#715620;}")
        self.btn_pause.clicked.connect(self._on_pause_clicked)
        hs.addWidget(self.btn_pause, 0)
        self.btn_clear = QPushButton("清空", self.sess_bar)
        self.btn_clear.setCursor(Qt.PointingHandCursor)
        self.btn_clear.setFixedHeight(22)
        self.btn_clear.setToolTip("清空当前值：清掉暂存 / 识别结果 / UID 关联，停止读取和写入，准备新一轮录入（不改 data.json）")
        self.btn_clear.setStyleSheet(
            "QPushButton{background:#5a3a3a;color:#f0d6d2;border:none;border-radius:4px;padding:2px 8px;font-weight:700;}"
            "QPushButton:hover{background:#6f4646;}"
            "QPushButton:pressed{background:#472d2d;}")
        self.btn_clear.clicked.connect(self._on_clear_clicked)
        hs.addWidget(self.btn_clear, 0)
        lay.addWidget(self.sess_bar)
        # 常驻第二行：剪贴板类型 / 大小（只读元数据，超大内容不读入）
        self.clip_info = QLabel("剪贴板：未读取", self.frame)
        self.clip_info.setFont(QFont("Microsoft YaHei", 8))
        self.clip_info.setStyleSheet("color:#9fb4c4;border:none;background:transparent;")
        lay.addWidget(self.clip_info)
        # 常驻说明：已绑定 UID 触发 3+3+1 收录；未绑定时 20 秒内复制昵称，超时清剪贴板转人工绑定
        self.pair_hint = QLabel("复制已绑定的 14 位 UID 即开始识别（星历3步/背包3步/风云1步）；未绑定时 %d 秒内复制「文字昵称」，超时清空剪贴板并转人工绑定" % PAIR_SEC, self.frame)
        self.pair_hint.setFont(QFont("Microsoft YaHei", 8))
        self.pair_hint.setWordWrap(True)
        self.pair_hint.setStyleSheet("color:#e8c06a;border:none;background:transparent;")
        lay.addWidget(self.pair_hint)
        # 常驻「当前角色信息」：富卡片（与读屏页角色卡同风格：标签 / 周活跃进度条 /
        # 梯度奖励宝箱 / 日常·周常勾选行 / 资源），由网页端推 JSON 过来；内容多时可滚动
        self.role_scroll = QScrollArea(self.frame)
        self.role_scroll.setWidgetResizable(False)
        self.role_scroll.setFrameShape(QFrame.NoFrame)
        self.role_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
        self.role_scroll.setVerticalScrollBarPolicy(Qt.ScrollBarAsNeeded)
        self.role_scroll.setStyleSheet(
            "QScrollArea{background:transparent;border:none;border-top:1px solid #3a4a57;}"
            "QScrollBar:vertical{background:#16222e;width:8px;border-radius:4px;margin:0;}"
            "QScrollBar::handle:vertical{background:#3a5064;border-radius:4px;min-height:24px;}"
            "QScrollBar::add-line:vertical,QScrollBar::sub-line:vertical{height:0;}"
            "QScrollBar::add-page:vertical,QScrollBar::sub-page:vertical{background:transparent;}")
        self.role_scroll.viewport().setStyleSheet("background:transparent;")
        self.role_card = RoleCardWidget(self.role_scroll)
        self.role_card.on_layout = self._on_card_layout
        self.role_scroll.setWidget(self.role_card)
        lay.addWidget(self.role_scroll)
        self._sync_role_card()
        self.labels = []
        for _ in range(2):
            lb = QLabel("", self.frame)
            lb.setFont(QFont("Microsoft YaHei", 9))
            lb.setWordWrap(True)
            lb.setStyleSheet("border:none;background:transparent;color:#dce6ee;")
            lb.hide()
            lay.addWidget(lb)
            self.labels.append(lb)
        root.addWidget(self.frame)
        # 挂起后显示的小标签（靠屏幕边；点一下展开，复制到 UID 时也自动展开）
        self.tab_btn = QPushButton("牛\n马", self)
        self.tab_btn.setCursor(Qt.PointingHandCursor)
        self.tab_btn.setFixedSize(30, 74)
        self.tab_btn.setFont(QFont("Microsoft YaHei", 8))
        self.tab_btn.setToolTip("悬浮窗已挂起 · 点一下展开（复制到 UID 时自动弹出）")
        self.tab_btn.setStyleSheet(
            "QPushButton{background:rgba(18,26,34,232);color:#f0d08a;border:1px solid #475b6b;"
            "border-radius:6px;padding:2px;font-weight:700;}"
            "QPushButton:hover{background:rgba(38,52,64,240);}")
        self.tab_btn.hide()
        self.tab_btn.clicked.connect(lambda: self.set_suspended(False))
        root.addWidget(self.tab_btn, 0, Qt.AlignHCenter)
        self._suspended = False
        self._saved_pos = None
        self._dock_right = True
        self._compact = False
        self._compact_auto = False
        self._compact_saved_pos = None
        self._progress_note = ""
        if callable(self.on_auto_expand):
            self.chk_auto_expand.toggled.connect(self.on_auto_expand)
        self.setFixedWidth(430)
        pos = cfg.get("overlayPos")
        if isinstance(pos, list) and len(pos) == 2:
            self.move(int(pos[0]), int(pos[1]))
        else:
            from PyQt5.QtWidgets import QDesktopWidget
            scr = QApplication.desktop().availableGeometry()
            self.move(scr.right() - 380, scr.top() + 16)
        if cfg.get("overlayEnabled", True):
            self.show()
        self._apply_capture_affinity()

    def _apply_capture_affinity(self):
        """按「录屏」调试开关设置窗口捕获亲和性（肉眼始终可见）。
        默认关：WDA_EXCLUDEFROMCAPTURE=0x11，悬浮窗不进截图/录屏/自动读屏；
        开启调试：affinity=0，允许录屏与 PrtSc 看到悬浮窗，自动读屏抓图时由
        _grab_no_overlay 临时 hide/show 兜底，不会把悬浮窗拍进识别画面。"""
        try:
            import ctypes
            hwnd = int(self.winId())
            val = 0x00000000 if self._recordable else 0x00000011
            ok = ctypes.windll.user32.SetWindowDisplayAffinity(hwnd, val)
            self._capture_excluded = (False if self._recordable else bool(ok))
            if self.isVisible():
                self.update()
            return ok
        except Exception:
            self._capture_excluded = False
            return False

    def _exclude_from_capture(self):
        """兼容旧调用：按当前调试开关重设捕获亲和性。"""
        return self._apply_capture_affinity()

    def set_top(self, top):
        flags = Qt.Tool | Qt.FramelessWindowHint
        if top:
            flags |= Qt.WindowStaysOnTopHint
        was = self.isVisible()
        self.setWindowFlags(flags)
        if was:
            self.show()
            self.raise_()
        self._apply_capture_affinity()

    def set_banner(self, name, uid, hint=""):
        """顶部常驻：角色名 + UID（已绑定）；hint 用于「已读 UID 等昵称 / 锚点过期」等状态提示。"""
        if name and uid:
            self.banner.setText("%s · UID %s%s" % (name, uid, (" · " + hint) if hint else ""))
            self.banner.setStyleSheet("color:#f0d08a;font-weight:700;border:none;background:transparent;")
        elif hint:
            self.banner.setText(hint)
            self.banner.setStyleSheet("color:#9fb4c4;font-weight:600;border:none;background:transparent;")
        else:
            self.banner.setText("剪贴板 UID：未命中库内角色")
            self.banner.setStyleSheet("color:#9fb4c4;font-weight:600;border:none;background:transparent;")
        self._refresh_progress()
        self._fit()

    def sync_record_button(self):
        """按「录屏」调试开关刷新按钮文字与颜色。"""
        if not hasattr(self, "btn_record"):
            return
        self.btn_record.setText("可录" if self._recordable else "录屏")
        self.btn_record.setToolTip(
            "调试选项已开启：录屏 / 截图能看到悬浮窗；自动读屏抓图时会临时隐藏，不影响识别。点击恢复隐藏"
            if self._recordable else
            "调试选项（默认关）：悬浮窗不出现在录屏 / 截图中；点一下「可录」让录屏看到悬浮窗")
        bg, hover, fg = ("#8a6a2a", "#a17c33", "#fff0cf") if self._recordable else ("#3a4a57", "#4a5f70", "#cfe3f0")
        self.btn_record.setStyleSheet(
            "QPushButton{background:%s;color:%s;border:none;border-radius:4px;padding:2px 6px;font-weight:700;font-size:9px;}"
            "QPushButton:hover{background:%s;}"
            "QPushButton:pressed{background:#2e3c47;}" % (bg, fg, hover))

    def _on_record_clicked(self):
        """切换悬浮窗「录屏可见」调试选项，实时生效并写入 config.json。"""
        self._recordable = not self._recordable
        self.cfg["overlayRecordable"] = self._recordable
        self._apply_capture_affinity()
        self.sync_record_button()
        if callable(self.on_cfg_change):
            try:
                self.on_cfg_change(self.cfg)
            except Exception:
                pass

    def _on_fill_clicked(self):
        """顶部「填入」按钮：交给 ZxFlow 把暂存写入当前 UID 角色。"""
        if callable(self.on_fill):
            self.on_fill()

    def _on_start_clicked(self):
        if callable(self.on_start):
            self.on_start()

    def _on_pause_clicked(self):
        if callable(self.on_pause):
            self.on_pause()

    def _on_clear_clicked(self):
        if callable(self.on_clear):
            self.on_clear()

    def set_session_state(self, state, uid=""):
        """悬浮窗录入状态标签：running 录入中 / paused 已暂停写入（继续读取）/ idle 未开始。"""
        tail = (uid or "")[-4:]
        if state == "running":
            txt = "● 录入中" + ((" · UID 尾号 " + tail) if tail else "") + "（读取+自动填入）"
            color = "#7fd4a0"
        elif state == "paused":
            txt = "⏸ 已暂停写入 · 继续读取暂存" + ((" · UID 尾号 " + tail) if tail else "")
            color = "#e8c06a"
        else:
            txt = "○ 未开始录入 · 复制 UID 后点「开始」"
            color = "#9fb4c4"
        if self.session_lbl.text() == txt and self.session_lbl.property("col") == color:
            return
        self.session_lbl.setText(txt)
        self.session_lbl.setProperty("col", color)
        self.session_lbl.setStyleSheet("color:%s;border:none;background:transparent;" % color)
        self._refresh_progress()
        self._fit()

    # ---- 挂起（靠边缩回成小标签；复制到 UID 时自动弹出） ----

    def is_suspended(self):
        return bool(getattr(self, "_suspended", False))

    def _fit(self):
        if self.isVisible() and not self.is_suspended():
            self.adjustSize()

    def set_suspended(self, on):
        """挂起 / 展开。挂起：面板藏起来，只在屏幕边留一个小标签（靠哪边按窗口当前位置决定）；
        展开：恢复原位置（限制在当前屏幕内）。"""
        on = bool(on)
        if on == self.is_suspended():
            return False
        if on:
            scr = QApplication.desktop().availableGeometry(self)
            self._saved_pos = self.pos()
            cx = self.x() + self.width() // 2
            right = cx >= scr.left() + scr.width() // 2
            self._dock_right = right
            self._suspended = True
            self.frame.hide()
            self.tab_btn.setText("◀\n牛\n马" if right else "牛\n马\n▶")
            self.tab_btn.show()
            self.setFixedWidth(34)
            self.adjustSize()
            x = (scr.right() - self.width() + 1) if right else scr.left()
            y = max(scr.top(), min(self.y(), scr.bottom() - self.height() + 1))
            self.move(x, y)
        else:
            self._suspended = False
            self.tab_btn.hide()
            self.frame.show()
            self.setFixedWidth(430)
            self.adjustSize()
            if self._saved_pos is not None:
                scr = QApplication.desktop().availableGeometry(self)
                x = max(scr.left(), min(self._saved_pos.x(), scr.right() - self.width() + 1))
                y = max(scr.top(), min(self._saved_pos.y(), scr.bottom() - self.height() + 1))
                self.move(x, y)
                self._saved_pos = None
            self.raise_()
        return True

    def popup_for_uid(self, uid=""):
        """UID 触发（复制到角色 UID）时：如果已挂起 → 自动展开弹出（兼容旧调用）。"""
        if self.is_suspended():
            self.set_suspended(False)
            return True
        return False

    def collapse_for_uid(self, uid=""):
        """复制到 UID：无条件自动收起，忽略当前手动折叠/展开/挂起状态。
        收起后保留顶部按钮与角色信息、进展条和两条实时数据记录。"""
        self.set_compact(True, manual=False, force=True)
        return True

    def auto_expand(self):
        """「自动展开」选项是否勾选（收录完所有数据页面后自动展开）。"""
        return bool(self.chk_auto_expand.isChecked()) if hasattr(self, "chk_auto_expand") else True

    def set_auto_expand(self, on):
        if hasattr(self, "chk_auto_expand") and self.chk_auto_expand.isChecked() != bool(on):
            self.chk_auto_expand.setChecked(bool(on))

    # ---- 整体折叠（保留顶部按钮/信息 + 进展 + 两条实时记录，空出包裹/破雾灵视识别区域） ----

    def is_compact(self):
        return bool(getattr(self, "_compact", False))

    def is_compact_auto(self):
        """当前折叠是否由「包裹识别自动避让」触发（手动折叠时为 False，不被自动展开覆盖）。"""
        return self.is_compact() and bool(getattr(self, "_compact_auto", False))

    def _progress_text(self):
        """拼一行「进展」摘要：角色 / 周活跃 / 日常·周常完成数 / 资源关键项。"""
        parts = []
        d = getattr(self.role_card, "data", None) or {}
        role = d.get("role") or {}
        if role.get("name"):
            nm = str(role["name"])
            if role.get("job"):
                nm += "·" + str(role["job"])
            parts.append(nm)
        act = d.get("act") or {}
        if act.get("target") is not None or act.get("total") is not None:
            parts.append("活跃 %s/%s" % (act.get("total", "—"), act.get("target", "—")))
        for key, label in (("daily", "日常"), ("weekly", "周常")):
            rows = (d.get(key) or {}).get("rows") or []
            if rows:
                done = sum(1 for r in rows if r.get("done"))
                parts.append("%s %d/%d" % (label, done, len(rows)))
        res = d.get("res") or {}
        qing = res.get("qing") or {}
        if qing.get("bag") is not None:
            parts.append("玉 %s/%s" % (qing.get("bag"), "—" if qing.get("store") is None else qing.get("store")))
        items = [i for i in (res.get("items") or []) if i.get("max") is not None]
        if items:
            it = items[0]
            parts.append("%s %s/%s" % (it.get("name") or "资源", it.get("got", 0), it.get("max")))
            if len(items) > 1:
                it2 = items[1]
                parts.append("%s %s/%s" % (it2.get("name") or "资源", it2.get("got", 0), it2.get("max")))
        if not parts:
            # 顶部常驻栏已经显示角色/UID，进展条不再重复长串，避免挤掉关键提示
            parts.append("待收录" if getattr(self, "bar", None) is not None and self.bar.isVisible()
                         else (self.banner.text().strip() if hasattr(self, "banner") else "") or "待识别")
        note = getattr(self, "_progress_note", "")
        if note:
            # 3+3+1 收录进度本身已经完整，直接作为进展正文，避免被前面的摘要挤到省略号
            if note.startswith(("星历", "已收录", "已收齐")):
                return "进展 · " + note
            parts.append(note)
        return "进展 · " + " · ".join(parts)

    def set_progress_note(self, text):
        """折叠进展条末尾的临时状态（如「包裹识别中」），空串清除。"""
        self._progress_note = str(text or "")
        self._refresh_progress()

    def _refresh_progress(self):
        if hasattr(self, "progress_lbl"):
            txt = self._progress_text()
            if self.is_compact():
                lblw = self.progress_lbl.width()
                maxw = max(80, (lblw - 4) if lblw > 80 else (self.width() - 76))
                txt = QFontMetrics(self.progress_lbl.font()).elidedText(txt, Qt.ElideRight, maxw)
            if self.progress_lbl.text() != txt:
                self.progress_lbl.setText(txt)
                self._fit()

    def set_compact(self, on, manual=False, force=False):
        """整体折叠 / 展开。on=True 保留最上方按钮与角色信息、进展条和两条实时数据记录并靠顶部；
        manual=True 表示用户手动点按钮，手动状态优先于自动避让；
        force=True 用于「复制 UID」：忽略当前手动状态，强制自动收起。"""
        on = bool(on)
        force = bool(force)
        was_auto = self.is_compact_auto()
        if not force:
            # 自动反折叠只能撤销自动折叠，不能动用户手动收起的状态
            if not on and not manual and not was_auto:
                return False
            if on == self.is_compact():
                if on and manual and was_auto:
                    self._compact_auto = False   # 用户在自动折叠期间点了收起 → 转为手动保持
                    return True
                return False
        if on:
            if self.is_suspended():
                self.set_suspended(False)
            if not self.is_compact():
                self._compact_saved_pos = self.pos()
            # 顶部按钮栏（含角色/UID 信息 + 填入/挂起/收起/自动展开）常驻
            for w in (self.sess_bar, self.clip_info, self.pair_hint, self.role_scroll):
                w.hide()
            self.bar.show()
            self.compact_bar.show()
            for lb in getattr(self, "labels", []):
                if lb.text():
                    lb.show()
            self.setFixedWidth(430)
            self.adjustSize()
            self._refresh_progress()
            scr = QApplication.desktop().availableGeometry(self)
            x = max(scr.left(), min(self.x(), scr.right() - self.width() + 1))
            self.move(x, scr.top() + 16)
            self.raise_()
        else:
            self.compact_bar.hide()
            for w in (self.bar, self.sess_bar, self.clip_info, self.pair_hint, self.role_scroll):
                w.show()
            for lb in getattr(self, "labels", []):
                if lb.text():
                    lb.show()
            self.setFixedWidth(430)
            self.adjustSize()
            pos = self._compact_saved_pos
            self._compact_saved_pos = None
            if pos is not None:
                scr = QApplication.desktop().availableGeometry(self)
                x = max(scr.left(), min(pos.x(), scr.right() - self.width() + 1))
                y = max(scr.top(), min(pos.y(), scr.bottom() - self.height() + 1))
                self.move(x, y)
            self.raise_()
        self._compact = on
        self._compact_auto = (not manual) if on else False
        if not on and manual and callable(self.on_expand):
            self.on_expand()
        return True

    def set_clip_info(self, text):
        """常驻第二行：剪贴板类型与大小。"""
        if self.clip_info.text() != text:
            self.clip_info.setText(text)
            self._fit()

    def set_lines(self, lines):
        """lines: [(text, kind)]，kind ∈ ok/warn/err/info。"""
        colors = {"ok": "#7fd4a0", "warn": "#e8c06a", "err": "#f08a84", "info": "#dce6ee"}
        for i, lb in enumerate(self.labels):
            if i < len(lines):
                txt, kind = lines[i]
                lb.setText(txt)
                lb.setStyleSheet("border:none;background:transparent;color:%s;" % colors.get(kind, "#dce6ee"))
                lb.show()
            else:
                lb.clear()
                lb.hide()
        self._refresh_progress()
        self._fit()

    def _on_card_layout(self):
        """卡片高度变化（切换页签 / 新数据）→ 同步滚动区高度（封顶 560，超出可滚）。"""
        try:
            h = int(self.role_card.height())
            self.role_scroll.setFixedHeight(max(36, min(h, 560)))
            self._fit()
        except Exception:
            pass

    def _sync_role_card(self):
        try:
            cw = 360
            if self.role_card.width() != cw:
                self.role_card.setFixedWidth(cw)
            self.role_card.relayout()
            self._on_card_layout()
        except Exception:
            pass

    def set_role_card(self, data):
        """结构化当前角色数据（JSON 解析后的 dict）→ 富卡片显示。"""
        self.role_card.set_payload(data if isinstance(data, dict) else {})
        self._sync_role_card()
        self._refresh_progress()

    def set_role_info(self, text):
        """当前角色信息（纯文本回退：旧来源 / 没命中角色；富卡片不适用时才走这里）。"""
        self.role_card.set_plain(text)
        self._sync_role_card()
        self._refresh_progress()

    def mousePressEvent(self, e):
        if e.button() == Qt.LeftButton:
            self._drag = e.globalPos() - self.pos()
            e.accept()

    def mouseMoveEvent(self, e):
        if self._drag is not None:
            self.move(e.globalPos() - self._drag)

    def mouseReleaseEvent(self, e):
        if self._drag is not None:
            self._drag = None
            if self.on_moved:
                self.on_moved([self.pos().x(), self.pos().y()])


class ZxFlow(QObject):
    """协调全局热键、剪贴板时间戳、内存暂存、基线校验与原生悬浮提示。"""

    status = pyqtSignal(str)         # JSON：状态流水 + 窗口信息，给网页读屏页
    matchReady = pyqtSignal(str)     # JSON：F11 逐行指纹比对结果
    backupList = pyqtSignal(str)     # JSON：基线旧档列表（时间 / 版本 / 改动摘要）
    applyStaged = pyqtSignal(str)    # JSON：F9 待写入的角色 + 行
    bindRole = pyqtSignal(str)       # JSON：F10 待写入的 uid ↔ roleId
    roleJob = pyqtSignal(str)        # JSON：左下角昵称识别 + 职业图标匹配 → 自动写入角色 job
    addRoleCapture = pyqtSignal(str)  # JSON：「添加角色」弹窗期间复制的 UID / 昵称，自动填入弹窗
    keyRecorded = pyqtSignal(str)    # JSON：新录入的快捷键
    overlayConfig = pyqtSignal(str)  # JSON：启用 / 置顶开关状态
    keyEvent = pyqtSignal(str)       # JSON：pynput 线程 → 主线程的按键事件（禁止在子线程碰 QWidget）

    def __init__(self, win, native, baseline_path, data_path, save_cfg_fn):
        super().__init__(win)
        self.win = win
        self.native = native
        self.baseline_path = baseline_path
        self.data_path = data_path
        self.save_cfg_fn = save_cfg_fn
        self.baseline = sr.load_baseline(baseline_path)

        self.keys = self._load_keys()
        self._held_mods = set()
        self._recording_action = None
        self._last_hotkey_at = 0.0
        self._busy = False
        self._listener = None
        self._sys_hotkeys = {}
        self._next_hotkey_id = 0x5400
        self._last_dispatch_act = ""
        self._last_dispatch_at = 0.0
        self._last_dispatch_src = ""
        self._u32 = None
        self._pressed = set()
        self._raw_hwnd = 0
        self._raw_registered = False

        self.window_active = False
        self.window_start = 0.0
        self.count = 0
        self.staged = {}
        self._bag_staged = None          # 最近一次包裹截图识别结果（资源/货币，待「填入」写 role.bag）
        self._fw_staged = None           # 最近一次风云箱子浮层识别结果（{val, max}，待「填入」写日常任务）
        self._item_staged = None         # 最近一次物品提示框识别结果（{name, bag, store}，待「填入」写资源·背包物品）
        self._last_act_bar = None        # 最近一次截图下方活跃条反推的修炼点（活跃校验用）
        self.bound_uid = ""
        self.bound_name = ""
        self.last_group_uid = ""
        # 当前生效 UID 的独立内存容器：复制 UID 时写入，只由「换 UID / 清空会话 / UID 过期」更新，
        # 绝不被 clear_system_clipboard() 清掉——清空系统剪贴板只防旧截图乱入，不影响本轮归属。
        self._active_uid = ""
        self._active_name = ""
        self.last_track = "zx"
        self.last_mismatch_track = ""
        self.f11_stage = None
        self._match_mode = False     # 页面「任务匹配」模式：停掉其它识别，等 Alt+PrtSc 截图算逐行特征
        self._match_last = None      # 最近一次匹配模式抓到的特征载荷（供 AI / 导入回填复用指纹）
        self.lines = [("待命 · 复制 UID 后按 PrtSc / Alt+PrtSc 截图，自动识别并标注第几张", "info", time.time())]
        self._last_clip = ""
        self._last_clip_seq = -1
        self._last_clip_img_seq = -1
        self._shot_n = 0                 # 未绑定 UID 时剪贴板截图的累计序号
        self.clip_meta = {"kind": "empty", "size": 0, "w": 0, "h": 0, "files": 0, "truncated": False}
        self.clip_timeline = []          # 程序观测到的剪贴板先后时间线（每秒只读）
        self._uid_anchor_uid = ""        # 手动截图归属的 UID（最近一次命中的）
        self._uid_anchor_ts = 0.0        # 该 UID 被读到的时间，用来算"UID 后第几秒"
        self._uid_anchor_seq = 0         # 该 UID 之后手动截到第几张
        self.last_uid, self.last_uid_ts = "", 0.0
        self.last_nick, self.last_nick_ts = "", 0.0
        self._prev_uid = ""              # 上一次复制的 UID：新 UID 与它不同时清空上一轮剪贴板文字/图片缓存
        self._bind_tried = None          # 已尝试过的配对 key，避免同一次复制重复提示
        self._pending_bind = None        # 已发出绑定但 data.json 尚未落盘的临时绑定（_roles 合并用）
        self._unbound_uid = ""           # 已复制但库中未绑定的 UID：等待 PAIR_SEC 秒内复制昵称
        self._unbound_at = 0.0
        self._clip_event_pending = False # WM_CLIPBOARDUPDATE 合并标记
        self._clip_events = 0            # 事件驱动触发次数（状态栏排障用）
        self._clip_filter = None
        self._clip_hwnd = 0
        self.name_check = None           # 最近一次截图左下角角色名双验结果（name_reader）
        self._roles_cache, self._roles_cache_at = None, 0.0
        self._roles_stamp = None   # 角色表缓存对应的 data.json (mtime_ns, size)，落盘变化立即失效
        self.auto_role = None            # 剪贴板 UID 在库中命中的角色
        self._auto_prev_sig = ""         # 自动读屏画面签名（差分用；多处清空点会强制下一帧重识别）
        self._auto_last_scan_t = 0.0     # 上次真正提交后台识别的时间（5 秒保底用）
        self._auto_bag_msg = ""          # 上次自动读屏读到的包裹 / 风云浮层描述（去重 / 节流用）
        self._auto_bag_t = 0.0
        self._auto_job_t = 0.0           # 自动读屏里昵称→职业匹配的节流时间
        self._auto_staged_sig = ""       # 暂存内容签名，避免重复提示
        self._auto_last_sig = ""         # 上次「自动填入」的负载签名（相同内容不重复写）
        self._job_sent = {}              # 已推送过的昵称→职业（roleId -> job），避免同结果反复推
        self.cur_role_info = ""          # 网页端推来的「当前角色信息」文本（悬浮窗常驻显示，最后一项推文为准）
        self.cur_role_data = None        # 同上，解析后的 JSON 结构（悬浮窗富卡片用）
        self.session = "idle"            # 录入会话：idle（未开始）/ running（读取+录入）/ paused（读取继续、写入暂停）
        self.session_uid = ""            # 「开始」时关联的 UID（本轮读取/录入归属）
        self._add_role_mode = False      # 编辑页「添加角色」弹窗打开：剪贴板只用于自动填 UID/昵称
        self._add_role_mode_at = 0.0     # 进入添加角色模式的时刻，用于超时自动退出兜底
        self._add_role_uid = ""
        self._add_role_nick = ""

        # 按键处理必须在主线程执行：pynput 监听线程只发信号，不碰任何 Qt 控件
        self.keyEvent.connect(self._on_key_event)

        self.overlay = OverlayWin(win.cfg, on_moved=self._on_overlay_moved, on_fill=self.commit_from_overlay,
                                  on_start=self.start_session, on_pause=self.pause_session,
                                  on_clear=self.clear_session, on_auto_expand=self.set_auto_expand_cfg,
                                  on_expand=self._on_overlay_expanded, on_cfg_change=self.save_cfg_fn)
        self.overlay.set_top(bool(win.cfg.get("overlayTop", True)))
        self._push("悬浮提示已启用" if win.cfg.get("overlayEnabled", True) else "悬浮提示已关闭", "info", False)
        if not win.cfg.get("overlayEnabled", True):
            self.overlay.hide()

        # 剪贴板：事件驱动（WM_CLIPBOARDUPDATE 即时触发）+ 1 秒兜底轮询（事件监听不可用时照常工作）
        self._install_clip_listener()
        self.clip_timer = QTimer(self)
        self.clip_timer.timeout.connect(self._poll_clipboard)
        self.clip_timer.start(CLIP_MS)

        # 自动读屏：画面签名变化才跑图色识别（纯只读截屏，不注入、不模拟按键）
        self.auto_timer = QTimer(self)
        self.auto_timer.timeout.connect(self._auto_scan)
        self._sync_auto_timer()

        # 包裹 / 破雾灵视识别期间自动整体折叠悬浮窗，识别写入完成后自动反折叠
        self._bag_fold_timer = QTimer(self)
        self._bag_fold_timer.setSingleShot(True)
        self._bag_fold_timer.timeout.connect(self._unfold_overlay_after_bag)

        # 未绑定 UID 的 20 秒昵称等待：超时清空系统剪贴板，转「编辑 → 添加角色」人工绑定
        self._unbound_timer = QTimer(self)
        self._unbound_timer.setSingleShot(True)
        self._unbound_timer.timeout.connect(self._on_unbound_uid_timeout)

        # 「添加角色」模式看门狗：网页关闭弹窗的 addRoleEnd 万一丢失，超时自动恢复主读屏流程
        self._add_role_watch = QTimer(self)
        self._add_role_watch.timeout.connect(self._check_add_role_timeout)
        self._add_role_watch.start(3000)

        # 复制 UID 开启的一轮收录：3 个进程共 7 步（星历3 + 背包3 + 风云1）
        self._round_uid = ""
        self._round_pages = set()       # 兼容旧字段
        self._round_steps = {"star": set(), "bag": set(), "fw": set()}
        self._round_bag_sig = ""        # 上一次读到的资源页内容签名，用于区分上半/下半
        self._round_start = 0.0
        self._round_last_data = 0.0
        self._round_manual_expanded = False
        self._round_expand_timer = QTimer(self)
        self._round_expand_timer.setSingleShot(True)
        self._round_expand_timer.timeout.connect(self._check_round_complete)

        # 自动读屏的图色识别放到独立线程，避免动态画面下阻塞 Qt GUI 线程（悬浮窗卡死）
        self._scan_busy = False
        self._scan_busy_since = 0.0
        self._auto_pending = False   # 后台忙时标记补抓最新画面，避免快速翻页被直接丢弃
        self._auto_gen = 0
        self._scan_thread = QThread(self)
        self._scan_worker = _AutoScanWorker()
        self._scan_worker.moveToThread(self._scan_thread)
        self._scan_worker.request.connect(self._scan_worker.analyze)
        self._scan_worker.result.connect(self._on_auto_scan_result)
        self._scan_thread.start()

        # 读屏自恢复看门狗：后台识别线程一旦卡住超过 15 秒导致 _scan_busy 不复位，
        # 自动重建识别线程并补抓，避免「用一段时间后读屏/悬浮窗停了」
        self._scan_watchdog = QTimer(self)
        self._scan_watchdog.timeout.connect(self._check_scan_watchdog)
        self._scan_watchdog.start(2000)

        self._start_listener()
        self._start_key_poll()

    def _check_scan_watchdog(self):
        """后台识别卡死自恢复；后台忙时跳过的抓屏在这里补抓。"""
        if getattr(self, "_scan_busy", False):
            since = getattr(self, "_scan_busy_since", 0.0)
            if since and time.time() - since > 15:
                self._diag("SCAN_WATCHDOG 后台识别超过 15s 未返回，重建扫描线程并恢复自动读屏")
                self._restart_scan_worker()
                self._scan_busy = False
                self._scan_busy_since = 0.0
                self._auto_pending = False
                QTimer.singleShot(0, self._auto_scan)
        elif getattr(self, "_auto_pending", False):
            self._auto_pending = False
            QTimer.singleShot(0, self._auto_scan)

    def _restart_scan_worker(self):
        """重建自动读屏的 QThread / Worker（旧线程卡住时 quit/wait 不成则强制结束）。"""
        old_thread = getattr(self, "_scan_thread", None)
        old_worker = getattr(self, "_scan_worker", None)
        try:
            if old_thread is not None:
                old_thread.quit()
                if not old_thread.wait(1500):
                    old_thread.terminate()
                    old_thread.wait(1000)
        except Exception as e:
            self._diag("SCAN_WATCHDOG 旧扫描线程清理异常：%s" % e)
        try:
            if old_worker is not None:
                old_worker.deleteLater()
        except Exception:
            pass
        self._scan_thread = QThread(self)
        self._scan_worker = _AutoScanWorker()
        self._scan_worker.moveToThread(self._scan_thread)
        self._scan_worker.request.connect(self._scan_worker.analyze)
        self._scan_worker.result.connect(self._on_auto_scan_result)
        self._scan_thread.start()

    def _sync_auto_timer(self):
        in_round = bool(getattr(self, "_round_uid", "")) and not getattr(self, "_round_done", False)
        interval = 600 if in_round else AUTO_SCAN_MS   # UID 收录期加密抓屏，避免翻页间隔漏读
        self.auto_timer.setInterval(interval)
        if self.win.cfg.get("autoScan", True):
            if not self.auto_timer.isActive():
                self.auto_timer.start(interval)
        else:
            self.auto_timer.stop()
            self._auto_prev_sig = ""

    def set_auto_cfg(self, key, enabled):
        self.win.cfg[key] = bool(enabled)
        self.save_cfg_fn(self.win.cfg)
        if key == "autoScan":
            self._sync_auto_timer()
            if not enabled and getattr(self, "session", "idle") != "idle":
                self.session, self.session_uid = "idle", ""
        self._push(("已开启" if enabled else "已关闭") +
                   ("自动读屏（画面变化才识别）" if key == "autoScan" else "剪贴板 UID 查库"), "info")

    def set_auto_fill(self, enabled):
        """读屏「识别通过后自动填入」开关（config.json: autoFill）。

        开启后两条识别路径都会直接写入 data.json（走网页原写入路径），不再需要点「填入 / 提交暂存」：
          · 剪贴板截图（PrtSc / Alt+PrtSc）：识别完成 + 左下角角色名双验通过 + 星历指纹校验通过
            + 周常置信度全部 >= 0.75 → _auto_fill_try 自动写入；
          · 读屏页「识别当前画面 / 识别资源」+ 自动读屏：识别完成（指纹通过、置信度 >= 0.75）
            → stage_scan 并入暂存 → auto_fill_scan 自动写入所选角色 / 当前 UID 角色。
        任一条件不满足只暂存并提示，仍可手动填入。
        """
        self.win.cfg["autoFill"] = bool(enabled)
        self.save_cfg_fn(self.win.cfg)
        # 与「开始 / 暂停」会话状态保持同步（勾选框 / 托盘菜单直接切换时）
        if enabled:
            if getattr(self, "session", "idle") == "paused":
                self.session = "running"
        else:
            if getattr(self, "session", "idle") == "running":
                if self.win.cfg.get("autoScan", True):
                    self.session = "paused"
                else:
                    self.session, self.session_uid = "idle", ""
        self._push("自动填入已开启：识别（剪贴板截图 / 识别当前画面 / 识别资源 / 自动读屏）通过后直接写入，"
                   "未通过双验或低置信仍只暂存" if enabled
                   else "自动填入已关闭：识别结果只暂存，需手动点「填入 / 提交暂存」", "info")

    # ---- 开始 / 暂停 / 清空（读屏页录入会话，绑定当前 UID） ----

    def _session_uid_role(self):
        """当前可用于关联录入的 UID 及存档角色：bound_uid → UID 锚点 → 最近复制 UID → auto_role。"""
        uid = (self.bound_uid or self._uid_anchor_uid or self.last_uid
               or (self.auto_role or {}).get("uid") or "").strip()
        if not uid:
            return "", None
        hit = next((r for r in self._roles() if r.get("uid") == uid), None)
        return uid, hit

    def start_session(self):
        """「开始」：开始读取和录入（自动读屏 + 自动填入），并关联当前 UID 对应角色。

        UID 必须已存在且已绑定存档角色（复制 UID + 文字昵称配对 / 编辑页填 UID），否则不开。
        """
        uid, hit = self._session_uid_role()
        if not uid:
            self.session, self.session_uid = "idle", ""
            self._push("无法开始：还没有 UID —— 先在游戏里复制角色 UID（已绑定角色可直接开始；未绑定可 %d 秒内再复制文字昵称绑定），再点「开始」" % PAIR_SEC, "warn")
            return False
        if not hit:
            self.session, self.session_uid = "idle", ""
            self._push("无法开始：UID 尾号 %s 还没绑定角色（复制该角色的文字昵称完成绑定，或先在编辑页填 UID），再点「开始」" % uid[-4:], "warn")
            return False
        self._adopt_role(hit, uid, hit.get("name") or "")
        self.session, self.session_uid = "running", uid
        self.win.cfg["autoScan"] = True
        self.win.cfg["autoFill"] = True
        self.save_cfg_fn(self.win.cfg)
        self._sync_auto_timer()
        self._auto_prev_sig = ""     # 强制下一帧重新识别
        self._auto_last_sig = ""
        self._auto_bag_t = 0.0
        self._auto_bag_msg = ""
        self._push("▶ 开始读取和录入 · 已关联 UID 尾号 %s（%s）：自动读屏 + 自动填入已开启" % (
            uid[-4:], hit.get("name") or "?"), "ok")
        return True

    def pause_session(self):
        """「暂停」：暂停写入，继续读取 —— 关闭自动填入，保留自动读屏；识别结果仍暂存，点「开始」恢复写入。"""
        self.session = "paused"
        if not self.session_uid:
            self.session_uid = self._target_uid_name()[0]
        self.win.cfg["autoFill"] = False
        self.win.cfg["autoScan"] = True
        self.save_cfg_fn(self.win.cfg)
        self._sync_auto_timer()
        self._push("⏸ 已暂停录入%s：继续读取并暂存，不写入 data.json（点「开始」恢复写入）" % (
            (" · UID 尾号 " + self.session_uid[-4:]) if self.session_uid else ""), "warn")
        return True

    def clear_session(self):
        """「清空」：清空系统剪贴板 + 内存 UID 容器 + 暂存，彻底解除定向，准备新一轮录入。

        清空：系统剪贴板、_active_uid 等 UID 容器、暂存（周常 / 包裹 / 风云 / 物品提示框）、
        识别结果、去重/节流记录；容器无 UID 时自动读屏不触发，不动 data.json 里角色已有的数值。
        """
        n = len(self.staged)
        bag = getattr(self, "_bag_staged", None) or {}
        nb = sum(len(bag.get(k) or {}) for k in ("cap", "coin", "money", "item"))
        nw = len(self._daily_payload() or [])
        dropped = n + nb + nw
        self.staged = {}
        self._bag_staged = None
        self._fw_staged = None
        self._item_staged = None
        self._last_act_bar = None
        self._auto_prev_sig = ""
        self._auto_last_sig = ""
        self._auto_gen = getattr(self, "_auto_gen", 0) + 1
        self._auto_bag_msg = ""
        self._auto_bag_t = 0.0
        self._auto_staged_sig = ""
        self._auto_job_t = 0.0
        self._job_sent = {}
        self.name_check = None
        self.window_active = False
        self.window_start = 0.0
        self.count = 0
        self.bound_uid, self.bound_name, self.last_group_uid = "", "", ""
        self._active_uid, self._active_name = "", ""
        self.auto_role = None
        self._uid_anchor_uid, self._uid_anchor_ts, self._uid_anchor_seq = "", 0.0, 0
        self.last_uid, self.last_uid_ts = "", 0.0
        self.last_nick, self.last_nick_ts = "", 0.0
        self._prev_uid = ""
        self._bind_tried = None
        self._pending_bind = None
        self._stop_unbound_timer()
        self._roles_cache, self._roles_cache_at = None, 0.0
        self._roles_stamp = None   # 角色表缓存对应的 data.json (mtime_ns, size)，落盘变化立即失效
        self.clip_timeline = []
        self._shot_n = 0
        # 「清空」同时清系统剪贴板 + UID 容器，并重置剪贴板序号基线，杜绝旧图片/旧 UID 回流
        cleared = clear_system_clipboard()
        self._last_clip = ""
        try:
            seq = int(clipboard_probe().get("seq") or 0)
            if seq:
                self._last_clip_seq = seq
                self._last_clip_img_seq = seq
        except Exception:
            self._last_clip_img_seq = int(self._last_clip_seq or 0)
        self.session, self.session_uid = "idle", ""
        self._match_mode = False
        self._match_last = None
        self.f11_stage = None
        self._sync_auto_timer()
        try:
            self.overlay.set_banner("", "", "已清空 · 剪贴板与 UID 已清除，复制新角色 UID 重新开始")
        except Exception:
            pass
        self._push("已清空当前值%s：系统剪贴板%s / 暂存 / 识别结果 / UID 容器已清除，自动读屏暂停（data.json 未改动）→ 复制新角色 UID 自动开始新一轮" % (
            ("（暂存 %d 项）" % dropped) if dropped else "",
            "" if cleared else "（剪贴板占用，仅清程序缓存）"), "info")
        return True

    def set_cur_role_info(self, text):
        """网页端推来的「当前角色信息」→ 悬浮窗富卡片显示。

        新格式：`zxCurRoleCardData()` 的 JSON（角色/活跃/梯度奖励/日常/周常/资源），
        悬浮窗画成和读屏页角色卡一样的卡片样式；不是 JSON 时按纯文本回退显示。
        """
        raw = str(text or "").strip()
        self.cur_role_info = raw
        obj = None
        if raw.startswith("{"):
            try:
                obj = json.loads(raw)
            except Exception:
                obj = None
        try:
            if getattr(self, "overlay", None) is not None:
                if isinstance(obj, dict):
                    self.cur_role_data = obj
                    self.overlay.set_role_card(obj)
                else:
                    self.cur_role_data = None
                    self.overlay.set_role_info(raw)
        except Exception:
            pass

    # ---- 快捷键配置 ----

    def _load_keys(self):
        cfg_keys = self.win.cfg.get("zxKeys")
        out = {}
        for act, default, _ in ACTIONS:
            vals = []
            if isinstance(cfg_keys, dict):
                raw = cfg_keys.get(act, [])
                if isinstance(raw, str):
                    raw = [raw]
                if isinstance(raw, list):
                    vals = [norm_combo(x) for x in raw]
            vals = [v for v in vals if v] or list(DEFAULT_KEYS[act])
            out[act] = vals
        # 去重
        for k in out:
            out[k] = list(dict.fromkeys(out[k]))
        return out

    def _save_keys(self):
        self.win.cfg["zxKeys"] = self.keys
        self.save_cfg_fn(self.win.cfg)

    def keys_payload(self):
        return {"keys": self.keys, "actions": [{"id": a, "default": d, "label": l} for a, d, l in ACTIONS]}

    @pyqtSlot(str)
    def startRecordKey(self, action):
        if not HOTKEYS_ENABLED:
            # [旧方案停用] 热键不再生效，录制按键没有意义；仍保留 web 端入口不改
            self._push("F8~F11 热键方案已停用，改用 PrtSc / Alt+PrtSc 截图，无需绑定按键", "warn")
            return
        if action not in self.keys:
            return
        self._recording_action = action
        self._push("请按下要绑定的按键或组合键（如 F8 / Ctrl+Alt+F8）…", "info")

    @pyqtSlot(str)
    def setKeys(self, text):
        try:
            obj = json.loads(text)
        except (ValueError, TypeError):
            return
        new = {}
        for act, _, _ in ACTIONS:
            vals = obj.get(act, self.keys.get(act, []))
            if isinstance(vals, str):
                vals = [vals]
            if not isinstance(vals, list):
                vals = list(DEFAULT_KEYS[act])
            new[act] = list(dict.fromkeys([norm_combo(v) for v in vals if norm_combo(v)])) or list(DEFAULT_KEYS[act])
        # 冲突检查：同一组合键不能绑到两个动作
        seen = {}
        for act, vals in new.items():
            for c in vals:
                if c in seen and seen[c] != act:
                    self._push("快捷键 %s 冲突（已用于其他操作），未保存" % c, "err")
                    return
                seen[c] = act
        self.keys = new
        self._save_keys()
        self.refresh_system_hotkeys()
        self._push("快捷键已保存 · " + ", ".join("%s:%s" % (a, "+".join(v)) for a, v in self.keys.items()), "ok")
        self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))

    @pyqtSlot(bool, bool)
    def setOverlayCfg(self, enabled, top):
        self.win.cfg["overlayEnabled"] = bool(enabled)
        self.win.cfg["overlayTop"] = bool(top)
        self.save_cfg_fn(self.win.cfg)
        self.overlay.set_top(bool(top))
        if enabled:
            self.overlay.show()
            self.overlay.raise_()
        else:
            self.overlay.hide()
        self.overlayConfig.emit(json.dumps({"enabled": bool(enabled), "top": bool(top)}, ensure_ascii=False))
        self._push("悬浮提示：" + ("启用" if enabled else "关闭") + " · " + ("置顶" if top else "不置顶"), "info")

    def _on_overlay_moved(self, pos):
        self.win.cfg["overlayPos"] = pos
        self.save_cfg_fn(self.win.cfg)

    # ---- 全局热键监听（系统热键 + 低级钩子双通道） ----

    def _start_listener(self):
        # [旧方案 F8~F11 热键已停用] 不注册系统热键、不启动 pynput 低级钩子。
        # 恢复方法：文件顶部 HOTKEYS_ENABLED 改为 True。
        if not HOTKEYS_ENABLED:
            self._push("采集方式：复制 UID 后按 PrtSc（全屏）或 Alt+PrtSc（当前窗口）截图", "info", False)
            return
        if os.environ.get("ZXSJ_NO_HOTKEY"):
            return
        # 通道 1：Windows 原生 RegisterHotKey，游戏独占/全屏时比低级钩子稳
        self.refresh_system_hotkeys()
        # 通道 2：pynput 低级键盘钩子，兜底组合键 / Win 键 / 动态录入
        try:
            from pynput import keyboard
            self._listener = keyboard.Listener(on_press=self._on_press, on_release=self._on_release)
            self._listener.daemon = True
            self._listener.start()
            self._push("热键就绪 · 系统热键 + 低级钩子 + 轮询 + Raw Input", "info")
        except Exception as e:
            self._push("低级钩子启动失败（系统热键/轮询/Raw Input 仍可用）：%s" % e, "warn")

    def _user32(self):
        if getattr(self, "_u32", None) is not None:
            return self._u32
        u = ctypes.WinDLL("user32", use_last_error=True)
        u.RegisterHotKey.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, ctypes.c_uint]
        u.RegisterHotKey.restype = ctypes.c_int
        u.UnregisterHotKey.argtypes = [ctypes.c_void_p, ctypes.c_int]
        u.UnregisterHotKey.restype = ctypes.c_int
        u.GetAsyncKeyState.argtypes = [ctypes.c_int]
        u.GetAsyncKeyState.restype = ctypes.c_short
        self._u32 = u
        return u

    def _hwnd(self):
        fn = getattr(self.win, "winId", None)
        if fn is None:
            return 0
        try:
            return int(fn())
        except Exception:
            return 0

    def _unregister_system_hotkeys(self):
        if not self._sys_hotkeys:
            return
        hwnd = self._hwnd()
        try:
            u = self._user32()
            for hid in list(self._sys_hotkeys):
                u.UnregisterHotKey(ctypes.c_void_p(hwnd), hid)
        except Exception:
            pass
        self._sys_hotkeys.clear()

    def refresh_system_hotkeys(self):
        """按当前快捷键表重新向 Windows 注册全局热键；失败项提示占用。"""
        self._unregister_system_hotkeys()
        if not HOTKEYS_ENABLED:   # [旧方案停用] 不再向系统注册 F8~F11
            return
        if os.environ.get("ZXSJ_NO_HOTKEY") or os.name != "nt":
            return
        hwnd = self._hwnd()
        if not hwnd:
            return
        try:
            u = self._user32()
            failed = []
            for act, vals in self.keys.items():
                for combo in vals:
                    parsed = combo_to_vk(combo)
                    if not parsed:
                        continue
                    mods, vk = parsed
                    hid = self._next_hotkey_id
                    self._next_hotkey_id += 1
                    if u.RegisterHotKey(ctypes.c_void_p(hwnd), hid, mods, vk):
                        self._sys_hotkeys[hid] = (combo, act)
                    else:
                        failed.append(combo)
            if failed:
                self._push("系统热键被占用（将由全局钩子兜底）：%s" % ", ".join(failed), "warn")
        except Exception as e:
            self._push("系统热键注册异常（将由全局钩子兜底）：%s" % e, "warn")

    def handle_system_hotkey(self, hid):
        """由主窗口 nativeEvent 收到 WM_HOTKEY 后调用。"""
        if not HOTKEYS_ENABLED:   # [旧方案停用] 系统热键已不再注册
            return
        if self._recording_action:
            return
        item = self._sys_hotkeys.get(int(hid))
        if not item:
            return
        combo, act = item
        self._dispatch(act, combo, "sys")

    # ---- 通道 4：Raw Input（WM_INPUT / RIDEV_INPUTSINK）----

    def register_raw_input(self, hwnd):
        """注册原始键盘输入，即使窗口不在前台也能收到系统投送的 WM_INPUT。"""
        if not HOTKEYS_ENABLED:   # [旧方案停用] 不再注册 Raw Input
            return False
        if os.name != "nt" or os.environ.get("ZXSJ_NO_HOTKEY"):
            return False
        try:
            u = self._user32()
            u.RegisterRawInputDevices.argtypes = [ctypes.POINTER(RAWINPUTDEVICE),
                                                  ctypes.wintypes.UINT, ctypes.wintypes.UINT]
            u.RegisterRawInputDevices.restype = ctypes.wintypes.BOOL
            u.GetRawInputData.argtypes = [ctypes.wintypes.HANDLE, ctypes.wintypes.UINT,
                                          ctypes.c_void_p, ctypes.POINTER(ctypes.wintypes.UINT),
                                          ctypes.wintypes.UINT]
            u.GetRawInputData.restype = ctypes.wintypes.UINT
            dev = RAWINPUTDEVICE(0x01, 0x06, RIDEV_INPUTSINK, int(hwnd))
            ok = bool(u.RegisterRawInputDevices(ctypes.byref(dev), 1, ctypes.sizeof(dev)))
            self._raw_hwnd = int(hwnd) if ok else 0
            self._raw_registered = ok
            self._diag("Raw Input 注册 %s" % ("成功" if ok else "失败 err=%d" % ctypes.get_last_error()))
            return ok
        except Exception as e:
            self._diag("Raw Input 注册异常：%s" % e)
            return False

    def _unregister_raw_input(self):
        if not self._raw_registered or os.name != "nt":
            return
        try:
            u = self._user32()
            # Windows 没有 UnregisterRawInputDevices；用 RIDEV_REMOVE 经同一 API 撤销
            dev = RAWINPUTDEVICE(0x01, 0x06, RIDEV_REMOVE, 0)
            u.RegisterRawInputDevices(ctypes.byref(dev), 1, ctypes.sizeof(dev))
        except Exception:
            pass
        self._raw_registered = False

    def handle_raw_input(self, lparam):
        """由主窗口 nativeEvent 收到 WM_INPUT 后调用（主线程，安全）。"""
        if not HOTKEYS_ENABLED:   # [旧方案停用] Raw Input 已不再注册
            return
        if os.name != "nt" or not self.keys or self._recording_action:
            return
        try:
            u = self._user32()
            size = ctypes.wintypes.UINT()
            hdr_size = ctypes.sizeof(RAWINPUTHEADER)
            if u.GetRawInputData(ctypes.c_void_p(int(lparam)), RID_INPUT, None,
                                 ctypes.byref(size), hdr_size) != 0:
                return
            if size.value < hdr_size + ctypes.sizeof(RAWKEYBOARD):
                return
            buf = ctypes.create_string_buffer(size.value)
            got = u.GetRawInputData(ctypes.c_void_p(int(lparam)), RID_INPUT, buf,
                                    ctypes.byref(size), hdr_size)
            if got != size.value:
                return
            hdr = ctypes.cast(buf, ctypes.POINTER(RAWINPUTHEADER)).contents
            if hdr.dwType != RIM_TYPEKEYBOARD:
                return
            kb = ctypes.cast(ctypes.byref(buf, hdr_size), ctypes.POINTER(RAWKEYBOARD)).contents
            if kb.Flags & RI_KEY_BREAK:
                return
            name = VK_NAME.get(kb.VKey)
            if not name:
                return
            down_mods = {m for m, vk in ASYNC_MODS if u.GetAsyncKeyState(vk) & 0x8000}
            mods = [m for m in MOD_ORDER if m in down_mods]
            combo = norm_combo("+".join(mods + [name]))
            for act, vals in self.keys.items():
                if combo in vals:
                    self._dispatch(act, combo, "raw")
                    return
        except Exception as e:
            self._diag("Raw Input 解析异常：%s" % e)

    def _diag(self, text):
        """把每条通道收到的按键写到数据目录 hotkey_diag.log（仅排障用，最多留 120 行）。"""
        try:
            p = os.path.join(os.path.dirname(self.data_path or "."), "hotkey_diag.log")
            lines = []
            if os.path.exists(p):
                with open(p, "r", encoding="utf-8", errors="replace") as f:
                    lines = f.read().splitlines()[-119:]
            lines.append("[%s] %s" % (time.strftime("%H:%M:%S"), text))
            with open(p, "w", encoding="utf-8") as f:
                f.write("\n".join(lines) + "\n")
        except OSError:
            pass

    def _dispatch(self, act, combo, source):
        """四通道去重，避免同一次按键被系统热键 / 钩子 / 轮询 / Raw Input 各触发一次。

        每个通道的到达情况都记入 hotkey_diag.log，便于对比「桌面 vs 游戏」判断屏蔽层。
        [旧方案停用] HOTKEYS_ENABLED=False 时所有热键通道都不再分发（F8~F11 不响应）。
        """
        if not HOTKEYS_ENABLED:
            return
        src = {"sys": "系统热键", "hook": "全局钩子", "poll": "按键轮询",
               "raw": "Raw Input"}.get(source, source)
        now = time.time()
        if self._last_dispatch_act == act and now - self._last_dispatch_at < 0.30:
            if self._last_dispatch_src != source:
                self._diag("去重 · %s 也由 %s 收到" % (combo, src))
            return
        self._last_dispatch_act, self._last_dispatch_at, self._last_dispatch_src = act, now, source
        self._diag("触发 %s ← %s" % (combo, src))
        self._push("热键 %s 已触发（%s）" % (combo, src), "info")
        self.on_action(act)

    def _start_key_poll(self):
        """通道 3：主线程低频轮询 GetAsyncKeyState，绕过游戏对键盘钩子的拦截。"""
        # [旧方案停用] F8~F11 已不再需要按键轮询（省 CPU）
        if not HOTKEYS_ENABLED:
            return
        self._pressed = set()
        self.poll_timer = QTimer(self)
        self.poll_timer.timeout.connect(self._poll_keys)
        self.poll_timer.start(POLL_MS)

    def _poll_keys(self):
        # [旧方案停用] 热键轮询不再启动
        if not HOTKEYS_ENABLED:
            return
        if os.name != "nt" or not self.keys or self._recording_action:
            return
        try:
            u = self._user32()
            down_mods = {name for name, vk in ASYNC_MODS if u.GetAsyncKeyState(vk) & 0x8000}
            now_down = set()
            for act, vals in self.keys.items():
                for combo in vals:
                    parsed = combo_to_vk(combo)
                    if not parsed:
                        continue
                    need, vk = parsed
                    want = set()
                    if need & 0x0002:
                        want.add("Ctrl")
                    if need & 0x0001:
                        want.add("Alt")
                    if need & 0x0004:
                        want.add("Shift")
                    if need & 0x0008:
                        want.add("Win")
                    if want != down_mods:
                        continue
                    if u.GetAsyncKeyState(vk) & 0x8000:
                        now_down.add((act, combo))
                        if (act, combo) not in self._pressed:
                            self._dispatch(act, combo, "poll")
            self._pressed = now_down
        except Exception:
            pass

    def stop(self):
        self._unregister_system_hotkeys()
        self._unregister_raw_input()
        if self._listener:
            try:
                self._listener.stop()
            except Exception:
                pass
        if getattr(self, "poll_timer", None):
            self.poll_timer.stop()
        self._uninstall_clip_listener()
        self.clip_timer.stop()
        self.auto_timer.stop()
        self._bag_fold_timer.stop()
        if getattr(self, "_round_expand_timer", None):
            self._round_expand_timer.stop()
        if getattr(self, "_scan_watchdog", None) is not None:
            self._scan_watchdog.stop()
        if getattr(self, "_scan_thread", None) is not None:
            self._scan_thread.quit()
            self._scan_thread.wait(3000)
        self.overlay.close()

    # ---- 剪贴板事件监听（WM_CLIPBOARDUPDATE）----

    def _install_clip_listener(self):
        """给主窗口注册 AddClipboardFormatListener：剪贴板一变立刻收 WM_CLIPBOARDUPDATE。"""
        try:
            u = ctypes.windll.user32
            hwnd = int(self.win.winId())
            if not hwnd or not u.AddClipboardFormatListener(ctypes.c_void_p(hwnd)):
                self._push("剪贴板事件监听不可用，回退为每 %d ms 轮询" % CLIP_MS, "warn", False)
                return
            self._clip_hwnd = hwnd
            self._clip_filter = _ClipboardEventFilter(self._on_clipboard_event)
            app = QApplication.instance()
            if app is not None:
                app.installNativeEventFilter(self._clip_filter)
        except Exception as e:
            self._clip_hwnd = 0
            self._clip_filter = None
            self._diag("剪贴板事件监听安装失败：%s" % e)

    def _uninstall_clip_listener(self):
        try:
            if self._clip_hwnd:
                ctypes.windll.user32.RemoveClipboardFormatListener(ctypes.c_void_p(self._clip_hwnd))
        except Exception:
            pass
        self._clip_hwnd = 0
        try:
            if self._clip_filter is not None:
                app = QApplication.instance()
                if app is not None:
                    app.removeNativeEventFilter(self._clip_filter)
        except Exception:
            pass
        self._clip_filter = None

    def _on_clipboard_event(self):
        """WM_CLIPBOARDUPDATE 回调（主线程）：同一轮多条通知合并成一次轮询。"""
        if self._clip_event_pending:
            return
        self._clip_event_pending = True
        self._clip_events += 1
        QTimer.singleShot(0, self._poll_from_event)

    def _poll_from_event(self):
        self._clip_event_pending = False
        self._poll_clipboard(True)

    def _on_release(self, key):
        """运行在 pynput 线程：只维护修饰键状态，不碰 Qt。"""
        is_mod, info = key_name(key, self._held_mods)
        if is_mod:
            self._held_mods.difference_update(info)

    def _on_press(self, key):
        """运行在 pynput 线程：算出组合键后通过信号交给主线程处理。"""
        is_mod, info = key_name(key, self._held_mods)
        if is_mod:
            self._held_mods = set(info)
            return
        combo = norm_combo(info)
        if combo:
            self.keyEvent.emit(json.dumps({"combo": combo}, ensure_ascii=False))

    @pyqtSlot(str)
    def _on_key_event(self, text):
        """主线程槽：录制 / 分发快捷键，操作悬浮提示与 status 信号均安全。"""
        if not HOTKEYS_ENABLED:   # [旧方案停用] 低级钩子未启动，不会再有按键事件进来
            return
        try:
            combo = json.loads(text).get("combo")
        except (ValueError, TypeError):
            return
        if not combo:
            return
        if self._recording_action:
            act = self._recording_action
            self._recording_action = None
            conflict = next((a for a, vals in self.keys.items() if a != act and combo in vals), None)
            if conflict:
                self._push("快捷键 %s 已被「%s」占用，未绑定" % (combo, conflict), "err")
                return
            vals = [v for v in self.keys[act] if v != DEFAULT_KEYS[act][0]] or list(self.keys[act])
            self.keys[act] = list(dict.fromkeys(vals + [combo]))
            self._save_keys()
            self.refresh_system_hotkeys()
            self.keyRecorded.emit(json.dumps(self.keys_payload(), ensure_ascii=False))
            self._push("已录入快捷键 %s → %s" % (combo, dict((a, l) for a, _, l in ACTIONS)[act]), "ok")
            return
        for act, vals in self.keys.items():
            if combo in vals:
                self._dispatch(act, combo, "hook")
                return

    # 供网页桥调用（网页只发信号给本对象执行，避免跨线程直接操作 Qt 控件）
    hotkeyAction = pyqtSignal(str)

    def dispatch_combo(self, combo_json):
        try:
            o = json.loads(combo_json)
            self.on_action(o.get("action"))
        except Exception as e:
            self._push("热键分发失败：%s" % e, "err")

    # ---- 状态与剪贴板 ----

    def _push(self, text, kind="info", emit=True):
        self.lines.append((text, kind, time.time()))
        self.lines = self.lines[-2:]
        self.overlay.set_lines([(t, k) for t, k, _ in self.lines[-2:]])
        if emit:
            self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))

    def _status_payload(self):
        left = max(0, int(WINDOW_SEC - (time.time() - self.window_start))) if self.window_active else 0
        # 当前归属角色 / UID：优先用已绑定的，其次用 UID 锚点、再其次用剪贴板查库命中的 auto_role；
        # 网页读屏页用 boundUid 自动把「回填到所选角色」切到对应角色。
        role = self.auto_role or {}
        bound_uid = self.bound_uid or self._uid_anchor_uid or (role.get("uid") or "")
        bound_name = self.bound_name or (role.get("name") or "")
        try:
            self.overlay.set_session_state(self.session, self.session_uid or bound_uid)
        except Exception:
            pass
        return {
            "lines": [{"text": t, "kind": k, "at": time.strftime("%H:%M:%S", time.localtime(ts))}
                      for t, k, ts in self.lines],
            "windowActive": self.window_active,
            "windowLeft": left,
            "count": self.count,
            "boundName": bound_name,
            "boundUid": bound_uid,
            "boundUidTail": bound_uid[-4:] if bound_uid else "",
            "session": {"state": self.session, "uid": self.session_uid,
                        "uidTail": self.session_uid[-4:] if self.session_uid else "",
                        "role": (role.get("name") or bound_name)},
            "verify": {"state": (self.name_check or {}).get("state") or "",
                       "name": (self.name_check or {}).get("name") or "",
                       "expected": (self.name_check or {}).get("expected") or "",
                       "score": (self.name_check or {}).get("score") or 0,
                       "job": (self.name_check or {}).get("job") or "",
                       "jobScore": (self.name_check or {}).get("jobScore") or 0,
                       "jobSkipped": bool((self.name_check or {}).get("jobSkipped")),
                       "jobExisting": (self.name_check or {}).get("jobExisting") or "",
                       "jobSkipReason": (self.name_check or {}).get("jobSkipReason") or ""},
            "stagedCount": len(self.staged),
            "stagedBag": (sum(len((getattr(self, "_bag_staged", None) or {}).get(k) or {})
                              for k in ("cap", "coin", "money", "item")) if getattr(self, "_bag_staged", None) else 0),
            "stagedDaily": len(self._daily_payload() or []),
            "hasStaged": bool(self.staged or getattr(self, "_fw_staged", None)
                              or getattr(self, "_item_staged", None)
                              or any(((getattr(self, "_bag_staged", None) or {}).get(k) or {}) for k in ("cap", "coin", "money", "item"))),
            # 暂存项全文：读屏页用它展示「当前暂存」并让「回填到所选角色」直接写入（不再依赖「识别当前画面」）
            "staged": sorted(
                [{"taskId": v.get("taskId"), "row": v.get("row"), "val": v.get("val"),
                  "max": v.get("max"), "conf": v.get("conf"), "status": v.get("status"),
                  "seenVal": v.get("seenVal"), "track": v.get("track") or ""} for v in self.staged.values()],
                key=lambda x: str(x.get("taskId"))),
            "keys": self.keys_payload(),
            "cfg": {"enabled": bool(self.win.cfg.get("overlayEnabled", True)),
                    "top": bool(self.win.cfg.get("overlayTop", True))},
            "clip": {"hasUid": bool(self.last_uid),
                     "uidTail": self.last_uid[-4:] if self.last_uid else "",
                     "uidAge": int(time.time() - self.last_uid_ts) if self.last_uid_ts else None,
                     "nick": self.last_nick,
                     "nickAge": int(time.time() - self.last_nick_ts) if self.last_nick_ts else None,
                     "pairSec": PAIR_SEC,
                     "pairGap": (int(abs(self.last_uid_ts - self.last_nick_ts))
                                 if (self.last_uid_ts and self.last_nick_ts) else None),
                     "pendingBind": bool(self._pending_bind),
                     "clipEvent": bool(self._clip_hwnd),
                     "clipEvents": int(self._clip_events),
                     "kind": self.clip_meta.get("kind", "empty"),
                     "size": self.clip_meta.get("size", 0),
                     "sizeText": fmt_bytes(self.clip_meta.get("size")),
                     "truncated": bool(self.clip_meta.get("truncated")),
                     "banner": self.overlay.banner.text(),
                     "timeline": list(self.clip_timeline[-10:])},
            "auto": {"scan": bool(self.win.cfg.get("autoScan", True)),
                     "clipCheck": bool(self.win.cfg.get("clipCheck", True)),
                     "fill": bool(self.win.cfg.get("autoFill", True)),
                     "role": (self.auto_role or {}).get("name", ""),
                     "staged": len(self.staged)},
            "matchMode": bool(getattr(self, "_match_mode", False)),
            "matchSpec": MATCH_FEATURE_SPEC,
        }

    def _roles(self):
        now = time.time()
        # data.json 是网页端异步落盘的：只要文件的 mtime/size 变了就立即失效缓存，
        # 不等 5 秒 TTL，避免「刚添加角色保存、立刻复制 UID」仍读到旧角色表。
        try:
            st = os.stat(self.data_path)
            stamp = (st.st_mtime_ns, st.st_size)
        except OSError:
            stamp = None
        cache = getattr(self, "_roles_cache", None)
        if (cache is not None and stamp is not None
                and now - self._roles_cache_at < 5 and stamp == getattr(self, "_roles_stamp", None)):
            return cache
        try:
            with open(self.data_path, "r", encoding="utf-8") as f:
                d = json.load(f)
        except (OSError, ValueError):
            return cache or []
        out = []
        def walk(acc, reg, group):
            for r in reg.get("roles", []) or []:
                if isinstance(r, dict) and r.get("id"):
                    out.append({
                        "id": r["id"], "name": r.get("name", ""),
                        "uid": str(r.get("uid") or "").strip(),
                        "job": r.get("job") or "",
                        "acc": acc.get("name", ""), "node": group,
                    })
        for acc in d.get("accounts", []) or []:
            for reg in acc.get("regions", []) or []:
                walk(acc, reg, reg.get("name", ""))
            for node in acc.get("nodes", []) or []:
                for reg in node.get("regions", []) or []:
                    walk(acc, reg, node.get("name", ""))
        # 刚自动绑定、data.json 还没来得及落盘：先把临时绑定合并进角色表（最多 30 秒）
        pb = self._pending_bind
        if pb and time.time() - pb.get("at", 0) < 30:
            for r in out:
                if r["id"] == pb.get("roleId") and not r.get("uid"):
                    r["uid"] = pb.get("uid", "")
        self._roles_cache, self._roles_cache_at, self._roles_stamp = out, now, stamp
        return out

    def _stop_unbound_timer(self):
        """取消「未绑定 UID 的 20 秒昵称等待」。"""
        if hasattr(self, "_unbound_timer"):
            self._unbound_timer.stop()
        self._unbound_uid, self._unbound_at = "", 0.0

    def _on_unbound_uid_timeout(self):
        """未绑定 UID 在 PAIR_SEC（20 秒）内没等到昵称：清空系统剪贴板，转人工绑定。

        这个 UID 在存档里不存在（漏绑），留着只会让旧数字/图片继续混入；清空后由人工
        在「编辑 → 添加角色」依次复制昵称与 UID 完成绑定，再重新复制 UID 开始 7 步收录。
        """
        uid = self._unbound_uid
        if not uid:
            return
        # 超时前强制复查一次存档：网页端「添加角色」有 700ms 防抖落盘，
        # 期间复制的 UID 可能先被判未绑定，但 20 秒内角色已保存成功 —— 不能误报。
        self._roles_cache, self._roles_stamp = None, None
        if any(r.get("uid") == uid for r in self._roles()):
            self._stop_unbound_timer()
            self._check_uid_in_db(uid)
            self._auto_prev_sig, self._auto_last_sig = "", ""
            self._push("✓ UID 尾号 %s 已在存档绑定 → 已取消未绑定超时，自动读屏已开启" % uid[-4:], "ok")
            return
        self._stop_unbound_timer()
        cleared = clear_system_clipboard()
        self._last_clip = ""
        try:
            seq = int(clipboard_probe().get("seq") or 0)
            if seq:
                self._last_clip_seq = seq
                self._last_clip_img_seq = seq
        except Exception:
            pass
        self._active_uid, self._active_name = "", ""
        self.auto_role = None
        self.bound_uid, self.bound_name, self.last_group_uid = "", "", ""
        self._uid_anchor_uid, self._uid_anchor_ts, self._uid_anchor_seq = "", 0.0, 0
        self.last_uid, self.last_uid_ts = "", 0.0
        self.last_nick, self.last_nick_ts = "", 0.0
        self._prev_uid = ""
        self._bind_tried = None
        self._pending_bind = None
        self._round_uid = ""
        self._round_steps = {"star": set(), "bag": set(), "fw": set()}
        self._round_expand_timer.stop()
        self._bag_fold_timer.stop()
        self._auto_prev_sig = ""
        self._auto_last_sig = ""
        self._auto_gen = getattr(self, "_auto_gen", 0) + 1
        self.session_uid = ""
        self.overlay.set_banner("", "", "UID 尾号 %s 未绑定，已清空剪贴板 · 请先复制昵称与 UID 绑定，再重新复制 UID" % uid[-4:])
        self._push("✗ 此 UID 尾号 %s 未绑定昵称，%d 秒内未复制昵称 → 已清空系统剪贴板%s；请人工复制昵称、复制 UID 完成绑定，之后重新复制 UID 开始收录" % (
            uid[-4:], PAIR_SEC, "" if cleared else "（剪贴板占用，仅清程序缓存）"), "warn")

    def _check_uid_in_db(self, uid):
        """剪贴板 UID 查存档库；命中即自动切到该 UID 绑定的角色，之后识别结果直接自动填入并保存。"""
        hit = next((r for r in self._roles() if r["uid"] == uid), None)
        self._diag("UID_DB %s -> %s" % (uid, (hit["name"] if hit else "未命中")))
        if hit:
            self._stop_unbound_timer()
            changed = not self.auto_role or self.auto_role.get("uid") != uid
            self.auto_role = hit
            # 这个 UID 作为"截图归属的锚点"：之后 PrtSc / Alt+PrtSc 截到的图都标成「UID 后第几张 / 第几秒」
            self._uid_anchor_uid = uid
            self._uid_anchor_ts = time.time()
            self._uid_anchor_seq = 0
            self.bound_uid, self.bound_name, self.last_group_uid = uid, hit["name"], uid
            self._active_uid, self._active_name = uid, hit["name"]
            self.session_uid = uid
            if self.win.cfg.get("autoFill", True):
                self.session = "running"
            # 顶部常驻栏：角色名 + 完整 UID，命中后一直保持显示
            self.overlay.set_banner(hit["name"], uid)
            if changed:
                where = " · ".join(x for x in (hit.get("acc"), hit.get("node")) if x)
                auto_txt = "，识别后自动填入并保存" if self.win.cfg.get("autoFill", True) else "，识别后暂存"
                self._push("✓ 剪贴板 UID 命中：%s（尾号 %s%s）→ 已切到该角色%s" % (
                    hit["name"], uid[-4:], " · " + where if where else "", auto_txt), "ok")
        else:
            if self.auto_role and self.auto_role.get("uid") != uid:
                self.auto_role = None
            self.session_uid = uid
            self._active_uid, self._active_name = uid, ""
            self._unbound_uid, self._unbound_at = uid, time.time()
            self._unbound_timer.start(int(PAIR_SEC * 1000))
            self.overlay.set_banner("", "", "已读 UID 尾号 %s · 此 UID 未绑定昵称，%d 秒内复制昵称；超时清空剪贴板并转人工绑定" % (
                uid[-4:], PAIR_SEC))
            self._push("⚠ 此 UID 尾号 %s 未绑定昵称，需要复制昵称（%d 秒内）后自动绑定；超时将清空系统剪贴板，请人工复制昵称 + UID 绑定后再重新复制 UID" % (
                uid[-4:], PAIR_SEC), "warn")

    def _poll_clipboard(self, from_event=False):
        """读剪贴板元信息（事件触发为主、1 秒兜底）。只读不写，不改系统剪贴板。"""
        try:
            meta = clipboard_probe()
        except Exception:
            return
        self.clip_meta = {k: meta.get(k) for k in ("kind", "size", "w", "h", "files", "truncated")}
        kind = meta.get("kind")
        sz = fmt_bytes(meta.get("size"))
        if kind == "text":
            info = "剪贴板：文本 %s" % sz
        elif kind == "image":
            dim = ("%d×%d · " % (meta.get("w"), meta.get("h"))) if meta.get("w") and meta.get("h") else ""
            info = "剪贴板：图片 %s%s" % (dim, sz)
        elif kind == "files":
            info = "剪贴板：文件 %d 项 · %s" % (meta.get("files", 0), sz)
        elif kind == "empty":
            info = "剪贴板：空"
        else:
            info = "剪贴板：%s · %s" % (kind, sz)
        self.overlay.set_clip_info(info)

        seq = int(meta.get("seq") or 0)
        seq_changed = bool(seq) and seq != self._last_clip_seq
        text = (meta.get("text") or "").strip()
        # 文本事件：内容变了，或同一段文本被再次复制（剪贴板序列号变化也视为新一次复制）
        recopy_same = seq_changed and kind == "text" and bool(text) and text == self._last_clip
        changed_text = bool(text) and (text != self._last_clip or recopy_same)
        if changed_text:
            self._last_clip = text
            if getattr(self, "_match_mode", False):
                return   # 任务匹配模式：屏蔽 UID/昵称等常规文本绑定处理
            self._diag("CLIP seq=%s kind=%s addRoleMode=%s text=%s" % (
                seq, kind, bool(getattr(self, "_add_role_mode", False)), text[:60].replace("\n", " ")))
            self._on_clip_text(text, time.time())
        # 系统序号变化即记一条时间线：可判断哪次复制在前、哪次在后（事件驱动后误差≈0）
        if seq_changed:
            self._last_clip_seq = seq
            self.clip_timeline.append({
                "at": time.strftime("%H:%M:%S", time.localtime()),
                "seq": seq,
                "kind": kind,
                "sizeText": sz,
                "uidTail": self.last_uid[-4:] if self.last_uid else "",
            })
            self.clip_timeline = self.clip_timeline[-30:]
            # 剪贴板里换了一张新图片（PrtSc / Alt+PrtSc 截图，或复制的图片）→ 读进程序识别
            if kind == "image" and seq > self._last_clip_img_seq and not getattr(self, "_add_role_mode", False):
                if getattr(self, "_match_mode", False):
                    QTimer.singleShot(0, lambda g=self._auto_gen: self._on_match_clip_image(g))
                else:
                    QTimer.singleShot(0, lambda g=self._auto_gen: self._on_clip_image(g))
        # 只在相关模式下刷新界面时间戳，避免平时打扰
        if (self.window_active or self.f11_stage) and changed_text:
            self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))

    def refresh_add_role_mode(self):
        """网页「添加角色」弹窗打开期间的心跳：只要弹窗还在，就续期，防止看门狗误退出。"""
        if getattr(self, "_add_role_mode", False):
            self._add_role_mode_at = time.time()

    def _check_add_role_timeout(self):
        """看门狗：弹窗已关闭但 addRoleEnd 丢失（页面刷新 / 桥异常）→ 8 秒无心跳自动恢复主读屏。"""
        if not getattr(self, "_add_role_mode", False):
            return
        if time.time() - getattr(self, "_add_role_mode_at", 0) <= 8:
            return
        self._diag("ADDROLE 看门狗：超过 8 秒未收到心跳/结束信号，强制退出添加角色模式")
        self.set_add_role_mode(False)
        self._push("⚠ 添加角色弹窗已结束但模式未复位，已自动恢复正常读屏，请重新复制 UID", "warn")

    def set_add_role_mode(self, on):
        """编辑页「添加角色」弹窗开关：进入/退出都清空系统剪贴板；期间剪贴板文本只做 UID/昵称分类填入。"""
        on = bool(on)
        was = bool(getattr(self, "_add_role_mode", False))
        self._stop_unbound_timer()
        clear_system_clipboard()
        self._add_role_mode = on
        self._add_role_mode_at = time.time() if on else 0.0
        self._add_role_uid = ""
        self._add_role_nick = ""
        self._last_clip = ""
        try:
            seq = int(clipboard_probe().get("seq") or 0)
            if seq:
                self._last_clip_seq = seq
                self._last_clip_img_seq = seq   # 弹窗开关产生的剪贴板序号变化不触发旧截图识别
        except Exception:
            pass
        self._diag("ADDROLE %s (was=%s)" % ("BEGIN" if on else "END", was))
        if on:
            try:
                self.overlay.set_banner("", "", "添加角色模式：复制 UID / 昵称自动填入弹窗")
            except Exception:
                pass
            self._push("添加角色：已清空剪贴板，切回游戏依次复制 UID 与文字昵称即可自动填入", "info", False)
        else:
            # 保存新角色后立刻作废角色表缓存，并延迟再失效一次覆盖网页端 700ms 防抖落盘
            self._roles_cache, self._roles_stamp = None, None
            QTimer.singleShot(1200, lambda: setattr(self, "_roles_stamp", None))
            self._push("添加角色：已清空剪贴板，恢复正常读屏流程", "info", False)

    def _on_add_role_clip_text(self, text, now):
        """「添加角色」模式：把剪贴板文本按 UID / 昵称分类，推给弹窗自动填入。"""
        uids = UID_RE.findall(text)
        uid = (max(uids, key=len) if len(uids) > 1 else uids[0]) if uids else ""
        clean = UID_RE.sub(" ", text)
        clean = re.sub(r'(?i)(UID|角色|昵称|ID|账号)\s*[:：\-]?\s*', ' ', clean)
        nicks = TEXT_RE.findall(clean)
        nick = max(nicks, key=len) if nicks else ""
        if uid:
            self._add_role_uid = uid
        if nick:
            self._add_role_nick = nick
        if not uid and not nick:
            return
        parts = []
        if uid:
            parts.append("UID %s" % uid)
        if nick:
            parts.append("昵称「%s」" % nick)
        self.addRoleCapture.emit(json.dumps(
            {"uid": self._add_role_uid, "nick": self._add_role_nick,
             "gotUid": bool(uid), "gotNick": bool(nick)}, ensure_ascii=False))
        self._push("添加角色 · 自动识别：" + " + ".join(parts), "ok", False)

    def _on_clip_text(self, text, now):
        """剪贴板新文本（绑定与收录分离）：
        - 14 位 UID：先查存档绑定。已绑定 → 强制收起并启动 3+3+1 共 7 步收录；
          未绑定 → 不启动收录，提示 PAIR_SEC（20 秒）内复制昵称，超时清空系统剪贴板转人工绑定。
        - 文字昵称：只用于 PAIR_SEC 内自动绑定；绑定完成后需重新复制 UID 才触发收录。
        """
        if getattr(self, "_add_role_mode", False):
            self._on_add_role_clip_text(text, now)
            return
        uids = UID_RE.findall(text)
        uid = (max(uids, key=len) if len(uids) > 1 else uids[0]) if uids else ""
        got_nick = False
        if uid:
            # 先把新 UID 存进独立容器：随后的 _clear_prev_round 会清空系统剪贴板，
            # 但本轮归属必须保留这个 UID，供后续星历/背包/风云识别与自动填入使用。
            self._active_uid, self._active_name = uid, ""
            self._stop_unbound_timer()
            prev = self._prev_uid
            same_uid = (uid == self.last_uid)
            if prev and uid != prev:
                self._clear_prev_round(uid, prev)
            if same_uid:
                # 同一 UID 重复复制：旧昵称属于上一次复制，不能拿来和新 UID 时间算「配对超时」
                self.last_nick, self.last_nick_ts = "", 0.0
            self._prev_uid = uid
            self.last_uid, self.last_uid_ts = uid, now
            self._uid_anchor_uid, self._uid_anchor_ts = uid, now
            self._uid_anchor_seq = 0
            self._bind_tried = None
            if self.win.cfg.get("clipCheck", True):
                self._check_uid_in_db(uid)
            # 每次复制 UID（含同一 UID 重复复制）强制重跑一轮读屏：静止画面下差分签名相同会跳过识别，
            # 不清这些签名就会出现「已关联 UID、开关已开，但下面的星历/背包/风云没开始读」。
            self._auto_prev_sig = ""
            self._auto_last_sig = ""
            self._auto_bag_msg = ""
            self._auto_bag_t = 0.0
            if self.auto_role:
                # 已绑定 UID：自动读屏持续运行（差分变化才识别），UID 锚点 300 秒内有效
                self._sync_auto_timer()
                self._push("已读 UID 尾号 %s（%s）→ 自动读屏已开启，%d 秒内截图归属该角色" % (
                    uid[-4:], self.auto_role.get("name", ""), CLIP_IMG_WINDOW), "info", False)
            else:
                # 未绑定：不收起、不读屏，等 20 秒昵称或直接走人工绑定
                self._round_expand_timer.stop()
                self._bag_fold_timer.stop()
                self._round_uid = ""
                self._round_steps = {"star": set(), "bag": set(), "fw": set()}
        clean = UID_RE.sub(" ", text)
        clean = re.sub(r'(?i)(UID|角色|昵称|ID|账号)\s*[:：\-]?\s*', ' ', clean)
        nicks = TEXT_RE.findall(clean)
        if nicks:
            self.last_nick, self.last_nick_ts = max(nicks, key=len), now
            got_nick = True
        if got_nick and getattr(self, "_unbound_uid", ""):
            # 昵称已复制：20 秒等待结束（无论是否绑定成功），不再等超时清剪贴板
            self._stop_unbound_timer()
        if uid or self.last_uid:
            self._try_auto_bind(self.last_uid, now, from_nick=got_nick)

    def _clear_prev_round(self, new_uid, prev_uid):
        """复制到与上次不同的 UID：清空系统剪贴板 + 本轮缓存/暂存，防止上一角色的旧截图被误读。"""
        dropped = len(self.staged)
        self.staged = {}
        self._bag_staged = None
        self._fw_staged = None
        self._item_staged = None
        self._last_act_bar = None
        self.auto_role = None
        self.bound_uid, self.bound_name, self.last_group_uid = "", "", ""
        self.last_nick, self.last_nick_ts = "", 0.0
        self._uid_anchor_uid, self._uid_anchor_ts, self._uid_anchor_seq = "", 0.0, 0
        self._shot_n = 0
        self._auto_prev_sig = ""
        self._auto_last_sig = ""
        self._auto_bag_msg = ""
        self._auto_gen = getattr(self, "_auto_gen", 0) + 1
        self._bind_tried = None
        self._pending_bind = None
        self.name_check = None
        self.clip_timeline = []
        # 系统剪贴板里可能还留着上一角色的 PrtSc 截图/昵称，直接清空，杜绝换 UID 后误读误写；
        # 但新 UID 已保存在 _active_uid 内存中，清系统剪贴板不会丢失后续读屏归属。
        cleared = clear_system_clipboard()
        self._last_clip = ""
        try:
            seq = int(clipboard_probe().get("seq") or 0)
            if seq:
                self._last_clip_seq = seq
                self._last_clip_img_seq = seq   # 清空后的序号作基线：只有之后新复制的图片才识别
        except Exception:
            pass
        self.window_active = False
        self.window_start = 0.0
        self.count = 0
        # 新 UID 自动承接原来的读屏/自动填入开关：只清上一轮缓存与暂存，不额外要求点「开始」。
        # 归属角色由紧随其后的 _check_uid_in_db / _auto_bind 自动切到新 UID 绑定的角色。
        self.session_uid = ""
        self._push("剪贴板：新 UID 尾号 %s 与上次 %s 不同 → 已清空系统剪贴板与暂存%s%s，按新 UID 自动识别并填入" % (
            new_uid[-4:], prev_uid[-4:], ("（%d 项）" % dropped) if dropped else "",
            "" if cleared else "（系统剪贴板占用，仅清程序缓存）"), "info")

    def _try_auto_bind(self, uid, now, from_nick=False):
        """UID + 文字昵称配对：两者复制时间间隔必须 ≤ PAIR_SEC（20 秒），超时只提示不绑定。
        - UID 已在存档绑定角色 → 无需配对，不提示超时；
        - 仅在用户刚复制了昵称时才提示超时，重复复制 UID 不拿旧昵称算超时。"""
        if not uid or not self.last_nick or not self.last_uid_ts or not self.last_nick_ts:
            return
        if any(r.get("uid") == uid for r in self._roles()):
            return  # 该 UID 已绑定存档角色，不需要再配对
        gap = abs(self.last_uid_ts - self.last_nick_ts)
        if gap > PAIR_SEC:
            if from_nick:
                key = ("gap", uid, self.last_nick, int(self.last_nick_ts))
                if key != self._bind_tried:
                    self._bind_tried = key
                    self._push("✗ UID + 文字昵称配对超时：间隔 %ds > %ds，请先复制 UID、%d 秒内再复制文字昵称" % (
                        int(gap), PAIR_SEC, PAIR_SEC), "warn")
            else:
                # 复制 UID 时遇到过期昵称：静默丢弃，不误报超时
                self.last_nick, self.last_nick_ts = "", 0.0
            return
        key = (uid, self.last_nick, int(self.last_uid_ts), int(self.last_nick_ts))
        if key == self._bind_tried:
            return
        self._bind_tried = key
        self._auto_bind(uid, self.last_nick, gap)

    def _adopt_role(self, role, uid, nick):
        """把角色设为当前归属（auto_role / 顶部常驻栏）；锚点时间沿用复制 UID 的时刻。"""
        self.auto_role = {"id": role.get("id", ""), "name": nick, "uid": uid,
                          "acc": role.get("acc", ""), "node": role.get("node", "")}
        if self._uid_anchor_uid != uid:
            self._uid_anchor_uid, self._uid_anchor_ts, self._uid_anchor_seq = uid, time.time(), 0
        self.bound_uid, self.bound_name, self.last_group_uid = uid, nick, uid
        self._active_uid, self._active_name = uid, nick
        self.session_uid = uid
        if self.win.cfg.get("autoFill", True):
            self.session = "running"
        self.overlay.set_banner(nick, uid)

    def _auto_bind(self, uid, nick, gap):
        """剪贴板拿到「UID + 文字昵称」（间隔 ≤ PAIR_SEC 秒）：按昵称匹配存档角色并绑定 UID（写回 data.json）。"""
        roles = self._roles()
        hits = [r for r in roles if r["name"] == nick]
        tail = uid[-4:]
        if not hits:
            self._push("· UID 尾号 %s + 文字昵称「%s」：存档里没有同名角色（间隔 %ds）。请先在「编辑」页建同名角色，或核对昵称" % (
                tail, nick, int(gap)), "warn")
            return
        if len(hits) > 1:
            self._push("✗ UID 尾号 %s + 文字昵称「%s」：有 %d 个同名角色，无法唯一绑定，请先在编辑页区分" % (
                tail, nick, len(hits)), "err")
            return
        role = hits[0]
        if role["uid"] == uid:
            self._adopt_role(role, uid, nick)
            self._push("✓ UID + 文字昵称配对成功：%s ↔ 尾号 %s（间隔 %ds · 原本已绑定）→ 请重新复制 UID 开始收录" % (
                nick, tail, int(gap)), "ok")
            return
        if role["uid"] and role["uid"] != uid:
            self._push("✗ 配对未改绑：%s 已绑定 UID 尾号 %s，与当前尾号 %s 不同（间隔 %ds）" % (
                nick, role["uid"][-4:], tail, int(gap)), "err")
            return
        other = next((r for r in roles if r["uid"] == uid and r["id"] != role["id"]), None)
        if other:
            self._push("✗ 配对未绑定：UID 尾号 %s 已绑定角色「%s」（禁止一号两绑）" % (tail, other["name"]), "err")
            return
        self._pending_bind = {"uid": uid, "roleId": role["id"], "name": nick, "at": time.time()}
        self._roles_cache, self._roles_stamp = None, None
        self._adopt_role(role, uid, nick)
        self._round_uid = ""   # 绑定只是绑定，收录必须由之后重新复制该 UID 单独触发
        self.bindRole.emit(json.dumps({"uid": uid, "roleId": role["id"], "name": nick}, ensure_ascii=False))
        self._push("✓ UID + 文字昵称配对并绑定：%s ↔ 尾号 %s（间隔 %ds ≤ %ds）→ 已写入存档，请重新复制 UID 开始收录" % (
            nick, tail, int(gap), PAIR_SEC), "ok")

    def _expire_if_stale(self, now):
        """UID 锚点超过 CLIP_IMG_WINDOW 秒未更新：作废归属，截图不再算到旧角色头上。"""
        if not self._uid_anchor_uid or not self._uid_anchor_ts:
            return False
        if now - self._uid_anchor_ts <= CLIP_IMG_WINDOW:
            return False
        old = self._uid_anchor_uid
        self._uid_anchor_uid, self._uid_anchor_ts, self._uid_anchor_seq = "", 0.0, 0
        self.auto_role = None
        self.bound_uid, self.bound_name, self.last_group_uid = "", "", ""
        self._active_uid, self._active_name = "", ""
        self.last_uid, self.last_uid_ts = "", 0.0
        self.last_nick, self.last_nick_ts = "", 0.0
        self._prev_uid = ""
        self._bind_tried = None
        self._pending_bind = None
        self._stop_unbound_timer()
        self.overlay.set_banner("", "", "UID 尾号 %s 已超过 %d 秒 · 请重新复制 UID" % (old[-4:], CLIP_IMG_WINDOW))
        self._push("⚠ UID 尾号 %s 的锚点已超过 %d 秒，本张截图不再归属该角色；请重新复制 UID" % (
            old[-4:], CLIP_IMG_WINDOW), "warn")
        return True

    # ---- 剪贴板截图（PrtSc 全屏 / Alt+PrtSc 当前窗口）：保存 + 标注第几张 / UID 后第几秒 ----

    def _save_uid_shot(self, bgr, uid="", n=0, elapsed=None, prefix="uid"):
        """把整图临时存成 jpg（系统 temp），文件名带 UID 尾号、第几张、UID 后第几秒；只留最近 SHOT_KEEP 张。"""
        try:
            d = os.path.join(tempfile.gettempdir(), SHOT_DIR_NAME)
            os.makedirs(d, exist_ok=True)
            tpart = ("t%03ds" % max(0, int(elapsed))) if elapsed is not None else "tx"
            name = "%s_%s_%02d_%s_%s.jpg" % (
                prefix, (uid or self.last_uid or "x")[-4:], int(n or 0), tpart,
                time.strftime("%Y%m%d_%H%M%S"))
            path = os.path.join(d, name)
            cv2.imwrite(path, bgr, [cv2.IMWRITE_JPEG_QUALITY, 85])
            files = sorted((os.path.join(d, f) for f in os.listdir(d) if f.endswith(".jpg")),
                           key=os.path.getmtime, reverse=True)
            for old in files[SHOT_KEEP:]:
                try:
                    os.remove(old)
                except OSError:
                    pass
            return path if os.path.exists(path) else ""
        except Exception:
            return ""

    # ---- 自动读屏（只读系统截屏 + 画面差分，不依赖游戏内按键）----

    def _grab_no_overlay(self, fn):
        """抓屏时确保悬浮窗不遮挡游戏画面。

        默认靠 OverlayWin._apply_capture_affinity（WDA_EXCLUDEFROMCAPTURE）从捕获中排除，
        肉眼仍可见、无闪烁；开启「可录」调试选项或系统不支持时，回退为抓屏瞬间临时 hide/show 悬浮窗。
        """
        ov = getattr(self, "overlay", None)
        hide = bool(ov is not None and not getattr(ov, "_capture_excluded", False) and ov.isVisible())
        if hide:
            ov.hide()
        try:
            return fn()
        finally:
            if hide:
                ov.show()

    def _on_overlay_expanded(self):
        """用户在 UID 轮次中手动点「▾ 展开」→ 记住手动意图，不再自动收起/弹出。"""
        if getattr(self, "_round_uid", "") and not getattr(self, "_round_done", False):
            self._round_manual_expanded = True
            self._round_expand_timer.stop()

    def set_auto_expand_cfg(self, checked):
        """悬浮窗顶部「自动展开」勾选变化 → 写入 config.json。"""
        on = bool(checked)
        self.win.cfg["autoExpandAfterRead"] = on
        if hasattr(self, "save_cfg_fn"):
            self.save_cfg_fn(self.win.cfg)
        self._push("已%s「自动展开」：复制 UID 收起后，收录完所有数据页面%s" % (
            "勾选" if on else "取消",
            "自动弹出悬浮窗" if on else "保持收起，需手动点「▾ 展开」"), "info", False)
        if on and getattr(self, "_round_done", False):
            self._check_round_complete()

    def _start_uid_round(self, uid):
        """复制 UID → 强制自动收起悬浮窗，开始 3 个进程共 7 步的收录（与是否复制昵称无关）。"""
        self._round_uid = uid or ""
        self._round_pages = set()
        self._round_steps = {"star": set(), "bag": set(), "fw": set()}
        self._round_bag_sig = ""
        self._round_start = time.time()
        self._round_last_data = self._round_start
        self._round_done = False
        self._round_manual_expanded = False
        self._round_expand_timer.stop()
        self._bag_fold_timer.stop()
        ov = getattr(self, "overlay", None)
        if ov is not None:
            ov.collapse_for_uid(uid)
            ov.set_progress_note(self._round_steps_text())
        self._sync_auto_timer()

    def _round_counts(self):
        """按用户定义的 3 个进程统计：星历 3 步 / 背包 3 步 / 风云 1 步。"""
        steps = getattr(self, "_round_steps", None) or {}
        s = min(3, len(steps.get("star") or ()))
        b = min(3, len(steps.get("bag") or ()))
        f = min(1, len(steps.get("fw") or ()))
        return s, b, f, s + b + f

    def _round_steps_text(self):
        s, b, f, total = self._round_counts()
        return "星历%d/3·背包%d/3·风云%d/1" % (s, b, f)

    def _mark_round_step(self, proc, key):
        """记录某个进程的一步（同一步骤去重、达到步数上限后不再增加），并延时判定收录完毕。"""
        if not getattr(self, "_round_uid", "") or getattr(self, "_round_done", False):
            return False
        steps = getattr(self, "_round_steps", None)
        if steps is None:
            steps = self._round_steps = {"star": set(), "bag": set(), "fw": set()}
        cur = steps.setdefault(proc, set())
        cap = {"star": 3, "bag": 3, "fw": 1}.get(proc, 3)
        if len(cur) >= cap or key in cur:
            return False
        cur.add(key)
        self._round_pages.add(proc)
        self._round_last_data = time.time()
        ov = getattr(self, "overlay", None)
        if ov is not None:
            ov.set_progress_note(self._round_steps_text())
        self._round_expand_timer.start(4000)
        return True

    def _mark_round_from_bag_fw(self, bag=None, fw=None, fw_msg=None):
        """背包 3 步：资源上半 / 资源下半（按资源页内容变化区分）/ 清辉寻珍玉；风云 1 步。"""
        if not getattr(self, "_round_uid", ""):
            return
        if bag and bag.get("panel") is not False:
            if bag.get("tab") == "res" and (bag.get("cap") or bag.get("coin")):
                try:
                    sig = json.dumps({"cap": bag.get("cap") or {}, "coin": bag.get("coin") or {},
                                      "money": bag.get("money") or {}},
                                     sort_keys=True, ensure_ascii=False, default=str)
                except Exception:
                    sig = str(bag.get("cap")) + str(bag.get("coin"))
                if sig != getattr(self, "_round_bag_sig", ""):
                    self._round_bag_sig = sig
                    cur = (getattr(self, "_round_steps", None) or {}).get("bag") or set()
                    for k in ("bag_top", "bag_bottom"):
                        if k not in cur:
                            self._mark_round_step("bag", k)
                            break
            qh = bag.get("qhxzy") or {}
            if qh.get("count") is not None or qh.get("cell"):
                self._mark_round_step("bag", "qing")
        if (fw and fw.get("panel")) or fw_msg:
            self._mark_round_step("fw", "fw_box")

    def _check_round_complete(self):
        """7 步收齐（或 90 秒兜底）→ 按「自动展开」选项展开或保持收起。"""
        if not self._round_uid or getattr(self, "_round_done", False):
            return
        s, b, f, total = self._round_counts()
        if total <= 0:
            return
        now = time.time()
        done = total >= 7 or (now - self._round_start >= 90.0)
        if not done:
            self._round_expand_timer.start(5000)
            return
        self._round_expand_timer.stop()
        self._round_done = True
        self._sync_auto_timer()
        ov = getattr(self, "overlay", None)
        if ov is None:
            return
        if ov.auto_expand() and ov.is_compact_auto() and not self._round_manual_expanded:
            ov.set_compact(False, manual=False)
            ov.set_progress_note("")
            self._push("✓ 本轮已收录完毕（%s）→ 悬浮窗自动展开" % self._round_steps_text(), "ok", False)
        else:
            ov.set_progress_note("已收录%d/7·点▾展开" % total)

    def _fold_overlay_for_bag(self, note=""):
        """识别到包裹 / 破雾灵视浮层：把悬浮窗整体收起，空出右侧识别区；
        非 UID 轮次下 2.5 秒后自动反折叠；UID 轮次下保持收起，展开时机交给「自动展开」选项。"""
        ov = getattr(self, "overlay", None)
        if ov is None or not self.win.cfg.get("autoFoldOnBag", True):
            return False
        if ov.is_suspended() or (ov.is_compact() and not ov.is_compact_auto()):
            return False
        if getattr(self, "_round_uid", ""):
            if getattr(self, "_round_done", False) or getattr(self, "_round_manual_expanded", False):
                return False
            # UID 轮次内保留 7 步进展文本，不被「自动读屏·包裹」覆盖
            return True
        try:
            ov.set_progress_note(note or "包裹识别")
            ov.set_compact(True, manual=False)
            self._bag_fold_timer.start(2500)
            return True
        except Exception as e:
            self._diag("包裹识别自动折叠异常：%s" % e)
            return False

    def _unfold_overlay_after_bag(self):
        """识别完成后的自动反折叠（仅反折叠自动收起的那一次；手动收起保持收起）。"""
        ov = getattr(self, "overlay", None)
        try:
            if ov is not None and ov.is_compact_auto() and not getattr(self, "_round_uid", ""):
                ov.set_compact(False, manual=False)
                ov.set_progress_note("")
        except Exception as e:
            self._diag("包裹识别自动反折叠异常：%s" % e)

    def _panel_signature(self, patch):
        """对星历任务区域小图做低采样灰度签名（<1ms），画面没动就不跑识别。"""
        if cv2 is None or np is None or patch is None:
            return ""
        g = cv2.cvtColor(patch, cv2.COLOR_BGR2GRAY)
        small = cv2.resize(g, (70, 44), interpolation=cv2.INTER_AREA)
        return hashlib.md5(np.ascontiguousarray(small).tobytes()).hexdigest()

    def _auto_scan(self):
        """自动读屏：有已绑定 UID 且 autoScan 开着时持续抓当前整窗口识别，结果相同不重复写盘。"""
        if getattr(self, "_match_mode", False) or self.f11_stage:
            return   # 任务匹配模式 / 旧匹配模式：不抓屏、不自动识别
        if self._busy or self.f11_stage or self._scan_busy:
            if self._scan_busy:
                self._auto_pending = True   # 后台尚忙：记下补抓
            return
        self._auto_pending = False
        # UID 是自动读屏的触发器：容器里没有已绑定 UID（或正在等昵称绑定）时一律不抓屏识别
        if (getattr(self, "_unbound_uid", "") or not self.win.cfg.get("autoScan", True)
                or not self.auto_role or not self._target_uid_name()[0]):
            return
        if getattr(self.native, "_macro_listener", None) or getattr(self.native, "_macro_playing", False):
            return
        try:
            now = time.time()
            bgr = self._grab_no_overlay(sr.capture_game_window)
            if bgr is None:
                self._diag("自动读屏：capture_game_window 返回 None，未截取到窗口画面")
                return
            # 画面差分：静止帧只算 320x180 缩略签名（约 4ms），跳过后台全套图色识别；
            # 连续静止超过 FRAME_DIFF_FORCE_SEC 秒强制识别一次，防止缓慢变化漏读。
            sig = _frame_sig(bgr)
            prev = getattr(self, "_auto_prev_sig", None)
            last_t = getattr(self, "_auto_last_scan_t", 0.0)
            if (sig is not None and isinstance(prev, np.ndarray)
                    and prev.shape == sig.shape and now - last_t < FRAME_DIFF_FORCE_SEC):
                changed = float((cv2.absdiff(sig, prev) > 12).mean())
                if changed < FRAME_DIFF_RATIO:
                    self._auto_prev_sig = sig
                    return
            self._auto_prev_sig = sig
            self._auto_last_scan_t = now
            do_job = now - getattr(self, "_auto_job_t", 0) > 4.0
            if do_job:
                self._auto_job_t = now
            uid, exp = self._target_uid_name()
            roles = self._roles()
            cands = [r.get("name") for r in roles if r.get("name")]
            if self.last_nick:
                cands.append(self.last_nick)
            if exp:
                cands.append(exp)
            nojob = set(r.get("name") for r in roles
                        if r.get("name") and not (r.get("job") or "").strip())
            self._scan_busy = True
            self._scan_busy_since = time.time()
            self._scan_worker.request.emit({
                "bgr": bgr, "sig": sig, "baseline": self.baseline,
                "gen": getattr(self, "_auto_gen", 0),
                "do_job": do_job, "cands": cands, "expected": exp,
                "uid": uid, "nojob_names": nojob,
            })
        except Exception as e:
            self._scan_busy = False
            self._scan_busy_since = 0.0
            self._diag("自动读屏异常：%s" % e)

    @pyqtSlot(object)
    def _on_auto_scan_result(self, out):
        """后台识别完成 → 回到 Qt GUI 线程做暂存 / 提示 / 自动填入 / 悬浮窗折叠。"""
        try:
            self._scan_busy = False
            if getattr(self, "_match_mode", False):
                self._diag("MATCH 模式：丢弃后台常规识别结果")
                return
            age = time.time() - float(out.get("at") or 0)
            if age > 8 or out.get("gen") != getattr(self, "_auto_gen", 0):
                self._diag("SCAN_RET 丢弃过期结果 age=%.1f gen=%s/%s" % (
                    age, out.get("gen"), getattr(self, "_auto_gen", 0)))
                return  # 过期结果不应用（切换角色 / 清空后）
            r = out.get("star")
            if out.get("star_err"):
                self._diag("自动读屏识别异常：%s" % out["star_err"])
            if not r:
                return
            if getattr(self, "_round_uid", "") and not getattr(self, "_round_done", False):
                self._diag("SCAN_RES panel=%s check=%s bag=%s fw=%s steps=%s" % (
                    bool(r.get("panel", True)), bool((r.get("check") or {}).get("ok")),
                    bool(out.get("bag")), bool(out.get("fw")), self._round_steps_text()))
            bgr = out.get("bgr")
            self.last_track = r.get("track") or self.last_track
            if not r.get("panel", True) or (r.get("panelCheck") or {}).get("ok") is False:
                # 不是星历页（包裹面板 / 世界画面等）：先看是不是包裹页 / 右侧风云箱子浮层——
                # 背包打开时通常同屏挂着「破雾灵视 · 风云箱子」浮层，两个都读、各存各的，绝不当星历统计。
                # 背包外是游戏画面（走动 / 技能特效），差分签名每帧都变：识别节流 + 结果去重，
                # 同一组值只推一次提示、只触发一次自动填入，不刷屏也不重复写盘。
                now = time.time()
                bag, bag_msg = self._read_bag_into_stage(bgr, bag=out.get("bag", {}))
                fw, fw_msg, fw_kind = self._read_fw_into_stage(bgr, fw=out.get("fw", {}))
                self._auto_bag_t = now
                msgs = [m for m in (bag_msg, fw_msg) if m]
                if msgs:
                    # 包裹 / 破雾灵视浮层出现时整体收起悬浮窗，空出识别区；识别+写入后按「自动展开」选项处理
                    self._fold_overlay_for_bag("自动读屏·" + ("包裹" if bag_msg else "风云"))
                    self._mark_round_from_bag_fw(bag=bag, fw=fw, fw_msg=fw_msg)
                    desc = " · ".join(msgs)
                    if desc != getattr(self, "_auto_bag_msg", ""):
                        self._auto_bag_msg = desc
                        head = "✓ 自动读屏 · " + ("包裹面板" if bag_msg else "风云箱子") + " · "
                        kind = "warn" if (fw_kind == "warn" and not bag_msg) else "ok"
                        self._push(head + desc, kind)
                        if self.win.cfg.get("autoFill", True):
                            if self._target_uid_name()[0]:
                                self.auto_fill_scan("", label="自动读屏·" + ("包裹" if bag_msg else "风云"))
                            else:
                                self._push("自动填入已跳过：还没有归属 UID（先复制角色 UID），内容仍暂存，可手动回填", "warn")
                    # 左下角昵称 + 职业图标：背包 / 风云浮层出现时也自动匹配职业（最多 4 秒一次）
                    vr = out.get("name")
                    if vr is not None and (vr.get("state") != "mismatch"):
                        try:
                            self.name_check = vr
                            self._auto_apply_job(vr)
                        except Exception as e:
                            self._diag("自动读屏职业匹配异常：%s" % e)
                else:
                    self._auto_bag_msg = ""
                    msg = "自动读屏：画面里没找到星历面板（也不是包裹页 / 风云浮层），已跳过"
                    if not self.lines or self.lines[-1][0] != msg:
                        self._push(msg, "warn")
                return
            self._auto_bag_msg = ""
            if not (r.get("check") or {}).get("ok"):
                bad = [str(x["row"]) for x in (r.get("check") or {}).get("mismatches") or []]
                self.last_mismatch_track = r.get("track") or ""
                self._push("✗ 自动读屏失败 · %s 第 %s 行与基底不符 · 请人工重新匹配" % (
                    r.get("category"), "、".join(bad)), "err")
                return
            self._mark_round_step("star", r.get("track") or "star")
            merged = 0
            for row in r["rows"]:
                if row.get("status") == "unknown" or row.get("val") is None:
                    continue
                key = row["taskId"]
                item = {"taskId": key, "row": row["row"], "val": row["val"],
                        "max": row["max"], "conf": row["conf"], "status": row["status"],
                        "track": r.get("track") or "", "seenVal": row.get("seenVal")}
                if self.staged.get(key) != item:
                    self.staged[key] = item
                    merged += 1
            if merged:
                role = self.auto_role
                if role:
                    self.bound_uid, self.bound_name, self.last_group_uid = (
                        role["uid"], role["name"], role["uid"])
                act = r.get("activity")
                if act is not None:
                    self._last_act_bar = act
                act_txt = (" · 修炼点 %s%s" % (act, self._act_note(act))) if act is not None else ""
                self._push("✓ 自动读屏成功 · %s · 周常：%s%s" % (
                    r["category"], self._tasks_brief(r["rows"]), act_txt), "ok")
                unc = [x for x in r["rows"] if x.get("status") == "unclaimed"]
                if unc:
                    self._push("⚠ 自动读屏 · 已完成未领取：%s 第 %s 行数字满额（%s）但没有「已领取」红章 → 按未完成 0 记" % (
                        r["category"], "、".join(str(x["row"]) for x in unc),
                        "、".join("%s/%s" % (x.get("seenVal"), x.get("max")) for x in unc)), "warn")
                # 开着「自动填入」：自动读屏识别到新变化也直接写入（与识别当前画面 / 剪贴板截图同一条写入路径）
                if self.win.cfg.get("autoFill", True) and self._target_uid_name()[0]:
                    self.auto_fill_scan("", label="自动读屏")
        except Exception as e:
            self._diag("自动读屏异常：%s" % e)
        finally:
            self._scan_busy = False
            self._scan_busy_since = 0.0
            pending = self._auto_pending
            self._auto_pending = False
            if pending:
                QTimer.singleShot(0, self._auto_scan)

    # ---- 四个动作（[旧方案] F8~F11 热键触发路径已停用；函数保留，仍可被网页按钮/托盘调用）----

    def on_action(self, act):
        if self._busy:
            return
        if getattr(self.native, "_macro_listener", None) or getattr(self.native, "_macro_playing", False):
            self._push("键鼠录制/播放中，读屏快捷键已临时屏蔽", "warn")
            return
        if act == "capture":
            self._do_capture()
        elif act == "reset":
            self._do_reset()
        elif act == "bind":
            self._do_bind()
        elif act == "match":
            self._do_match()

    def _capture_frame(self):
        bgr = self._grab_no_overlay(sr.capture_game_window)
        if bgr is None:
            self._push("截不到游戏画面，请确认窗口已打开", "err")
            return None
        return bgr

    def _daily_task_id(self, name="风云箱子"):
        """从 data.json 的 tasks.daily 里按名字找 id（老存档里风云箱子可能是 d8，也可能是自定义 id），5 秒缓存。"""
        now = time.time()
        if getattr(self, "_daily_ids", None) is not None and now - getattr(self, "_daily_ids_at", 0) < 5:
            return self._daily_ids.get(name) or "d8"
        out = {}
        try:
            with open(self.data_path, "r", encoding="utf-8") as f:
                d = json.load(f)
            for t in ((d.get("tasks") or {}).get("daily") or []):
                if isinstance(t, dict) and t.get("name"):
                    out.setdefault(str(t["name"]).strip(), t.get("id"))
        except (OSError, ValueError):
            return getattr(self, "_daily_ids", None) and self._daily_ids.get(name) or "d8"
        self._daily_ids, self._daily_ids_at = out, now
        return out.get(name) or "d8"

    def _daily_payload(self):
        """风云箱子暂存 → 写入负载（front-end onZxApplyStaged 的 obj.daily 分支）。"""
        fw = getattr(self, "_fw_staged", None)
        if not fw:
            return None
        return [{"taskId": self._daily_task_id(), "val": int(fw.get("val") or 0),
                 "max": int(fw.get("max") or 3)}]

    def _task_names(self):
        """读 data.json 的周常任务名（id → name），5 秒缓存，供悬浮窗显示识别的周常任务。"""
        now = time.time()
        if getattr(self, "_task_names_cache", None) is not None and now - getattr(self, "_task_names_at", 0) < 5:
            return self._task_names_cache
        out = {}
        try:
            with open(self.data_path, "r", encoding="utf-8") as f:
                d = json.load(f)
            for t in ((d.get("tasks") or {}).get("weekly") or []):
                if isinstance(t, dict) and t.get("id"):
                    out[t["id"]] = t.get("name", "")
        except (OSError, ValueError):
            return getattr(self, "_task_names_cache", None) or {}
        self._task_names_cache, self._task_names_at = out, now
        return out

    # data.json 里还没有「问道试龙」任务时（只是读屏识别、点填入不会写）用的兜底显示名
    TASK_FALLBACK_NAMES = {"wk_wd1": "问道（一）", "wk_wd2": "问道（二）", "wk_wd3": "问道（三）"}

    def _act_cfg(self):
        """读 data.json 的周常活跃规则（act.weekly 的阶梯 steps + 任务 max + 目标 target），5 秒缓存。

        与网页 weekAct() 同一算法：周常任务按完成次数累加 steps[0..val-1]
        （这些任务只有最后一步给活跃：fs1 2/2=200、fs2 3/3=500、zx1 3/3=600…）。
        """
        now = time.time()
        if getattr(self, "_act_cfg_cache", None) is not None and now - getattr(self, "_act_cfg_at", 0) < 5:
            return self._act_cfg_cache
        rules, target = {}, 2000
        try:
            with open(self.data_path, "r", encoding="utf-8") as f:
                d = json.load(f)
            act = d.get("act") or {}
            try:
                target = int(act.get("target") or 2000)
            except (TypeError, ValueError):
                target = 2000
            tasks = {t.get("id"): t for t in ((d.get("tasks") or {}).get("weekly") or [])
                     if isinstance(t, dict) and t.get("id")}
            for r in (act.get("weekly") or []):
                tid = r.get("taskId")
                if not tid:
                    continue
                steps = [max(0, int(x or 0)) for x in (r.get("steps") or [])]
                t = tasks.get(tid) or {}
                try:
                    mx = int(t.get("max") or len(steps) or 1)
                except (TypeError, ValueError):
                    mx = len(steps) or 1
                rules[tid] = {"steps": steps, "max": max(1, mx),
                              "name": t.get("name") or tid, "full": sum(steps[:max(1, mx)])}
        except (OSError, ValueError):
            return getattr(self, "_act_cfg_cache", None) or ({}, target)
        self._act_cfg_cache, self._act_cfg_at = (rules, target), now
        return rules, target

    def _act_expected(self, items=None):
        """按 app 同款算法算「暂存里这些周常进度一共该给多少活跃」= Σ steps[0:val]。"""
        rules, _ = self._act_cfg()
        total = 0
        for it in (self.staged.values() if items is None else items):
            r = rules.get(it.get("taskId"))
            val = it.get("val")
            if not r or val is None:
                continue
            try:
                v = max(0, min(int(val), len(r["steps"]), r["max"]))
            except (TypeError, ValueError):
                continue
            total += sum(r["steps"][:v])
        return total

    def _act_note(self, bar):
        """活跃校验：把「识别结果按 app 算法算出的活跃」和「截图下方活跃条反推值」对一下。

        条到顶（target）时显示值会被截断，只要求算出来也 ≥ target；
        没截全所有分类时算出值偏小，提示差额而不是报错。
        """
        if bar is None:
            return ""
        rules, target = self._act_cfg()
        exp = self._act_expected()
        tol = 25                      # 条反推按 50 取整，容 25 点误差
        if bar >= target - tol:
            return " · 活跃校验：条已满 %d · 已领取合计 %d %s" % (
                bar, exp, "✓" if exp >= target - tol else "⚠ 偏低")
        if abs(exp - bar) <= tol:
            return " · 活跃校验 ✓ %d" % exp
        if exp > bar:
            return " · ⚠ 活跃校验：已领取应 %d ≠ 条 %d" % (exp, bar)
        return " · 活跃校验：已领 %d / 条 %d（差 %d，可能还有分类没截）" % (exp, bar, bar - exp)

    def _brief_task(self, tid):
        """过长任务名压缩：'浮生闲趣（一）邪枭' → '邪枭'，没有括号就用原名。"""
        nm = self._task_names().get(tid) or self.TASK_FALLBACK_NAMES.get(tid) or tid
        if "）" in nm:
            nm = nm.split("）", 1)[1].strip() or nm
        return nm

    def _tasks_brief(self, rows):
        """把识别到的行拼成「邪枭 2/2、箱子 1/3」这样的短串（跳过未知/没识别到数字的行）。

        没有「已领取」红章但数字已满额的行（status=unclaimed）按未完成记 0，并显式标「已完成未领取」。
        """
        out = []
        for row in rows or []:
            if row.get("status") == "unknown" or row.get("val") is None:
                continue
            if row.get("status") == "unclaimed":
                out.append("%s 已完成未领取(%s/%s 无红章按 0 记)" % (
                    self._brief_task(row.get("taskId") or ""),
                    row.get("seenVal", row.get("max")), row.get("max")))
                continue
            out.append("%s %s/%s" % (self._brief_task(row.get("taskId") or ""), row.get("val"), row.get("max")))
        return "、".join(out) if out else "未识别到可填入的任务"

    def _bag_desc(self, bag, tab, qh):
        """包裹识别结果 → 一句话（资源页带具体数值：上限逐项 a/b、代币、货币；普通页带清辉寻珍玉）。"""
        mny = bag.get("money") or {}
        mtxt = " · ".join("%s %s" % (k, mny[k]) for k in ("银两", "诛仙古玉") if mny.get(k))
        if tab == "res":
            caps = bag.get("cap") or {}
            cap_names = getattr(br, "CAP_NAMES", None) or list(caps.keys())
            cpart = "、".join("%s %d/%d" % (nm, caps[nm]["got"], caps[nm]["max"])
                             for nm in cap_names if nm in caps)
            coins = bag.get("coin") or {}
            desc = "包裹（资源代币）：上限 %d 项" % len(caps)
            if cpart:
                desc += "（" + cpart + "）"
            if coins:
                coin_names = getattr(br, "COIN_NAMES", None) or list(coins.keys())
                cn = [nm for nm in coin_names if nm in coins]
                desc += " · 代币 %d 项（%s%s）" % (
                    len(cn), "、".join("%s %s" % (nm, coins[nm]) for nm in cn[:5]),
                    " 等" if len(cn) > 5 else "")
            else:
                desc += " · 代币 0 项"
            if mtxt:
                desc += " · " + mtxt
            return desc
        desc = "包裹（普通）%s" % (("：" + mtxt) if mtxt else "")
        if qh.get("count") is not None:
            desc += " · 清辉寻珍玉 %d（图标定位 + 角标）" % qh["count"]
        elif qh and qh.get("text"):
            desc += " · 清辉寻珍玉格子角标没读准（%s %.2f，未写入）" % (
                qh["text"], qh.get("conf") or 0)
        elif qh:
            desc += " · 清辉寻珍玉格子没看到角标（未写入）"
        return desc

    def _read_fw_into_stage(self, bgr, fw=None):
        """识别右侧「破雾灵视 / 风云箱子」浮层（「当前累积剩余可领 N/3」）并并入 _fw_staged。

        浮层显示的是剩余可领，任务「风云箱子」记完成度 = 上限 - 剩余（3/3 → 0/3；0/3 → 3/3）。
        返回 (fw, msg, kind)；不是浮层返回 (fw, None, "ok")；看到浮层但数字没读准不覆盖已有暂存。
        """
        if fwr is None or cv2 is None:
            return None, None, "ok"
        if fw is None:
            try:
                fw = fwr.recognize_fengyun(bgr)
            except Exception as e:
                self._diag("风云箱子识别异常：%s" % e)
                return None, None, "ok"
        if not fw or not fw.get("panel"):
            return fw, None, "ok"
        if fw.get("val") is None:
            return fw, "看到风云箱子浮层，但没读出可领数（%s）" % (fw.get("reason") or "未识别"), "warn"
        fw_max = int(fw.get("max") or 3)
        fw_remain = int(fw["val"])
        fw_done = max(0, min(fw_max, fw_max - fw_remain))
        self._fw_staged = {"val": fw_done, "max": fw_max, "remain": fw_remain}
        return fw, "风云箱子（浮层剩余可领 %d/%d → 完成度 %d/%d）" % (
            fw_remain, fw_max, fw_done, fw_max), "ok"

    def _read_bag_into_stage(self, bgr, bag=None):
        """识别包裹面板并并入 _bag_staged（资源页 → 上限/代币/货币；普通页 → 清辉寻珍玉角标 + 货币）。

        不是包裹面板时返回 (None, None)；识别到则返回 (bag, desc)。识别当前画面 / 自动读屏 / 截图共用。
        """
        if br is None or cv2 is None:
            return None, None
        if bag is None:
            try:
                bag = br.recognize_bag(bgr)
            except Exception as e:
                self._diag("包裹识别异常：%s" % e)
                bag = None
        qh = (bag or {}).get("qhxzy") or {}
        if not (bag and bag.get("panel") and (
                any(bag.get(k) for k in ("cap", "coin", "money"))
                or qh.get("count") is not None)):
            return None, None
        tab = bag.get("tab")
        prev = self._bag_staged or {}
        if tab == "res":
            self._bag_staged = {"cap": bag.get("cap") or {},
                                "coin": bag.get("coin") or {},
                                "money": bag.get("money") or {},
                                "item": dict(prev.get("item") or {})}
        else:
            # 普通页只有底部货币：合并进已有暂存，不清掉之前资源页读到的上限/代币
            m = dict(prev.get("money") or {})
            m.update(bag.get("money") or {})
            items = dict(prev.get("item") or {})
            # 普通页还能按图标找到「清辉寻珍玉」那一格并读它右下角角标（叠放数量=包裹数）
            if qh.get("count") is not None:
                old = items.get("清辉寻珍玉") or {}
                try:
                    store = int(old.get("store")) if old.get("store") is not None else 0
                except Exception:
                    store = 0
                items["清辉寻珍玉"] = {"bag": int(qh["count"]), "store": store}
            self._bag_staged = {"cap": prev.get("cap") or {},
                                "coin": prev.get("coin") or {},
                                "money": m,
                                "item": items}
        desc = self._bag_desc(bag, tab, qh)
        return bag, desc

    def _stage_frame(self, bgr, label):
        """识别整张图（分类、每一行、修炼点、指纹校验）并把结果合并进暂存。
        label 说明这张图的来源和序号（如「UID 3456 后第 2 张（第 1s）」）。

        优先顺序：
          1) 包裹页（资源代币页 / 普通页）→ 暂存到 _bag_staged，点「填入」写 role.bag；
          2) 破雾玄视浮层（风云箱子「当前累积剩余可领 N/3」）→ 暂存到 _fw_staged，
             点「填入」写日常任务「风云箱子」；
          3) 物品提示框（清辉寻珍玉「包裹/仓库：a / b」）→ 写进 _bag_staged['item']，
             点「填入」写资源·背包物品。
        三者可以和平时一样同屏（截图里既有包裹窗又挂着浮层），所以都会各读各的，不互相顶掉。
        都不是才走原来的星历任务列表识别。"""
        bgr = self._norm_res(bgr)
        # 双验（闭环）：截图左下角角色名必须 = 剪贴板 UID 对应角色，否则拦截本张不暂存
        vstate, vres = self._verify_screen_name(bgr)
        if vstate == "pass":
            uid, _ = self._target_uid_name()
            self._push("✓ 双验通过：画面左下角「%s」= UID 尾号 %s 对应角色（%.2f）" % (
                vres.get("name"), (uid or "")[-4:], vres.get("score") or 0), "ok")
        elif vstate == "mismatch":
            uid, exp = self._target_uid_name()
            self._push("✗ 角色名不符，已拦截：画面「%s」≠ UID 尾号 %s 对应「%s」（%.2f）· 本张不暂存" % (
                vres.get("name"), (uid or "")[-4:], exp or "?", vres.get("score") or 0), "err")
            return
        elif vstate == "unknown":
            vr = vres or {}
            if vr.get("name") and not vr.get("expected"):
                self._push("· 画面左下角角色名「%s」（未复制 UID，未做双验）" % vr["name"], "info")
            else:
                self._push("⚠ 角色名未能确认（最高 %.2f / 次名 %.2f %s）· 本张照常识别，请人工核对" % (
                    vr.get("score") or 0, vr.get("second") or 0, vr.get("secondName") or ""), "warn")
        # 昵称识别到了 + 左下角职业图标匹配成功 → 自动把职业写进同名角色（仅该角色 job 为空时；已有职业不判断）
        if vstate != "mismatch":
            self._auto_apply_job(vres)
        bag_msg = None
        bag, bag_msg = self._read_bag_into_stage(bgr)
        fw, fw_msg, fw_kind = self._read_fw_into_stage(bgr)
        item_msg, item_kind = None, "ok"
        if ttr is not None and cv2 is not None:
            try:
                tt = ttr.recognize_tooltip(bgr)
            except Exception as e:
                self._diag("物品提示框识别异常：%s" % e)
                tt = None
            if tt and tt.get("panel"):
                if tt.get("bag") is not None:
                    nm = tt.get("name") or "清辉寻珍玉"
                    rec = {"bag": int(tt["bag"]), "store": int(tt.get("store") or 0)}
                    self._item_staged = {"name": nm, "bag": rec["bag"], "store": rec["store"]}
                    if not self._bag_staged:
                        self._bag_staged = {"cap": {}, "coin": {}, "money": {}, "item": {}}
                    self._bag_staged.setdefault("item", {})[nm] = rec
                    item_msg = "%s（提示框）包裹 %d / 仓库 %d" % (nm, rec["bag"], rec["store"])
                else:
                    item_msg = "看到物品提示框，但「包裹/仓库」数没读全（%s）" % (tt.get("raw") or "未识别")
                    item_kind = "warn"
        msgs = [(bag_msg, "ok"), (item_msg, item_kind), (fw_msg, fw_kind)]
        live = [(m, k) for m, k in msgs if m]
        if live:
            # 手动「识别当前画面 / 剪贴板截图」同样先整体收起、识别完按「自动展开」选项处理
            self._fold_overlay_for_bag(label + "·包裹/风云")
            self._mark_round_from_bag_fw(bag=bag, fw=fw, fw_msg=fw_msg)
            if len(live) == 1:
                m, k = live[0]
                self._push(("✓ %s · 识别成功 · " % label if k == "ok" else "%s · ") + m, k)
            else:
                self._push("✓ %s · 识别成功 · " % label + " · ".join(m for m, _ in live),
                           "ok" if all(k == "ok" for _, k in live) else "warn")
            self._auto_fill_try(label, vstate, True)
            return
        r = sr.recognize(bgr, baseline=self.baseline)
        self.last_track = r.get("track") or self.last_track
        if not r.get("panel", True) or (r.get("panelCheck") or {}).get("ok") is False:
            self._push("✗ %s · 画面里没找到星历面板（特征核验没过：非星历页）· 请对准星历任务列表重新截图" % label, "warn")
            return
        if r["check"]["ok"]:
            self._auto_bag_msg = ""      # 看到星历页了：下次背包再出现（即使数值相同）重新读一次
            before_stage = json.dumps(self.staged, sort_keys=True, default=str)
            for row in r["rows"]:
                if row.get("status") == "unknown":
                    continue
                if row.get("val") is None:
                    continue
                key = row["taskId"]
                self.staged[key] = {
                    "taskId": key, "row": row["row"], "val": row["val"],
                    "max": row["max"], "conf": row["conf"], "status": row["status"],
                    "track": r.get("track") or "",
                    "seenVal": row.get("seenVal"),
                }
            self._mark_round_step("star", r.get("track") or "star")
            act = r.get("activity")
            if act is not None:
                self._last_act_bar = act
            act_txt = (" · 修炼点 %s%s" % (act, self._act_note(act))) if act is not None else ""
            self._push("✓ %s · 识别成功 · %s：%s%s" % (
                label, r["category"], self._tasks_brief(r["rows"]), act_txt), "ok")
            unc = [x for x in r["rows"] if x.get("status") == "unclaimed"]
            if unc:
                self._push("⚠ %s · 已完成未领取：%s 第 %s 行数字满额（%s）但没有「已领取」红章 → 按未完成 0 记（去游戏里点领取后重截才会算完成）" % (
                    label, r["category"], "、".join(str(x["row"]) for x in unc),
                    "、".join("%s/%s" % (x.get("seenVal"), x.get("max")) for x in unc)), "warn")
            fresh = json.dumps(self.staged, sort_keys=True, default=str) != before_stage
            self._auto_fill_try(label, vstate, fresh)
        else:
            bad = [str(x["row"]) for x in r["check"]["mismatches"]]
            self.last_mismatch_track = r.get("track") or ""
            self._push("✗ %s · 识别失败：%s 第 %s 行与基底不符 · 请对准星历页重新截图" % (
                label, r["category"], "、".join(bad)), "err")
            self.last_track = self.last_mismatch_track or self.last_track

    def _load_clip_image(self):
        """读系统剪贴板里当前的图片 → BGR ndarray（也支持复制的图片文件）。读不到返回 None。"""
        if cv2 is None or np is None:
            return None
        try:
            from PIL import ImageGrab
            im = ImageGrab.grabclipboard()
        except Exception:
            return None
        try:
            if isinstance(im, list):
                for p in im:
                    if isinstance(p, str) and os.path.isfile(p) and os.path.splitext(p)[1].lower() in (
                            ".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tif", ".tiff"):
                        arr = cv2.imdecode(np.fromfile(p, dtype=np.uint8), cv2.IMREAD_COLOR)
                        if arr is not None:
                            return arr
                return None
            if im is None:
                return None
            return cv2.cvtColor(np.array(im.convert("RGB")), cv2.COLOR_RGB2BGR)
        except Exception:
            return None

    def _fit_screenshot(self, bgr):
        """把剪贴板里的截图对齐到「游戏窗口取景」——和 capture_game_window() 的取景一致。

        - Alt+PrtSc（当前窗口）：图本身就是游戏窗口（含边框/标题栏，与 GetWindowRect 一致）→ 原样使用；
        - PrtSc（全屏）：图是整个屏幕 → 按「诛仙世界」窗口矩形裁出来，否则识别坐标全对不上；
        - 找不到游戏窗口或尺寸异常：原样返回，让识别结果自己判断（会报基线不符）。

        返回 (bgr, 说明文字)。
        """
        try:
            h, w = bgr.shape[:2]
            sct = sr._get_mss()
            mon = sct.monitors[1]
            mw, mh = int(mon["width"]), int(mon["height"])
            rect = sr._game_rect(mon)
            if not rect or mw <= 0 or mh <= 0:
                return bgr, "截图 %d×%d" % (w, h)
            # 与主屏尺寸基本一致 → 认定是全屏 PrtSc
            if abs(w - mw) <= max(4, mw * 0.02) and abs(h - mh) <= max(4, mh * 0.02):
                l, t, r, b = rect
                sx, sy = w / float(mw), h / float(mh)
                x0, y0 = max(0, int(l * sx)), max(0, int(t * sy))
                x1, y1 = min(w, int(r * sx)), min(h, int(b * sy))
                if x1 - x0 > 300 and y1 - y0 > 200:
                    return bgr[y0:y1, x0:x1].copy(), "全屏截图→裁游戏窗口 %d×%d" % (x1 - x0, y1 - y0)
            return bgr, "窗口截图 %d×%d" % (w, h)
        except Exception:
            return bgr, "截图 %d×%d" % (bgr.shape[1], bgr.shape[0])

    def _on_clip_image(self, gen=None):
        """剪贴板里出现新图片（PrtSc / Alt+PrtSc 截图、或复制的图片）：
        对齐取景 → 临时存图 → 识别整图内容 → 标注「第几张 / 第几秒」（只暂存，不写盘）。

        归属规则：最近一次命中的剪贴板 UID 为锚点（_uid_anchor_uid），截图记成「UID xxxx 后第 N 张」；
        还没复制过 UID 时也照样识别，序号用独立计数器并提示「未复制 UID，不归属角色」。
        gen 用于丢弃换 UID / 清空前的旧截图延迟任务，避免误归属到新角色。
        """
        if gen is not None and gen != getattr(self, "_auto_gen", 0):
            return
        now = time.time()
        if self._busy or self.f11_stage:
            return
        self._expire_if_stale(now)   # UID 锚点超过 CLIP_IMG_WINDOW 秒→作废，不再归到旧角色
        bgr = self._load_clip_image()
        if bgr is None:
            self._push("剪贴板里出现图片，但读取失败（格式不支持，或只在系统剪贴板历史里）", "warn")
            return
        raw_w, raw_h = bgr.shape[1], bgr.shape[0]
        bgr, how = self._fit_screenshot(bgr)
        self._busy = True
        try:
            if self._uid_anchor_uid:
                self._uid_anchor_seq += 1
                seq, el = self._uid_anchor_seq, max(0, int(now - self._uid_anchor_ts))
                path = self._save_uid_shot(bgr, self._uid_anchor_uid, seq, el, prefix="clip")
                label = "剪贴板截图 · UID %s 后第 %d 张（第 %ds）" % (self._uid_anchor_uid[-4:], seq, el)
            else:
                self._shot_n += 1
                path = self._save_uid_shot(bgr, "", self._shot_n, None, prefix="shot")
                label = "剪贴板截图 #%d（未复制 UID）" % self._shot_n
            self._stage_frame(bgr, label)
        except Exception as e:
            self._push("剪贴板截图识别失败：%s" % e, "err")
        finally:
            self._busy = False

    def _do_capture(self):
        now = time.time()
        if now - self._last_hotkey_at < DEBOUNCE_MS / 1000.0:
            return
        self._last_hotkey_at = now
        if not self.window_active or now - self.window_start > WINDOW_SEC:
            self.window_active = True
            self.window_start = now
            self.count = 0
            self.staged = {}
            self.bound_uid, self.bound_name, self.last_group_uid = "", "", ""
            self._push("已开启 60 秒采集窗口 · 按一次键手动截一张、识别整图内容，结果只存内存，按 F9 才写入", "info")
        self.count += 1
        n = self.count
        roles = self._roles()
        uid_map = {r["uid"]: r for r in roles if r["uid"]}

        uid = self.last_uid or self._uid_anchor_uid
        if uid and uid != self.last_group_uid:
            role = uid_map.get(uid)
            if role:
                self.bound_uid, self.bound_name, self.last_group_uid = uid, role["name"], uid
                self._push("已绑定 %s（UID 尾号 %s）" % (role["name"], uid[-4:]), "ok")
            else:
                self._push("UID 尾号 %s 未匹配存档角色，先按 F10 绑定" % uid[-4:], "warn")

        self._busy = True
        try:
            bgr = self._capture_frame()
            if bgr is None:
                self._busy = False
                return
            # 手动截图标注：归属哪个 UID、是这个 UID 被读到之后的第几张、第几秒
            shot_uid = self.bound_uid or (self._uid_anchor_uid if self._uid_anchor_uid == uid else "")
            label = "第 %d 次录入" % n
            if shot_uid:
                if self._uid_anchor_uid != shot_uid:
                    self._uid_anchor_uid, self._uid_anchor_ts, self._uid_anchor_seq = shot_uid, now, 0
                self._uid_anchor_seq += 1
                seq, el = self._uid_anchor_seq, max(0, int(now - self._uid_anchor_ts))
                path = self._save_uid_shot(bgr, shot_uid, seq, el)
                label = "UID %s 后第 %d 张（第 %ds）" % (shot_uid[-4:], seq, el)
                if path:
                    label += " · 图 %s" % os.path.basename(path)
            self._stage_frame(bgr, label)
        except Exception as e:
            self._push("采集失败：%s" % e, "err")
        finally:
            self._busy = False

    def _do_reset(self):
        if self.f11_stage:
            self.f11_stage = None
            self._push("已取消 F11 任务匹配", "info")
        n = len(self.staged)
        bag = getattr(self, "_bag_staged", None)
        nb = (len(bag.get("cap") or {}) + len(bag.get("coin") or {}) + len(bag.get("money") or {})
              + len(bag.get("item") or {})) if bag else 0
        dl = self._daily_payload()
        nw = len(dl or [])
        if (n or nb or nw) and self.bound_uid:
            payload = {
                "roleUid": self.bound_uid,
                "roleName": self.bound_name,
                "rows": list(self.staged.values()),
                "week": time.strftime("%Y-W%W", time.localtime()),
            }
            if nb:
                payload["bag"] = bag
            if nw:
                payload["daily"] = dl
            self.applyStaged.emit(json.dumps(payload, ensure_ascii=False))
            self._push("✓ 重置 · 已提交 %s 的 %d 项（只更新录入项）· 计时归零" % (self.bound_name, n + nb + nw), "ok")
        elif n or nb or nw:
            self._push("⚠ 重置 · %d 项暂存未绑定 UID，已作废，未写入" % (n + nb + nw), "err")
        else:
            self._push("重置 · 无暂存内容，计时归零", "info")
        self.window_active = False
        self.window_start = 0.0
        self.count = 0
        self.staged = {}
        self._bag_staged = None
        self._fw_staged = None
        self._item_staged = None
        self.bound_uid, self.bound_name, self.last_group_uid = "", "", ""
        self._last_clip = ""    # 清内部快照，不碰系统剪贴板（除非用户另开了选项）
        if self.win.cfg.get("clearClipboardOnF9"):
            try:
                QApplication.clipboard().clear()
            except Exception:
                pass

    def _norm_res(self, bgr):
        """2K/4K 截图先等比缩到 1920 宽再识别（所有模板/阈值都按 1920 宽标定，见 README）。"""
        try:
            h, w = bgr.shape[:2]
            if w > 2200:
                nh = int(round(h * 1920.0 / w))
                return cv2.resize(bgr, (1920, nh), interpolation=cv2.INTER_AREA)
        except Exception:
            pass
        return bgr

    def _read_class_icon(self, bgr):
        """左下角职业（门派）图标识别（独立于昵称；模块缺失 / 异常返回 None）。"""
        if clsr is None or bgr is None:
            return None
        try:
            return clsr.read_class(bgr)
        except Exception as e:
            self._diag("职业图标识别异常：%s" % e)
            return None

    def _role_by_name(self, name):
        """按角色名在存档里找唯一角色（没有 / 同名多个返回 None）。"""
        if not name:
            return None
        hits = [r for r in self._roles() if r.get("name") == name]
        return hits[0] if len(hits) == 1 else None

    def _auto_apply_job(self, vres):
        """昵称识别成功 + 职业图标匹配成功 → 通知网页把职业写进同名角色。

        只在角色「还没有职业」时启动 / 写入：已有职业的角色不判断图标、也绝不覆盖；
        且要求存档里同名角色唯一、当前归属 UID 不与角色 UID 冲突，防串号。
        """
        if not vres or not vres.get("name"):
            return None
        job = vres.get("job")
        if not job:
            return None
        hits = [r for r in self._roles() if r.get("name") == vres.get("name")]
        if len(hits) != 1:
            return None
        role = hits[0]
        if (role.get("job") or "").strip():
            return None
        uid, _ = self._target_uid_name()
        if uid and role.get("uid") and role["uid"] != uid:
            return None
        rid = role.get("id") or ""
        last = getattr(self, "_job_sent", {}).get(rid)
        now = time.time()
        if last and last[0] == job and now - last[1] < 8:
            return None
        self._job_sent[rid] = (job, now)
        payload = {"roleId": rid, "roleName": role.get("name") or "",
                   "name": vres.get("name"), "job": job,
                   "score": round(float(vres.get("jobScore") or 0), 3),
                   "color": round(float(vres.get("jobColor") or 0), 3),
                   "src": "name"}
        self.roleJob.emit(json.dumps(payload, ensure_ascii=False))
        self._push("✓ 昵称「%s」自动匹配职业：%s（图标 %.2f）→ 写入角色 %s" % (
            vres.get("name"), job, float(vres.get("jobScore") or 0), role.get("name") or ""), "ok")
        return payload

    def _verify_screen_name(self, bgr):
        """左下角角色名 ↔ 剪贴板 UID 对应角色 双验（闭环）；角色还没有职业时才读左下角职业图标。

        返回 (state, res)：state = pass（一致）/ mismatch（不符，应拦截）/
        unknown（读不准或没有期望名）/ absent（画面里没有角色名区域）/ off（模块缺失）。
        res 里附带职业结果：job（匹配到的职业或 None）/ jobScore / jobColor / jobBox；
        角色已有职业时不读图标，带 jobSkipped=True / jobExisting=已有职业 / jobSkipReason。
        """
        if nmr is None or bgr is None:
            return "off", None
        try:
            cands = [r.get("name") for r in self._roles() if r.get("name")]
            uid, exp = self._target_uid_name()
            if self.last_nick:
                cands.append(self.last_nick)
            if exp:
                cands.append(exp)
            if not cands:
                res = {"state": "absent", "name": None, "expected": exp or None,
                       "uid": uid, "at": time.time()}
            else:
                res = nmr.recognize_name(bgr, cands, expected=exp or None)
                res["uid"] = uid
                res["at"] = time.time()
            # 职业匹配只在「角色无职业」时启动：角色已有职业 → 连图标都不读、不判断、不覆盖
            res["jobSkipped"] = False
            res["jobSkipReason"] = ""
            res["jobExisting"] = ""
            role = self._role_by_name(res.get("name"))
            cls = None
            if role is not None and (role.get("job") or "").strip():
                res["jobSkipped"] = True
                res["jobSkipReason"] = "已有职业"
                res["jobExisting"] = (role.get("job") or "").strip()
            elif role is None:
                res["jobSkipped"] = True
                res["jobSkipReason"] = "无对应角色" if res.get("name") else "昵称未匹配"
            else:
                cls = self._read_class_icon(bgr)
            if cls:
                res["job"] = cls.get("job")
                res["jobScore"] = cls.get("score") or 0
                res["jobColor"] = cls.get("color") or 0
                res["jobBox"] = cls.get("box")
                res["jobReason"] = cls.get("reason") or ""
            self.name_check = res
            return res.get("state") or "unknown", res
        except Exception as e:
            self._diag("角色名双验异常：%s" % e)
            return "unknown", None

    def _target_uid_name(self):
        """当前归属：独立 UID 容器 → 已绑定 UID → UID 锚点 → 剪贴板查库命中的 auto_role。
        清空系统剪贴板不会动 _active_uid，因此换 UID 后的自动读屏/自动填入始终有明确归属。
        """
        role = self.auto_role or {}
        uid = (getattr(self, "_active_uid", "") or self.bound_uid
               or self._uid_anchor_uid or (role.get("uid") or ""))
        name = (getattr(self, "_active_name", "") or self.bound_name
                or (role.get("name") or ""))
        return uid, name

    def _staged_payload(self, uid, name, auto=False):
        """暂存 → 写入负载（网页 onZxApplyStaged 的结构）。rows 按 taskId 排序，保证签名稳定。"""
        rows = sorted(self.staged.values(), key=lambda r: str(r.get("taskId")))
        bag = getattr(self, "_bag_staged", None)
        dl = self._daily_payload()
        payload = {
            "roleUid": uid, "roleName": name,
            "rows": rows,
            "week": time.strftime("%Y-W%W", time.localtime()),
            "at": int(time.time() * 1000),   # 本次识别写入的时间（毫秒）：网页据此给 data.zxMeta 记时间戳
        }
        if auto:
            payload["auto"] = True
        if bag and any(bag.get(k) for k in ("cap", "coin", "money", "item")):
            payload["bag"] = bag
        if dl:
            payload["daily"] = dl
        return payload

    def _auto_fill_try(self, label, vstate, fresh):
        """自动填入（剪贴板截图路径专用）：识别成功且全部守卫通过后直接写入 data.json。

        守卫（任一不满足都只保留暂存，等人工「填入 / 提交暂存」）：
          1) 开关 autoFill 打开，且本次截图确实识别/更新了内容；
          2) 左下角角色名双验 state == "pass"（未复制 UID / 未确认角色名 → 不写）；
          3) 周常行置信度全部 >= 0.75（低置信不猜、不写）；
          4) 归属 UID 存在；负载签名与上次自动填入不同（相同内容不重复写）。
        另外网页端只写「真正变化的项」，值没变就不落盘（幂等）。
        """
        if not fresh or not self.win.cfg.get("autoFill", True):
            return False
        n = len(self.staged)
        bag = getattr(self, "_bag_staged", None) or {}
        nb = sum(len(bag.get(k) or {}) for k in ("cap", "coin", "money", "item"))
        nw = len(self._daily_payload() or [])
        if not n and not nb and not nw:
            return False
        if vstate != "pass":
            self._push("自动填入已跳过：%s 未通过角色名双验（未复制 UID 或角色名不确定），内容仍暂存，请核对后手动填入" % label, "warn")
            return False
        low = [k for k, v in self.staged.items() if float(v.get("conf") or 0) < 0.75]
        if low:
            self._push("自动填入已跳过：%d 行周常置信度低于 0.75（%s），内容仍暂存，请核对后手动填入" % (
                len(low), "、".join(str(x) for x in sorted(low))), "warn")
            return False
        uid, name = self._target_uid_name()
        if not uid:
            self._push("自动填入已跳过：没有可归属的 UID（%d 项暂存未写入）" % (n + nb + nw), "err")
            return False
        payload = self._staged_payload(uid, name, auto=True)
        sig = self._payload_sig(payload)
        if sig == self._auto_last_sig:
            # 同一组值再截一次：不重复写盘，清掉暂存避免托盘/悬浮窗误触
            self.staged = {}
            self._bag_staged = None
            self._fw_staged = None
            self._item_staged = None
            self._push("自动填入：与原值相同，已跳过（未重复写盘）", "info")
            self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))
            return False
        self._auto_last_sig = sig
        return self._write_staged("自动填入")

    @staticmethod
    def _payload_sig(payload):
        """自动填入负载签名：去掉每次都变的 at（毫秒时间戳），相同内容才判重。"""
        p = dict(payload or {})
        p.pop("at", None)
        return hashlib.md5(json.dumps(p, ensure_ascii=False, sort_keys=True).encode("utf-8")).hexdigest()

    def _write_staged(self, verb="填入", role_id=None):
        """把暂存里的周常任务 / 包裹资源 / 风云箱子 / 物品提示框写入角色（经网页原写入路径），成功后清空暂存。

        role_id 为空：写到当前 UID 对应角色（悬浮窗「填入」/ 托盘「提交」/ 自动填入）；
        role_id 非空：写到网页下拉框所选角色（读屏页「回填到所选角色」，与悬浮窗「填入」同一条写入路径）。
        """
        uid, name = self._target_uid_name()
        role_id = str(role_id or "").strip()
        n = len(self.staged)
        bag = getattr(self, "_bag_staged", None)
        nb = 0
        if bag:
            nb = (len(bag.get("cap") or {}) + len(bag.get("coin") or {}) + len(bag.get("money") or {})
                  + len(bag.get("item") or {}))
        dl = self._daily_payload()
        nw = len(dl or [])
        if not n and not nb and not nw:
            self._push("%s失败：暂存为空，先复制 UID 后按 PrtSc / Alt+PrtSc 截图识别" % verb, "warn")
            return False
        if not uid and not role_id:
            self._push("%s失败：还没复制到库内 UID（%d 项暂存未写入）" % (verb, n + nb + nw), "err")
            return False
        payload = self._staged_payload(uid, name, auto=(verb == "自动填入"))
        if role_id:
            payload["roleId"] = role_id
            for r in self._roles():
                if r.get("id") == role_id and r.get("name"):
                    payload["roleName"] = r["name"]
                    break
        self.applyStaged.emit(json.dumps(payload, ensure_ascii=False))
        who = (payload.get("roleName") if role_id else "") or name or (("尾号 " + uid[-4:]) if uid else "所选角色")
        if n:
            note = self._act_note(getattr(self, "_last_act_bar", None))
            self._push("✓ %s成功：%s 周常任务 %d 项（已保存）%s" % (verb, who, n, note), "ok")
        if nb:
            self._push("✓ %s成功：%s 包裹资源 %d 项（已保存）" % (verb, who, nb), "ok")
        if nw:
            fw = getattr(self, "_fw_staged", None) or {}
            if fw.get("remain") is not None:
                self._push("✓ %s成功：%s 日常「风云箱子」完成度 %s/%s（浮层剩余可领 %s/%s · 已保存）" % (
                    verb, who, fw.get("val"), fw.get("max") or 3, fw.get("remain"), fw.get("max") or 3), "ok")
            else:
                self._push("✓ %s成功：%s 日常「风云箱子」完成度 %s/%s（已保存）" % (
                    verb, who, fw.get("val"), fw.get("max") or 3), "ok")
        self.staged = {}
        self._bag_staged = None
        self._fw_staged = None
        self._item_staged = None
        self.window_active = False
        self.window_start = 0.0
        self.count = 0
        # 不清 _last_clip：剪贴板里可能还是这次复制的 UID，清了会在下一次轮询被当成「重新复制」再触发一遍绑定
        self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))
        return True

    # ---- 读屏页「识别当前画面 / 识别资源」：识别结果并入暂存 + 自动填入 ----

    def _scan_rows(self, res):
        """把「识别当前画面 / 识别资源」的返回整理成可写入的暂存行。

        整页不可信时返回空列表：没找到星历面板（panel=False / error=no_panel）、
        指纹与基底不符（check.ok=False，任务名可能改过）、行没有数值或状态存疑（status=unknown）。
        """
        if not res or res.get("error") == "no_panel" or res.get("panel") is False:
            return []
        if (res.get("panelCheck") or {}).get("ok") is False:
            return []          # 多特征核验没过（标题/页签/分类卡/行底色/行状态）→ 整页不采信
        if not (res.get("check") or {}).get("ok", True):
            return []
        out = []
        for row in res.get("rows") or []:
            if row.get("val") is None or row.get("status") == "unknown":
                continue
            out.append({
                "taskId": row.get("taskId"), "row": row.get("row"), "val": row.get("val"),
                "max": row.get("max"), "conf": row.get("conf"), "status": row.get("status"),
                "track": row.get("track") or res.get("track") or "",
                "seenVal": row.get("seenVal"),
            })
        return [x for x in out if x.get("taskId")]

    def stage_scan(self, res, label="识别当前画面"):
        """读屏页「识别当前画面 / 识别资源」识别完：把这一帧并入暂存（字段与剪贴板截图路径一致）。

        并入后：① 读屏页「回填到所选角色」/ 托盘「提交暂存」/ 悬浮窗「填入」都会带上这一帧；
        ② autoFill 开着时由网页回调 auto_fill_scan 直接写入。没识别到 / 不可信时不并入，返回 0。
        """
        rows = self._scan_rows(res)
        if not rows:
            return 0
        added = 0
        for r in rows:
            if self.staged.get(r["taskId"]) != r:
                self.staged[r["taskId"]] = r
                added += 1
        self.last_track = res.get("track") or self.last_track
        act = res.get("activity")
        if act is not None:
            self._last_act_bar = act
        if added:
            self._push("%s：%s 周常 %d 行已并入暂存（自动填入%s）" % (
                label, res.get("category") or "星历", len(rows),
                "开启，正在写入" if self.win.cfg.get("autoFill", True) else "未开启，需手动回填"), "info")
        self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))
        return added

    def auto_fill_scan(self, role_id="", label="识别当前画面"):
        """「识别当前画面 / 识别资源 / 自动读屏」识别完自动填入（cfg autoFill 开时由网页 / 定时器触发）。

        与剪贴板截图路径的 _auto_fill_try 共用 _write_staged（周常 + 风云箱子 + 包裹资源 + 物品提示框
        + 撤销快照 + zxMeta 时间戳，写「当前周 / 今天」）。守卫：
          1) 开关 autoFill 打开，且暂存里有内容（stage_scan / 自动读屏已并入）；
          2) 周常行置信度全部 >= 0.75（低置信不猜、整批不自动写，仍留暂存等人工）；
          3) 目标角色：role_id（网页所选 / 当前角色）优先，其次当前 UID 对应角色；都没有则跳过。
        """
        if not self.win.cfg.get("autoFill", True):
            return False
        rid = str(role_id or "").strip()
        n = len(self.staged)
        bag = getattr(self, "_bag_staged", None) or {}
        nb = sum(len(bag.get(k) or {}) for k in ("cap", "coin", "money", "item"))
        nw = len(self._daily_payload() or [])
        if not n and not nb and not nw:
            return False
        if rid and not any(r.get("id") == rid for r in self._roles()):
            self._push("自动填入已跳过（%s）：目标角色不存在（已删除 / 换了存档？），%d 项仍暂存" % (label, n + nb + nw), "warn")
            return False
        uid, name = self._target_uid_name()
        if not rid and not uid:
            self._push("自动填入已跳过（%s）：没有目标角色（未选角色且未绑定 UID），%d 项仍暂存" % (label, n + nb + nw), "warn")
            return False
        if not rid and not any(r.get("uid") == uid for r in self._roles()):
            self._push("自动填入已跳过（%s）：此 UID 尾号 %s 未绑定昵称，需要复制昵称（%d 秒内）绑定后再重新复制 UID，%d 项仍暂存" % (
                label, uid[-4:], PAIR_SEC, n + nb + nw), "warn")
            return False
        low = [k for k, v in self.staged.items() if float(v.get("conf") or 0) < 0.75]
        if low:
            self._push("自动填入已跳过（%s）：%d 行周常置信度低于 0.75（%s），内容仍暂存，请核对后手动回填" % (
                label, len(low), "、".join(str(x) for x in sorted(low))), "warn")
            return False
        payload = self._staged_payload(uid, name, auto=True)
        if rid:
            payload["roleId"] = rid
            for r in self._roles():
                if r.get("id") == rid and r.get("name"):
                    payload["roleName"] = r["name"]
                    break
        sig = self._payload_sig(payload)
        if sig == self._auto_last_sig:
            # 与上次自动填入完全相同：不重复写盘，清掉暂存避免托盘 / 悬浮窗误触
            self.staged = {}
            self._bag_staged = None
            self._fw_staged = None
            self._item_staged = None
            self._push("自动填入：与原值相同，已跳过（未重复写盘）", "info")
            self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))
            return False
        self._auto_last_sig = sig
        return self._write_staged("自动填入", role_id=rid or None)

    def commit_staged(self):
        """托盘「提交暂存」：把暂存写入当前 UID 对应角色。"""
        self._write_staged("提交")

    def commit_from_overlay(self):
        """悬浮窗顶部 UID 后面的「填入」按钮：把暂存写入当前 UID 对应角色。"""
        self._write_staged("填入")

    def commit_to_role(self, role_id):
        """读屏页「回填到所选角色」：把暂存写入下拉框所选角色。

        与悬浮窗「填入」走同一条 _write_staged 路径（周常 + 风云箱子 + 包裹资源 + 物品提示框 +
        撤销快照 + zxMeta 时间戳），只是目标角色改用网页传过来的 roleId；不发 clearStaged 另清一次。
        """
        rid = str(role_id or "").strip()
        if not rid:
            self._push("回填失败：没有选择目标角色", "warn")
            return False
        return self._write_staged("回填", role_id=rid)

    def clear_staged(self, note=""):
        """网页「回填到所选角色」写完后清空暂存（不写盘、不动悬浮窗顶部角色栏）。
        保留 UID 锚点与 bound_uid，继续截图还会归到同一个 UID。"""
        n = len(self.staged)
        self.staged = {}
        self._bag_staged = None
        self._item_staged = None
        self.window_active = False
        self.window_start = 0.0
        self.count = 0
        self._push("已清空暂存（%d 项已由读屏页回填）%s" % (n, (" · " + note) if note else ""), "info")
        self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))

    def _do_bind(self):
        uid, nick = self.last_uid, self.last_nick
        t_uid, t_nick = self.last_uid_ts, self.last_nick_ts
        if not uid or not nick:
            miss = []
            if not uid:
                miss.append("UID")
            if not nick:
                miss.append("昵称")
            self._push("⚠ 绑定：剪贴板缺少 %s，请分别复制同一角色的 UID 与昵称" % "、".join(miss), "warn")
            return
        gap = abs(t_uid - t_nick)
        if gap > PAIR_SEC:
            self._push("✗ 绑定拒绝：UID 与昵称间隔 %ds > %ds，请重新复制同一角色" % (int(gap), PAIR_SEC), "err")
            return
        roles = self._roles()
        hits = [r for r in roles if r["name"] == nick]
        if not hits:
            self._push("✗ 绑定失败：昵称「%s」未匹配存档角色，请先在编辑建同名角色" % nick, "err")
            return
        if len(hits) > 1:
            self._push("✗ 绑定失败：昵称「%s」有 %d 个同名角色，请先在界面区分" % (nick, len(hits)), "err")
            return
        role = hits[0]
        if role["uid"] and role["uid"] != uid:
            self._push("✗ 绑定失败：%s 已绑定其他 UID，请先清空其 uid" % nick, "err")
            return
        other = [r for r in roles if r["uid"] == uid and r["id"] != role["id"]]
        if other:
            self._push("✗ 绑定失败：UID 尾号 %s 已绑定 %s，禁止一号两绑" % (uid[-4:], other[0]["name"]), "err")
            return
        self.bindRole.emit(json.dumps({"uid": uid, "roleId": role["id"], "name": nick}, ensure_ascii=False))
        self._push("✓ 绑定成功：%s ↔ 尾号 %s（间隔 %ds，待写盘）" % (nick, uid[-4:], int(gap)), "ok")

    # ------------------------------------------------------------ 页面「任务匹配」人工交互模式
    def startMatchMode(self):
        """读屏页点「任务匹配」：停掉其它识别/自动读屏、清空剪贴板，进入等 Alt+PrtSc 截图状态。"""
        if getattr(self, "_add_role_mode", False):
            self._push("任务匹配：请先关闭「添加角色」弹窗再进入匹配模式", "warn")
            return
        self._stop_unbound_timer()
        self._round_expand_timer.stop()
        self._bag_fold_timer.stop()
        self._auto_gen = getattr(self, "_auto_gen", 0) + 1   # 作废在途的扫描/截图回调
        self._auto_pending = False
        self.f11_stage = None
        self._match_mode = True
        self._match_last = None
        cleared = clear_system_clipboard()
        self._last_clip = ""
        try:
            seq = int(clipboard_probe().get("seq") or 0)
            if seq:
                self._last_clip_seq = seq
                self._last_clip_img_seq = seq   # 进入模式时的序号变化不触发旧截图
        except Exception:
            pass
        self._sync_auto_timer()
        try:
            self.overlay.set_banner("", "", "任务匹配模式：切到游戏目标分类页，按 Alt+PrtSc 截图")
        except Exception:
            pass
        self._push("任务匹配已开启：其它识别/截图暂停、系统剪贴板已清空%s。请切到游戏目标分类页按 Alt+PrtSc 截图，自动计算逐行特征后人工匹配" % (
            "" if cleared else "（剪贴板被占用，仅清程序缓存）"), "info")
        self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))

    def cancelMatchMode(self):
        """退出「任务匹配」模式：清掉本次匹配截图，恢复正常读屏流程。"""
        self._match_mode = False
        self.f11_stage = None
        self._auto_gen = getattr(self, "_auto_gen", 0) + 1
        clear_system_clipboard()
        self._last_clip = ""
        try:
            seq = int(clipboard_probe().get("seq") or 0)
            if seq:
                self._last_clip_seq = seq
                self._last_clip_img_seq = seq
        except Exception:
            pass
        self._sync_auto_timer()
        try:
            self.overlay.set_banner("", "", "")
        except Exception:
            pass
        self._push("已退出任务匹配模式，恢复正常读屏（请重新复制 UID）", "info", False)
        self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))

    def _on_match_clip_image(self, gen=None):
        """匹配模式收到 Alt+PrtSc / PrtSc 截图：本地计算逐行笔画指纹 → 推给页面做人工匹配。"""
        if not getattr(self, "_match_mode", False):
            return
        if gen is not None and gen != getattr(self, "_auto_gen", 0):
            return
        if self._busy:
            return
        bgr = self._load_clip_image()
        if bgr is None:
            self._push("任务匹配：剪贴板图片读取失败，请重新按 Alt+PrtSc 截图", "err")
            return
        bgr, how = self._fit_screenshot(bgr)
        self._busy = True
        try:
            image = sr.normalize(bgr)
            idx, _ = sr._selected_cat(image, 1, 1)
            if 0 <= idx < len(sr.TRACKS):
                tid = sr.TRACKS[idx][1]
            else:
                tid = self.last_mismatch_track or self.last_track or "zx"
                self._push("任务匹配：未识别到左侧分类高亮，暂按「%s」提取特征；请确认游戏停在星历分类页" % (
                    sr.TRACK_BY_ID.get(tid, ("未知",))[0]), "warn")
            base_rows = (self.baseline.get("tracks", {}).get(tid) or {}).get("rows", [])
            payload = sr.capture_fingerprints(bgr, tid, base_rows)
            if not payload:
                self._push("任务匹配：特征计算失败，请重新截图", "err")
                return
            payload["source"] = "alt+PrtSc"
            payload["how"] = how
            payload["stage"] = "captured"
            self._match_last = payload
            changed = sum(1 for x in payload["rows"] if x.get("changed"))
            self.matchReady.emit(json.dumps(payload, ensure_ascii=False))
            self._push("✓ 任务匹配截图已加载（%s · %s）：%d 行，与基底不一致 %d 行 · 请在页面按行人工匹配" % (
                how, payload["category"], len(payload["rows"]), changed), "ok")
        except Exception as e:
            self._push("任务匹配特征计算失败：%s" % e, "err")
        finally:
            self._busy = False

    def importMatch(self, text):
        """AI / 本地计算回填入口：接收 {track, rows:[{row, taskId, name, max, fp?}]}，合并最近一次抓图的指纹后推给人工确认表。"""
        if not getattr(self, "_match_mode", False):
            self._push("任务匹配：请先点「任务匹配」并截图，再导入匹配结果", "warn")
            return
        try:
            obj = json.loads(text)
        except (ValueError, TypeError):
            self._push("任务匹配：导入的 JSON 格式不正确", "err")
            return
        last = self._match_last or {}
        tid = obj.get("track") or last.get("track") or (self.last_mismatch_track or self.last_track or "zx")
        if tid not in sr.TRACK_BY_ID:
            self._push("任务匹配：未知分类 %s" % tid, "err")
            return
        base = dict(last)
        base.update({"track": tid, "category": sr.TRACK_BY_ID[tid][0], "stage": "imported"})
        src_rows = list(last.get("rows") or [])
        if not src_rows:
            src_rows = (self.baseline.get("tracks", {}).get(tid) or {}).get("rows", [])
        by_row = {int(r.get("row")): r for r in (obj.get("rows") or []) if r.get("row") is not None}
        rows = []
        for i, r in enumerate(src_rows):
            n = i + 1
            item = dict(r)
            item.update({"row": n, "fpHex": r.get("fpHex") or r.get("fp") or ""})
            upd = by_row.get(n)
            if upd:
                for k in ("taskId", "name", "max"):
                    if k in upd and upd[k] not in (None, ""):
                        item[k] = upd[k]
                        if k in ("name", "max"):
                            item["imported" + k.capitalize()] = upd[k]
            rows.append(item)
        base["rows"] = rows
        self.matchReady.emit(json.dumps(base, ensure_ascii=False))
        self._push("任务匹配：已导入 %d 行匹配建议，请人工核对后点「确定保存更改」" % len(by_row), "ok", False)

    def _do_match(self):
        if not self.f11_stage:
            tid = self.last_mismatch_track or self.last_track or "zx"
            cat = sr.TRACK_BY_ID.get(tid, sr.TRACKS[0])[0]
            self.f11_stage = {"track": tid, "category": cat}
            self._push("F11 任务匹配：请切换到「%s」页面，完成后再按 F11 截图" % cat, "warn")
            return
        tid = self.f11_stage["track"]
        cat = self.f11_stage["category"]
        self._busy = True
        try:
            bgr = self._capture_frame()
            if bgr is None:
                self._busy = False
                return
            image = sr.normalize(bgr)
            idx, _ = sr._selected_cat(image, 1, 1)
            got = sr.TRACKS[idx][1] if 0 <= idx < len(sr.TRACKS) else ""
            if got != tid:
                self._push("✗ 当前是「%s」页，不是「%s」页，请切换后重按 F11" % (
                    sr.TRACK_BY_ID.get(got, ("未知",))[0], cat), "err")
                return
            base_rows = (self.baseline.get("tracks", {}).get(tid) or {}).get("rows", [])
            payload = sr.capture_fingerprints(bgr, tid, base_rows)
            self.matchReady.emit(json.dumps(payload, ensure_ascii=False))
            changed = sum(1 for x in payload["rows"] if x["changed"])
            self.f11_stage = None
            self._push("✓ 截图成功 · %s %d 行，差异 %d 行 · 请在读屏页确认并保存" % (
                cat, len(payload["rows"]), changed), "ok")
        except Exception as e:
            self._push("F11 截图失败：%s" % e, "err")
        finally:
            self._busy = False

    @pyqtSlot(str)
    def saveMatch(self, text):
        """网页确认保存后调用：同步更新基线指纹与版本号。"""
        try:
            obj = json.loads(text)
        except (ValueError, TypeError):
            return
        tid = obj.get("track")
        if tid not in sr.TRACK_BY_ID:
            return
        rows = obj.get("rows", [])
        self.baseline.setdefault("tracks", {})
        ver = int(self.baseline.get("version", 0)) + 1
        self.baseline["version"] = ver
        self.baseline["updatedAt"] = time.strftime("%Y-%m-%d %H:%M:%S")
        self.baseline["tracks"][tid] = {
            "name": sr.TRACK_BY_ID[tid][0],
            "rows": [{
                "fp": r.get("fp", ""), "taskId": r.get("taskId", ""),
                "name": r.get("name", ""), "max": int(r.get("max") or 1),
            } for r in rows],
        }
        backup = self._backup_baseline(self.baseline, tid)
        sr.save_baseline(self.baseline_path, self.baseline)
        self.last_mismatch_track = ""
        self._push("✓ 基线已更新 v%d · %s %d 行 · 编辑页任务已同步保存%s" % (
            ver, sr.TRACK_BY_ID[tid][0], len(rows),
            (" · 旧档已留：" + backup["file"]) if backup else ""), "ok")
        self._match_last = None
        self.listBaselineBackups()
        if getattr(self, "_match_mode", False):
            self.cancelMatchMode()

    # ------------------------------------------------------------ 基线旧档（保存前自动留档 + 回滚）
    def _backup_dir(self):
        return os.path.join(os.path.dirname(os.path.abspath(self.baseline_path)), BASELINE_BACKUP_DIR)

    def _baseline_changes(self, old, new):
        """对比两份基底的版本/分类/逐行任务名、上限、指纹，产出可读改动摘要。"""
        out = []
        ov, nv = old.get("version", 0), new.get("version", 0)
        if ov != nv:
            out.append("基线版本 v%s → v%s" % (ov, nv))
        ot, nt = old.get("tracks", {}) or {}, new.get("tracks", {}) or {}
        for tid in sorted(set(list(ot.keys()) + list(nt.keys()))):
            orows = (ot.get(tid) or {}).get("rows", []) or []
            nrows = (nt.get(tid) or {}).get("rows", []) or []
            cat = sr.TRACK_BY_ID.get(tid, (tid,))[0]
            for i in range(max(len(orows), len(nrows))):
                a = orows[i] if i < len(orows) else {}
                b = nrows[i] if i < len(nrows) else {}
                parts = []
                if a.get("taskId") != b.get("taskId"):
                    parts.append("任务 %s→%s" % (a.get("taskId") or "—", b.get("taskId") or "—"))
                if a.get("name") != b.get("name"):
                    parts.append("名称「%s」→「%s」" % (a.get("name") or "", b.get("name") or ""))
                if a.get("max") != b.get("max"):
                    parts.append("上限 %s→%s" % (a.get("max"), b.get("max")))
                if a.get("fp") != b.get("fp"):
                    parts.append("指纹已更新")
                if parts:
                    out.append("%s 第 %d 行：%s" % (cat, i + 1, "、".join(parts)))
        return out

    def _backup_baseline(self, new_baseline, track):
        """写入新基线前，把旧 baseline.json + 当时的 data.json 快照存成一份带时间戳的旧档。"""
        try:
            if not os.path.isfile(self.baseline_path):
                return None
            with open(self.baseline_path, "r", encoding="utf-8") as f:
                old = json.load(f)
            if not isinstance(old, dict):
                return None
            changes = self._baseline_changes(old, new_baseline or {})
            if not changes:
                return None
            d = self._backup_dir()
            os.makedirs(d, exist_ok=True)
            stamp = time.strftime("%Y%m%d_%H%M%S")
            name = "baseline_v%s_%s.json" % (old.get("version", 0), stamp)
            path = os.path.join(d, name)
            k = 2
            while os.path.exists(path):
                path = os.path.join(d, "baseline_v%s_%s_%d.json" % (old.get("version", 0), stamp, k))
                k += 1
            data_snap = None
            try:
                if os.path.isfile(self.data_path):
                    with open(self.data_path, "r", encoding="utf-8") as f:
                        data_snap = json.load(f)
            except (OSError, ValueError):
                data_snap = None
            rec = {
                "at": time.strftime("%Y-%m-%d %H:%M:%S"),
                "oldVersion": old.get("version", 0),
                "newVersion": (new_baseline or {}).get("version", 0),
                "track": track,
                "reason": "任务匹配保存",
                "changes": changes,
                "baseline": old,
                "dataSnapshot": data_snap,
            }
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(rec, f, ensure_ascii=False)
            os.replace(tmp, path)
            files = sorted([x for x in os.listdir(d) if x.endswith(".json")],
                           key=lambda x: os.path.getmtime(os.path.join(d, x)))
            for x in files[:-MAX_BASELINE_BACKUPS]:
                try:
                    os.remove(os.path.join(d, x))
                except OSError:
                    pass
            return {"file": os.path.basename(path), "at": rec["at"], "changes": changes}
        except (OSError, ValueError) as e:
            self._push("任务匹配旧档保存失败：%s" % e, "warn")
            return None

    def _backup_items(self):
        d = self._backup_dir()
        if not os.path.isdir(d):
            return []
        out = []
        for name in sorted(os.listdir(d), reverse=True):
            if not name.endswith(".json"):
                continue
            p = os.path.join(d, name)
            try:
                with open(p, "r", encoding="utf-8") as f:
                    r = json.load(f)
                out.append({
                    "file": name, "at": r.get("at", ""),
                    "oldVersion": r.get("oldVersion", 0), "newVersion": r.get("newVersion", 0),
                    "track": r.get("track", ""), "reason": r.get("reason", ""),
                    "changes": r.get("changes", []),
                    "hasData": bool(r.get("dataSnapshot")),
                })
            except (OSError, ValueError):
                continue
        return out

    @pyqtSlot()
    def listBaselineBackups(self):
        self.backupList.emit(json.dumps({"items": self._backup_items()}, ensure_ascii=False))

    @pyqtSlot(str)
    def restoreBaselineBackup(self, text):
        """按文件与时间回滚旧档；可选同时恢复当时 data.json 快照。"""
        try:
            obj = json.loads(text)
        except (ValueError, TypeError):
            self._push("旧档回滚：参数格式不正确", "err")
            return
        name = os.path.basename(str(obj.get("file") or ""))
        if not name.endswith(".json"):
            self._push("旧档回滚：找不到该旧档", "err")
            return
        path = os.path.join(self._backup_dir(), name)
        try:
            with open(path, "r", encoding="utf-8") as f:
                rec = json.load(f)
            old = rec.get("baseline")
            if not isinstance(old, dict) or not isinstance(old.get("tracks"), dict):
                raise ValueError("旧档内容不完整")
            if obj.get("restoreData") and isinstance(rec.get("dataSnapshot"), dict):
                tmp = self.data_path + ".tmp"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(rec["dataSnapshot"], f, ensure_ascii=False)
                os.replace(tmp, self.data_path)
                self._roles_cache, self._roles_stamp = None, None
                QTimer.singleShot(1200, lambda: setattr(self, "_roles_stamp", None))
            sr.save_baseline(self.baseline_path, old)
            self.baseline = old
            self.last_mismatch_track = ""
            self._push("✓ 已回滚旧档 %s（v%s · %s）%s" % (
                name, old.get("version", 0), rec.get("at", ""),
                "，并恢复当时 data.json（请刷新页面以同步）" if obj.get("restoreData") else ""), "ok")
            self.status.emit(json.dumps(self._status_payload(), ensure_ascii=False))
            self.listBaselineBackups()
        except (OSError, ValueError) as e:
            self._push("旧档回滚失败：%s" % e, "err")
