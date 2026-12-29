# -*- coding: utf-8 -*-
"""双击直接启动牛马打工日记（不经过 cmd / bat，无黑框）。

真正的守护逻辑在 launch.pyw 里（ASCII 文件名，方便 .bat 调用）；
这里只是给它起个中文名，方便你在文件夹里认出来双击。
"""
import os
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
if BASE not in sys.path:
    sys.path.insert(0, BASE)

import launch  # noqa: E402

if __name__ == "__main__":
    launch.main()
