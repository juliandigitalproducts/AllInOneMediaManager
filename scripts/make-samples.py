#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later
# Copyright (C) 2026 Julian Digital Products
"""
Builds the example files that every AIOMM tool can load with "Use example files" (public/samples/).

Everything is generated here – drawn with Pillow and ffmpeg – so there are no third-party rights and no real people.
The set deliberately contains the cases the tools are about: exact and near duplicates, blurry, dark and tiny photos,
photos with camera, date and GPS data, a PNG with a palette (QR code), a screenshot with transparency, a panorama,
videos with sound (one also as a smaller copy), music for the video editor and a letter with personal data for redaction.

Usage: python3 scripts/make-samples.py   (needs Pillow and ffmpeg; writes public/samples/ and its manifest.json)
The PDFs are rendered separately by scripts/make-sample-pdfs.mjs (headless Chrome).
"""
import json
import math
import os
import random
import subprocess
from datetime import datetime

from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
from PIL.TiffImagePlugin import IFDRational

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "samples")
os.makedirs(OUT, exist_ok=True)
rnd = random.Random(20261105)
W, H = 1600, 1067
manifest = []


def grain(img, amount=10):
    """Fine sensor noise so the pictures behave like photos (sharpness and duplicate hashes)."""
    noise = Image.effect_noise(img.size, amount).convert("RGB")
    return Image.blend(img, noise, 0.08)


def texture(img, strokes=9000):
    """Short strokes in the picture's own colours (grass, rock, petals) – real photos are full of fine detail."""
    d = ImageDraw.Draw(img)
    px = img.load()
    for _ in range(strokes):
        x, y = rnd.randrange(img.width), rnd.randrange(img.height)
        r, g, b = px[x, y][:3]
        k = rnd.randint(-38, 38)
        col = (max(0, min(255, r + k)), max(0, min(255, g + k)), max(0, min(255, b + k)))
        a = rnd.random() * math.tau
        ln = rnd.randint(4, 14)
        d.line([(x, y), (x + ln * math.cos(a), y + ln * math.sin(a))], fill=col, width=2)
    return img


def vgrad(draw, box, top, bottom):
    x0, y0, x1, y1 = box
    for y in range(y0, y1):
        t = (y - y0) / max(1, y1 - y0 - 1)
        draw.line([(x0, y), (x1, y)], fill=tuple(int(top[i] + (bottom[i] - top[i]) * t) for i in range(3)))


def beach():
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    vgrad(d, (0, 0, W, 520), (90, 160, 230), (190, 225, 250))
    d.ellipse((1180, 90, 1330, 240), fill=(255, 236, 160))
    vgrad(d, (0, 520, W, 760), (30, 110, 170), (60, 160, 190))
    for i in range(60):
        y = rnd.randint(530, 750)
        x = rnd.randint(0, W)
        d.arc((x, y, x + rnd.randint(60, 160), y + 18), 200, 340, fill=(220, 240, 250), width=3)
    vgrad(d, (0, 760, W, H), (232, 210, 160), (205, 180, 130))
    d.polygon([(140, 760), (160, 520), (175, 760)], fill=(110, 80, 50))
    for a in range(0, 360, 40):
        r = math.radians(a)
        d.line([(160, 520), (160 + 140 * math.cos(r), 520 + 70 * math.sin(r))], fill=(40, 120, 60), width=14)
    d.rectangle((900, 840, 1150, 880), fill=(220, 60, 60))
    d.polygon([(1020, 700), (1030, 840), (1040, 840)], fill=(90, 90, 90))
    d.polygon([(1030, 700), (880, 760), (1180, 760)], fill=(240, 120, 70))
    return grain(im)


def mountains():
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    vgrad(d, (0, 0, W, H), (250, 150, 90), (90, 60, 120))
    d.ellipse((700, 380, 900, 580), fill=(255, 210, 120))
    for layer, col in enumerate([(120, 80, 120), (80, 55, 95), (45, 35, 65)]):
        pts = [(0, H)]
        x = 0
        while x <= W:
            pts.append((x, 420 + layer * 140 + rnd.randint(-120, 120)))
            x += rnd.randint(90, 200)
        pts.append((W, H))
        d.polygon(pts, fill=col)
    d.polygon([(560, 470), (640, 330), (720, 470)], fill=(240, 235, 245))
    return grain(texture(im))


