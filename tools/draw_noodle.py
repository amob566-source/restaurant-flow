"""Draws original top-down dish illustrations (SVG) for the noodle-bar demo menu.
Usage: python3 tools/draw_noodle.py public/img/dishes
"""
import math
import random
import sys
from pathlib import Path

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)


def c(x, y, r, fill, extra=''):
    return f'<circle cx="{x:.1f}" cy="{y:.1f}" r="{r:.1f}" fill="{fill}" {extra}/>'


def e(x, y, rx, ry, fill, rot=0, extra=''):
    return f'<ellipse cx="{x:.1f}" cy="{y:.1f}" rx="{rx}" ry="{ry}" fill="{fill}" transform="rotate({rot} {x:.1f} {y:.1f})" {extra}/>'


def box(x, y, w, h, fill, rx=3, rot=0):
    return f'<rect x="{x - w / 2:.1f}" y="{y - h / 2:.1f}" width="{w}" height="{h}" rx="{rx}" fill="{fill}" transform="rotate({rot} {x:.1f} {y:.1f})"/>'


def line(d, colour, width):
    return f'<path d="{d}" fill="none" stroke="{colour}" stroke-width="{width}" stroke-linecap="round"/>'


def around(cx, cy, radius, count, seed, fn):
    rnd = random.Random(seed)
    out = ''
    for _ in range(count):
        a, d = rnd.uniform(0, 2 * math.pi), math.sqrt(rnd.random()) * radius
        out += fn(cx + math.cos(a) * d, cy + math.sin(a) * d, rnd)
    return out


def bowl(broth):
    return c(124, 128, 96, '#000', 'opacity=".10"') + c(120, 120, 96, '#17181A') + c(120, 120, 84, '#2C2E31') + c(120, 120, 78, broth)


def plate(fill='#FFFFFF'):
    return c(124, 128, 98, '#000', 'opacity=".10"') + c(120, 120, 98, fill) + c(120, 120, 78, 'none', 'stroke="#E4DFD6" stroke-width="3"')


def noodles(cx, cy, radius, colour, width, seed, count=26):
    def strand(x, y, rnd):
        dx, dy = rnd.uniform(-26, 26), rnd.uniform(-26, 26)
        return line(f'M{x - dx / 2:.0f} {y - dy / 2:.0f} q{rnd.uniform(-22, 22):.0f} {rnd.uniform(-22, 22):.0f} {dx:.0f} {dy:.0f}', colour, width)
    return around(cx, cy, radius, count, seed, strand)


def egg(x, y, rot):
    return e(x, y, 22, 17, '#FFF9EC', rot) + e(x + 2, y, 10, 9, '#F2A413', rot)


def onion(x, y, seed, n=14, radius=18):
    return around(x, y, radius, n, seed, lambda a, b, r: c(a, b, 3.6, 'none', 'stroke="#4E9B47" stroke-width="2.4"'))


def leaves(x, y, seed, n=6, radius=18):
    return around(x, y, radius, n, seed, lambda a, b, r: e(a, b, 15, 8, r.choice(['#3F7D3A', '#5C9E45', '#2F6B33']), r.uniform(0, 180)))


def slices(x, y, fill, edge, n=4, rot=-25, w=18, h=40):
    return ''.join(box(x + i * 15 - n * 7, y + i * 3, w, h, edge, 8, rot) + box(x + i * 15 - n * 7, y + i * 3, w - 6, h - 7, fill, 6, rot) for i in range(n))


def seeds(x, y, radius, n, seed, colour='#F6EFD8'):
    return around(x, y, radius, n, seed, lambda a, b, r: e(a, b, 2.4, 1.3, colour, r.uniform(0, 180)))


def rice(x, y, radius, seed):
    return c(x, y, radius, '#FBF8F0') + around(x, y, radius - 4, 60, seed, lambda a, b, r: e(a, b, 3.4, 1.8, '#E7E0CE', r.uniform(0, 180)))


