#!/usr/bin/env python3
"""FlowRead 的翻页 F 标志，扩展与商店的 SVG / PNG 共用一份曲线。无第三方依赖。"""
import os, struct, zlib
from math import ceil, sqrt

SS = 8
TOP, BOTTOM = (58, 114, 252), (71, 53, 209)
# 每条轮廓由起点、三次贝塞尔控制点和终点组成，坐标系为 64 × 64。
PAGES = [
    ((255, 255, 255), [(14, 32), (17, 20, 22, 12, 34, 12),
                       (42, 12, 48, 15, 56, 11), (54, 20, 49, 25, 40, 25),
                       (30, 25, 24, 21, 14, 32)]),
    ((130, 255, 229), [(10, 53), (13, 35, 20, 28, 31, 29),
                       (37, 29.5, 41, 31, 47, 28), (44, 38, 37, 40, 29, 40),
                       (24, 40, 25, 54, 10, 53)]),
]


def png(path, w, h, rgba):
    raw = b''.join(b'\x00' + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    with open(path, 'wb') as f:
        f.write(b'\x89PNG\r\n\x1a\n')
        f.write(chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)))
        f.write(chunk(b'IDAT', zlib.compress(raw, 9)))
        f.write(chunk(b'IEND', b''))


def hex_color(rgb):
    return '#%02x%02x%02x' % rgb


def write_svg(path):
    with open(path, 'w', encoding='utf-8') as f:
        print('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">', file=f)
        print('  <title>FlowRead</title>', file=f)
        print('  <linearGradient id="flow" x2="0" y2="1">', file=f)
        print(f'    <stop stop-color="{hex_color(TOP)}"/>', file=f)
        print(f'    <stop offset="1" stop-color="{hex_color(BOTTOM)}"/>', file=f)
        print('  </linearGradient>', file=f)
        print('  <rect width="64" height="64" rx="15" fill="url(#flow)"/>', file=f)
        for color, curve in PAGES:
            d = ' '.join(str(n) for segment in curve[1:] for n in segment)
            print(f'  <path fill="{hex_color(color)}" d="M{curve[0][0]} {curve[0][1]} C{d}Z"/>', file=f)
        print('</svg>', file=f)


def edges(curve):
    x, y = curve[0]
    for a, b, c, d, end_x, end_y in curve[1:]:
        last = (x, y)
        for i in range(1, 65):
            t, u = i / 64, 1 - i / 64
            point = (x*u**3 + 3*a*t*u*u + 3*c*u*t*t + end_x*t**3,
                     y*u**3 + 3*b*t*u*u + 3*d*u*t*t + end_y*t**3)
            yield (*last, *point)
            last = point
        x, y = end_x, end_y


def render(size):
    scale = size * SS / 64
    shapes = [(color, list(edges(curve))) for color, curve in PAGES]
    out = []
    # 按扫描线计算轮廓交点，累加每个像素的覆盖率。
    for py in range(size):
        row = [[0, 0, 0, 0] for _ in range(size)]
        for sy in range(SS):
            y = (py * SS + sy + .5) / scale
            bg = tuple(a + (b-a)*y/64 for a, b in zip(TOP, BOTTOM))
            inset = 15 - sqrt(225 - max(0, 15-y, y-49)**2)
            runs = [(inset, 64-inset, (*bg, 1))]
            for color, lines in shapes:
                xs = sorted(x1 + (x2-x1)*(y-y1)/(y2-y1) for x1, y1, x2, y2 in lines
                            if (y1 <= y < y2) or (y2 <= y < y1))
                delta = tuple(c-b for c, b in zip(color, bg))
                runs.extend((a, b, delta) for a, b in zip(xs[::2], xs[1::2]))
            for left, right, channels in runs:
                start, stop = ceil(left*scale-.5), ceil(right*scale-.5)
                for px in range(start//SS, (stop+SS-1)//SS):
                    n = min(stop, (px+1)*SS) - max(start, px*SS)
                    for i, c in enumerate(channels):
                        row[px][i] += c*n
        for r, g, b, coverage in row:
            out.extend(round(c/(coverage or 1)) for c in (r, g, b))
            out.append(round(255 * coverage / SS**2))
    return out


here = os.path.dirname(os.path.abspath(__file__))
dst = os.path.join(here, '..', 'extension', 'icons')
os.makedirs(dst, exist_ok=True)
for s in (16, 32, 48, 128):
    png(os.path.join(dst, f'icon{s}.png'), s, s, render(s))

# 商店图标：128×128，图案 96×96 居中，四周 16px 透明留白（Chrome Web Store 规范）
art = render(96)
store = [0] * (128 * 128 * 4)
for y in range(96):
    for x in range(96):
        i, j = (y * 96 + x) * 4, ((y + 16) * 128 + x + 16) * 4
        store[j:j + 4] = art[i:i + 4]
store_dir = os.path.join(here, '..', 'store', 'assets')
os.makedirs(store_dir, exist_ok=True)
write_svg(os.path.join(store_dir, 'flowread.svg'))
png(os.path.join(store_dir, 'store-icon-128.png'), 128, 128, store)

# Edge Add-ons 商店徽标：300×300（1:1）
png(os.path.join(store_dir, 'edge-logo-300.png'), 300, 300, render(300))
print('ok')
