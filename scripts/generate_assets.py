#!/usr/bin/env python3
"""
Generates high-DPI anti-aliased 480x480 circular assets for the
Genesis G70 3.3T Watch App (Amazfit Active Max — Zepp OS 5.0).
"""
import math
import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "assets", "active-max")
CAR_SRC = "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/28f0f8f3-7034-47c7-987d-faa163d183ad/g70_black_studio_1798351357123.jpg"

FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT_REG = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

os.makedirs(OUT_DIR, exist_ok=True)


def font(size, bold=True):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)


def draw_centered_text(draw, cx, cy, text, fnt, fill):
    bbox = draw.textbbox((0, 0), text, font=fnt)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    draw.text((cx - tw / 2 - bbox[0], cy - th / 2 - bbox[1]), text, font=fnt, fill=fill)


def make_car_home():
    """Compose 480x480 pure-black AMOLED home screen with the edited G70 car photo."""
    size = 480
    img = Image.new("RGBA", (size, size), (0, 0, 0, 255))

    src = Image.open(CAR_SRC).convert("RGBA")
    # Crop slightly tighter around the car so it fills the watch width nicely
    sw, sh = src.size
    # Car sits horizontally from ~8% to 92%, vertically ~32% to 75%
    crop_box = (int(sw * 0.05), int(sh * 0.16), int(sw * 0.95), int(sh * 0.88))
    car = src.crop(crop_box)
    # Fit into 464px width preserving aspect ratio
    target_w = 468
    target_h = int(car.height * (target_w / car.width))
    car = car.resize((target_w, target_h), Image.Resampling.LANCZOS)

    # Paste centered slightly above bottom controls (y=68)
    paste_x = (size - target_w) // 2
    paste_y = 66
    img.paste(car, (paste_x, paste_y))

    # Apply subtle radial vignette fade to pure #000000 at top/bottom/outer circle
    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    # Soft top fade for header legibility
    for y in range(0, 128):
        a = int(255 * (1.0 - (y / 128.0) ** 1.4))
        od.line([(0, y), (size, y)], fill=(0, 0, 0, a))
    # Soft bottom fade for buttons legibility
    for y in range(320, size):
        t = (y - 320) / float(size - 320)
        a = int(255 * min(1.0, (t ** 1.15) * 1.15))
        od.line([(0, y), (size, y)], fill=(0, 0, 0, a))
    img = Image.alpha_composite(img, overlay)

    # Draw luxury thin circular bezel & crimson accent arcs at 2x supersampling
    s2 = size * 2
    bezel = Image.new("RGBA", (s2, s2), (0, 0, 0, 0))
    bd = ImageDraw.Draw(bezel)
    pad = 12
    # Outer subtle gunmetal ring
    bd.arc([pad, pad, s2 - pad, s2 - pad], 0, 360, fill=(38, 38, 44, 220), width=4)
    # Top luxury crimson accent arc
    bd.arc([pad + 6, pad + 6, s2 - pad - 6, s2 - pad - 6], 235, 305, fill=(220, 20, 42, 235), width=6)
    # Subtle bottom dark metallic arc
    bd.arc([pad + 6, pad + 6, s2 - pad - 6, s2 - pad - 6], 62, 118, fill=(90, 20, 28, 170), width=4)

    bezel = bezel.resize((size, size), Image.Resampling.LANCZOS)
    img = Image.alpha_composite(img, bezel)

    # Flatten to opaque RGB PNG (Zepp OS renders fastest & cleanest)
    out = Image.new("RGB", (size, size), (0, 0, 0))
    out.paste(img, (0, 0), img)
    out.save(os.path.join(OUT_DIR, "car_home.png"), "PNG")


