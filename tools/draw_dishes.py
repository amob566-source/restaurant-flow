"""Draws original flat food illustrations (SVG) for the RestaurantFlow demo menu."""
import math
import random
import sys
from pathlib import Path

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)


def c(x, y, r, fill, extra=''):
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{fill}" {extra}/>'


def e(x, y, rx, ry, fill, rot=0, extra=''):
    t = f'transform="rotate({rot} {x:.1f} {y:.1f})"' if rot else ''
    return f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{rx:.1f}" ry="{ry:.1f}" fill="{fill}" {t} {extra}/>'


def r(x, y, w, h, fill, rx=0, rot=0, extra=''):
    t = f'transform="rotate({rot} {x + w / 2:.1f} {y + h / 2:.1f})"' if rot else ''
    return f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" rx="{rx}" fill="{fill}" {t} {extra}/>'


def p(d, fill='none', extra=''):
    return f'<path d="{d}" fill="{fill}" {extra}/>'


def stroke(d, colour, width, extra=''):
    return p(d, 'none', f'stroke="{colour}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round" {extra}')


def blob(cx, cy, rx, ry, fill, seed, jitter=0.12, n=12, extra=''):
    """An irregular rounded shape."""
    rnd = random.Random(seed)
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        k = 1 + rnd.uniform(-jitter, jitter)
        pts.append((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k))
    mid = lambda a, b: ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    start = mid(pts[-1], pts[0])
    d = f'M{start[0]:.1f} {start[1]:.1f}'
    for i, pt in enumerate(pts):
        m = mid(pt, pts[(i + 1) % n])
        d += f' Q{pt[0]:.1f} {pt[1]:.1f} {m[0]:.1f} {m[1]:.1f}'
    return p(d + ' Z', fill, extra)


def scatter(cx, cy, rx, ry, count, seed, fn):
    rnd = random.Random(seed)
    out = []
    for _ in range(count):
        a = rnd.uniform(0, 2 * math.pi)
        d = math.sqrt(rnd.random())
        out.append(fn(cx + math.cos(a) * rx * d, cy + math.sin(a) * ry * d, rnd))
    return ''.join(out)


def shadow(cx=120, cy=212, rx=88, ry=12):
    return e(cx, cy, rx, ry, '#000', extra='opacity=".10"')


def plate(rim='#FFFFFF', well='#F4F6F6'):
    return (e(120, 130, 100, 98, '#000', extra='opacity=".10"')
            + c(120, 122, 98, rim) + c(120, 122, 78, well)
            + c(120, 122, 78, 'none', 'stroke="#E2E8E8" stroke-width="2"'))


def bowl(inner, outer='#FFFFFF'):
    return (e(120, 132, 96, 94, '#000', extra='opacity=".10"')
            + c(120, 122, 94, outer) + c(120, 122, 80, '#E8EEEE') + c(120, 124, 74, inner))


def lemon(x, y, rot=0, s=1.0):
    out = f'<g transform="translate({x} {y}) rotate({rot}) scale({s})">'
    out += p('M-24 0 A24 24 0 0 1 24 0 Z', '#F5C518')
    out += p('M-19 -1 A19 19 0 0 1 19 -1 Z', '#FFF3B0')
    for a in (35, 70, 110, 145):
        out += stroke(f'M0 -2 L{-math.cos(math.radians(a)) * 17:.1f} {-math.sin(math.radians(a)) * 17 - 1:.1f}', '#F5C518', 2)
    return out + '</g>'


def leaf(x, y, rot, s=1.0, fill='#3E9B4F'):
    return (f'<g transform="translate({x:.1f} {y:.1f}) rotate({rot:.0f}) scale({s:.2f})">'
            + p('M0 -14 C10 -8 10 8 0 14 C-10 8 -10 -8 0 -14 Z', fill)
            + stroke('M0 -11 L0 11', '#2A7339', 1.4) + '</g>')


def chip(x, y, rot, length=46, width=12):
    return (r(x - width / 2, y - length / 2, width, length, '#E9A93B', 4, rot)
            + r(x - width / 2 + 2, y - length / 2 + 2, width - 5, length - 6, '#F7CB5E', 3, rot))


