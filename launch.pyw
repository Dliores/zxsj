# -*- coding: utf-8 -*-
"""双击直接启动牛马打工日记（不经过 cmd / bat，无黑框）。

本文件是「守护入口」：它启动 app.py 子进程并等待退出；
托盘里点「重启」时 app.py 会带着退出码 42 退出，这里看到 42 就立刻重新拉起，
所以重启不会闪退，也不需要再次双击。
"""
import os
import subprocess
import sys
import time

BASE = os.path.dirname(os.path.abspath(__file__))
os.chdir(BASE)


def _data_dir():
    env = os.environ.get("ZXSJ_DATA_DIR")
    if env:
        return env
    p = os.path.join(BASE, "数据路径.txt")
    if os.path.isfile(p):
        try:
            for line in open(p, encoding="utf-8", errors="ignore"):
                s = line.strip()
                if s and not s.startswith("#"):
                    return s
        except OSError:
            pass
    return os.path.join(os.path.dirname(BASE), "数据")


def main():
    env = dict(os.environ)
    env["ZXSJ_SUPERVISED"] = "1"
    exe = sys.executable
    try:
        os.makedirs(_data_dir(), exist_ok=True)
    except OSError:
        pass
    logf = os.path.join(_data_dir(), "启动日志.log")
    while True:
        try:
            out = open(logf, "ab")
        except OSError:
            out = subprocess.DEVNULL
        try:
            p = subprocess.Popen([exe, os.path.join(BASE, "app.py")], cwd=BASE, env=env,
                                 stdin=subprocess.DEVNULL, stdout=out, stderr=out)
            try:
                out.close()
            except Exception:
                pass
            rc = p.wait()
        except Exception:
            try:
                with open(logf, "a", encoding="utf-8") as f:
                    f.write("[%s] 拉起 app.py 失败: %r\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), sys.exc_info()[1]))
            except OSError:
                pass
            return
        try:
            with open(logf, "a", encoding="utf-8") as f:
                f.write("[%s] app.py 退出 rc=%s\n" % (time.strftime("%Y-%m-%d %H:%M:%S"), rc))
        except OSError:
            pass
        if rc == 42:
            continue
        break


if __name__ == "__main__":
    main()
