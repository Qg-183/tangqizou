# 截图工具：从 preview.html 导出像素级精确的 960×540 画面。
#
# 为什么不用 chrome --screenshot：
#   headless 的窗口尺寸和视口尺寸对不上（宽度差 22、高度差 98），
#   而且这个差值随窗口尺寸跳变，截出来的图会被拉伸或从右边裁掉一截。
#   所以走 canvas.toDataURL：preview.html 加 ?capture=1 会把画布自身的
#   PNG dataURL 塞进一个隐藏 div，这里用 --dump-dom 把 base64 取出来解码。
#   与窗口多大完全无关。
#
# 用法：python shot.py <输出文件> <查询串>
#   python shot.py screenshot.png "?scene=1&t=48"
#   python shot.py docs/screens/02_quiz.png "?quiz=1"

import base64, os, re, struct, subprocess, sys, tempfile

CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
ROOT = os.path.dirname(os.path.abspath(__file__))


def png_size(raw):
    """从 PNG 头里读宽高（IHDR 固定在第 16~23 字节），省掉 PIL 依赖。"""
    if len(raw) < 24 or raw[:8] != b"\x89PNG\r\n\x1a\n":
        return (0, 0)
    w, h = struct.unpack(">II", raw[16:24])
    return (w, h)


def _run_chrome(url):
    """跑一次 Chrome，返回它 dump 出来的 HTML。
    输出重定向到临时文件再读，不走管道 —— 走管道时 --dump-dom 会吐 5MB 左右
    的 HTML（base64 PNG 全在里面），管道缓冲区一满 Chrome 就堵在那儿写不进去，
    python 又还没开始读，两边互相等，表现就是截图时好时坏、偶尔被 SIGTERM 掉。
    超时按"被杀掉"处理，交给上层重试：这是 Chrome headless 自己偶发卡死，不是代码问题。"""
    tmp = os.path.join(tempfile.gettempdir(), "shot_dom_%d.html" % os.getpid())
    try:
        with open(tmp, "w", encoding="utf-8", errors="ignore") as fo:
            subprocess.run([
                CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                "--force-device-scale-factor=1",
                "--window-size=1000,700",
                "--virtual-time-budget=6000",
                "--dump-dom", url
            ], stdout=fo, stderr=subprocess.DEVNULL, timeout=45)
        with open(tmp, "r", encoding="utf-8", errors="ignore") as fi:
            return fi.read()
    except subprocess.TimeoutExpired:
        return ""
    finally:
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except OSError:
            pass


def shot(out_path, query="", dpr=2, tries=4):
    q = query
    if "dpr=" not in q:
        q = (q + "&dpr=%d" % dpr) if q else "?dpr=%d" % dpr
    if "capture=1" not in q:
        q = (q + "&capture=1") if q else "?capture=1"
    url = "file:///" + os.path.join(ROOT, "preview.html").replace("\\", "/") + q

    html, m = "", None
    for k in range(tries):
        html = _run_chrome(url)
        m = re.search(r'<div id="cap"[^>]*>(data:image/png;base64,[A-Za-z0-9+/=]+)</div>', html)
        if m:
            break
        # 拿到了 DOM 但没有 cap → 是页面报错，不是 Chrome 卡死，重试也没用
        if "CAPFAIL|" in html or "<body" in html:
            break
        sys.stderr.write("  第 %d 次抓取为空，重试…\n" % (k + 1))

    if not m:
        fail = re.search(r"CAPFAIL\|([^<]*)", html)
        raise SystemExit("导出失败：" + (fail.group(1) if fail else "没找到 cap 数据，检查查询串"))

    raw = base64.b64decode(m.group(1).split(",", 1)[1])
    # canvas.toDataURL 给的就是完整 PNG，直接落盘即可，不需要再解码重编码
    parent = os.path.dirname(os.path.abspath(out_path))
    if parent and not os.path.isdir(parent):
        os.makedirs(parent)
    with open(out_path, "wb") as f:
        f.write(raw)
    w, h = png_size(raw)
    print("%s  %dx%d" % (out_path, w, h))


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    shot(sys.argv[1], sys.argv[2])
