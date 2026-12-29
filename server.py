#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
牛马打工日记 · 本地服务

职责（只做前端做不到的三件事，其余全是静态文件服务）：
  1. 把数据落到本地 data.json —— 不再只锁在浏览器 localStorage 里
  2. 代理抓取银价 —— 绕开浏览器跨域限制，并缓存 + 留历史
  3. 每次写入自动留日期快照 —— 防误删、防覆盖

零第三方依赖，只用 Python 标准库。
"""

import json
import os
import sys
import time
import shutil
import urllib.request
import urllib.error
from datetime import datetime, timezone
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

# 启动.bat 已把控制台切到 UTF-8（chcp 65001），日志输出同步用 UTF-8，server.log 不再乱码
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except (AttributeError, ValueError):
    pass

BASE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(BASE, "web")
DATA_DIR_FILE = os.path.join(BASE, "数据路径.txt")


def _read_data_dir_file():
    """读程序目录里的「数据路径.txt」（# 开头是注释，取第一行有效路径；空 = 用默认位置）。"""
    for enc in ("utf-8-sig", "gbk"):
        try:
            with open(DATA_DIR_FILE, "r", encoding=enc) as f:
                lines = f.read().splitlines()
            for line in lines:
                s = line.strip().strip('"').strip("'").strip()
                if s and not s.startswith("#"):
                    return s
            return None
        except UnicodeDecodeError:
            continue
        except OSError:
            return None
    return None


def _resolve_data_dir():
    """数据目录与程序目录分离，优先级：环境变量 ZXSJ_DATA_DIR > 数据路径.txt > 同级「数据」。

    这样重装/覆盖/打包程序都不会碰存档；想换位置只改「数据路径.txt」一行即可。
    """
    raw = (os.environ.get("ZXSJ_DATA_DIR") or "").strip().strip('"').strip("'").strip()
    raw = raw or _read_data_dir_file()
    if raw:
        return os.path.abspath(raw if os.path.isabs(raw) else os.path.join(BASE, raw))
    return os.path.abspath(os.path.join(os.path.dirname(BASE), "数据"))


DATA_DIR = _resolve_data_dir()
DATA = os.path.join(DATA_DIR, "data.json")
SNAPS = os.path.join(DATA_DIR, "snapshots")
SILVER_CACHE = os.path.join(DATA_DIR, "silver-cache.json")
HISTORY = os.path.join(DATA_DIR, "silver-history.jsonl")
THEME_BG = os.path.join(DATA_DIR, "theme-bg.png")


def _auto_migrate_legacy():
    """从旧版（数据混在程序目录）首次升级：自动把存档/快照/配置/缓存搬到独立数据目录。

    只有既没设环境变量、也没写「数据路径.txt」时才自动搬；显式指定新目录时不自动搬，
    避免用户故意指向空目录重置数据时被旧存档覆盖。
    """
    if os.environ.get("ZXSJ_DATA_DIR") or _read_data_dir_file():
        return
    legacy = os.path.join(BASE, "data.json")
    if not os.path.isfile(legacy) or os.path.exists(DATA):
        return
    os.makedirs(DATA_DIR, exist_ok=True)
    files = [os.path.join(BASE, n) for n in (
        "data.json", "data.json.prev", "config.json", "app.log",
        "silver-cache.json", "silver-history.jsonl",
    )] + [os.path.join(BASE, "web", "theme-bg.png")]
    for src in files:
        if os.path.isfile(src):
            try:
                shutil.move(src, os.path.join(DATA_DIR, os.path.basename(src)))
            except OSError as e:
                print("[warn] 迁移 %s 失败: %s" % (src, e))
    for d in ("snapshots", "backup", "profile"):
        src = os.path.join(BASE, d)
        if os.path.isdir(src):
            try:
                shutil.move(src, os.path.join(DATA_DIR, d))
            except OSError as e:
                print("[warn] 迁移 %s 失败: %s" % (src, e))
    print("[migrate] 已把旧数据从程序目录搬到 %s" % DATA_DIR)


_auto_migrate_legacy()

EXAMPLE_DATA = os.path.join(BASE, "示例数据.json")


