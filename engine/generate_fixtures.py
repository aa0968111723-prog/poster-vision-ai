#!/usr/bin/env python3
"""Generate synthetic, rights-clear poster fixtures for tests (no private photos)."""
from __future__ import annotations

import os

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "fixtures")
PUBLIC = os.path.join(os.path.dirname(ROOT), "public", "samples")
FONT = "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc"


def font(size: int) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(FONT, size)
    except Exception:
        return ImageFont.load_default()


def draw_figure(draw: ImageDraw.ImageDraw, cx: int, top: int, scale: float, skin="#e3b496", hair="#2a1c14"):
    s = scale
    # head
    r = int(42 * s)
    draw.ellipse((cx - r, top, cx + r, top + int(88 * s)), fill=skin)
    draw.ellipse((cx - r, top - int(10 * s), cx + r, top + int(50 * s)), fill=hair)
    # body
    draw.rounded_rectangle(
        (cx - int(70 * s), top + int(80 * s), cx + int(70 * s), top + int(260 * s)),
        radius=int(40 * s),
        fill="#c45c3e",
    )
    # simple eye dots so it reads as a face to humans / VLMs
    draw.ellipse((cx - int(16 * s), top + int(38 * s), cx - int(6 * s), top + int(48 * s)), fill="#1a1612")
    draw.ellipse((cx + int(6 * s), top + int(38 * s), cx + int(16 * s), top + int(48 * s)), fill="#1a1612")


def save(im: Image.Image, name: str) -> str:
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    im.save(path, "PNG")
    return path


def event_landscape() -> str:
    im = Image.new("RGB", (1920, 1080), "#f3ead6")
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 1920, 1080), fill="#f6efe0")
    d.rectangle((0, 0, 720, 1080), fill="#8c2f1f")
    draw_figure(d, 360, 220, 2.15)
    d.text((820, 120), "春季招生說明會", font=font(86), fill="#1a1612")
    d.text((820, 250), "把對的人，留在現場", font=font(42), fill="#6b5344")
    d.text((820, 420), "2026.09.12  14:00", font=font(48), fill="#c23b22")
    d.text((820, 500), "淡水｜驚聲大樓國際會議廳", font=font(36), fill="#1a1612")
    d.rounded_rectangle((820, 620, 1180, 710), 12, fill="#c23b22")
    d.text((860, 638), "立即報名", font=font(40), fill="#fffdf8")
    d.ellipse((1680, 60, 1860, 240), fill="#2f7d4a")
    d.text((1710, 120), "LOGO", font=font(28), fill="#fffdf8")
    d.text((820, 980), "主辦 領袖禪學社", font=font(28), fill="#6b5344")
    return save(im, "event_landscape.png")


def religious_portrait() -> str:
    im = Image.new("RGB", (1080, 1920), "#1c140c")
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 1080, 1920), fill="#24180e")
    d.ellipse((120, 380, 500, 1100), fill="#d4b483")
    d.ellipse((560, 420, 980, 1180), fill="#c9a46a")
    d.text((90, 120), "藥師佛祈福法會", font=font(72), fill="#f6efe0")
    d.text((90, 230), "天官賜福  光明護持", font=font(40), fill="#e8c36a")
    d.text((90, 1500), "2026.10.03  09:00", font=font(36), fill="#f6efe0")
    d.text((90, 1570), "台北市松山區  報名至額滿", font=font(28), fill="#d9cbb3")
    d.rectangle((860, 1760, 1040, 1880), fill="#c23b22")
    d.text((890, 1800), "社徽", font=font(28), fill="#fffdf8")
    return save(im, "religious_portrait.png")


def product_square() -> str:
    im = Image.new("RGB", (1080, 1080), "#f7f3eb")
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((330, 180, 750, 720), 40, fill="#7a1f14")
    d.ellipse((430, 250, 650, 470), fill="#e8c36a")
    d.text((160, 780), "葡萄王益生菌", font=font(64), fill="#1a1612")
    d.text((160, 870), "每日守護  腸道好能量", font=font(32), fill="#6b5344")
    d.text((160, 960), "限時 79 折  官網報名", font=font(28), fill="#c23b22")
    return save(im, "product_square.png")


def no_person() -> str:
    im = Image.new("RGB", (1600, 900), "#eef3ea")
    d = ImageDraw.Draw(im)
    d.text((80, 80), "校園社團週", font=font(80), fill="#1a1612")
    d.text((80, 200), "攤位地圖 / 時間表 / 報名方式", font=font(36), fill="#2f7d4a")
    for i, label in enumerate(["9/1 開幕", "9/3 夜市", "9/5 閉幕"]):
        d.rounded_rectangle((80 + i * 420, 360, 420 + i * 420, 620), 18, fill="#fffdf8", outline="#1a1612", width=3)
        d.text((110 + i * 420, 450), label, font=font(40), fill="#1a1612")
    d.text((80, 760), "地點：活動中心前廣場", font=font(32), fill="#1a1612")
    return save(im, "no_person.png")


def crowded() -> str:
    im = Image.new("RGB", (1200, 1600), "#fffdf8")
    d = ImageDraw.Draw(im)
    y = 40
    for i in range(18):
        d.text((40, y), f"第{i+1}行活動說明文字擠在一起 {i*3} 報名詳情地點時間", font=font(28), fill="#1a1612")
        y += 70
    d.rectangle((40, 1320, 1160, 1560), fill="#c23b22")
    d.text((70, 1400), "LOGO 過大", font=font(64), fill="#fffdf8")
    return save(im, "crowded.png")


def tiny_text() -> str:
    im = Image.new("RGB", (1080, 1350), "#1a1612")
    d = ImageDraw.Draw(im)
    d.text((80, 80), "NIGHT TALK", font=font(96), fill="#f6efe0")
    d.text((80, 1180), "2026.11.08  hidden venue  報名見bio", font=font(16), fill="#8a8178")
    d.ellipse((300, 360, 780, 980), fill="#c23b22")
    return save(im, "tiny_text.png")


def copy_demo() -> None:
    os.makedirs(PUBLIC, exist_ok=True)
    src = os.path.join(OUT, "event_landscape.png")
    if os.path.isfile(src):
        Image.open(src).save(os.path.join(PUBLIC, "demo-event.png"), "PNG")
        Image.open(os.path.join(OUT, "product_square.png")).save(os.path.join(PUBLIC, "demo-product.png"), "PNG")
        Image.open(os.path.join(OUT, "no_person.png")).save(os.path.join(PUBLIC, "demo-campus.png"), "PNG")


def main() -> None:
    event_landscape()
    religious_portrait()
    product_square()
    no_person()
    crowded()
    tiny_text()
    copy_demo()
    print("fixtures ready", OUT)


if __name__ == "__main__":
    main()
