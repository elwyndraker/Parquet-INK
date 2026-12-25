"""PARQUET brand kit. Run from anywhere: python3 brand/make_brand_kit.py (needs PIL and ImageMagick with SVG support).

The logo is the 3D stack from the website's hero (public/stack.svg), so everything here matches it. Small sizes
(favicon, menu, posters) use the same stack without the thin contour lines, which turn to mush under ~64px.
The wordmark's shape comes from old-colors/parquet-logo-name-sky-wide.png.
Also writes the site's icons: public/tiles.svg, public/parquet.png, app/icon.png, app/apple-icon.png, assets/share/mark.png.
"""
import re
import subprocess
from io import BytesIO
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT, POSTS = ROOT / "brand", ROOT / "brand/twitter-posts"
POSTS.mkdir(exist_ok=True)
BG_TOP, BG_LOW, PAPER, MUTED = (74, 34, 146), (42, 12, 96), (243, 240, 250), (214, 200, 240)

STACK = (ROOT / "public/stack.svg").read_text()
# The artwork's own bounds, as a square viewBox so it is never cropped or squashed.
SQUARE = STACK.replace('viewBox="0 0 500 480"', 'viewBox="19 8 462 462"', 1)
SMALL = re.sub(r'<use href="#plate" fill="none" opacity="\.55"[^>]*/>', "", SQUARE)


def mark(h, small=False):
    """The logo as a square RGBA image, `h` pixels a side."""
    png = subprocess.run(["magick", "-background", "none", "-density", str(max(96, 96 * h * 2 / 462)), "svg:-", "-resize", f"{h}x{h}", "png32:-"],
                         input=(SMALL if small else SQUARE).encode(), capture_output=True, check=True).stdout
    return Image.open(BytesIO(png)).convert("RGBA")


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
(ROOT / "public/tiles.svg").write_text(SMALL + "\n")
(OUT / "parquet-logo.svg").write_text(SQUARE + "\n")
for p in ("public/parquet.png", "app/icon.png", "assets/share/mark.png"):
    mark(256, small=True).save(ROOT / p, optimize=True)
apple = backdrop(180, 180)
apple.alpha_composite(mark(142, small=True), (19, 19))
save(apple, ROOT / "app/apple-icon.png")
mark(2048).save(OUT / "parquet-logo-transparent-2048.png", optimize=True)

# 1. Logo alone, 1:1
for side in (2048, 400):
    im = backdrop(side, side)
    m = mark(round(side * 0.7))
    im.alpha_composite(m, ((side - m.width) // 2, (side - m.height) // 2))
    save(im, OUT / f"parquet-logo-{side}.png")

# 2. Logo + name: stacked and side by side
im = backdrop(2048, 2048)
m, wd = mark(1060), wordmark(200)
wd = wd.resize((1270, round(wd.height * 1270 / wd.width)), Image.LANCZOS)
top = (2048 - m.height - 110 - wd.height) // 2
im.alpha_composite(m, ((2048 - m.width) // 2, top))
im.alpha_composite(wd, ((2048 - wd.width) // 2, top + m.height + 110))
save(im, OUT / "parquet-logo-name-square.png")
save(lockup(2400, 1200, 620, 90, 0.3), OUT / "parquet-logo-name-wide.png")

# 3. X header
save(lockup(1500, 500, 270, 44, 0.3), OUT / "twitter-banner-1500x500.png")

# 4. X posts, 1200x675
font = lambda n, s: ImageFont.truetype(str(ROOT / "assets/share" / n), s)


def post(name, lines, sub, mh=220, word=False):
    im = backdrop(1200, 675, (0.5, 0.3))
    im.alpha_composite(mark(mh), ((1200 - mh) // 2, 70))
    d = ImageDraw.Draw(im)
    y = 70 + mh + 34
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


post("01-launch.png", [], "Hold a coin. Earn stocks.", 270, True)
post("02-earn-stocks.png", [("Hold a coin.", 72), ("Earn stocks.", 72)], "Tokenized stocks, on Ink")
post("03-the-pot.png", [("Every trade feeds the pot.", 60), ("The pot pays holders.", 60)], "Real tokens, sent to your wallet")
post("04-on-air.png", [("Whatever is on air", 66), ("is what you get.", 66)], "Nvidia · Apple · Tesla")
