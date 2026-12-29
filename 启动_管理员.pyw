# -*- coding: utf-8 -*-
"""双击直接启动牛马打工日记（管理员版，不经过 cmd / bat，无黑框）。

真正的守护逻辑在 launch.pyw 里（ASCII 文件名，方便 .bat 调用）。
要用管理员权限跑，请先右键这个文件 →「以管理员身份运行」，或者用「启动_管理员.bat」。
"""
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
if BASE not in sys.path:
    sys.path.insert(0, BASE)

import launch  # noqa: E402

if __name__ == "__main__":
    launch.main()