def forest():
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    vgrad(d, (0, 0, W, H), (170, 210, 190), (40, 80, 40))
    for i in range(140):
        x = rnd.randint(-50, W)
        base = rnd.randint(550, H + 80)
        h = rnd.randint(250, 600)
        g = rnd.randint(60, 120)
        d.rectangle((x + 28, base - 60, x + 42, base), fill=(80, 55, 35))
        d.polygon([(x, base - 50), (x + 35, base - h), (x + 70, base - 50)], fill=(20, g, 40))
    d.ellipse((760, 900, 820, 960), fill=(200, 40, 40))
    return grain(im)


def city(dark=False):
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    vgrad(d, (0, 0, W, H), (15, 20, 50), (60, 40, 90))
    for i in range(80):
        d.point((rnd.randint(0, W), rnd.randint(0, 400)), fill=(255, 255, 230))
    x = 0
    while x < W:
        bw = rnd.randint(80, 180)
        bh = rnd.randint(250, 750)
        d.rectangle((x, H - bh, x + bw, H), fill=(30, 30, 45))
        for wy in range(H - bh + 20, H - 20, 34):
            for wx in range(x + 12, x + bw - 18, 26):
                if rnd.random() < 0.55:
                    d.rectangle((wx, wy, wx + 12, wy + 18), fill=(255, 220, 120))
        x += bw + rnd.randint(4, 20)
    im = grain(im, 14)
    if dark:
        im = ImageEnhance.Brightness(im).enhance(0.12)
    return im


def flower():
    im = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(im)
    vgrad(d, (0, 0, W, H), (120, 170, 90), (40, 90, 40))
    cx, cy = 820, 520
    for a in range(0, 360, 30):
        r = math.radians(a)
        px, py = cx + 190 * math.cos(r), cy + 190 * math.sin(r)
        d.ellipse((px - 120, py - 70, px + 120, py + 70), fill=(235, 90, 150))
    d.ellipse((cx - 110, cy - 110, cx + 110, cy + 110), fill=(250, 200, 60))
    for i in range(300):
        a = rnd.random() * math.tau
        r = rnd.random() * 100
        d.point((cx + r * math.cos(a), cy + r * math.sin(a)), fill=(150, 90, 20))
    return grain(texture(im, 14000))


def qr_code():
    """Palette PNG that looks like a QR code (not a scannable code)."""
    n, cell = 29, 20
    im = Image.new("P", ((n + 8) * cell, (n + 8) * cell), 0)
    im.putpalette([255, 255, 255, 0, 0, 0] + [0] * 762)
    d = ImageDraw.Draw(im)
    off = 4 * cell
    for y in range(n):
        for x in range(n):
            if rnd.random() < 0.45:
                d.rectangle((off + x * cell, off + y * cell, off + (x + 1) * cell - 1, off + (y + 1) * cell - 1), fill=1)
    for fx, fy in [(0, 0), (n - 7, 0), (0, n - 7)]:
        d.rectangle((off + fx * cell, off + fy * cell, off + (fx + 7) * cell - 1, off + (fy + 7) * cell - 1), fill=1)
        d.rectangle((off + (fx + 1) * cell, off + (fy + 1) * cell, off + (fx + 6) * cell - 1, off + (fy + 6) * cell - 1), fill=0)
        d.rectangle((off + (fx + 2) * cell, off + (fy + 2) * cell, off + (fx + 5) * cell - 1, off + (fy + 5) * cell - 1), fill=1)
    return im