def make_dial(
    filename,
    title,
    subtitle,
    min_val,
    max_val,
    major_step,
    minor_divisions,
    cold_end=None,
    red_start=None,
    accent_color=(220, 20, 42),
    zero_val=None,
    label_fmt=lambda v: str(int(round(v))),
):
    """Render a 480x480 luxury Genesis Sport circular gauge faceplate (2x supersampled)."""
    size = 480
    S = size * 2  # 960x960
    cx = cy = S // 2

    img = Image.new("RGBA", (S, S), (0, 0, 0, 255))
    draw = ImageDraw.Draw(img)

    # Subtle radial dark crimson/graphite depth in center
    glow = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for r in range(380, 40, -12):
        t = 1.0 - (r / 380.0)
        red = int(28 * (t ** 2.2))
        gd.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(red, int(red * 0.14), int(red * 0.18), 18))
    img = Image.alpha_composite(img, glow)
    draw = ImageDraw.Draw(img)

    # Outer precision bezel rings
    draw.ellipse([10, 10, S - 10, S - 10], outline=(42, 42, 48, 255), width=5)
    draw.ellipse([22, 22, S - 22, S - 22], outline=(22, 22, 26, 255), width=3)

    # Background track for the 270-deg dynamic Zepp widget.ARC
    # NOTE: widget.ARC in Zepp OS uses 0 deg = 3 o'clock, clockwise positive.
    # PIL draw.arc ALSO uses 0 deg = 3 o'clock, clockwise positive!
    # Our gauge sweep: 135 deg (7:30) -> 405 deg (4:30), total 270 deg.
    start_deg = 135.0
    sweep_deg = 270.0

    # Track ring matching widget.ARC (radius = 204 in 480px -> 408 in 960px, width = 28 in 960px)
    r_track = 408
    track_box = [cx - r_track, cy - r_track, cx + r_track, cy + r_track]
    draw.arc(track_box, start_deg, start_deg + sweep_deg, fill=(32, 32, 38, 255), width=28)

    # Subtle colored zone underlay strips along inner edge of the track
    r_zone = 382
    zone_box = [cx - r_zone, cy - r_zone, cx + r_zone, cy + r_zone]

    def val_to_deg(v):
        frac = (v - min_val) / float(max_val - min_val)
        return start_deg + frac * sweep_deg

    if cold_end is not None and cold_end > min_val:
        draw.arc(zone_box, val_to_deg(min_val), val_to_deg(cold_end), fill=(48, 125, 245, 220), width=7)

    if zero_val is not None and zero_val > min_val:
        draw.arc(zone_box, val_to_deg(min_val), val_to_deg(zero_val), fill=(52, 140, 235, 210), width=7)

    if red_start is not None and red_start < max_val:
        draw.arc(zone_box, val_to_deg(red_start), val_to_deg(max_val), fill=(230, 22, 42, 245), width=9)

    # Inner dark metallic hairline ring
    r_inner = 270
    draw.ellipse([cx - r_inner, cy - r_inner, cx + r_inner, cy + r_inner], outline=(38, 38, 44, 210), width=2)

    # Tick marks & scale numbers
    total_range = max_val - min_val
    num_majors = int(round(total_range / major_step))
    total_ticks = num_majors * minor_divisions

    f_num = font(30, bold=True)

    for i in range(total_ticks + 1):
        val = min_val + (total_range * i) / float(total_ticks)
        deg = val_to_deg(val)
        rad = math.radians(deg)
        is_major = (i % minor_divisions == 0)

        in_red = (red_start is not None and val >= red_start - 1e-6)
        in_cold = (cold_end is not None and val <= cold_end + 1e-6)
        in_vac = (zero_val is not None and val < zero_val - 1e-6)

        if is_major:
            r_out = 374
            r_in = 342
            w_tick = 6
            if in_red:
                t_col = (245, 35, 55, 255)
            elif in_cold or in_vac:
                t_col = (100, 175, 255, 255)
            else:
                t_col = (235, 235, 242, 255)
        else:
            r_out = 372
            r_in = 354
            w_tick = 3
            if in_red:
                t_col = (180, 28, 42, 220)
            else:
                t_col = (105, 105, 118, 210)

        x1 = cx + r_out * math.cos(rad)
        y1 = cy + r_out * math.sin(rad)
        x2 = cx + r_in * math.cos(rad)
        y2 = cy + r_in * math.sin(rad)
        draw.line([(x1, y1), (x2, y2)], fill=t_col, width=w_tick)

        if is_major:
            r_lbl = 304
            lx = cx + r_lbl * math.cos(rad)
            ly = cy + r_lbl * math.sin(rad)
            l_col = (245, 48, 64, 255) if in_red else ((125, 185, 255, 255) if (in_cold or in_vac) else (190, 194, 204, 255))
            draw_centered_text(draw, lx, ly, label_fmt(val), f_num, l_col)

    # Top sport badge & title
    draw_centered_text(draw, cx, 236, title, font(30, bold=True), (225, 32, 52, 255))
    # Subtle horizontal crimson divider below title
    draw.line([(cx - 88, 266), (cx + 88, 266)], fill=(140, 22, 34, 190), width=3)

    # Bottom G70 signature plate
    draw_centered_text(draw, cx, 754, subtitle, font(24, bold=True), (140, 144, 156, 255))
    draw_centered_text(draw, cx, 810, "G70 3.3T", font(24, bold=True), (175, 30, 46, 230))

    # Downsample 2x -> 480x480 LANCZOS for silky anti-aliasing
    final = img.resize((size, size), Image.Resampling.LANCZOS)
    rgb = Image.new("RGB", (size, size), (0, 0, 0))
    rgb.paste(final, (0, 0), final)
    rgb.save(os.path.join(OUT_DIR, filename), "PNG")


