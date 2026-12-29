# -*- coding: utf-8 -*-
"""
牛马打工日记 · 原生窗口壳（PyQt5 + QtWebEngine）

做什么：
  把原来的网页版原封不动装进一个 Qt 原生窗口里跑，不再启动 Edge/Chrome。
  界面、脚本、样式一行不改；后端还是原来那个 server.py（落盘 data.json + 银价代理 + 快照），
  只是改成本进程内起线程，不再需要 启动.bat + 端口 + 浏览器。

为什么不是浏览器：
  WebEngine 只起一个渲染进程，没有标签页、扩展、GPU 进程、后台服务，
  关掉 GPU 硬件加速后显卡基本不占，内存约为整浏览器的 1/5 ~ 1/4。

运行：  H:\\python\\python.exe app.py      （或双击 启动.bat）
依赖：  PyQt5、PyQtWebEngine（已装在 H:\\python）
"""

import ctypes
import ctypes.wintypes
import faulthandler
import json
import os
import socket
import subprocess
import sys
import threading
import time

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

# ---------------------------------------------------------------- 启动参数

def _free_port():
    """随机挑一个空闲端口，避免和还在跑的旧服务（8767）撞车。"""
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


PORT = _free_port()
os.environ["ZXSJ_PORT"] = str(PORT)

# 压资源：关 GPU 硬件加速（这类表格界面软件渲染完全够用）、单渲染进程、
# 关掉翻译/媒体路由/后台联网/崩溃上报等一切用不上的东西。
# 必须在 import QtWebEngine 之前设置才生效。
os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", " ".join([
    # 这台机器上不加 --no-sandbox 渲染进程起不来（renderProcessTerminated），
    # 页面只跑本机 127.0.0.1 的自有代码，不加载任何外部网页，关沙箱没有实际风险
    "--no-sandbox",
    "--disable-gpu",
    "--disable-gpu-compositing",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-background-timer-throttling",
    "--disable-sync",
    "--disable-translate",
    "--disable-component-update",
    "--disable-features=Translate,MediaRouter,OptimizationHints,"
    "CalculateNativeWinOcclusion,InterestFeedContentSuggestions",
    "--renderer-process-limit=1",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-breakpad",
    "--mute-audio",
]))

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, ValueError):
    pass

import server as srv  # noqa: E402  复用原后端，端口已由上面的环境变量注入

from PyQt5.QtCore import QEvent, QFile, QIODevice, QLockFile, QObject, Qt, QTimer, QUrl, pyqtSignal, pyqtSlot  # noqa: E402
from PyQt5.QtGui import QColor, QFont, QIcon, QKeySequence, QPainter, QPixmap  # noqa: E402
from PyQt5.QtWidgets import (  # noqa: E402
    QAction, QApplication, QFileDialog, QMainWindow, QMenu, QMessageBox, QShortcut, QSystemTrayIcon,
)
from PyQt5.QtWebChannel import QWebChannel  # noqa: E402
from PyQt5.QtWebEngineWidgets import (  # noqa: E402
    QWebEnginePage, QWebEngineProfile, QWebEngineScript, QWebEngineView,
)
import zx_flow  # noqa: E402  全局热键 / 剪贴板绑定 / 悬浮提示（须在 QtWebEngine 之后导入）

SAVE_FILENAME = "牛马打工日记_备份.json"
# 所有用户数据都在 server.py 解析出的独立数据目录里，程序目录只放代码
CFG = os.path.join(srv.DATA_DIR, "config.json")
LOGF = os.path.join(srv.DATA_DIR, "app.log")
PROFILE_DIR = os.path.join(srv.DATA_DIR, "profile")
LOCK_FILE = os.path.join(srv.DATA_DIR, "app.lock")
BASELINE_FILE = os.path.join(srv.DATA_DIR, "screen_baseline.json")
TITLE = "牛马打工日记"
_FLOW_LOG_HOOK = None


def log(msg):
    """有控制台就打到控制台；用 pythonw 启动（无控制台）时写 app.log，并镜像到悬浮提示操作日志。"""
    line = "[%s] %s" % (time.strftime("%Y-%m-%d %H:%M:%S"), msg)
    try:
        if sys.stdout is not None:
            print(line, flush=True)
        else:
            with open(LOGF, "a", encoding="utf-8") as f:
                f.write(line + "\n")
    except (AttributeError, ValueError, OSError):
        try:
            with open(LOGF, "a", encoding="utf-8") as f:
                f.write(line + "\n")
        except OSError:
            pass
    try:
        if _FLOW_LOG_HOOK:
            _FLOW_LOG_HOOK(line)
    except Exception:
        pass


# ---------------------------------------------------------------- 配置

def load_cfg():
    try:
        with open(CFG, "r", encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def save_cfg(d):
    try:
        tmp = CFG + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False, indent=1)
        os.replace(tmp, CFG)
    except OSError as e:
        log("写 config.json 失败: %s" % e)


# ---- 键鼠直接读取（GetAsyncKeyState + GetCursorPos，不依赖全局钩子）----
MACRO_MOUSE_VK = {0x01: "left", 0x02: "right", 0x04: "middle"}
MACRO_KEY_VK = {}
for _c in "ABCDEFGHIJKLMNOPQRSTUVWXYZ":
    MACRO_KEY_VK[ord(_c)] = _c.lower()
for _i in range(10):
    MACRO_KEY_VK[0x30 + _i] = str(_i)
for _i in range(1, 25):
    MACRO_KEY_VK[0x6F + _i] = "f%d" % _i
MACRO_KEY_VK.update({
    0x20: "space", 0x0D: "enter", 0x09: "tab", 0x1B: "esc", 0x08: "backspace",
    0x2D: "insert", 0x2E: "delete", 0x24: "home", 0x23: "end",
    0x21: "pageup", 0x22: "pagedown",
    0x25: "left", 0x26: "up", 0x27: "right", 0x28: "down",
    0xA0: "shiftleft", 0xA1: "shiftright", 0xA2: "ctrlleft", 0xA3: "ctrlright",
    0xA4: "altleft", 0xA5: "altright", 0x5B: "winleft", 0x5C: "winright",
    0xBA: ";", 0xBB: "=", 0xBC: ",", 0xBD: "-", 0xBE: ".", 0xBF: "/",
    0xC0: "`", 0xDB: "[", 0xDC: "\\", 0xDD: "]", 0xDE: "'",
})


# ---------------------------------------------------------------- 原生桥