def screenshot():
    im = Image.new("RGBA", (1440, 900), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((20, 20, 1420, 880), 18, fill=(248, 248, 252, 255), outline=(200, 200, 210, 255), width=2)
    d.rectangle((20, 20, 1420, 70), fill=(232, 232, 240, 255))
    for i, c in enumerate([(255, 95, 86), (255, 189, 46), (39, 201, 63)]):
        d.ellipse((44 + i * 28, 36, 62 + i * 28, 54), fill=c + (255,))
    for row in range(14):
        y = 110 + row * 52
        d.rounded_rectangle((60, y, 60 + rnd.randint(500, 1200), y + 22), 8, fill=(205, 210, 225, 255))
    return im


def exif(date, make=None, model=None, gps=None):
    e = Image.Exif()
    e[0x0132] = date.strftime("%Y:%m:%d %H:%M:%S")
    if make:
        e[0x010F] = make
        e[0x0110] = model
    ifd = e.get_ifd(0x8769)
    ifd[0x9003] = date.strftime("%Y:%m:%d %H:%M:%S")
    ifd[0x9004] = date.strftime("%Y:%m:%d %H:%M:%S")
    if gps:
        lat, lon = gps
        g = e.get_ifd(0x8825)

        def dms(v):
            v = abs(v)
            dd = int(v)
            mm = int((v - dd) * 60)
            ss = round(((v - dd) * 60 - mm) * 60 * 100)
            return (IFDRational(dd, 1), IFDRational(mm, 1), IFDRational(ss, 100))

        g[1] = "N" if lat >= 0 else "S"
        g[2] = dms(lat)
        g[3] = "E" if lon >= 0 else "W"
        g[4] = dms(lon)
    return e


def save_jpeg(img, name, date, *, make="AIOMM", model="Beispielkamera 1", gps=None, quality=88, tags=()):
    path = os.path.join(OUT, name)
    img.convert("RGB").save(path, "JPEG", quality=quality, exif=exif(date, make, model, gps) if date else Image.Exif())
    ts = int(date.timestamp()) if date else int(datetime(2025, 3, 1, 12).timestamp())
    os.utime(path, (ts, ts))
    manifest.append({"file": name, "kind": "image", "mtime": ts * 1000, "tags": list(tags)})


def save_png(img, name, date, tags=()):
    path = os.path.join(OUT, name)
    img.save(path, "PNG", optimize=True)
    ts = int(date.timestamp())
    os.utime(path, (ts, ts))
    manifest.append({"file": name, "kind": "image", "mtime": ts * 1000, "tags": list(tags)})


# --- photos -------------------------------------------------------------------------------------------------------
b = beach()
save_jpeg(b, "IMG_2041.JPG", datetime(2024, 7, 14, 10, 22, 5), gps=(54.9079, 8.3036), tags=["duplicate", "gps", "travel"])
save_jpeg(b, "IMG_2041 Kopie.JPG", datetime(2024, 7, 14, 10, 22, 5), gps=(54.9079, 8.3036), tags=["duplicate-exact"])
save_jpeg(b.resize((800, 533), Image.LANCZOS), "Strand_klein.jpg", datetime(2024, 7, 14, 10, 22, 5), quality=72, tags=["duplicate-similar"])
m = mountains()
save_jpeg(m, "DSC_0815.jpg", datetime(2023, 9, 2, 19, 41, 30), make="AIOMM", model="Beispielkamera 2", gps=(47.4211, 10.9853), tags=["duplicate", "gps"])
mc = ImageEnhance.Brightness(m.crop((64, 43, W - 64, H - 43)).resize((W, H), Image.LANCZOS)).enhance(1.06)
save_jpeg(mc, "DSC_0815_bearbeitet.jpg", datetime(2023, 9, 2, 19, 41, 30), make="AIOMM", model="Beispielkamera 2", tags=["duplicate-similar"])
f = forest()
save_jpeg(f, "IMG-20240512-WA0003.jpg", datetime(2024, 5, 12, 15, 3, 0), make=None, tags=["nature"])
save_jpeg(f.filter(ImageFilter.GaussianBlur(9)), "Wald_unscharf.jpg", datetime(2024, 5, 12, 15, 3, 9), tags=["blurry"])
save_jpeg(city(), "Stadt_bei_Nacht.jpg", datetime(2022, 12, 24, 21, 10, 0), gps=(52.5163, 13.3777), tags=["gps", "night"])
save_jpeg(city(dark=True), "Unterbelichtet.jpg", datetime(2022, 12, 24, 21, 12, 40), tags=["dark"])
fl = flower()
save_jpeg(fl, "Blume.jpg", datetime(2025, 4, 20, 9, 15, 0), make="AIOMM", model="Beispielhandy", tags=["nature"])
save_jpeg(fl.resize((160, 107), Image.LANCZOS), "Vorschaubild.jpg", datetime(2025, 4, 20, 9, 15, 0), tags=["small"])
save_jpeg(fl.transpose(Image.ROTATE_90).resize((1067, 1600)), "Hochformat.jpg", datetime(2025, 4, 21, 8, 0, 0), make="AIOMM", model="Beispielhandy", tags=["portrait"])
pano = Image.new("RGB", (3000, 800))
pano.paste(m.resize((1500, 800)), (0, 0))
pano.paste(b.resize((1500, 800)), (1500, 0))
save_jpeg(grain(pano), "Panorama.jpg", datetime(2024, 8, 1, 13, 0, 0), tags=["panorama"])
save_png(qr_code(), "QR-Code.png", datetime(2025, 1, 8, 9, 10, 0), tags=["png-palette"])
save_png(screenshot(), "Screenshot 2025-01-08 um 09.14.22.png", datetime(2025, 1, 8, 9, 14, 22), tags=["png-alpha", "screenshot"])


# --- videos and music ---------------------------------------------------------------------------------------------
def ff(*args):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True)


