"""PARQUET brand kit: logo and logo+name on the banner's sky, the X header, and X post images.
Run from the project root: python3 brand/make_brand_kit.py
Sources: "PARQUET LOGO.png" (1536x1024 tile P + wordmark on white), "Parquet Banner.png",
admin/assets/share/sky.jpg (clouds backdrop) and the share-kit fonts. PIL only.
"""
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "brand"
POSTS = OUT / "twitter-posts"
POSTS.mkdir(parents=True, exist_ok=True)

logo = Image.open(ROOT / "PARQUET LOGO.png").convert("RGB")
assert logo.size == (1536, 1024), logo.size
MARK_BOX = (506, 172, 1062, 690)
WORD_BOX = (323, 724, 1236, 872)
PAPER = logo.getpixel((5, 5))
INK = (31, 33, 35)
SKY_STOPS = [(0, (66, 172, 250)), (0.5, (120, 199, 253)), (1, (198, 231, 254))]  # sampled from the banner
FONT_DISPLAY = ROOT / "admin/assets/share/ArchivoBlack-Regular.ttf"
FONT_MONO = ROOT / "admin/assets/share/SpaceMono-Regular.ttf"


def cutout(img):
    """Transparent version of a crop from the white logo (same idea as docs/brand make_brand.py)."""
    bands = ImageChops.difference(img, Image.new("RGB", img.size, PAPER)).split()
    diff = ImageChops.lighter(ImageChops.lighter(bands[0], bands[1]), bands[2])
    # no hole-filling: the letter counters and the specks between tiles must show the sky through
    soft = diff.point(lambda v: 0 if v < 8 else min(255, (v - 8) * 10))
    out = img.convert("RGBA")
    out.putalpha(soft)
    return out.crop(out.getbbox())


MARK = cutout(logo.crop(MARK_BOX))
WORD = cutout(logo.crop(WORD_BOX))


def sky(w, h, glow_at=(0.5, 0.42), glow=1.0):
    """The banner's sky: blue gradient, lighter toward the horizon, soft sun glow behind the subject."""
    col = Image.new("RGB", (1, 256))
    px = col.load()
    for y in range(256):
        t = y / 255
        for (p0, c0), (p1, c1) in zip(SKY_STOPS, SKY_STOPS[1:]):
            if p0 <= t <= p1:
                k = (t - p0) / (p1 - p0)
                px[0, y] = tuple(round(a + (b - a) * k) for a, b in zip(c0, c1))
                break
    img = col.resize((w, h), Image.BICUBIC).convert("RGBA")
    r = int(max(w, h) * 0.9)
    g = Image.radial_gradient("L").resize((r, r)).point(lambda v: int(max(0, 128 - v) * 1.25 * glow))
    sun = Image.new("RGBA", (r, r), (255, 255, 255, 0))
    sun.putalpha(g)
    img.alpha_composite(sun, (int(w * glow_at[0] - r / 2), int(h * glow_at[1] - r / 2)))
    return img