class Native(QObject):
    """给网页用的原生能力：选文件夹 / 直接写备份文件。

    浏览器里的 File System Access API（showDirectoryPicker）在 WebEngine 内核里没有，
    网页会降级成"每次弹下载"。这里用 QWebChannel 把原生文件夹对话框接回去，
    行为和浏览器版完全一致：选一次，之后点「保存备份」直接覆盖同一个文件。
    """

    folderChanged = pyqtSignal(str)   # 参数：文件夹名（空串 = 未设置）
    saved = pyqtSignal(str)           # 参数：写入的完整路径
    failed = pyqtSignal(str)          # 参数：错误信息
    bgChanged = pyqtSignal(str)       # 参数：背景图 URL（空串 = 已移除）
    scanDone = pyqtSignal(str)        # 参数：读屏识别结果 JSON
    macroStatus = pyqtSignal(str)     # 参数：键鼠录制/播放状态文本
    zxStatus = pyqtSignal(str)        # 悬浮提示状态流水 JSON
    zxMatch = pyqtSignal(str)         # F11 任务指纹比对结果 JSON
    zxBackupList = pyqtSignal(str)    # 基线旧档列表 JSON
    zxApplyStaged = pyqtSignal(str)   # F9 待增量写入的角色+行 JSON
    zxBindRole = pyqtSignal(str)      # F10 待绑定的 UID ↔ roleId JSON
    zxRoleJob = pyqtSignal(str)       # 左下角昵称识别 + 职业图标匹配 → 自动写入角色职业 JSON
    zxAddRoleCapture = pyqtSignal(str)  # 添加角色弹窗：剪贴板识别到的 UID / 昵称 JSON
    zxKeys = pyqtSignal(str)          # 快捷键配置 JSON
    zxOverlayCfg = pyqtSignal(str)    # 悬浮提示开关 JSON
    _scanAsyncDone = pyqtSignal(str)  # 后台 OCR 线程 → 主线程的内部中转

    def __init__(self, win):
        super().__init__(win)
        self.win = win
        self.macro = []
        self._macro_listener = None
        self._macro_u32 = None
        self._macro_prev = set()
        self._macro_abort = False
        self._macro_playing = False
        self._scanAsyncDone.connect(self._emit_scan_done)

    # ---- F8/F9/F10/F11 原生桥 ----
    @pyqtSlot(str)
    def zxSetKeys(self, text):
        if hasattr(self.win, "flow"):
            self.win.flow.setKeys(text)

    @pyqtSlot(str)
    def zxRecordKey(self, action):
        if hasattr(self.win, "flow"):
            self.win.flow.startRecordKey(action)

    @pyqtSlot(bool, bool)
    def zxSetOverlay(self, enabled, top):
        if hasattr(self.win, "flow"):
            self.win.flow.setOverlayCfg(enabled, top)

    @pyqtSlot(str)
    def zxSaveMatch(self, text):
        if hasattr(self.win, "flow"):
            self.win.flow.saveMatch(text)

    @pyqtSlot()
    def zxStartMatch(self):
        """读屏页「任务匹配」：停其它识别 + 清剪贴板 + 等 Alt+PrtSc 截图算逐行特征。"""
        if hasattr(self.win, "flow"):
            self.win.flow.startMatchMode()

    @pyqtSlot()
    def zxCancelMatch(self):
        if hasattr(self.win, "flow"):
            self.win.flow.cancelMatchMode()

    @pyqtSlot(str)
    def zxImportMatch(self, text):
        """AI / 本地计算回填匹配建议，交人工确认后保存。"""
        if hasattr(self.win, "flow"):
            self.win.flow.importMatch(text)

    @pyqtSlot()
    def zxListBackups(self):
        if hasattr(self.win, "flow"):
            self.win.flow.listBaselineBackups()

    @pyqtSlot(str)
    def zxRestoreBackup(self, text):
        if hasattr(self.win, "flow"):
            self.win.flow.restoreBaselineBackup(text)

    @pyqtSlot()
    def zxClearStaged(self):
        """读屏页「回填到所选角色」写完存档后清空后端暂存，避免托盘「提交暂存」再写一次。"""
        if hasattr(self.win, "flow"):
            self.win.flow.clear_staged()

    @pyqtSlot(bool)
    def zxSetAutoFill(self, enabled):
        """读屏「识别通过后自动填入」开关（写 config.json: autoFill）。"""
        if hasattr(self.win, "flow"):
            self.win.flow.set_auto_fill(bool(enabled))
        if hasattr(self.win, "_tray_autofill"):
            self.win._tray_autofill.setChecked(bool(enabled))

    @pyqtSlot(bool)
    def zxSetRealtime(self, enabled):
        """读屏页「实时自动填入」总开关：同时开/关自动读屏(autoScan) + 自动填入(autoFill)。"""
        on = bool(enabled)
        if hasattr(self.win, "flow"):
            self.win.flow.set_auto_cfg("autoScan", on)
            self.win.flow.set_auto_fill(on)
        if hasattr(self.win, "_tray_autofill"):
            self.win._tray_autofill.setChecked(on)

    @pyqtSlot(str)
    def zxFillToRole(self, role_id):
        """读屏页「回填到所选角色」：把暂存写入下拉框所选角色（与悬浮窗「填入」同一条后端写入路径）。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.commit_to_role(role_id)

    @pyqtSlot(str)
    def zxAutoFillScan(self, role_id):
        """读屏页「识别当前画面 / 识别资源」识别完成后自动填入（autoFill 开着时由网页 onZxScan 触发）。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.auto_fill_scan(role_id)

    @pyqtSlot()
    def zxAddRoleBegin(self):
        """编辑页「添加角色」打开：清空剪贴板并进入 UID/昵称自动分类填入模式。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.set_add_role_mode(True)

    @pyqtSlot()
    def zxAddRoleEnd(self):
        """编辑页「添加角色」关闭/保存：清空剪贴板并恢复正常读屏流程。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.set_add_role_mode(False)

    @pyqtSlot()
    def zxAddRoleHeartbeat(self):
        """添加角色弹窗打开期间的心跳：只要弹窗还在就续期，防止看门狗误退出。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.refresh_add_role_mode()

    @pyqtSlot()
    def zxStartSession(self):
        """「开始」：开始读取和录入（自动读屏 + 自动填入），关联当前 UID 对应角色。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.start_session()
            self._sync_tray_auto()

    @pyqtSlot()
    def zxPauseSession(self):
        """「暂停」：暂停写入，继续读取（关闭自动填入，保留自动读屏）。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.pause_session()
            self._sync_tray_auto()

    @pyqtSlot()
    def zxClearSession(self):
        """「清空」：清除内存当前值 + 解除 UID 关联（不动 data.json），准备新一轮录入。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.clear_session()
            self._sync_tray_auto()

    def _sync_tray_auto(self):
        """把自动读屏 / 自动填入开关状态同步到托盘菜单勾选。"""
        try:
            a = getattr(self.win, "_tray_auto", None)
            if a is not None:
                a.setChecked(bool(self.win.cfg.get("autoScan", True)))
            f = getattr(self.win, "_tray_autofill", None)
            if f is not None:
                f.setChecked(bool(self.win.cfg.get("autoFill", False)))
        except Exception:
            pass

    @pyqtSlot(str)
    def zxSetCurRole(self, text):
        """读屏页 / 角色总览汇总的「当前角色信息」→ 悬浮窗常驻显示（周活跃/待做/清辉寻珍玉等）。"""
        if hasattr(self.win, "flow") and self.win.flow is not None:
            self.win.flow.set_cur_role_info(text)

    @pyqtSlot()
    def requestZxState(self):
        if not hasattr(self.win, "flow"):
            return
        self.zxKeys.emit(json.dumps(self.win.flow.keys_payload(), ensure_ascii=False))
        self.zxOverlayCfg.emit(json.dumps({
            "enabled": bool(self.win.cfg.get("overlayEnabled", True)),
            "top": bool(self.win.cfg.get("overlayTop", True)),
        }, ensure_ascii=False))
        self.zxStatus.emit(json.dumps(self.win.flow._status_payload(), ensure_ascii=False))

    @pyqtSlot()
    def requestFolder(self):
        self.folderChanged.emit(os.path.basename(self.win.cfg["folder"]) if self.win.cfg.get("folder") else "")
        if os.path.isfile(srv.THEME_BG):
            self.bgChanged.emit("/theme-bg.png")

    @pyqtSlot()
    def pickBgImage(self):
        src, _ = QFileDialog.getOpenFileName(self.win, "选择背景图片", "", "图片文件 (*.png *.jpg *.jpeg *.webp *.bmp);;所有文件 (*.*)")
        if not src:
            return
        try:
            from PyQt5.QtGui import QImage
            img = QImage(src)
            if img.isNull():
                self.failed.emit("读不了这张图片，换个 png / jpg 试试")
                return
            out = srv.THEME_BG
            tmp = out + ".tmp"
            if not img.save(tmp, "PNG"):
                self.failed.emit("背景图保存失败")
                return
            os.replace(tmp, out)
            self.bgChanged.emit("/theme-bg.png?v=%d" % int(time.time()))
        except Exception as e:
            self.failed.emit("背景图处理失败：%s" % e)

    @pyqtSlot()
    def clearBgImage(self):
        try:
            os.remove(srv.THEME_BG)
        except OSError:
            pass
        self.bgChanged.emit("")

    @pyqtSlot()
    def pickFolder(self):
        d = QFileDialog.getExistingDirectory(self.win, "选择固定备份文件夹",
                                             self.win.cfg.get("folder") or BASE)
        if not d:
            return
        self.win.cfg["folder"] = d
        save_cfg(self.win.cfg)
        self.folderChanged.emit(os.path.basename(d))

    @pyqtSlot(str)
    def saveBackup(self, text):
        folder = self.win.cfg.get("folder")
        if not folder or not os.path.isdir(folder):
            self.failed.emit("还没有设置固定文件夹，请先点「选择文件夹」")
            return
        path = os.path.join(folder, SAVE_FILENAME)
        try:
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp, path)
        except OSError as e:
            self.failed.emit("保存失败：%s" % e)
            return
        self.saved.emit(path)

    # ---- 读屏识别（图色为主，资源按需 OCR）----
    def _game_front(self, game):
        """当前前台是不是游戏窗口（按进程判断，兼容无边框/子窗口）。"""
        try:
            import win32gui
            import win32process
            fg = win32gui.GetForegroundWindow()
            if not fg:
                return False
            if fg == game:
                return True
            return win32process.GetWindowThreadProcessId(fg)[1] == win32process.GetWindowThreadProcessId(game)[1]
        except Exception:
            return False

    def _grab_game_screen(self, wait_game=2.5):
        """截取游戏窗口画面：先把本程序窗口临时最小化让出屏幕，截完立刻恢复。

        为什么必须这样：游戏是 DirectX 独占绘制，PrintWindow 抓出来是黑屏；
        而 mss 抓的是屏幕像素，本程序窗口挡在游戏前面时只能截到程序自己（识别必然 no_panel）。
        最小化后如果游戏没在前台（被别的窗口挡着），最多等 wait_game 秒让用户点回游戏。
        """
        import screen_reader
        try:
            import win32gui
            import win32con
        except Exception:
            win32gui = None
        game = None
        hid = []
        if win32gui is not None:
            try:
                found = []
                def _cb(h, _):
                    if win32gui.IsWindowVisible(h) and "诛仙世界" in win32gui.GetWindowText(h):
                        found.append(h)
                win32gui.EnumWindows(_cb, None)
                game = found[0] if found else None
            except Exception:
                game = None
            try:
                h = int(self.win.winId()) if hasattr(self.win, "winId") else 0
                if h and win32gui.IsWindowVisible(h):
                    win32gui.ShowWindow(h, win32con.SW_MINIMIZE)
                    hid.append(h)
            except Exception:
                pass
            if game:
                try:
                    if not win32gui.IsIconic(game):
                        win32gui.SetForegroundWindow(game)
                except Exception:
                    pass
            if hid:
                time.sleep(0.3)   # 等最小化动画结束、屏幕刷新
                if game:
                    deadline = time.time() + wait_game
                    while time.time() < deadline and not self._game_front(game):
                        time.sleep(0.1)
                    if self._game_front(game):
                        time.sleep(0.35)   # 游戏刚回到前台，等一帧画完
        ov = getattr(getattr(self.win, "flow", None), "overlay", None)
        hide_ov = bool(ov is not None and not getattr(ov, "_capture_excluded", False) and ov.isVisible())
        if hide_ov:
            ov.hide()
        try:
            bgr = screen_reader.capture_game_window()
        finally:
            if hide_ov:
                ov.show()
            if win32gui is not None:
                for h in hid:
                    try:
                        win32gui.ShowWindow(h, win32con.SW_RESTORE)
                    except Exception:
                        pass
                try:
                    if hid:
                        win32gui.SetForegroundWindow(hid[0])
                except Exception:
                    pass
        return bgr

    @pyqtSlot(bool)
    def scanScreen(self, withResources):
        try:
            import screen_reader
            if withResources:
                self.macroStatus.emit("正在抓屏并 OCR 识别资源（约 10 秒，期间窗口可正常使用）…")
            bgr = self._grab_game_screen()
            if bgr is None:
                self.macroStatus.emit("截不到游戏画面，请确认游戏窗口已打开")
                return
            flow = getattr(self.win, "flow", None)
            bl = getattr(flow, "baseline", None) if flow is not None else None
            res = screen_reader.recognize(bgr, baseline=bl)
            # 左下角昵称 + 职业图标：识别到昵称就自动匹配职业写回角色（与 PrtSc 截图路径同一规则）
            name_res = None
            if flow is not None and hasattr(flow, "_verify_screen_name"):
                try:
                    vstate, name_res = flow._verify_screen_name(bgr)
                    if name_res and hasattr(flow, "_auto_apply_job") and vstate != "mismatch":
                        flow._auto_apply_job(name_res)
                except Exception as e:
                    self.macroStatus.emit("角色名 / 职业识别失败：%s" % e)
            if name_res:
                res["name"] = name_res.get("name") or ""
                res["job"] = name_res.get("job") or ""
                res["jobScore"] = name_res.get("jobScore") or 0
                res["nameScore"] = name_res.get("score") or 0
                res["jobSkipped"] = bool(name_res.get("jobSkipped"))
                res["jobExisting"] = name_res.get("jobExisting") or ""
                res["jobSkipReason"] = name_res.get("jobSkipReason") or ""
            if not res.get("panel", True) and flow is not None:
                # 不是星历页：若画面是包裹面板 / 右侧风云箱子浮层（背包打开时通常同屏），
                # 读包裹资源（资源页上限/代币/货币；普通页清辉寻珍玉角标 + 货币）和风云箱子，
                # 并入暂存；绝不当星历统计（recognize 已按多特征核验判 no_panel）。
                bag = None
                bag_msg = None
                try:
                    bag, bag_msg = flow._read_bag_into_stage(bgr)
                except Exception as e:
                    self.macroStatus.emit("包裹识别失败：%s" % e)
                fw = None
                fw_msg = None
                fw_kind = "ok"
                try:
                    rd_fw = getattr(flow, "_read_fw_into_stage", None)
                    if callable(rd_fw):
                        fw, fw_msg, fw_kind = rd_fw(bgr)
                except Exception as e:
                    self.macroStatus.emit("风云箱子识别失败：%s" % e)
                if bag_msg or fw_msg:
                    fres = {"panel": False, "error": "no_panel",
                            "category": "包裹" if bag_msg else "风云箱子", "track": "",
                            "rows": [], "size": res.get("size"),
                            "check": {"ok": True, "mismatches": [],
                                      "baselineVersion": (bl or {}).get("version", 0)}}
                    if bag_msg:
                        qh = (bag or {}).get("qhxzy") or {}
                        fres["bag"] = {"msg": bag_msg, "tab": (bag or {}).get("tab"),
                                       "cap": (bag or {}).get("cap") or {},
                                       "coin": (bag or {}).get("coin") or {},
                                       "money": (bag or {}).get("money") or {},
                                       "qhxzy": {"count": qh.get("count"), "text": qh.get("text"),
                                                 "conf": qh.get("conf")}}
                    if fw_msg:
                        fw_max = int((fw or {}).get("max") or 3)
                        fw_remain = (fw or {}).get("val")
                        fres["fw"] = {
                            "msg": fw_msg, "val": fw_remain, "max": fw_max,
                            "remain": fw_remain,
                            "done": (None if fw_remain is None else
                                     max(0, min(fw_max, fw_max - int(fw_remain)))),
                            "score": (fw or {}).get("score")}
                    # 保留昵称 / 职业信息给页面展示
                    for k in ("name", "job", "jobScore", "nameScore",
                              "jobSkipped", "jobExisting", "jobSkipReason"):
                        if k in res:
                            fres[k] = res[k]
                    res = fres
                    parts = [m for m in (bag_msg, fw_msg) if m]
                    kind = "warn" if (fw_msg and not bag_msg and fw_kind == "warn") else "ok"
                    head = "✓ %s · %s · " % (
                        "识别资源" if withResources else "识别当前画面",
                        "包裹面板" if bag_msg else "风云箱子")
                    flow._push(head + " · ".join(parts), kind)
                    if flow.win.cfg.get("autoFill", False):
                        if flow._target_uid_name()[0]:
                            flow.auto_fill_scan("", label=("识别当前画面·包裹" if bag_msg else "识别当前画面·风云"))
                        else:
                            flow._push("自动填入已跳过：还没有归属 UID（先复制角色 UID），内容仍暂存，可手动回填", "warn")
                    withResources = False    # 包裹 / 浮层画面不跑星历资源 OCR（10 秒白等）
            if flow is not None:
                # 识别结果并入暂存（字段同剪贴板截图路径）：之后「回填到所选角色」/ 托盘提交都带上这一帧，
                # autoFill 开着时网页 onZxScan 会回调 zxAutoFillScan 直接写入目标角色
                try:
                    flow.stage_scan(res, "识别资源" if withResources else "识别当前画面")
                except Exception as e:
                    self.macroStatus.emit("识别结果并入暂存失败：%s" % e)
            if not withResources:
                self.scanDone.emit(json.dumps(res, ensure_ascii=False))
                return
            payload = json.dumps(res, ensure_ascii=False)

            def _work():
                # OCR 子进程很慢（约 10 秒），放后台线程跑，别把界面卡死
                try:
                    rs = screen_reader.read_resources(bgr)
                except Exception as e:
                    rs = {"error": str(e)}
                try:
                    res2 = json.loads(payload)
                except Exception:
                    res2 = {}
                res2["resources"] = rs
                self._scanAsyncDone.emit(json.dumps(res2, ensure_ascii=False))

            threading.Thread(target=_work, daemon=True, name="zx-ocr").start()
        except Exception as e:
            self.macroStatus.emit("读屏识别失败：%s" % e)

    @pyqtSlot(str)
    def _emit_scan_done(self, text):
        """后台 OCR 线程完成后，经内部信号排队回主线程再发给网页。"""
        self.scanDone.emit(text)

    # ---- 键鼠辅助（手动录制 / 手动播放，Esc 急停，不自动循环操作游戏）----
    def _macro_user32(self):
        if self._macro_u32 is None:
            u = ctypes.WinDLL("user32", use_last_error=True)
            u.GetAsyncKeyState.argtypes = [ctypes.c_int]
            u.GetAsyncKeyState.restype = ctypes.c_short
            u.GetCursorPos.argtypes = [ctypes.c_void_p]
            u.GetCursorPos.restype = ctypes.c_int
            self._macro_u32 = u
        return self._macro_u32

    @pyqtSlot()
    def _poll_macro(self):
        """主线程直接读系统键鼠状态：游戏内点击/按键都能录到，不依赖钩子。"""
        u = self._macro_user32()
        now = set()
        pt = ctypes.wintypes.POINT()
        for vk, name in MACRO_MOUSE_VK.items():
            if u.GetAsyncKeyState(vk) & 0x8000:
                now.add(vk)
                if vk not in self._macro_prev:
                    u.GetCursorPos(ctypes.byref(pt))
                    self.macro.append(("click", int(pt.x), int(pt.y), name))
                    self.macroStatus.emit("录制：鼠标%s (%d,%d) · 共 %d 步" % (name, pt.x, pt.y, len(self.macro)))
        for vk, name in MACRO_KEY_VK.items():
            if u.GetAsyncKeyState(vk) & 0x8000:
                now.add(vk)
                if vk not in self._macro_prev:
                    if vk == 0x1B:
                        self.stopMacroRecord()
                        return
                    self.macro.append(("key", name))
                    self.macroStatus.emit("录制：按键 %s · 共 %d 步" % (name, len(self.macro)))
        self._macro_prev = now

    @pyqtSlot()
    def startMacroRecord(self):
        if self._macro_listener is not None:
            self.macroStatus.emit("已在录制中，按 Esc 结束")
            return
        self.macro = []
        self._macro_prev = set()
        self._macro_abort = False
        try:
            self._macro_user32()
            t = QTimer(self)
            t.timeout.connect(self._poll_macro)
            t.start(40)
            self._macro_listener = t
            self.macroStatus.emit("开始录制：直接读取键鼠状态，点游戏界面或按键，按 Esc 结束")
        except Exception as e:
            self._macro_listener = None
            self.macroStatus.emit("录制启动失败：%s" % e)

    @pyqtSlot()
    def stopMacroRecord(self):
        t = getattr(self, "_macro_listener", None)
        if isinstance(t, QTimer):
            t.stop()
            t.deleteLater()
        self._macro_listener = None
        self._macro_prev = set()
        self.macroStatus.emit("录制结束，共 %d 步" % len(self.macro))

    @pyqtSlot(int)
    def playMacro(self, times):
        if self._macro_listener is not None:
            self.stopMacroRecord()
        if not self.macro:
            self.macroStatus.emit("还没有录制动作")
            return
        self._macro_abort = False
        self._macro_playing = True
        seq = list(self.macro)
        n = max(1, min(10, int(times or 1)))

        def run():
            import pyautogui
            pyautogui.FAILSAFE = True
            pyautogui.PAUSE = 0.08
            u = self._macro_user32()
            try:
                for r in range(n):
                    for step in seq:
                        if self._macro_abort or (u.GetAsyncKeyState(0x1B) & 0x8000):
                            self.macroStatus.emit("已急停")
                            return
                        try:
                            if step[0] == "click":
                                pyautogui.click(step[1], step[2], button=step[3])
                            else:
                                pyautogui.press(step[1])
                        except Exception as e:
                            self.macroStatus.emit("执行中断：%s" % e)
                            return
                self.macroStatus.emit("已执行 %d 遍（共 %d 步）" % (n, len(seq)))
            finally:
                self._macro_playing = False

        threading.Thread(target=run, daemon=True).start()
        self.macroStatus.emit("执行中… 把鼠标移到屏幕左上角或按 Esc 可急停")

    @pyqtSlot()
    def abortMacro(self):
        self._macro_abort = True
        if self._macro_listener is not None:
            self.stopMacroRecord()
        self.macroStatus.emit("已请求急停")

    @pyqtSlot()
    def clearMacro(self):
        self.macro = []
        self.macroStatus.emit("已清空录制的动作")


