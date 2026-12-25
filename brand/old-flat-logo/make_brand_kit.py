"""PARQUET brand kit in the website's violet. Run from anywhere: python3 brand/make_brand_kit.py (PIL only).

Colours are the site's own (app/globals.css, public/stack.svg). The mark is the original tile P: square tiles
with a quarter-round right side. The wordmark's shape comes from old-colors/parquet-logo-name-sky-wide.png.
Also writes the site's icons: public/tiles.svg, public/parquet.png, app/icon.png, app/apple-icon.png, assets/share/mark.png.
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT, POSTS = ROOT / "brand", ROOT / "brand/twitter-posts"
POSTS.mkdir(exist_ok=True)
LIGHT, MID, DEEP = "#c9acff", "#9460ff", "#7541cb"
BG_TOP, BG_LOW, PAPER, MUTED = (36, 17, 74), (12, 9, 17), (243, 240, 250), (189, 179, 208)

# (column, row, colour, shape): "tr" / "br" are the P's round shoulder.
TILES = [(0, 0, LIGHT, ""), (1, 0, DEEP, ""), (2, 0, LIGHT, "tr"), (0, 1, DEEP, ""), (1, 1, MID, ""), (2, 1, DEEP, "br"), (0, 2, LIGHT, "")]
STEP, SIZE, R = 31, 29, 5


def path(c, r, shape):
    x, y, s, q = c * STEP, r * STEP, SIZE, R
    k = s - 2  # radius of the round shoulder
    if shape == "tr":
        return f"M{x+q} {y}H{x+s-k}A{k} {k} 0 0 1 {x+s} {y+k}Q{x+s} {y+s} {x+s-2} {y+s}H{x+q}A{q} {q} 0 0 1 {x} {y+s-q}V{y+q}A{q} {q} 0 0 1 {x+q} {y}Z"
    return f"M{x+q} {y}H{x+s-2}Q{x+s} {y} {x+s} {y+2}A{k} {k} 0 0 1 {x+s-k} {y+s}H{x+q}A{q} {q} 0 0 1 {x} {y+s-q}V{y+q}A{q} {q} 0 0 1 {x+q} {y}Z"


def svg():
    body = "".join(
        f'<path d="{path(c, r, sh)}" fill="{col}"/>' if sh else f'<rect x="{c*STEP}" y="{r*STEP}" width="{SIZE}" height="{SIZE}" rx="{R}" fill="{col}"/>'
        for c, r, col, sh in TILES)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 91 91">{body}</svg>\n'


def mark(h):
    """The mark as an RGBA image `h` pixels tall (drawn 4x and scaled down)."""
    k = h * 4 / 91
    im = Image.new("RGBA", (h * 4, h * 4))
    for c, r, col, sh in TILES:
        t = Image.new("L", im.size)
        d = ImageDraw.Draw(t)
        x, y = c * STEP * k, r * STEP * k
        e = SIZE * k
        d.rounded_rectangle((x, y, x + e, y + e), R * k, fill=255)
        if sh:
            m = Image.new("L", im.size)
            md = ImageDraw.Draw(m)
            rad = (SIZE - 2) * k
            cx, cy = x + e - rad, (y + rad if sh == "tr" else y + e - rad)
            md.rectangle((x, y, cx, y + e), fill=255)
            md.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=255)
            md.rectangle((x, cy, x + e, y + e) if sh == "tr" else (x, y, x + e, cy), fill=255)
            t = Image.composite(t, Image.new("L", im.size), m)
        im.paste(Image.new("RGBA", im.size, col), (0, 0), t)
    return im.resize((h, h), Image.LANCZOS)


def wordmark(h):
    src = Image.open(OUT / "old-colors/parquet-logo-name-sky-wide.png").convert("RGB").crop((830, 500, 2120, 715)).getchannel("B")
    a = src.point(lambda v: max(0, min(255, round((190 - v) * 255 / 120))))
    a = a.crop(a.getbbox())
    a = a.resize((round(a.width * h / a.height), h), Image.LANCZOS)
    im = Image.new("RGBA", a.size, PAPER)
    im.putalpha(a)
    return im


def backdrop(w, h, glow=(0.5, 0.45)):
    """The site's dark violet: soft vertical bands and a glow, like the hero."""
    col = Image.new("RGB", (1, 256))
    for y in range(256):
        t = y / 255
        col.putpixel((0, y), tuple(round(a + (b - a) * t) for a, b in zip(BG_TOP, BG_LOW)))
    im = col.resize((w, h), Image.BICUBIC).convert("RGBA")
    n = 9
    for i in range(n):
        strength = 26 - abs(i - (n - 1) * glow[0]) * 6
        if strength > 0:
            band = Image.new("RGBA", (round(w / n), h), (148, 96, 255, round(strength)))
            im.alpha_composite(band, (round(i * w / n), 0))
    r = round(max(w, h) * 0.8)
    g = Image.radial_gradient("L").resize((r, r)).point(lambda v: max(0, 128 - v) * 0.75)
    sun = Image.new("RGBA", (r, r), (117, 65, 203, 0))
    sun.putalpha(g)
    lay = Image.new("RGBA", im.size)
    lay.paste(sun, (round(w * glow[0] - r / 2), round(h * glow[1] - r / 2)))
    return Image.alpha_composite(im, lay)