def melody(seconds, base, name):
    """A soft arpeggio over four chords – an own composition, rendered sample by sample into a temporary WAV."""
    import array
    import tempfile
    import wave

    rate = 48000
    chords = [0, 5, 7, -3]          # I – IV – V – vi
    steps = [0, 4, 7, 12]           # arpeggio within the chord
    data = array.array("h")
    phase = bass_phase = 0.0
    for i in range(int(seconds * rate)):
        t = i / rate
        root = chords[int(t / 2) % 4]
        note = base * 2 ** ((root + steps[int(t * 4) % 4]) / 12)
        phase += 2 * math.pi * note / rate
        bass_phase += 2 * math.pi * base / 2 * 2 ** (root / 12) / rate
        env = math.exp(-5 * (t % 0.25))
        fade = min(1.0, t / 0.3, (seconds - t) / 0.6)
        v = (0.22 * math.sin(phase) * env + 0.1 * math.sin(bass_phase)) * fade
        data.append(int(max(-1, min(1, v)) * 32000))
    path = os.path.join(tempfile.gettempdir(), f"aiomm-sample-{name}.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(data.tobytes())
    return ["-i", path]


def add_video(name, date, tags, kind="video"):
    path = os.path.join(OUT, name)
    ts = int(date.timestamp())
    os.utime(path, (ts, ts))
    manifest.append({"file": name, "kind": kind, "mtime": ts * 1000, "tags": tags})


ff("-f", "lavfi", "-i", "gradients=s=1280x720:r=30:d=8:speed=0.015:c0=0x1e3a8a:c1=0x0ea5e9:c2=0xf59e0b:c3=0xec4899:nb_colors=4",
   *melody(8, 330, "a"), "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "30", "-preset", "slow",
   "-c:a", "aac", "-b:a", "96k", "-ac", "2", "-movflags", "+faststart", "-metadata", "creation_time=2024-07-15T18:30:00Z",
   os.path.join(OUT, "Urlaub_Clip.mp4"))
add_video("Urlaub_Clip.mp4", datetime(2024, 7, 15, 18, 30), ["video", "audio"])
ff("-f", "lavfi", "-i", "mandelbrot=s=960x540:r=30:end_scale=0.05", "-t", "6", *melody(6, 262, "b"), "-shortest",
   "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "31", "-preset", "slow", "-c:a", "aac", "-b:a", "96k",
   "-movflags", "+faststart", "-metadata", "creation_time=2025-02-02T11:00:00Z", os.path.join(OUT, "Fraktal.mp4"))
add_video("Fraktal.mp4", datetime(2025, 2, 2, 11, 0), ["video", "audio", "duplicate"])
ff("-i", os.path.join(OUT, "Fraktal.mp4"), "-vf", "scale=480:270", "-c:v", "libx264", "-crf", "33", "-c:a", "aac", "-b:a", "64k",
   "-movflags", "+faststart", os.path.join(OUT, "Fraktal_klein.mp4"))
add_video("Fraktal_klein.mp4", datetime(2025, 2, 2, 11, 5), ["video", "duplicate-similar"])
ff(*melody(16, 392, "m"), "-c:a", "aac", "-b:a", "128k", os.path.join(OUT, "Musik.m4a"))
add_video("Musik.m4a", datetime(2025, 3, 3, 12, 0), ["music", "video-editor"], kind="audio")

# --- people for face recognition -------------------------------------------------------------------------------------
# Public-domain photographs from Wikimedia Commons (19th century; sources and photographers in
# scripts/sample-sources/portraits/credits.json and THIRD_PARTY_NOTICES.md). Three photos of each person from different
# sessions, so the tool can show that it groups the same face, plus one picture with both.
PORTRAITS = os.path.join(os.path.dirname(__file__), "sample-sources", "portraits")
portraits = [
    ("lincoln-1863-gardner.jpg", "Portraet_Lincoln_1863.jpg", datetime(1863, 11, 8, 12, 0)),
    ("lincoln-1864-brady.jpg", "Portraet_Lincoln_1864.jpg", datetime(1864, 2, 9, 11, 0)),
    ("lincoln-1864-berger.jpg", "Lincoln_sitzend_1864.jpg", datetime(1864, 2, 9, 11, 30)),
    ("douglass-1879-warren.jpg", "Portraet_Douglass_1879.jpg", datetime(1879, 6, 1, 12, 0)),
    ("douglass-1862-hurn.jpg", "Portraet_Douglass_1862.jpg", datetime(1862, 6, 1, 12, 0)),
    ("douglass-1856-ambrotype.jpg", "Douglass_Ambrotypie_1856.jpg", datetime(1856, 6, 1, 12, 0)),
]
if os.path.isdir(PORTRAITS):
    for src, name, when in portraits:
        im = Image.open(os.path.join(PORTRAITS, src)).convert("RGB")
        im.thumbnail((900, 1100), Image.LANCZOS)
        path = os.path.join(OUT, name)
        im.save(path, "JPEG", quality=86, exif=exif(when, None, None))
        ts = int(datetime(2025, 5, 1, 12).timestamp())
        os.utime(path, (ts, ts))
        manifest.append({"file": name, "kind": "image", "mtime": ts * 1000, "tags": ["person", "public-domain"]})
    a = Image.open(os.path.join(PORTRAITS, "lincoln-1864-brady.jpg")).convert("RGB")
    b = Image.open(os.path.join(PORTRAITS, "douglass-1879-warren.jpg")).convert("RGB")
    h = 800
    a = a.resize((round(a.width * h / a.height), h), Image.LANCZOS)
    b = b.resize((round(b.width * h / b.height), h), Image.LANCZOS)
    group = Image.new("RGB", (a.width + b.width + 60, h + 60), (238, 232, 220))
    group.paste(a, (20, 30))
    group.paste(b, (a.width + 40, 30))
    path = os.path.join(OUT, "Zwei_Personen.jpg")
    group.save(path, "JPEG", quality=86)
    ts = int(datetime(2025, 5, 2, 12).timestamp())
    os.utime(path, (ts, ts))
    manifest.append({"file": "Zwei_Personen.jpg", "kind": "image", "mtime": ts * 1000, "tags": ["person", "public-domain", "group"]})

# --- letters for the redaction tool (Beispielbrief.pdf comes from make-sample-pdfs.mjs) --------------------------
import tempfile  # noqa: E402

letter = os.path.join(OUT, "Beispielbrief.pdf")
scan_src = os.path.join(tempfile.gettempdir(), "aiomm-scan-source.png")
if os.path.exists(letter):
    ts = int(datetime(2025, 3, 12, 9, 0).timestamp())
    os.utime(letter, (ts, ts))
    manifest.append({"file": "Beispielbrief.pdf", "kind": "pdf", "mtime": ts * 1000, "tags": ["redact"]})
scan = os.path.join(OUT, "Beispielbrief_Scan.pdf")
if not os.path.exists(scan_src) and os.path.exists(scan):
    manifest.append({"file": "Beispielbrief_Scan.pdf", "kind": "pdf", "mtime": int(datetime(2025, 3, 14, 16, 30).timestamp()) * 1000, "tags": ["redact", "scan"]})
if os.path.exists(scan_src):
    page = Image.open(scan_src).convert("L")
    page = page.rotate(0.7, resample=Image.BICUBIC, expand=False, fillcolor=255)
    page = Image.blend(page, Image.effect_noise(page.size, 40).convert("L"), 0.07)
    page = ImageEnhance.Contrast(page).enhance(0.85).point(lambda v: min(255, v + 8))
    scan = os.path.join(OUT, "Beispielbrief_Scan.pdf")
    page.convert("RGB").save(scan, "PDF", resolution=150.0, quality=70)
    ts = int(datetime(2025, 3, 14, 16, 30).timestamp())
    os.utime(scan, (ts, ts))
    manifest.append({"file": "Beispielbrief_Scan.pdf", "kind": "pdf", "mtime": ts * 1000, "tags": ["redact", "scan"]})

manifest.sort(key=lambda e: e["file"].lower())
with open(os.path.join(OUT, "manifest.json"), "w") as fh:
    json.dump({"version": 1, "files": manifest}, fh, ensure_ascii=False, indent=1)
total = sum(os.path.getsize(os.path.join(OUT, e["file"])) for e in manifest)
print(f"{len(manifest)} files, {total / 1e6:.1f} MB")
