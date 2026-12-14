# 裁一块图出来放大看细节（同样不依赖 PIL，自己解 PNG）。
# 用法：python crop.py 图.png x y w h 输出.png [放大倍数]
import sys, zlib, struct

def load(path):
    raw = open(path, "rb").read()
    pos, idat, w, h, bd, ct = 8, b"", 0, 0, 0, 0
    while pos < len(raw):
        ln = struct.unpack(">I", raw[pos:pos+4])[0]
        typ = raw[pos+4:pos+8]
        data = raw[pos+8:pos+8+ln]
        if typ == b"IHDR":
            w, h, bd, ct = struct.unpack(">IIBB", data[:10])
        elif typ == b"IDAT":
            idat += data
        elif typ == b"IEND":
            break
        pos += 12 + ln
    ch = {0:1, 2:3, 3:1, 4:2, 6:4}[ct]
    buf = zlib.decompress(idat)
    stride = w * ch
    out = bytearray(h * stride)
    prev = bytearray(stride)
    p = 0
    for y in range(h):
        f = buf[p]; p += 1
        line = bytearray(buf[p:p+stride]); p += stride
        if f == 1:
            for i in range(ch, stride): line[i] = (line[i] + line[i-ch]) & 255
        elif f == 2:
            for i in range(stride): line[i] = (line[i] + prev[i]) & 255
        elif f == 3:
            for i in range(stride):
                a = line[i-ch] if i >= ch else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i-ch] if i >= ch else 0
                b = prev[i]
                c = prev[i-ch] if i >= ch else 0
                pa, pb, pc = abs(b-c), abs(a-c), abs(a+b-2*c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 255
        out[y*stride:(y+1)*stride] = line
        prev = line
    return w, h, ch, out

def save(path, w, h, rgb):
    raw = bytearray()
    for y in range(h):
        raw.append(0)
        raw += rgb[y*w*3:(y+1)*w*3]
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 6))
    png += chunk(b"IEND", b"")
    open(path, "wb").write(png)

src, x0, y0, cw, chh, dst = sys.argv[1], *[int(v) for v in sys.argv[2:6]], sys.argv[6]
zoom = int(sys.argv[7]) if len(sys.argv) > 7 else 2

w, h, ch, buf = load(src)
sx, sy = w / 960.0, h / 540.0
x0, y0 = int(x0 * sx), int(y0 * sy)
cw, chh = int(cw * sx), int(chh * sy)

ow, oh = cw * zoom, chh * zoom
out = bytearray(ow * oh * 3)
for y in range(oh):
    syy = y0 + y // zoom
    if syy >= h: syy = h - 1
    for x in range(ow):
        sxx = x0 + x // zoom
        if sxx >= w: sxx = w - 1
        i = (syy * w + sxx) * ch
        o = (y * ow + x) * 3
        out[o:o+3] = buf[i:i+3]
save(dst, ow, oh, out)
print("%s  %dx%d" % (dst, ow, oh))