def ramen(broth, top):
    return bowl(broth) + noodles(112, 130, 48, '#F3D27A', 4, 3, 34) + top


def katsu(crumb_inner):
    sauce = e(86, 148, 46, 34, '#B5761F', 20) + e(82, 146, 30, 20, '#C8892C', 20)
    cut = ''.join(box(112 + i * 18, 92 + i * 7, 15, 56, '#C77A22', 6, -22) + box(112 + i * 18, 92 + i * 7, 7, 44, crumb_inner, 3, -22) for i in range(4))
    return plate() + sauce + rice(88, 90, 36, 8) + cut + leaves(160, 162, 5, 7, 17)


def wok(noodle, width, toppings):
    return bowl('#F7F2E8') + noodles(120, 120, 52, noodle, width, 11, 38) + toppings


def bits(colour, seed, n=9, w=20, h=8):
    return around(120, 120, 46, n, seed, lambda a, b, r: box(a, b, w, h, colour, 3, r.uniform(0, 180)))


DISHES = {
    'gyoza': plate() + ''.join(
        f'<g transform="translate({x} {y}) rotate({a})"><path d="M-34 8 C-30 -28 30 -28 34 8 Q0 24 -34 8Z" fill="#F4DFB4"/><path d="M-26 8 Q0 20 26 8 Q0 4 -26 8Z" fill="#C98A34"/>'
        + line('M-20 -8l4 8M-7 -15l2 9M7 -15l-2 9M20 -8l-4 8', '#D9BC84', 2.5) + '</g>'
        for x, y, a in [(100, 76, -14), (94, 112, -6), (96, 148, 4), (104, 180, 14)]) + c(168, 112, 28, '#17181A') + c(168, 112, 21, '#5A2A12') + seeds(168, 112, 13, 7, 2),
    'edamame': bowl('#EDE7DA') + around(120, 120, 48, 15, 4, lambda a, b, r: (lambda g: f'<g transform="translate({a:.0f} {b:.0f}) rotate({g:.0f})">' + e(0, 0, 30, 10, '#6FA83E') + c(-13, 0, 7, '#86BE52') + c(1, 0, 7.5, '#86BE52') + c(15, 0, 6.5, '#86BE52') + '</g>')(r.uniform(0, 180))) + seeds(120, 120, 55, 30, 6, '#FFFFFF'),
    'bao': plate() + ''.join(
        e(x, y, 44, 36, '#F6EEDC', -12) + e(x + 4, y + 8, 34, 20, '#7A4A2A', -12) + around(x + 2, y + 8, 20, 6, 3 + y, lambda a, b, r: e(a, b, 11, 7, r.choice(['#9A653B', '#6B3F22']), r.uniform(0, 180)))
        + around(x, y + 10, 22, 4, 9 + y, lambda a, b, r: c(a, b, 6, '#B9DB8C', 'stroke="#3F7D3A" stroke-width="2"')) + f'<path d="M{x - 44} {y - 4} Q{x} {y - 52} {x + 42} {y - 16} Q{x} {y - 14} {x - 44} {y - 4}Z" fill="#FFF9EC"/>'
        for x, y in [(96, 92), (142, 152)]),
    'chickenramen': ramen('#C8842F', slices(150, 86, '#EBC38A', '#B8702A', 3) + egg(82, 88, -20) + onion(150, 156, 7) + box(76, 160, 44, 30, '#1F3D2B', 3, 24)),
    'misoramen': ramen('#D6A03F', ''.join(box(x, y, 24, 24, '#F8EFD6', 4, a) for x, y, a in [(146, 82, 12), (168, 106, -8), (130, 108, 30)]) + leaves(78, 92, 3, 9, 20) + around(146, 156, 22, 26, 5, lambda a, b, r: c(a, b, 4, '#F6C21C')) + onion(84, 160, 12, 8, 12)),
    'chilliramen': ramen('#B93A1B', slices(142, 90, '#B4635A', '#6E2E22', 4) + egg(80, 156, 25) + around(90, 92, 26, 8, 14, lambda a, b, r: c(a, b, 6.5, 'none', 'stroke="#E5172F" stroke-width="3.5"')) + leaves(154, 160, 21, 6, 15)),
    'katsu': katsu('#F3DDBB'),
    'potatokatsu': katsu('#EE8A2C'),
    'yakisoba': wok('#D79B3C', 5, bits('#E9BE86', 31, 8, 24, 13) + bits('#D5302A', 32, 7) + bits('#F4C63D', 33, 6) + onion(120, 112, 34, 18, 44)),
    'donburi': bowl('#FBF8F0') + rice(120, 120, 76, 41) + box(128, 106, 92, 58, '#C4491F', 22, -18) + ''.join(line(f'M{98 + i * 18} {96 - i * 5}q14 20 6 40', '#F09A6A', 4) for i in range(4)) + leaves(82, 158, 42, 9, 22) + leaves(166, 158, 43, 5, 13) + seeds(128, 106, 34, 24, 44),
    'udon': wok('#EFE2BF', 9, around(120, 120, 46, 8, 51, lambda a, b, r: c(a, b, 11, '#8A5A38') + c(a, b, 5, '#C79A6E')) + bits('#EE7F2A', 52, 8) + leaves(120, 120, 53, 9, 48)),
    'mochi': plate('#FFFFFF') + ''.join(c(x + 3, y + 5, 30, '#000', 'opacity=".08"') + c(x, y, 30, f) + e(x - 9, y - 11, 11, 6, '#FFFFFF', -30, 'opacity=".65"') for x, y, f in [(92, 98, '#F2A7B6'), (152, 106, '#B8D48A'), (114, 152, '#F6E7C4')]),
    'cheesecake': plate() + '<path d="M70 168 L132 62 Q170 78 182 120 Z" fill="#E8B04B"/><path d="M78 160 L132 70 Q163 84 173 117 Z" fill="#FCE9A6"/>' + c(142, 104, 14, '#FFD21E') + c(142, 104, 8, '#FFE778') + leaves(82, 92, 61, 3, 9),
    'greentea': c(124, 128, 72, '#000', 'opacity=".10"') + c(120, 120, 72, '#6E7F73') + c(120, 120, 58, '#C4CF6A') + c(120, 120, 42, '#B4C255') + e(104, 102, 16, 7, '#FFFFFF', -35, 'opacity=".5"') + e(138, 138, 9, 4, '#5C7A2C', 30),
    'juice': c(124, 128, 74, '#000', 'opacity=".10"') + c(120, 120, 74, '#E8EEF0') + c(120, 120, 64, '#E7B53A') + box(100, 100, 34, 34, '#FBE39A', 8, 18) + box(142, 128, 30, 30, '#F6D46E', 8, -24) + c(106, 152, 25, '#7CB342') + c(106, 152, 19, '#D5E99A') + line('M106 133v38M87 152h38M93 139l26 26M119 139l-26 26', '#9CCB55', 2) + c(150, 90, 7, '#C8102E'),
    'water': c(124, 128, 74, '#000', 'opacity=".10"') + c(120, 120, 74, '#DCE7EC') + c(120, 120, 63, '#BFDDEA') + box(104, 108, 36, 36, '#EAF6FB', 9, 20) + box(140, 138, 30, 30, '#EAF6FB', 8, -18) + around(120, 120, 52, 26, 71, lambda a, b, r: c(a, b, r.uniform(1.5, 4), '#FFFFFF')),
}

for name, body in DISHES.items():
    svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240"><rect width="240" height="240" fill="#F3EFE7"/>{body}</svg>'
    (OUT / f'item-nb-{name}.svg').write_text(svg)
print(f'wrote {len(DISHES)} drawings to {OUT}')