def _seed_example():
    """分享版首次启动：数据目录还没有存档时，用自带的「示例数据.json」初始化一份，
    打开就能看到示例账号和本赛季设置；之后所有改动都写进 data.json，不会再被示例覆盖。"""
    if os.path.exists(DATA) or not os.path.isfile(EXAMPLE_DATA):
        return
    try:
        os.makedirs(DATA_DIR, exist_ok=True)
        with open(EXAMPLE_DATA, "r", encoding="utf-8") as f:
            obj = json.load(f)
        if not isinstance(obj, dict) or "accounts" not in obj:
            return
        obj["_savedAt"] = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
        tmp = DATA + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, indent=1)
        os.replace(tmp, DATA)
        print("[seed] 已从示例数据初始化 %s" % DATA)
    except (OSError, ValueError) as e:
        print("[warn] 初始化示例数据失败: %s" % e)


_seed_example()

PORT = int(os.environ.get("ZXSJ_PORT", "8767"))
SILVER_TTL = 300  # 银价缓存 5 分钟
SNAP_KEEP = 30    # 快照保留天数

# 上游银价数据（kirarikaryuu/zxsj-silver-price，GitHub Pages 上的 data.js）
SILVER_URLS = [
    "https://kirarikaryuu.github.io/zxsj-silver-price/data.js",
    "https://raw.githubusercontent.com/kirarikaryuu/zxsj-silver-price/main/data.js",
]
# 默认直连；如需代理请自行设置环境变量 ZXSJ_PROXY（例如 http://127.0.0.1:8080）
PROXY = os.environ.get("ZXSJ_PROXY", "")


# ---------------------------------------------------------------- 工具

def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def read_json(path, default=None):
    try:
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    except FileNotFoundError:
        return default
    except (OSError, ValueError) as e:
        print("[warn] 读 %s 失败: %s" % (path, e))
        return default


def write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)  # 原子替换，避免写一半崩掉留下坏文件


def log(msg):
    print("[%s] %s" % (datetime.now().strftime("%H:%M:%S"), msg), flush=True)


# ---------------------------------------------------------------- 数据

def snapshot():
    """把当前 data.json 复制到 snapshots/日期.json，同一天覆盖，过期清理。"""
    if not os.path.exists(DATA):
        return None
    os.makedirs(SNAPS, exist_ok=True)
    name = "牛马打工日记_%s.json" % datetime.now().strftime("%Y-%m-%d")
    dst = os.path.join(SNAPS, name)
    shutil.copy2(DATA, dst)
    # 清理过期
    cutoff = time.time() - SNAP_KEEP * 86400
    for fn in os.listdir(SNAPS):
        fp = os.path.join(SNAPS, fn)
        if fn.endswith(".json") and os.path.getmtime(fp) < cutoff:
            os.remove(fp)
    return name


def data_payload():
    d = read_json(DATA)
    if d is None:
        return 200, {"ok": True, "data": None}
    return 200, {
        "ok": True,
        "data": d,
        "savedAt": d.get("_savedAt"),
        "bytes": os.path.getsize(DATA),
    }


def save_payload(body):
    try:
        obj = json.loads(body.decode("utf-8"))
    except ValueError as e:
        return 400, {"ok": False, "error": "JSON 解析失败: %s" % e}

    if not isinstance(obj, dict) or "accounts" not in obj:
        return 400, {"ok": False, "error": "缺少 accounts 字段，不像本工具的存档"}

    # 先留旧文件的备份，再写新数据
    backup = DATA + ".prev"
    if os.path.exists(DATA):
        shutil.copy2(DATA, backup)

    obj["_savedAt"] = now_iso()
    write_json(DATA, obj)
    snap = snapshot()
    return 200, {"ok": True, "savedAt": obj["_savedAt"], "snapshot": snap}


# ---------------------------------------------------------------- 银价