def scoop(x, y, rad=27, base='#FFF2CF'):
    out = e(x + 3, y + rad * .75, rad * 1.05, rad * .32, '#000', extra='opacity=".12"')
    out += blob(x, y, rad, rad * .92, base, 7, .07, 14)
    out += e(x - rad * .35, y - rad * .38, rad * .28, rad * .18, '#FFFFFF', -35, 'opacity=".8"')
    out += scatter(x, y, rad * .7, rad * .6, 9, 3, lambda a, b, _: c(a, b, 1.1, '#6B4A2B'))
    return out


def save(name, bg, body):
    svg = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" role="img" aria-hidden="true">'
           f'<rect width="240" height="240" fill="{bg}"/>'
           + p('M-10 190 L90 -10 L150 -10 L50 190 Z', '#FFFFFF', 'opacity=".28"')
           + p('M110 250 L200 70 L225 70 L135 250 Z', '#FFFFFF', 'opacity=".20"')
           + body + '</svg>\n')
    (OUT / f'{name}.svg').write_text(svg)


# ---- soup ----
b = bowl('#E8772E')
b += blob(120, 126, 58, 54, '#F08C3A', 2, .08)
b += stroke('M92 122 C98 94 146 98 142 124 C139 144 108 142 110 126 C112 114 128 114 128 124', '#FFE8C7', 7)
b += scatter(120, 124, 50, 46, 26, 5, lambda x, y, g: leaf(x, y, g.uniform(0, 360), .28))
b += ('<g transform="rotate(-24 186 182)">' + r(158, 160, 62, 46, '#B9772F', 18)
      + r(164, 166, 50, 34, '#F3D9A4', 13) + c(178, 180, 3.5, '#E3C080') + c(194, 188, 2.5, '#E3C080') + c(200, 176, 2, '#E3C080') + '</g>')
save('item-soup', '#BFE9E2', b)

# ---- calamari ----
b = plate()
for i, (x, y, s) in enumerate([(92, 100, 25), (132, 88, 23), (116, 128, 27), (80, 140, 22), (143, 125, 21), (112, 162, 22)]):
    b += e(x + 2, y + 4, s, s * .85, '#000', i * 40, 'opacity=".10"')
    b += e(x, y, s, s * .85, 'none', i * 40, 'stroke="#D98F2B" stroke-width="14"')
    b += e(x, y, s, s * .85, 'none', i * 40, 'stroke="#F4BE55" stroke-width="8"')
    b += scatter(x, y, s + 4, s * .85 + 4, 14, i, lambda a, bb, g: c(a, bb, g.uniform(.8, 1.8), g.choice(['#FFF4D6', '#3B3B3B', '#C9751C'])))
b += c(170, 152, 24, '#FFFFFF', 'stroke="#D5DDDD" stroke-width="3"') + c(170, 152, 17, '#F6E8B1') + c(165, 148, 5, '#FFF8DC')
b += lemon(168, 90, 38)
save('item-calamari', '#CFE6F4', b)

# ---- halloumi ----
b = plate()
b += blob(120, 128, 60, 48, '#F6B73C', 11, .18, extra='opacity=".35"')
for i, (x, y, rot) in enumerate([(66, 90, -22), (96, 100, -12), (126, 112, -2)]):
    b += r(x + 3, y + 5, 52, 58, '#000', 12, rot, 'opacity=".10"')
    b += r(x, y, 52, 58, '#E9B45B', 12, rot) + r(x + 4, y + 4, 44, 50, '#FBE6AE', 9, rot)
    b += f'<g transform="rotate({rot} {x + 26} {y + 29})">'
    for k in (14, 28, 42):
        b += stroke(f'M{x + 10} {y + k + 6} L{x + 40} {y + k - 8}', '#A8601F', 5)
    b += '</g>'
b += scatter(122, 128, 62, 52, 16, 4, lambda x, y, g: c(x, y, 4.2, '#C4163C') + c(x - 1.2, y - 1.4, 1.2, '#FF9DB0'))
b += ''.join(leaf(x, y, a, .8) for x, y, a in [(164, 92, 40), (172, 108, 80), (76, 170, -60), (150, 170, 120)])
save('item-halloumi', '#FBE1CF', b)