def shadowed(layer, sprite, xy, blur=None, offset=None, alpha=70):
    """Paste sprite with a soft, cool shadow under it so the glossy tiles sit on the sky."""
    s = sprite.height
    blur = blur or max(4, s // 28)
    offset = offset or (0, max(3, s // 30))
    sh = Image.new("RGBA", sprite.size, (20, 60, 110, 0))
    sh.putalpha(sprite.getchannel("A").point(lambda v: v * alpha // 255))
    pad = blur * 3
    big = Image.new("RGBA", (sprite.width + pad * 2, sprite.height + pad * 2), (20, 60, 110, 0))
    big.alpha_composite(sh, (pad, pad))
    big = big.filter(ImageFilter.GaussianBlur(blur))
    layer.alpha_composite(big, (xy[0] - pad + offset[0], xy[1] - pad + offset[1]))
    layer.alpha_composite(sprite, xy)


def scaled(sprite, h=None, w=None):
    if h:
        return sprite.resize((round(sprite.width * h / sprite.height), h), Image.LANCZOS)
    return sprite.resize((w, round(sprite.height * w / sprite.width)), Image.LANCZOS)


def save(img, path):
    img.convert("RGB").save(path, optimize=True)
    print("wrote", path.relative_to(ROOT))


# 1. logo only, 1:1, on sky (profile picture)
for side, name in ((2048, "parquet-logo-sky-2048.png"), (400, "parquet-logo-sky-400.png")):
    img = sky(side, side, glow_at=(0.5, 0.45))
    m = scaled(MARK, h=round(side * 0.56))
    shadowed(img, m, ((side - m.width) // 2 + round(side * 0.012), (side - m.height) // 2))
    save(img, OUT / name)

# 2. logo + name on sky: stacked square, and a wide lockup
side = 2048
img = sky(side, side, glow_at=(0.5, 0.4))
m = scaled(MARK, h=round(side * 0.44))
wd = scaled(WORD, w=round(side * 0.62))
gap = round(side * 0.06)
top = (side - (m.height + gap + wd.height)) // 2
shadowed(img, m, ((side - m.width) // 2 + round(side * 0.01), top))
img.alpha_composite(wd, ((side - wd.width) // 2, top + m.height + gap))
save(img, OUT / "parquet-logo-name-sky-square.png")

W, H = 2400, 1200
img = sky(W, H, glow_at=(0.36, 0.42))
m = scaled(MARK, h=440)
wd = scaled(WORD, h=round(440 * 0.42))
gap = 80
x0 = (W - (m.width + gap + wd.width)) // 2
shadowed(img, m, (x0, (H - m.height) // 2))
img.alpha_composite(wd, (x0 + m.width + gap, (H - wd.height) // 2 + 8))
save(img, OUT / "parquet-logo-name-sky-wide.png")

# 3. X header, 1500x500, cropped from the illustrated banner
b = Image.open(ROOT / "Parquet Banner.png").convert("RGB")
b = b.resize((1500, round(b.height * 1500 / b.width)), Image.LANCZOS)
top = (b.height - 500) // 2 - 20
save(b.crop((0, top, 1500, top + 500)), OUT / "twitter-banner-1500x500.png")

# 4. X post images, 1200x675, on the clouds backdrop from the share kit
backdrop = Image.open(ROOT / "admin/assets/share/sky.jpg").convert("RGBA").resize((1200, 675))
display = lambda s: ImageFont.truetype(str(FONT_DISPLAY), s)
mono = lambda s: ImageFont.truetype(str(FONT_MONO), s)


def centered(d, y, text, font, fill=INK):
    w = d.textlength(text, font=font)
    d.text(((1200 - w) / 2, y), text, font=font, fill=fill)


def post(name, lines, sub=None, mark_h=190, wordmark=False):
    img = backdrop.copy()
    m = scaled(MARK, h=mark_h)
    shadowed(img, m, ((1200 - m.width) // 2 + 4, 70))
    d = ImageDraw.Draw(img)
    y = 70 + mark_h + 40
    if wordmark:  # the logo's own wordmark, not retyped
        wd = scaled(WORD, w=470)
        img.alpha_composite(wd, ((1200 - wd.width) // 2, y + 6))
        y += wd.height + 20
    for text, size in lines:
        centered(d, y, text, display(size))
        y += round(size * 1.18)
    if sub:
        centered(d, y + 14, sub, mono(26), fill=(40, 44, 52))
    save(img, POSTS / name)


post("01-launch.png", [], wordmark=True, sub="Hold a coin. Get paid in anything.", mark_h=230)
post("02-get-paid-in-anything.png", [("Hold a coin.", 70), ("Get paid in anything.", 70)],
     "Stocks · Pre-IPO · Yield · Crypto")
post("03-the-pot.png", [("Every trade feeds the pot.", 58), ("The pot pays holders.", 58)],
     "Real tokens, every few minutes.")
post("04-on-air.png", [("Whatever is on air", 64), ("is what you get.", 64)],
     "Tesla · Nvidia · SpaceX · T-bills")
