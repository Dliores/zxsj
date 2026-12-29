# -*- coding: utf-8 -*-
"""依赖查看 / 检测 / 自动安装（仅用 Python 标准库）。

用法：
    python install_deps.py                 # 显示依赖清单与本机状态
    python install_deps.py --check         # 只检测缺失
    python install_deps.py --install       # 按 selected.txt 安装所选包
    python install_deps.py --install --mirror tsinghua
"""
import argparse
import importlib.metadata as md
import os
import subprocess
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
SEL = os.path.join(BASE, "selected.txt")

# (pip 包名, 导入名, 安装后体积, 对应功能)
PACKAGES = [
    ("PyQt5==5.15.11", "PyQt5", "约 274 MB（含 Qt5/WebEngine）", "原生窗口、内嵌浏览器、托盘、悬浮窗、富角色卡片、全局热键、剪贴板监听"),
    ("PyQtWebEngine==5.15.8", "PyQtWebEngine", "（含在 PyQt5 内）", "在原生窗口内加载 web/index.html 界面"),
    ("numpy==2.2.2", "numpy", "约 31 MB", "图像矩阵运算：模板匹配、颜色阈值、连通域、数字字形比对"),
    ("opencv-python-headless", "opencv-python-headless", "约 65 MB（推荐）", "截图解码、缩放、色彩转换、模板匹配、角标识别（不含 GUI，省约 70MB）"),
    ("opencv-python", "opencv-python", "约 135 MB（完整版）", "同上，额外含 imshow / 视频 IO；与 headless 版二选一"),
]

MIRRORS = {
    "pypi": "",
    "tsinghua": "-i https://pypi.tuna.tsinghua.edu.cn/simple",
    "aliyun": "-i https://mirrors.aliyun.com/pypi/simple/",
}


def installed(import_name):
    try:
        return md.version(import_name)
    except md.PackageNotFoundError:
        return None


def show_list():
    print("Python: %s %s" % (sys.executable, sys.version.split()[0]))
    print("\n%-28s %-14s %-26s %s" % ("包名", "状态", "体积", "对应功能"))
    print("-" * 110)
    for pkg, imp, size, desc in PACKAGES:
        v = installed(imp)
        state = "已装 " + v if v else "未安装"
        print("%-28s %-14s %-26s %s" % (pkg, state, size, desc))
    print("\n未使用：requests（银价用标准库 urllib）、openpyxl（Excel 由前端纯 JS 导出）")
    print("推荐组合安装体积约 370 MB；只使用网页界面可不装任何包。")


def selected_packages():
    if not os.path.isfile(SEL):
        return ["PyQt5==5.15.11", "PyQtWebEngine==5.15.8", "numpy==2.2.2", "opencv-python-headless"]
    line = ""
    with open(SEL, encoding="utf-8", errors="ignore") as f:
        for raw in f:
            s = raw.strip()
            if s and not s.startswith("#"):
                line = s
                break
    return line.split() if line else []


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="只检测缺失包")
    ap.add_argument("--install", action="store_true", help="按 selected.txt 安装")
    ap.add_argument("--mirror", choices=list(MIRRORS), default="pypi")
    args = ap.parse_args()
    if not args.check and not args.install:
        show_list()
        return 0
    pkgs = selected_packages()
    missing = [p for p in pkgs if not installed(p.split("==")[0])]
    if args.check:
        print("已选：%s" % " ".join(pkgs))
        print("缺失：%s" % (" ".join(missing) if missing else "无，全部已安装"))
        return 0
    if not pkgs:
        print("selected.txt 为空，无需安装。")
        return 0
    cmd = [sys.executable, "-m", "pip", "install"] + pkgs
    if MIRRORS[args.mirror]:
        cmd += MIRRORS[args.mirror].split()
    print("执行：%s" % " ".join(cmd))
    rc = subprocess.call(cmd)
    if rc:
        print("安装失败，可尝试 --mirror tsinghua 或 --mirror aliyun")
        return rc
    print("安装完成，现在可以运行展示包根目录的 启动.pyw")
    return 0


if __name__ == "__main__":
    sys.exit(main())