# ---------------------------------------------------------------- 注入脚本

JS_SHIM = r"""
/* 壳层补丁：把浏览器的 File System Access API 换成原生对话框。
   只改 export/folder.js 里那几个函数的行为，界面与其余逻辑一行不动。
   桥接和补丁写在同一个脚本里，保证先后顺序（分两个脚本注入时顺序不保证，
   会报 QWebChannel is not defined）。 */
(function(){
  function nat(){ return window.__zxNative || null; }

  window.fsSupported = function(){ return true; };
  window.loadDirHandle = function(){ return Promise.resolve(null); };   /* 目录存在 config.json，不进 IndexedDB */
  window.storeDirHandle = function(){ return Promise.resolve(); };

  window.refreshSaveDock = function(){
    var el = document.getElementById('saveDockFolder'); if(!el) return;
    var f = window.__zxFolder;
    el.innerHTML = 'data.json 自动保存 · '+(
      f ? ('备份文件夹：<b>'+esc(f)+'</b> · 每次覆盖 '+esc(SAVE_FILENAME))
        : '备份文件夹：<b>未设置</b>（点「选择文件夹」授权一次）');
  };

  window.pickFolder = function(){
    var n = nat(); if(!n){ toast('原生桥还没就绪，请稍后再试'); return; }
    n.pickFolder();
  };

  window.pickBgImage = function(){
    var n = nat(); if(!n){ toast('原生桥还没就绪，请稍后再试'); return; }
    n.pickBgImage();
  };
  window.clearBgImage = function(){
    var n = nat(); if(!n) return;
    n.clearBgImage();
  };

  window.quickSave = function(){
    var n = nat();
    if(!n){ doExport(); return; }              /* 桥没起来就退回普通下载 */
    if(!window.__zxFolder){ toast('请先点「选择文件夹」'); n.pickFolder(); return; }
    n.saveBackup(JSON.stringify(data, null, 2));
  };

  window.zxScanScreen = function(withResources){
    var n = nat(); if(!n){ toast('读屏识别需要原生窗口，请双击启动.bat'); return; }
    n.scanScreen(!!withResources);
  };
  window.zxMacro = function(op, arg){
    var n = nat(); if(!n){ toast('键鼠辅助需要原生窗口'); return; }
    if(op==='record') n.startMacroRecord();
    else if(op==='stop') n.stopMacroRecord();
    else if(op==='play') n.playMacro(+arg||1);
    else if(op==='abort') n.abortMacro();
    else if(op==='clear') n.clearMacro();
  };
  window.zxNativeOp = function(op, arg){
    var n = nat(); if(!n){ toast('需要原生窗口'); return; }
    if(op==='setKeys') n.zxSetKeys(arg);
    else if(op==='recordKey') n.zxRecordKey(arg);
    else if(op==='setOverlay') { try{ var o=JSON.parse(arg); n.zxSetOverlay(!!o.enabled,!!o.top); }catch(e){} }
    else if(op==='startMatch') n.zxStartMatch();
    else if(op==='saveMatch') n.zxSaveMatch(arg);
    else if(op==='importMatch') n.zxImportMatch(String(arg||''));
    else if(op==='listBackups') n.zxListBackups();
    else if(op==='restoreBackup') n.zxRestoreBackup(String(arg||''));
    else if(op==='cancelMatch') n.zxCancelMatch();
    else if(op==='clearStaged') n.zxClearStaged();
    else if(op==='setAutoFill') n.zxSetAutoFill(!!arg);
    else if(op==='setRealtime') n.zxSetRealtime(!!arg);
    else if(op==='setCurRole') n.zxSetCurRole(String(arg||''));
    else if(op==='fillToRole') n.zxFillToRole(String(arg||''));
    else if(op==='autoFillScan') n.zxAutoFillScan(String(arg||''));
    else if(op==='startSession') n.zxStartSession();
    else if(op==='pauseSession') n.zxPauseSession();
    else if(op==='clearSession') n.zxClearSession();
    else if(op==='addRoleBegin') n.zxAddRoleBegin();
    else if(op==='addRoleEnd') n.zxAddRoleEnd();
    else if(op==='addRoleHeartbeat') n.zxAddRoleHeartbeat();
  };

  refreshSaveDock();

  /* 原生桥 */
  if(!window.qt || !qt.webChannelTransport || typeof QWebChannel==='undefined') return;
  new QWebChannel(qt.webChannelTransport, function(ch){
    var n = ch.objects.native;
    window.__zxNative = n;
    n.folderChanged.connect(function(name){ window.__zxFolder = name || ''; refreshSaveDock(); });
    n.saved.connect(function(p){ if(typeof toast==='function') toast('已保存到「'+p+'」（覆盖）'); });
    n.failed.connect(function(m){ if(typeof toast==='function') toast(m); });
    n.bgChanged.connect(function(url){
      window.__zxBgUrl = url || '';
      if(typeof applyTheme==='function') applyTheme();
      if(typeof render==='function') render(true);
    });
    n.scanDone.connect(function(s){
      try{ if(typeof window.onZxScan==='function') window.onZxScan(JSON.parse(s)); }catch(e){}
    });
    n.macroStatus.connect(function(m){
      if(typeof toast==='function') toast(m);
      if(typeof window.onZxMacroStatus==='function') window.onZxMacroStatus(m);
    });
    n.zxStatus.connect(function(s){ try{ if(window.onZxStatus) window.onZxStatus(JSON.parse(s)); }catch(e){} });
    n.zxMatch.connect(function(s){ try{ if(window.onZxMatch) window.onZxMatch(JSON.parse(s)); }catch(e){} });
    n.zxBackupList.connect(function(s){ try{ if(window.onZxBackupList) window.onZxBackupList(JSON.parse(s)); }catch(e){} });
    n.zxApplyStaged.connect(function(s){ try{ if(window.onZxApplyStaged) window.onZxApplyStaged(JSON.parse(s)); }catch(e){} });
    n.zxBindRole.connect(function(s){ try{ if(window.onZxBindRole) window.onZxBindRole(JSON.parse(s)); }catch(e){} });
    n.zxRoleJob.connect(function(s){ try{ if(window.onZxRoleJob) window.onZxRoleJob(JSON.parse(s)); }catch(e){} });
    n.zxAddRoleCapture.connect(function(s){ try{ if(window.onZxAddRoleCapture) window.onZxAddRoleCapture(JSON.parse(s)); }catch(e){} });
    n.zxKeys.connect(function(s){ try{ if(window.onZxKeys) window.onZxKeys(JSON.parse(s)); }catch(e){} });
    n.zxOverlayCfg.connect(function(s){ try{ if(window.onZxOverlayCfg) window.onZxOverlayCfg(JSON.parse(s)); }catch(e){} });
    n.requestFolder();
  });
})();
"""