# ---- fish & chips ----
b = plate()
for x, y, rot in [(150, 88, 28), (163, 101, 52), (170, 121, 8), (150, 112, -18), (158, 138, 68), (141, 97, 80)]:
    b += chip(x, y, rot)
b += blob(94, 118, 54, 32, '#C97F1E', 8, .13, 16, 'transform="rotate(-34 94 118)"')
b += blob(93, 115, 49, 27, '#EFAE3C', 9, .13, 16, 'transform="rotate(-34 93 115)"')
b += scatter(92, 114, 40, 24, 24, 12, lambda x, y, g: c(x, y, g.uniform(1.2, 3), g.choice(['#F9CE6B', '#D98F22'])))
b += c(116, 168, 27, '#FFFFFF', 'stroke="#D5DDDD" stroke-width="3"')
b += blob(116, 168, 20, 19, '#5FAE3C', 3, .08) + scatter(116, 168, 15, 14, 22, 6, lambda x, y, g: c(x, y, 3, g.choice(['#74C24B', '#4C9A2E'])))
b += lemon(66, 167, 20)
save('item-fishchips', '#BFE9E2', b)

# ---- burger ----
b = shadow(120, 204, 94, 13)
for i, x in enumerate(range(150, 214, 9)):
    b += chip(x, 146 - (i % 3) * 14, (i - 3) * 7, 70, 10)
b += p('M146 142 L216 142 L206 200 L156 200 Z', '#01857C') + p('M146 142 L216 142 L214 154 L148 154 Z', '#00CCBC')
b += r(30, 168, 128, 30, '#C9801F', 15) + r(30, 168, 128, 14, '#E59A33', 7)
b += r(28, 142, 132, 28, '#5B2E1A', 14) + scatter(94, 156, 58, 9, 22, 2, lambda x, y, g: c(x, y, 2, '#7A4128'))
b += p('M34 134 L154 134 L154 144 L136 144 L126 162 L116 144 L70 144 L58 158 L50 144 L34 144 Z', '#F8B51E')
b += r(36, 124, 116, 12, '#D83A2E', 6)
b += p('M24 120 Q36 106 50 118 Q64 104 78 118 Q94 104 108 118 Q124 104 138 118 Q152 106 164 120 Q156 134 138 126 Q122 138 108 126 Q92 138 78 126 Q62 138 50 126 Q34 136 24 120 Z', '#63B646')
b += p('M30 114 C30 46 158 46 158 114 Q158 120 150 120 L38 120 Q30 120 30 114 Z', '#D8861F')
b += p('M38 106 C42 60 146 60 150 106 C120 86 68 86 38 106 Z', '#EDA339')
for x, y, a in [(66, 82, -20), (88, 70, 10), (112, 76, 35), (132, 92, 55), (96, 90, -8), (56, 100, -40)]:
    b += e(x, y, 5, 2.8, '#FFF0C9', a)
save('item-burger', '#FFE3A8', b)

# ---- pie ----
b = plate()
b += blob(160, 140, 38, 34, '#FBE9A6', 4, .14) + blob(156, 135, 24, 20, '#FFF5CC', 5, .16)
b += blob(142, 164, 44, 20, '#8A4B22', 6, .2, extra='opacity=".9"')
b += blob(160, 138, 36, 31, '#FBE9A6', 4, .14) + blob(155, 132, 22, 18, '#FFF5CC', 5, .16)
cx, cy = 98, 108
b += c(cx + 3, cy + 6, 55, '#000', 'opacity=".12"')
for i in range(18):
    a = 2 * math.pi * i / 18
    b += c(cx + math.cos(a) * 47, cy + math.sin(a) * 47, 11, '#C47B25')
b += c(cx, cy, 47, '#E29B35') + c(cx - 4, cy - 5, 36, '#EFB04A')
b += stroke(f'M{cx - 16} {cy - 10} Q{cx - 6} {cy - 2} {cx - 14} {cy + 12}', '#9C5A17', 5)
b += stroke(f'M{cx + 2} {cy - 18} Q{cx + 12} {cy - 6} {cx + 4} {cy + 4}', '#9C5A17', 5)
b += stroke(f'M{cx + 18} {cy - 4} Q{cx + 26} {cy + 8} {cx + 16} {cy + 18}', '#9C5A17', 5)
b += leaf(92, 172, -70, .9) + leaf(106, 176, 70, .8)
save('item-pie', '#D9E8C5', b)