def save(im, p):
    im.convert("RGB").save(p, optimize=True)
    print("wrote", p.relative_to(ROOT))


def lockup(w, h, mh, gap, word_ratio=0.42):
    im = backdrop(w, h)
    m, wd = mark(mh), wordmark(round(mh * word_ratio))
    x = (w - m.width - gap - wd.width) // 2
    im.alpha_composite(m, (x, (h - mh) // 2))
    im.alpha_composite(wd, (x + m.width + gap, (h - wd.height) // 2))
    return im


# Site icons
(ROOT / "public/tiles.svg").write_text(svg())
(OUT / "parquet-mark.svg").write_text(svg())
clear = Image.new("RGBA", (256, 256))
clear.alpha_composite(mark(240), (8, 8))
for p in ("public/parquet.png", "app/icon.png", "assets/share/mark.png"):
    clear.save(ROOT / p, optimize=True)
apple = backdrop(180, 180)
apple.alpha_composite(mark(104), (40, 38))
save(apple, ROOT / "app/apple-icon.png")

# 1. Logo alone, 1:1
for side in (2048, 400):
    im = backdrop(side, side)
    m = mark(round(side * 0.52))
    im.alpha_composite(m, ((side - m.width) // 2 + round(side * 0.012), (side - m.height) // 2))
    save(im, OUT / f"parquet-logo-violet-{side}.png")

# 2. Logo + name: stacked and side by side
im = backdrop(2048, 2048)
m, wd = mark(860), wordmark(200)
wd = wd.resize((1270, round(wd.height * 1270 / wd.width)), Image.LANCZOS)
top = (2048 - m.height - 130 - wd.height) // 2
im.alpha_composite(m, ((2048 - m.width) // 2 + 20, top))
im.alpha_composite(wd, ((2048 - wd.width) // 2, top + m.height + 130))
save(im, OUT / "parquet-logo-name-violet-square.png")
save(lockup(2400, 1200, 440, 80), OUT / "parquet-logo-name-violet-wide.png")

# 3. X header
save(lockup(1500, 500, 190, 40), OUT / "twitter-banner-1500x500.png")

# 4. X posts, 1200x675
font = lambda n, s: ImageFont.truetype(str(ROOT / "assets/share" / n), s)


def post(name, lines, sub, mh=190, word=False):
    im = backdrop(1200, 675, (0.5, 0.3))
    im.alpha_composite(mark(mh), ((1200 - mh) // 2 + 3, 80))
    d = ImageDraw.Draw(im)
    y = 80 + mh + 44
    if word:
        wd = wordmark(76)
        im.alpha_composite(wd, ((1200 - wd.width) // 2, y))
        y += 110
    for t, s in lines:
        f = font("PlusJakartaSans-800.woff", s)
        d.text(((1200 - d.textlength(t, font=f)) / 2, y), t, font=f, fill=PAPER)
        y += round(s * 1.2)
    f = font("PlusJakartaSans-500.woff", 30)
    d.text(((1200 - d.textlength(sub, font=f)) / 2, y + 16), sub, font=f, fill=MUTED)
    save(im, POSTS / name)


post("01-launch.png", [], "Hold a coin. Earn stocks.", 230, True)
post("02-earn-stocks.png", [("Hold a coin.", 72), ("Earn stocks.", 72)], "Tokenized stocks, on Ink")
post("03-the-pot.png", [("Every trade feeds the pot.", 60), ("The pot pays holders.", 60)], "Real tokens, sent to your wallet")
post("04-on-air.png", [("Whatever is on air", 66), ("is what you get.", 66)], "Nvidia · Apple · Tesla")