def _inject(page, name, source, point):
    s = QWebEngineScript()
    s.setName(name)
    s.setSourceCode(source)
    s.setInjectionPoint(point)
    s.setWorldId(QWebEngineScript.MainWorld)
    s.setRunsOnSubFrames(False)
    page.scripts().insert(s)


def _qwebchannel_js():
    f = QFile(":/qtwebchannel/qwebchannel.js")
    if not f.open(QIODevice.ReadOnly):
        log("[warn] 读不到 qwebchannel.js，原生文件夹功能不可用（会降级为普通下载）")
        return ""
    src = bytes(f.readAll()).decode("utf-8", "replace")
    f.close()
    return src


# ---------------------------------------------------------------- 页面

class Page(QWebEnginePage):
    """补两个浏览器有、WebEngine 默认没有的东西：文件选择框 + 控制台输出。"""

    def chooseFiles(self, mode, old_files, accepted_mime_types):
        flt = "支持的格式 (%s)" % " ".join(
            "*." + m.split("/")[-1] for m in accepted_mime_types if "/" in m
        ) or "所有文件 (*)"
        if mode == QWebEnginePage.FileSelectOpenMultiple:
            fns, _ = QFileDialog.getOpenFileNames(self.parent(), "选择文件", srv.DATA_DIR, flt + ";;所有文件 (*)")
            return fns or []
        fn, _ = QFileDialog.getOpenFileName(self.parent(), "选择文件", srv.DATA_DIR, flt + ";;所有文件 (*)")
        return [fn] if fn else []

    def javaScriptConsoleMessage(self, level, msg, line, source):
        if level >= QWebEnginePage.WarningMessageLevel:
            log("[js] %s (%s:%d)" % (msg, os.path.basename(source or ""), line))