# ---- curry ----
b = bowl('#FBF8EE')
b += scatter(94, 122, 40, 62, 150, 9, lambda x, y, g: e(x, y, 3.6, 1.7, g.choice(['#FFFFFF', '#EEE6D0']), g.uniform(0, 180)))
b += p('M122 50 C170 54 194 90 194 124 C194 166 160 198 120 198 C140 170 100 150 124 118 C146 90 108 76 122 50 Z', '#D9791C')
b += scatter(158, 124, 24, 52, 24, 14, lambda x, y, g: c(x, y, 7, '#C99441') + c(x - 1.5, y - 2, 4.5, '#EBC171'))
b += ''.join(leaf(x, y, a, .72, '#2F7D3A') for x, y, a in [(152, 84, 30), (172, 116, -50), (144, 142, 80), (160, 166, 140), (138, 108, -10)])
b += c(56, 60, 34, '#E8B85C') + c(54, 58, 29, '#F4CE79') + scatter(54, 58, 24, 24, 18, 20, lambda x, y, g: c(x, y, g.uniform(1.4, 3.4), '#DFA946'))
save('item-curry', '#E6D5F2', b)

# ---- steak ----
b = plate()
for x, y, rot in [(158, 140, 62), (170, 124, 20), (148, 160, 84), (172, 148, -30), (140, 146, 38)]:
    b += chip(x, y, rot, 42)
b += blob(98, 112, 58, 42, '#6E3320', 15, .12, 14, 'transform="rotate(-24 98 112)"')
b += blob(96, 108, 52, 36, '#8F4529', 16, .1, 14, 'transform="rotate(-24 96 108)"')
for k in range(4):
    b += stroke(f'M{62 + k * 20} {132 - k * 6} L{84 + k * 20} {86 - k * 4}', '#4A1F12', 6)
b += stroke('M52 122 C60 96 96 70 130 74', '#F6D9B0', 7)
b += c(164, 80, 25, '#B71F1F') + c(164, 80, 20, '#E8453C') + ''.join(e(164 + math.cos(a) * 10, 80 + math.sin(a) * 10, 5, 3.4, '#FFB09A', math.degrees(a)) for a in (0, 1.57, 3.14, 4.71)) + c(164, 80, 3.5, '#FFB09A')
b += c(104, 170, 21, '#FFFFFF', 'stroke="#D5DDDD" stroke-width="3"') + c(104, 170, 15, '#C79A63') + scatter(104, 170, 10, 10, 8, 3, lambda x, y, g: c(x, y, 1.5, '#3B2A1A'))
save('item-steak', '#F4D0D0', b)

# ---- fries ----
b = shadow(120, 214, 66, 11)
rnd = random.Random(31)
for i in range(17):
    x = 68 + i * 6.4
    b += chip(x, 98 + rnd.uniform(-16, 22) + abs(i - 8) * 2.4, (i - 8) * 3.2 + rnd.uniform(-6, 6), 104, 11)
b += p('M54 112 Q120 144 186 112 L168 208 Q166 214 158 214 L82 214 Q74 214 72 208 Z', '#00CCBC')
b += p('M92 126 L120 130 L108 214 L86 214 Z', '#FFFFFF', 'opacity=".85"')
b += p('M148 130 L166 124 L150 214 L136 214 Z', '#01857C', 'opacity=".55"')
save('item-fries', '#FFE9B8', b)

# ---- salad ----
b = bowl('#DCEFD2')
rnd = random.Random(41)
for i in range(34):
    a = rnd.uniform(0, 2 * math.pi)
    d = math.sqrt(rnd.random()) * 52
    b += blob(120 + math.cos(a) * d, 124 + math.sin(a) * d, rnd.uniform(15, 24), rnd.uniform(12, 20), rnd.choice(['#4E9A39', '#6DB847', '#92CC5B', '#3C8233']), i, .28, 9)
for x, y in [(92, 100), (148, 140), (108, 156), (150, 94)]:
    b += c(x, y, 17, '#2F7D3A') + c(x, y, 14, '#D7F0BE') + ''.join(e(x + math.cos(k) * 6, y + math.sin(k) * 6, 2.8, 1.5, '#9CC77A', math.degrees(k)) for k in (0, 1.05, 2.1, 3.14, 4.19, 5.24))
