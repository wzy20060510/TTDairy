# 生成应用图标：黑底白字 "TwT"
# 用法：python scripts/make-icons.py   （需要 Pillow）
# 会覆盖 public/ 下的网页图标，以及 android/app/src/main/res 下的启动图标、通知小图标和启动画面
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

TEXT = "TwT"
INK = (17, 17, 17, 255)  # #111111
WHITE = (255, 255, 255, 255)
FONT = r"C:\Windows\Fonts\arialbd.ttf"
ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / "android/app/src/main/res"
SS = 4  # 先画大再缩小，边缘更平滑


def text_layer(size, width_ratio, color=WHITE):
    """透明画布上居中写 TEXT，文字宽度约为画布的 width_ratio"""
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    fs = 100
    font = ImageFont.truetype(FONT, fs)
    l, t, r, b = d.textbbox((0, 0), TEXT, font=font)
    fs = int(fs * big * width_ratio / (r - l))
    font = ImageFont.truetype(FONT, fs)
    l, t, r, b = d.textbbox((0, 0), TEXT, font=font)
    d.text(((big - (r - l)) / 2 - l, (big - (b - t)) / 2 - t), TEXT, font=font, fill=color)
    return img


def icon(size, shape, width_ratio):
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if shape == "square":
        d.rectangle([0, 0, big, big], fill=INK)
    elif shape == "rounded":
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.22), fill=INK)
    elif shape == "circle":
        d.ellipse([0, 0, big - 1, big - 1], fill=INK)
    img.alpha_composite(text_layer(size, width_ratio))
    return img.resize((size, size), Image.LANCZOS)


def small(layer, size):
    return layer.resize((size, size), Image.LANCZOS)


# ---- 网页 / PWA ----
icon(512, "square", 0.56).save(ROOT / "public/pwa-512.png")
icon(192, "square", 0.56).save(ROOT / "public/pwa-192.png")
icon(180, "square", 0.56).save(ROOT / "public/apple-touch-icon.png")
(ROOT / "public/icon.svg").write_text(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
    '<rect width="512" height="512" rx="112" fill="#111111"/>'
    '<text x="256" y="300" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" '
    'font-weight="700" font-size="150" letter-spacing="-4" fill="#ffffff">TwT</text></svg>',
    encoding="utf-8",
)

# ---- 安卓启动图标 ----
dens = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
for name, k in dens.items():
    s = int(48 * k)
    icon(s, "rounded", 0.58).save(RES / f"mipmap-{name}/ic_launcher.png")
    icon(s, "circle", 0.56).save(RES / f"mipmap-{name}/ic_launcher_round.png")
    fg = int(108 * k)  # 自适应图标前景：108dp 画布，安全区直径 66dp
    small(text_layer(fg, 0.46), fg).save(RES / f"mipmap-{name}/ic_launcher_foreground.png")
    st = int(24 * k)  # 通知栏小图标：只用白色和透明
    small(text_layer(st, 0.92), st).save(RES / f"drawable-{name}/ic_stat_ttd.png")

# ---- 启动画面：白底，中间一个圆角图标 ----
splash_sizes = {
    "drawable": (480, 320),
    "drawable-land-mdpi": (480, 320), "drawable-land-hdpi": (800, 480), "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960), "drawable-land-xxxhdpi": (1920, 1280),
    "drawable-port-mdpi": (320, 480), "drawable-port-hdpi": (480, 800), "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600), "drawable-port-xxxhdpi": (1280, 1920),
}
for folder, (w, h) in splash_sizes.items():
    bg = Image.new("RGBA", (w, h), WHITE)
    s = int(min(w, h) * 0.2)
    bg.alpha_composite(icon(s, "rounded", 0.58), ((w - s) // 2, (h - s) // 2))
    bg.convert("RGB").save(RES / folder / "splash.png")

print("done")