def make_icon():
    """248x248 luxury circular red/black G70 watch app icon."""
    size = 248
    S = size * 2
    cx = cy = S // 2
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # Circular dark glossy disc
    d.ellipse([12, 12, S - 12, S - 12], fill=(10, 10, 14, 255), outline=(220, 20, 42, 255), width=14)
    # Inner metallic bezel
    d.ellipse([36, 36, S - 36, S - 36], outline=(55, 55, 64, 255), width=4)
    # Sport tachometer red arc
    d.arc([58, 58, S - 58, S - 58], 135, 385, fill=(225, 22, 42, 255), width=22)
    # Center text
    draw_centered_text(d, cx, cy - 22, "G70", font(118, bold=True), (255, 255, 255, 255))
    draw_centered_text(d, cx, cy + 72, "3.3T", font(52, bold=True), (230, 32, 52, 255))

    final = img.resize((size, size), Image.Resampling.LANCZOS)
    final.save(os.path.join(OUT_DIR, "icon.png"), "PNG")


def make_dots():
    """Page indicator dots for Zepp OS PAGE_INDICATOR."""
    on = Image.new("RGBA", (14, 14), (0, 0, 0, 0))
    ImageDraw.Draw(on).ellipse([1, 1, 12, 12], fill=(230, 26, 48, 255))
    on.save(os.path.join(OUT_DIR, "dot_on.png"), "PNG")

    off = Image.new("RGBA", (14, 14), (0, 0, 0, 0))
    ImageDraw.Draw(off).ellipse([3, 3, 10, 10], fill=(75, 78, 88, 220))
    off.save(os.path.join(OUT_DIR, "dot_off.png"), "PNG")


if __name__ == "__main__":
    make_car_home()
    make_icon()
    make_dots()

    # 1. Speedometer: 0 - 280 km/h
    make_dial(
        "dial_speed.png",
        "SPEED",
        "VEHICLE SPEED",
        min_val=0,
        max_val=280,
        major_step=40,
        minor_divisions=4,
        red_start=220,
    )

    # 2a. Turbo Boost PSI: -15 to +25 PSI
    make_dial(
        "dial_turbo_psi.png",
        "TURBO",
        "TAP FOR BAR",
        min_val=-15,
        max_val=25,
        major_step=5,
        minor_divisions=5,
        zero_val=0,
        red_start=18,
        label_fmt=lambda v: f"+{int(round(v))}" if v > 0 else str(int(round(v))),
    )

    # 2b. Turbo Boost BAR: -1.0 to +1.8 BAR
    make_dial(
        "dial_turbo_bar.png",
        "TURBO",
        "TAP FOR PSI",
        min_val=-1.0,
        max_val=1.8,
        major_step=0.4,
        minor_divisions=4,
        zero_val=0.0,
        red_start=1.3,
        label_fmt=lambda v: f"{v:+.1f}" if abs(v) > 0.05 else "0",
    )

    # 3. Engine Coolant Temp: 40 - 130 C
    make_dial(
        "dial_coolant.png",
        "COOLANT",
        "WATER TEMP",
        min_val=40,
        max_val=130,
        major_step=15,
        minor_divisions=3,
        cold_end=65,
        red_start=105,
    )

    # 4. Transmission Oil Temp (ATF): 30 - 150 C
    make_dial(
        "dial_atf.png",
        "GEARBOX",
        "ATF OIL TEMP",
        min_val=30,
        max_val=150,
        major_step=20,
        minor_divisions=4,
        cold_end=55,
        red_start=115,
    )

    # 5. Engine Oil Temp: 40 - 160 C
    make_dial(
        "dial_oil.png",
        "ENG OIL",
        "OIL TEMP",
        min_val=40,
        max_val=160,
        major_step=20,
        minor_divisions=4,
        cold_end=68,
        red_start=125,
    )

    print("All assets generated successfully in:", OUT_DIR)