def fetch_upstream(url, timeout=12):
    req = urllib.request.Request(url, headers={"User-Agent": "zxsj-tracker/1.0"})
    if PROXY:
        handler = urllib.request.ProxyHandler({"http": PROXY, "https": PROXY})
        opener = urllib.request.build_opener(handler)
    else:
        opener = urllib.request.build_opener()
    with opener.open(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def parse_silver(text):
    """上游是 data.js（形如 window.XXX = {...}），抠出 JSON 部分。"""
    start = text.find("{")
    end = text.rfind("}")
    if start < 0 or end <= start:
        raise ValueError("data.js 里找不到 JSON 主体")
    return json.loads(text[start:end + 1])


def silver_payload(force=False):
    cached = read_json(SILVER_CACHE)
    if cached and not force:
        age = time.time() - cached.get("_ts", 0)
        if age < SILVER_TTL:
            return 200, {"ok": True, "stale": False, "age": int(age), **cached["payload"]}

    errs = []
    for u in SILVER_URLS:
        try:
            raw = fetch_upstream(u)
            payload = parse_silver(raw)
            write_json(SILVER_CACHE, {"_ts": time.time(), "source": u, "payload": payload})
            # 追加历史，便于以后看银价曲线
            with open(HISTORY, "a", encoding="utf-8") as f:
                f.write(json.dumps({"ts": now_iso(), "payload": payload}, ensure_ascii=False) + "\n")
            log("银价已更新 <- %s" % u)
            return 200, {"ok": True, "stale": False, "source": u, "updated": now_iso(), **payload}
        except (urllib.error.URLError, OSError, ValueError) as e:
            errs.append("%s: %s" % (u, e))

    if cached:  # 抓不动就用旧的
        return 200, {"ok": True, "stale": True, "age": int(time.time() - cached.get("_ts", 0)),
                     "error": " | ".join(errs), **cached["payload"]}
    return 502, {"ok": False, "error": " | ".join(errs)}


# ---------------------------------------------------------------- HTTP

class Handler(SimpleHTTPRequestHandler):
    # HTTP/1.1 keep-alive：默认 1.0 会在每次响应后关连接，浏览器/undici 连接池复用时
    # 会撞上关闭（表现为随机请求 bytesRead=0 被断开），改 1.1 后彻底稳定
    protocol_version = "HTTP/1.1"

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=WEB, **kw)

    def end_headers(self):
        # 本地开发：不缓存，改了立刻生效（不用再靠 ?v=NN 顶缓存）
        if self.command == "GET" and not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        p = urlparse(self.path).path
        if p == "/api/data":
            return self._send(*data_payload())
        if p == "/api/silver":
            force = "1" in parse_qs(urlparse(self.path).query).get("force", [])
            return self._send(*silver_payload(force))
        if p == "/api/health":
            return self._send(200, {"ok": True, "data": os.path.exists(DATA),
                                    "dir": DATA_DIR, "port": PORT})
        if p == "/theme-bg.png":
            # 自定义背景图存在独立数据目录，不混进程序目录的 web/
            if not os.path.isfile(THEME_BG):
                self.send_error(404)
                return
            with open(THEME_BG, "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "image/png")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        return super().do_GET()

    def do_POST(self):
        if urlparse(self.path).path != "/api/data":
            return self._send(404, {"ok": False, "error": "未知接口"})
        n = int(self.headers.get("Content-Length", 0) or 0)
        if n <= 0 or n > 32 * 1024 * 1024:
            return self._send(400, {"ok": False, "error": "请求体长度异常: %d" % n})
        return self._send(*save_payload(self.rfile.read(n)))

    def log_message(self, fmt, *args):
        if args and "/api/" in str(args[0]):
            log(fmt % args)


class QuietServer(ThreadingHTTPServer):
    # 浏览器预连接后立刻断开是常态（WinError 10054），属正常噪音，不往日志里刷堆栈
    def handle_error(self, request, client_address):
        exc = sys.exc_info()[1]
        if isinstance(exc, (ConnectionResetError, ConnectionAbortedError)):
            return
        super().handle_error(request, client_address)


def main():
    os.makedirs(DATA_DIR, exist_ok=True)
    os.makedirs(SNAPS, exist_ok=True)
    if not os.path.isdir(WEB):
        print("[fatal] 找不到 web 目录: %s" % WEB)
        sys.exit(1)
    srv = QuietServer(("127.0.0.1", PORT), Handler)
    log("牛马打工日记 · 数据目录 %s" % DATA_DIR)
    log("牛马打工日记 · 数据文件 %s" % DATA)
    log("打开 http://127.0.0.1:%d/" % PORT)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        log("已停止")


if __name__ == "__main__":
    main()