# ---------------------------------------------------------------- 主窗口

def make_icon():
    """程序图标：朱红方印 + 「牛」字。纯代码画，不带图片资源。"""
    px = QPixmap(64, 64)
    px.fill(Qt.transparent)
    p = QPainter(px)
    p.setRenderHint(QPainter.Antialiasing)
    p.setPen(Qt.NoPen)
    p.setBrush(QColor("#b5382a"))
    p.drawRoundedRect(4, 4, 56, 56, 10, 10)
    p.setBrush(QColor("#e8c98a"))
    p.drawRoundedRect(9, 9, 46, 46, 6, 6)
    p.setBrush(QColor("#b5382a"))
    p.drawRoundedRect(12, 12, 40, 40, 4, 4)
    f = QFont("KaiTi", 26)
    f.setBold(True)
    p.setFont(f)
    p.setPen(QColor("#f7e7c4"))
    p.drawText(px.rect(), Qt.AlignCenter, "牛")
    p.end()
    icon = QIcon()
    for sz in (16, 24, 32, 48, 64, 128):
        icon.addPixmap(px.scaled(sz, sz, Qt.KeepAspectRatio, Qt.SmoothTransformation))
    return icon


class Win(QMainWindow):
    def __init__(self):
        super().__init__()
        self.cfg = load_cfg()
        self.setWindowTitle(TITLE)
        self.setWindowIcon(make_icon())
        self.resize(1360, 900)
        self.setMinimumSize(960, 620)
        self._quitting = False      # 只有从托盘菜单点「退出」才置 True
        self._exit_code = None      # 托盘「重启」时置 42，交给外层守护（启动.pyw / 重启循环）再拉起新实例

        # 普通主窗口：任务栏和 Alt+Tab 都显示图标；点 X 只收进托盘不退出，
        # 最小化也留在任务栏，可以随时点任务栏图标恢复。
        self.tray_ok = QSystemTrayIcon.isSystemTrayAvailable()

        # 独立的 profile：缓存/localStorage 都放在项目目录里，不污染 Edge 的数据
        self.profile = QWebEngineProfile("zxsj")
        for fn, path in (("setPersistentStoragePath", os.path.join(PROFILE_DIR, "storage")),
                         ("setCachePath", os.path.join(PROFILE_DIR, "cache"))):
            try:
                getattr(self.profile, fn)(path)
            except (AttributeError, TypeError):
                pass
        self.profile.downloadRequested.connect(self.on_download)

        self.page = Page(self.profile, self)
        self.view = QWebEngineView(self)
        self.view.setPage(self.page)
        self.setCentralWidget(self.view)

        # 原生桥
        self.channel = QWebChannel(self.page)
        self.native = Native(self)
        self.channel.registerObject("native", self.native)
        self.page.setWebChannel(self.channel)

        qc = _qwebchannel_js()
        if qc:
            # qwebchannel.js 必须先于补丁脚本执行，所以它用 DocumentCreation，
            # 补丁（含桥接）用 DocumentReady —— 两者不会抢顺序
            _inject(self.page, "zx-qwebchannel", qc, QWebEngineScript.DocumentCreation)
            _inject(self.page, "zx-shim", JS_SHIM, QWebEngineScript.DocumentReady)
        else:
            # 没读到 qwebchannel.js：仍然注入补丁，让「保存备份」退回普通下载，不至于点不动
            _inject(self.page, "zx-shim", JS_SHIM, QWebEngineScript.DocumentReady)

        self._build_tray()

        # 读屏流程（全局热键 / 剪贴板绑定 / 全屏悬浮提示）
        self.flow = zx_flow.ZxFlow(self, self.native, BASELINE_FILE, srv.DATA, save_cfg)
        self.flow.status.connect(self.native.zxStatus)
        self.flow.matchReady.connect(self.native.zxMatch)
        self.flow.backupList.connect(self.native.zxBackupList)
        self.flow.applyStaged.connect(self.native.zxApplyStaged)
        self.flow.bindRole.connect(self.native.zxBindRole)
        self.flow.roleJob.connect(self.native.zxRoleJob)
        self.flow.addRoleCapture.connect(self.native.zxAddRoleCapture)
        self.flow.keyRecorded.connect(self.native.zxKeys)
        self.flow.overlayConfig.connect(self.native.zxOverlayCfg)
        self.flow.hotkeyAction.connect(self.flow.dispatch_combo)

        # 程序操作日志（启动 / 托盘 / 保存 / 退出）也同步显示在悬浮提示与读屏页流水里
        global _FLOW_LOG_HOOK
        def _flow_log(line):
            if getattr(self, "_quitting", False):
                return
            txt = line.split("] ", 1)[-1]
            QTimer.singleShot(0, self.flow,
                              lambda t=txt: self.flow._push("程序 · " + t, "info"))
        _FLOW_LOG_HOOK = _flow_log

        # 快捷键：F5 刷新
        QShortcut(QKeySequence("F5"), self, activated=self.view.reload)

        # ZXSJ_TAB=weekly|role|task|dungeon|auction|edit 只用于自检时直接打开某个页签。
        query = []
        if os.environ.get("ZXSJ_TAB"):
            query.append("tab=" + os.environ["ZXSJ_TAB"])
        self.view.load(QUrl("http://127.0.0.1:%d/%s" % (PORT, ("?" + "&".join(query)) if query else "")))
        self.view.loadFinished.connect(self.on_loaded)

    # ---- 托盘 ----

    def _build_tray(self):
        if not self.tray_ok:
            log("[warn] 系统托盘不可用，退回普通窗口模式（关窗口即退出）")
            return
        self.tray = QSystemTrayIcon(self.windowIcon(), self)
        self.tray.setToolTip(TITLE)

        m = QMenu()
        a_show = QAction("显示窗口", self)
        a_show.triggered.connect(self.show_window)
        a_dir = QAction("打开数据文件夹", self)
        a_dir.triggered.connect(self.open_data_dir)
        a_quit = QAction("退出", self)
        a_quit.triggered.connect(self.quit_app)
        a_overlay = QAction("悬浮提示", self)
        a_overlay.setCheckable(True)
        a_overlay.setChecked(bool(self.cfg.get("overlayEnabled", True)))
        a_overlay.triggered.connect(lambda v: self._on_overlay_menu(v, "overlayEnabled"))
        a_top = QAction("提示置顶", self)
        a_top.setCheckable(True)
        a_top.setChecked(bool(self.cfg.get("overlayTop", True)))
        a_top.triggered.connect(lambda v: self._on_overlay_menu(v, "overlayTop"))
        a_auto = QAction("自动读屏", self)
        a_auto.setCheckable(True)
        a_auto.setChecked(bool(self.cfg.get("autoScan", True)))
        a_auto.triggered.connect(lambda v: self._on_auto_menu(v, "autoScan"))
        a_clip = QAction("剪贴板 UID 查库", self)
        a_clip.setCheckable(True)
        a_clip.setChecked(bool(self.cfg.get("clipCheck", True)))
        a_clip.triggered.connect(lambda v: self._on_auto_menu(v, "clipCheck"))
        a_autofill = QAction("识别后自动填入", self)
        a_autofill.setCheckable(True)
        a_autofill.setChecked(bool(self.cfg.get("autoFill", False)))
        a_autofill.triggered.connect(self._on_auto_fill_menu)
        a_commit = QAction("提交暂存", self)
        a_commit.triggered.connect(lambda: hasattr(self, "flow") and self.flow.commit_staged())
        a_restart = QAction("重启", self)
        a_restart.triggered.connect(self.restart_app)
        m.addAction(a_show)
        m.addAction(a_dir)
        m.addSeparator()
        m.addAction(a_overlay)
        m.addAction(a_top)
        m.addAction(a_auto)
        m.addAction(a_clip)
        m.addAction(a_autofill)
        m.addSeparator()
        m.addAction(a_commit)
        m.addAction(a_restart)
        m.addAction(a_quit)
        self._tray_overlay = a_overlay
        self._tray_top = a_top
        self._tray_auto = a_auto
        self._tray_autofill = a_autofill
        self.tray.setContextMenu(m)
        self.tray.activated.connect(self.on_tray_activated)
        self.tray.show()
        log("托盘图标已就绪（右下角）")

    def _on_overlay_menu(self, checked, key):
        self.cfg[key] = bool(checked)
        save_cfg(self.cfg)
        if hasattr(self, "flow"):
            self.flow.setOverlayCfg(bool(self.cfg.get("overlayEnabled", True)),
                                    bool(self.cfg.get("overlayTop", True)))

    def _on_auto_menu(self, checked, key):
        if hasattr(self, "flow"):
            self.flow.set_auto_cfg(key, checked)

    def _on_auto_fill_menu(self, checked):
        if hasattr(self, "flow"):
            self.flow.set_auto_fill(bool(checked))

    def on_tray_activated(self, reason):
        if reason in (QSystemTrayIcon.Trigger, QSystemTrayIcon.DoubleClick):
            if self.isVisible() and not self.isMinimized():
                self.hide()
            else:
                self.show_window()

    def nativeEvent(self, eventType, message):
        """接收 Windows 系统级热键 WM_HOTKEY 与原始键盘输入 WM_INPUT。"""
        if eventType == "windows_generic_MSG":
            try:
                msg = ctypes.wintypes.MSG.from_address(int(message))
                if hasattr(self, "flow"):
                    if msg.message == 0x0312:      # WM_HOTKEY
                        self.flow.handle_system_hotkey(msg.wParam)
                        return True, 0
                    if msg.message == 0x00FF:      # WM_INPUT (Raw Input)
                        self.flow.handle_raw_input(msg.lParam)
                        return True, 0
            except Exception:
                pass
        return super().nativeEvent(eventType, message)

    def show_window(self):
        self.showNormal()
        self.show()
        self.raise_()
        self.activateWindow()

    def open_data_dir(self):
        try:
            os.startfile(srv.DATA_DIR)
        except (AttributeError, OSError) as e:
            log("打开文件夹失败: %s" % e)

    def flush_save(self, done=None):
        """关闭窗口 / 退出前：让页面把内存里的最新数据立即同步写进 data.json，
        不等 save() 的 700ms 防抖，防止最后一次改动只留在 localStorage。"""
        try:
            page = getattr(self, "page", None)
            if page is None:
                if done:
                    done()
                return
            js = ("(function(){var a=document.activeElement;"
                  "if(a&&/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))a.blur();"
                  "return (typeof flushSaveSync==='function')?flushSaveSync():true;})()")
            def _after(ok):
                log("关闭自动保存 %s" % ("成功" if ok else "失败"))
                if done:
                    done()
            page.runJavaScript(js, _after)
        except Exception as e:
            log("关闭自动保存异常: %s" % e)
            if done:
                done()

    def restart_app(self):
        """托盘「重启」：先同步保存并正常退出，再由独立小助手拉起新实例。

        不能直接在本进程里再开一个：单实例锁和内嵌端口要等旧进程彻底退出才释放。
        助手继承本进程权限（若本实例是管理员，重启后仍是管理员，不需要再点 UAC）。
        """
        if getattr(self, "_restarting", False) or self._quitting:
            return
        self._restarting = True
        log("正在重启…")
        pid = os.getpid()
        # 若外层有守护（启动.pyw 的守护循环，或沙箱里的重启循环）：
        # 本进程只负责保存并带退出码 42 退出，守护看到 42 会立刻拉起新实例。
        # 这样新实例和旧实例出自同一个直系父进程，不会因为隔层 spawn 导致 QtWebEngine 网络服务崩溃。
        if os.environ.get("ZXSJ_SUPERVISED") == "1" or os.environ.get("ZXSJ_LOOP") == "1":
            self._exit_code = 42
            self.quit_app()
            return
        target = os.path.join(BASE, "app.py")
        restart_log = os.path.join(srv.DATA_DIR, "restart.log")
        helper = (
            "import ctypes,time,subprocess,sys,traceback\n"
            "LOG=%s\n"
            "f0=open(LOG,'ab')\n"
            "try:\n"
            "    k=ctypes.windll.kernel32;k.OpenProcess.restype=ctypes.c_void_p\n"
            "    k.GetExitCodeProcess.argtypes=[ctypes.c_void_p,ctypes.POINTER(ctypes.c_ulong)]\n"
            "    pid=%d\n"
            "    for _ in range(120):\n"
            "        h=k.OpenProcess(0x1000,False,pid)\n"
            "        if not h: break\n"
            "        code=ctypes.c_ulong(0)\n"
            "        k.GetExitCodeProcess(ctypes.c_void_p(h),ctypes.byref(code))\n"
            "        k.CloseHandle(ctypes.c_void_p(h))\n"
            "        if code.value!=259: break\n"
            "    time.sleep(0.8)\n"
            "    f=open(LOG,'ab')\n"
            "    try:\n"
            "        p=subprocess.Popen([sys.executable,%s],cwd=%s,"
            "stdin=subprocess.DEVNULL,stdout=f,stderr=f,"
            "creationflags=0x00000008|0x00000200|0x01000000)\n"
            "    except OSError:\n"
            "        p=subprocess.Popen([sys.executable,%s],cwd=%s,"
            "stdin=subprocess.DEVNULL,stdout=f,stderr=f,"
            "creationflags=0x00000008|0x00000200)\n"
            "    f.close()\n"
            "    f0.write(('spawned pid='+str(p.pid)+'\\n').encode('utf-8'))\n"
            "except Exception:\n"
            "    f0.write(traceback.format_exc().encode('utf-8'))\n"
            "finally:\n"
            "    f0.close()\n"
        ) % (json.dumps(restart_log), pid,
             json.dumps(target), json.dumps(BASE),
             json.dumps(target), json.dumps(BASE))
        try:
            with open(restart_log, "ab") as f:
                subprocess.Popen([sys.executable, "-c", helper], cwd=BASE,
                                 stdin=subprocess.DEVNULL, stdout=f, stderr=f,
                                 creationflags=0x00000008 | 0x00000200 | 0x01000000,
                                 close_fds=True)
        except OSError:
            try:
                with open(restart_log, "ab") as f:
                    subprocess.Popen([sys.executable, "-c", helper], cwd=BASE,
                                     stdin=subprocess.DEVNULL, stdout=f, stderr=f,
                                     creationflags=0x00000008 | 0x00000200,
                                     close_fds=True)
            except Exception as e:
                log("重启助手启动失败：%s" % e)
                self._restarting = False
                return
        self.quit_app()

    def quit_app(self):
        if self._quitting:
            return
        self._quitting = True
        if hasattr(self, "flow"):
            self.flow.stop()
        # 保存回调回来就退；万一页面卡住，1.5 秒后强制退出，避免关不掉
        guard = QTimer(self)
        guard.setSingleShot(True)
        guard.timeout.connect(QApplication.quit)
        guard.start(1500)
        self._exit_guard = guard
        self.flush_save(lambda: QTimer.singleShot(0, QApplication.quit))

    def closeEvent(self, e):
        """点窗口的 X：先自动保存，再收进托盘，不退出。"""
        if self._quitting:
            e.accept()
            return
        if not self.tray_ok:
            self.flush_save()
            e.accept()
            return
        e.ignore()
        self.flush_save()
        self.hide()
        self.tray.showMessage(TITLE, "已收进右下角托盘，双击图标可重新打开。",
                              QSystemTrayIcon.Information, 2500)
        log("已收进托盘")

    def changeEvent(self, e):
        """最小化保留任务栏图标，点任务栏图标即可还原（不会退出）。"""
        super().changeEvent(e)

    # ---- 事件 ----

    def on_loaded(self, ok):
        if ok:
            log("界面就绪")
            if hasattr(self, "flow"):
                self.flow.refresh_system_hotkeys()
                self.flow.register_raw_input(int(self.winId()))
                QTimer.singleShot(400, self.native.requestZxState)
        else:
            QMessageBox.warning(self, "加载失败", "页面没加载出来，看看控制台输出。")
        # 自检：设了 ZXSJ_SHOT=路径 时，界面就绪后截一张图再自动退出（排查渲染问题用）
        shot = os.environ.get("ZXSJ_SHOT")
        if shot:
            def probe():
                self.page.runJavaScript(
                    "JSON.stringify({native:!!window.__zxNative, folder:window.__zxFolder||'',"
                    "fs:fsSupported(), dock:(document.getElementById('saveDockFolder')||{}).textContent})",
                    lambda r: log("自检 %s" % r))
            QTimer.singleShot(1200, probe)

            # 再验一遍「保存备份」真的能落盘：直接调原生桥写一个测试串
            def save_probe():
                self.cfg["folder"] = srv.SNAPS
                self.native.saveBackup('{"accounts":[],"_probe":true}')
            QTimer.singleShot(1700, save_probe)

            def grab():
                self.view.grab().save(shot)
                log("截图 -> %s" % shot)
                QApplication.quit()
            QTimer.singleShot(3000, grab)

        # 自检：设了 ZXSJ_TEST_RESTART=秒数 时，界面就绪后自动走一遍托盘「重启」流程
        tr = os.environ.get("ZXSJ_TEST_RESTART")
        if tr:
            QTimer.singleShot(int(float(tr) * 1000), self.restart_app)

    def toast(self, msg):
        self.page.runJavaScript(
            "if(typeof toast==='function') toast(%s);" % json.dumps(msg, ensure_ascii=False))

    def on_download(self, item):
        """网页里的 a.download（导出 JSON / 导出 Excel）在这里落地。"""
        name = item.suggestedFileName() or "download"
        d = self.cfg.get("downloadDir")
        if not d or not os.path.isdir(d):
            d = QFileDialog.getExistingDirectory(self, "选择导出文件的保存位置", self.cfg.get("folder") or srv.DATA_DIR)
            if not d:
                item.cancel()
                return
            self.cfg["downloadDir"] = d
            save_cfg(self.cfg)

        path = os.path.join(d, name)
        n = 1
        stem, ext = os.path.splitext(name)
        while os.path.exists(path):
            path = os.path.join(d, "%s(%d)%s" % (stem, n, ext))
            n += 1

        item.setPath(path)
        item.accept()
        log("导出 -> %s" % path)
        QTimer.singleShot(300, lambda: self.toast("已导出到「%s」" % path))