for x, y in [(126, 110), (80, 134), (140, 170), (166, 120)]:
    b += c(x, y, 12, '#D6275A') + c(x, y, 9, '#FFF3F6')
save('item-salad', '#C9ECD8', b)

# ---- onion rings ----
b = plate()
for i, (x, y, rx) in enumerate([(88, 142, 38), (150, 140, 34), (118, 116, 40), (104, 92, 31), (146, 94, 28), (120, 164, 30)]):
    b += e(x + 2, y + 6, rx, rx * .62, 'none', (i * 29) % 50 - 25, 'stroke="#000" stroke-width="18" opacity=".10"')
    rot = (i * 29) % 50 - 25
    b += e(x, y, rx, rx * .62, 'none', rot, 'stroke="#BE761C" stroke-width="18"')
    b += e(x, y - 1, rx, rx * .62, 'none', rot, 'stroke="#ECAB3E" stroke-width="12"')
    b += e(x, y - 3, rx, rx * .62, 'none', rot, 'stroke="#F8CA66" stroke-width="4" stroke-dasharray="9 13"')
save('item-onionrings', '#D8E4FA', b)

# ---- sticky toffee pudding ----
b = plate()
b += blob(112, 156, 66, 28, '#C9791C', 18, .2)
b += p('M58 150 L72 94 Q74 82 88 82 L122 82 Q136 82 138 94 L152 150 Q105 170 58 150 Z', '#6B3516')
b += p('M70 100 Q74 78 105 78 Q136 78 140 100 Q140 108 132 106 Q128 132 120 108 Q112 100 104 110 Q98 142 90 110 Q84 100 78 118 Q68 124 70 100 Z', '#B86A17')
b += stroke('M84 90 Q100 84 114 88', '#F0B45A', 5)
b += scoop(164, 118, 29)
b += leaf(160, 84, 35, .8) + leaf(172, 88, 80, .7)
save('item-toffee', '#F6DFC4', b)

# ---- brownie ----
b = plate()
for x, y, rot in [(62, 112, -14), (90, 92, 12)]:
    b += r(x + 4, y + 6, 66, 56, '#000', 8, rot, 'opacity=".14"')
    b += r(x, y, 66, 56, '#3E1E0E', 8, rot) + r(x + 5, y + 4, 56, 42, '#5A2E17', 6, rot)
    b += scatter(x + 33, y + 25, 24, 16, 9, int(x), lambda a, bb, g: c(a, bb, g.uniform(2, 4), '#2A1308'))
b += stroke('M60 98 Q80 130 100 104 Q118 132 140 104 Q154 126 168 112', '#D8902E', 7)
b += scoop(160, 154, 28, '#F3D29A')
b += c(98, 168, 9, '#C4163C') + c(95, 165, 2.6, '#FF9DB0') + leaf(110, 176, 75, .7)
save('item-brownie', '#E3D3C8', b)

# ---- cola (generic can, no brand) ----
b = shadow(104, 214, 62, 11)
b += r(62, 52, 86, 162, '#8E1F2F', 16) + r(62, 52, 22, 162, '#B52C3F', 11) + r(130, 52, 18, 162, '#6A1522', 9)
b += r(66, 44, 78, 16, '#C9D1D4', 7) + e(105, 46, 36, 7, '#E7ECEE') + e(112, 46, 10, 3, '#9AA5A9')
b += p('M62 148 Q104 114 148 140 L148 170 Q104 146 62 180 Z', '#FFFFFF')
b += f'<text x="105" y="108" font-family="Arial,sans-serif" font-size="27" font-weight="700" text-anchor="middle" fill="#FFFFFF">cola</text>'
for x, y, s in [(172, 82, 9), (192, 112, 5), (176, 134, 4), (56, 80, 4), (40, 108, 7)]:
    b += c(x, y, s, 'none', 'stroke="#FFFFFF" stroke-width="3"')
b += r(160, 170, 40, 40, '#FFFFFF', 9, 18, 'opacity=".75"') + r(188, 154, 28, 28, '#FFFFFF', 7, -14, 'opacity=".6"')
save('item-cola', '#F6CDD2', b)

