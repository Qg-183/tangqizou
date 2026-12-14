# 采样 PNG 像素。没有 PIL，自己解 zlib + 逐行反滤波。
# 用法：python px.py 图.png x1,y1 x2,y2 ...   （坐标按 960x540 逻辑画布给，内部按实际尺寸折算）
import sys, zlib, struct

def load(path):
    raw = open(path, "rb").read()
    assert raw[:8] == b"\x89PNG\r\n\x1a\n"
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
    assert bd == 8, "只支持 8 位"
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

def main():
    w, h, ch, buf = load(sys.argv[1])
    sx, sy = w / 960.0, h / 540.0
    for arg in sys.argv[2:]:
        x, y = [float(v) for v in arg.split(",")]
        px, py = int(x * sx), int(y * sy)
        i = (py * w + px) * ch
        r, g, b = buf[i], buf[i+1], buf[i+2]
        print("%-12s #%02X%02X%02X   rgb(%3d,%3d,%3d)" % (arg, r, g, b, r, g, b))

main()