# ---------------------------------------------------------------- 入口

def main():
    os.makedirs(srv.DATA_DIR, exist_ok=True)
    os.makedirs(srv.SNAPS, exist_ok=True)
    # 用 pythonw / 批处理 start / 双击 .pyw 启动时没有控制台，sys.stdout 和 sys.stderr 都是 None：
    # 这会让后面的 faulthandler.enable() 直接抛 RuntimeError 秒退（表现就是"双击了没反应"）。
    # 这里先把它们接到 app.log，保证日志能落盘、faulthandler 也能正常注册。
    for _n in ("stdout", "stderr"):
        if getattr(sys, _n) is None:
            try:
                setattr(sys, _n, open(LOGF, "a", encoding="utf-8", errors="replace", buffering=1))
            except OSError:
                pass
    if not os.path.isdir(os.path.join(BASE, "web")):
        log("[fatal] 找不到 web 目录: %s" % BASE)
        return 1

    try:
        faulthandler.enable()
    except (RuntimeError, ValueError, OSError):
        pass
    app = QApplication(sys.argv)
    app.setApplicationName(TITLE)
    # 关键：窗口收进托盘后 Qt 默认会认为"最后一个窗口关了"而退出整个程序，必须关掉这个行为
    app.setQuitOnLastWindowClosed(False)

    # 单实例：已经在跑就别开第二个（两个窗口抢同一个 data.json 会互相覆盖）
    # QLockFile 能识别死锁（进程被强杀后残留的锁文件会自动失效），不用手动清
    lock = QLockFile(LOCK_FILE)
    locked = False
    # 托盘「重启」时旧进程可能刚退出、锁还没完全释放，给 2 秒重试窗口
    for _ in range(20):
        if lock.tryLock(100):
            locked = True
            break
        time.sleep(0.1)
    if not locked:
        QMessageBox.information(None, TITLE, "程序已经在运行了，请看右下角托盘图标。")
        return 0

    # 后端服务：本进程内的守护线程，窗口关掉它就退出
    httpd = srv.QuietServer(("127.0.0.1", PORT), srv.Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    try:
        is_admin = bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        is_admin = False
    log("运行权限：%s" % ("管理员（与管理员游戏同权限）" if is_admin else "普通（若游戏为管理员，按键可能被系统拦截）"))
    log("数据目录 %s" % srv.DATA_DIR)
    log("数据文件 %s" % srv.DATA)
    log("内嵌服务 http://127.0.0.1:%d/ （仅本机可访问）" % PORT)

    win = Win()
    win.show()
    code = app.exec_()
    if getattr(win, "_exit_code", None) is not None:
        code = win._exit_code

    # 退出清理：WebEngine 的渲染进程还在跑时让 Qt 对象按正常顺序析构会段错误，
    # 所以先停服务、再显式拆掉视图和 profile，最后直接 os._exit 跳过解释器收尾。
    try:
        httpd.shutdown()
    except Exception:
        pass
    try:
        win.view.setPage(None)
        win.page.deleteLater()
        win.profile.deleteLater()
        app.processEvents()
    except Exception:
        pass
    log("已退出")
    try:
        if sys.stdout is not None:
            sys.stdout.flush()
    except (AttributeError, ValueError, OSError):
        pass
    os._exit(0 if code == 0 else code)


if __name__ == "__main__":
    sys.exit(main())