# ---- lemonade ----
b = shadow(112, 216, 60, 10)
b += stroke('M138 96 L170 26', '#01857C', 9)
b += p('M62 62 L162 62 L148 208 Q146 216 136 216 L88 216 Q78 216 76 208 Z', '#FFFFFF', 'opacity=".75"')
b += p('M68 88 L156 88 L145 205 Q143 210 136 210 L88 210 Q81 210 79 205 Z', '#FADA3E')
b += e(112, 88, 44, 7, '#FFEA82')
for x, y, rot in [(80, 96, -16), (116, 108, 22), (88, 140, 12), (112, 164, -24)]:
    b += r(x, y, 30, 30, '#FFFFFF', 7, rot, 'opacity=".55"')
b += c(124, 138, 19, '#F5C518') + c(124, 138, 15, '#FFF3B0') + ''.join(stroke(f'M124 138 L{124 + math.cos(a) * 13:.1f} {138 + math.sin(a) * 13:.1f}', '#F5C518', 2) for a in (0, 1.05, 2.1, 3.14, 4.19, 5.24))
b += lemon(156, 62, 40, 1.15) + leaf(78, 58, -40, 1.1) + leaf(92, 52, 20, .9)
b += stroke('M78 96 L88 196', '#FFFFFF', 6, 'opacity=".7"')
save('item-lemonade', '#CDEFC9', b)

# ---- tea ----
b = shadow(112, 204, 92, 12)
b += stroke('M48 108 C18 100 20 150 52 150', '#01857C', 12)
b += p('M136 120 C170 118 160 90 186 78 L196 86 C180 100 188 138 138 156 Z', '#01857C')
b += e(94, 138, 56, 52, '#00A596') + e(76, 122, 15, 22, '#43DDC8', 30, 'opacity=".8"')
b += e(94, 90, 32, 9, '#01857C') + r(86, 70, 16, 18, '#01857C', 7)
b += p('M148 156 L210 156 Q208 196 179 196 Q150 196 148 156 Z', '#FFFFFF') + stroke('M208 164 C230 162 228 186 202 184', '#FFFFFF', 7)
b += e(179, 156, 31, 7, '#E8EEEE') + e(179, 157, 26, 5, '#B5651D') + e(179, 200, 44, 7, '#FFFFFF')
b += stroke('M170 142 C160 130 180 122 170 108', '#FFFFFF', 5) + stroke('M190 138 C182 128 198 120 190 110', '#FFFFFF', 5)
save('item-tea', '#D5E7FB', b)

# ---- flat white ----
b = e(120, 134, 100, 94, '#000', extra='opacity=".10"') + c(120, 124, 96, '#FFFFFF') + c(120, 124, 80, '#F1F4F4')
b += stroke('M178 124 L214 124', '#E3E9E9', 26) + c(114, 124, 64, '#FFFFFF', 'stroke="#D5DDDD" stroke-width="3"')
b += c(114, 124, 54, '#9A5B2C') + c(114, 124, 47, '#B97A45')
for y, w in [(100, 30), (115, 26), (129, 20), (141, 13)]:
    b += p(f'M{114 - w} {y - 6} Q114 {y + 18} {114 + w} {y - 6} Q114 {y + 4} {114 - w} {y - 6} Z', '#F6E3C8')
b += p('M114 84 C124 74 138 86 114 102 C90 86 104 74 114 84 Z', '#F6E3C8') + stroke('M114 92 L114 160', '#F6E3C8', 3)
b += '<g transform="rotate(34 190 190)">' + e(190, 190, 22, 13, '#B97A45') + stroke('M178 184 Q192 196 204 192', '#6B3A18', 3) + '</g>'
save('item-flatwhite', '#EBDDCF', b)

# ---- fallback: covered dish ----
b = shadow(120, 188, 96, 12)
b += p('M42 160 C42 60 198 60 198 160 Z', '#FFFFFF') + p('M62 146 C66 108 90 88 118 86 C92 98 78 118 74 146 Z', '#E6F9F7')
b += c(120, 76, 11, '#01857C') + r(28, 160, 184, 16, '#01857C', 8)
save('default', '#BFE9E2', b)

print(len(list(OUT.glob('*.svg'))), 'illustrations written to', OUT)
