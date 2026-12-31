#!/usr/bin/env python3
"""Generate 120-frame 480x480 OLED screen animation sequence + 5.0s 48kHz stereo procedural cinema audio track.
Matches the exact servo choreography timeline in render_cinema_video.py (24 fps, 5.0 s).
"""
from __future__ import annotations

import math
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.signal import butter, filtfilt

ROOT = Path(__file__).resolve().parents[1]
SEQ_DIR = ROOT / "assets" / "screen_seq"
SEQ_DIR.mkdir(parents=True, exist_ok=True)
AUDIO_OUT = ROOT / "assets" / "cinema_audio.wav"

FPS = 24
DURATION = 5.0
N_FRAMES = int(FPS * DURATION)  # 120 frames
SR = 48000


def draw_round_rect(draw, cx, cy, hw, hh, r, fill):
    r = min(r, hw, hh)
    draw.rounded_rectangle([cx - hw, cy - hh, cx + hw, cy + hh], radius=r, fill=fill)


def render_screen_frame(idx: int) -> Image.Image:
    t = idx / FPS
    img = Image.new("RGB", (480, 480), (0, 0, 0))
    glow = Image.new("RGBA", (480, 480), (0, 0, 0, 0))
    core = Image.new("RGBA", (480, 480), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    cd = ImageDraw.Draw(core)

    # Choreography timeline (mirrors servo animation):
    # 0.0-1.4s: sleepy calm breathing, slightly low gaze
    # 1.4-2.8s: waking look up toward viewer, gentle glance
    # 2.55-2.78s: natural crisp blink
    # 2.9-5.0s: joyful warm squint smile (^ ^) with amber cheek blush + sparkle!
    float_y = math.sin(t * 2.1) * 3.5
    if t < 1.3:
        gx, gy = -12.0, 14.0
        eye_open = 0.56 + 0.04 * math.sin(t * 2.2)
        smile = 0.22
        blush = 0.08
        squint = 0.0
    elif t < 2.9:
        u = min(1.0, (t - 1.3) / 0.85)
        eu = u * u * (3 - 2 * u)
        gx = -12.0 * (1 - eu) + 4.0 * eu
        gy = 14.0 * (1 - eu) - 8.0 * eu
        eye_open = 0.56 * (1 - eu) + 1.06 * eu
        smile = 0.22 + 0.42 * eu
        blush = 0.08 + 0.16 * eu
        squint = 0.0
    else:
        u = min(1.0, (t - 2.9) / 0.45)
        eu = u * u * (3 - 2 * u)
        gx, gy = 4.0 * (1 - eu), -8.0 * (1 - eu) - 2.0 * eu
        eye_open = 1.0
        smile = 0.64 + 0.34 * eu
        blush = 0.24 + 0.56 * eu
        squint = eu

    # Crisp natural blink at 2.55-2.78s
    if 2.55 <= t <= 2.78:
        bu = (t - 2.55) / 0.23
        eye_open *= max(0.06, 1.0 - math.sin(bu * math.pi) * 0.94)

    cx = 240.0 + gx
    cy = 236.0 + gy + float_y

    # Soft warm ambient face halo
    r_bg = 155
    gd.ellipse([240 - r_bg, 240 - r_bg, 240 + r_bg, 240 + r_bg], fill=(255, 168, 70, 26))

    # Blush cheeks
    if blush > 0.05:
        a = int(125 * blush)
        for bx in (cx - 120, cx + 120):
            gd.ellipse([bx - 42, cy + 16, bx + 42, cy + 72], fill=(255, 132, 74, a))

    # Eyes
    cream = (255, 245, 222, 255)
    amber = (255, 182, 82, 165)
    for side in (-1, 1):
        ex = cx + side * 86.0
        ey = cy - 18.0
        if squint > 0.45:
            # Joyful upward crescent (^ ^)
            box = [ex - 38, ey - 10, ex + 38, ey + 64]
            gd.arc(box, start=205, end=335, fill=amber, width=20)
            cd.arc(box, start=205, end=335, fill=cream, width=12)
        else:
            hw = 35.0
            hh = max(4.0, 45.0 * eye_open)
            draw_round_rect(gd, ex, ey, hw + 6, hh + 6, min(hw + 6, hh + 6), amber)
            draw_round_rect(cd, ex, ey, hw, hh, min(hw, hh), cream)
            if eye_open > 0.35:
                cd.ellipse([ex - 18, ey - hh * 0.55, ex - 4, ey - hh * 0.55 + 14], fill=(255, 253, 246, 225))

    # Mouth curve (quadratic Bezier sampled as polyline)
    pts = []
    for i in range(17):
        u = i / 16.0
        px = cx + (-24 + 48 * u)
        py = cy + 52 + (4 * u * (1 - u)) * (smile * 24.0)
        pts.append((px, py))
    gd.line(pts, fill=(255, 180, 78, 135), width=12, joint="curve")
    cd.line(pts, fill=cream, width=7, joint="curve")

    # Warm sparkle above right eye during wake/happy moment
    if t > 1.9:
        sp = min(1.0, (t - 1.9) / 0.35) * (0.85 + 0.15 * math.sin(t * 9.0))
        sx, sy = cx + 88, cy - 108
        r = 16 * sp
        sa = int(240 * sp)
        gd.ellipse([sx - r * 1.4, sy - r * 1.4, sx + r * 1.4, sy + r * 1.4], fill=(255, 190, 86, int(145 * sp)))
        cd.line([(sx - r, sy), (sx + r, sy)], fill=(255, 252, 236, sa), width=4)
        cd.line([(sx, sy - r), (sx, sy + r)], fill=(255, 252, 236, sa), width=4)

    glow_blur = glow.filter(ImageFilter.GaussianBlur(radius=22))
    out = Image.alpha_composite(img.convert("RGBA"), glow_blur)
    out = Image.alpha_composite(out, core).convert("RGB")
    return out


def generate_audio():
    n = int(SR * DURATION)
    t = np.linspace(0, DURATION, n, endpoint=False)
    rng = np.random.default_rng(42)

    # Track 1: Soft interior room tone + gentle autumn breeze outside window
    noise_l = rng.standard_normal(n)
    noise_r = rng.standard_normal(n)
    b, a = butter(2, 420 / (SR * 0.5), btype="low")
    wind_l = filtfilt(b, a, noise_l) * (0.018 + 0.008 * np.sin(t * 0.9))
    wind_r = filtfilt(b, a, noise_r) * (0.018 + 0.008 * np.sin(t * 0.9 + 0.8))

    # Track 2: Subtle precision serial bus servo micro-whir (matches 1.3-2.6s head lift & turn!)
    servo_env = np.exp(-((t - 1.95) / 0.42) ** 2) * 0.016
    servo_freq = 210 + 95 * np.exp(-((t - 1.95) / 0.35) ** 2)
    servo_phase = 2 * np.pi * np.cumsum(servo_freq) / SR
    servo = (np.sin(servo_phase) + 0.35 * np.sin(servo_phase * 2.0)) * servo_env

    # Track 3: WALL-E style warm double-chirp greeting (1.85s - 2.35s)
    def chirp(t0, f0, f1, dur, amp):
        env = np.zeros(n)
        m = (t >= t0) & (t < t0 + dur)
        u = (t[m] - t0) / dur
        env[m] = np.sin(u * np.pi) ** 1.4 * amp
        freq = np.full(n, f0)
        freq[m] = f0 * ((f1 / f0) ** u)
        ph = 2 * np.pi * np.cumsum(freq) / SR
        return (np.sin(ph) + 0.25 * np.sin(2 * ph)) * env

    greet = chirp(1.88, 430, 620, 0.16, 0.085) + chirp(2.10, 560, 810, 0.21, 0.075)

    # Track 4: Cozy low purr trill during happy squint (3.0s - 4.85s)
    purr_mask = np.clip((t - 2.95) / 0.35, 0, 1) * np.clip((5.0 - t) / 0.45, 0, 1)
    purr = np.sin(2 * np.pi * 68 * t) * (0.55 + 0.45 * np.sin(2 * np.pi * 11.5 * t)) * purr_mask * 0.055
    sparkle = chirp(3.15, 760, 1040, 0.18, 0.04)

    # Subtle gentle warm harmonic pad swell
    pad = (np.sin(2 * np.pi * 220 * t) * 0.008 + np.sin(2 * np.pi * 330 * t) * 0.006) * np.clip((t - 2.6) / 1.2, 0, 1)

    left = wind_l + servo * 0.9 + greet + purr + sparkle * 0.7 + pad
    right = wind_r + servo * 1.1 + greet * 0.92 + purr + sparkle * 1.0 + pad * 0.95

    stereo = np.stack([left, right], axis=1)
    stereo = np.clip(stereo * 0.92, -0.98, 0.98)
    pcm = (stereo * 32767.0).astype(np.int16)

    with wave.open(str(AUDIO_OUT), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())
    print(f"[AUDIO] {AUDIO_OUT} ({AUDIO_OUT.stat().st_size/1024:.1f} KB)")


def main():
    for i in range(N_FRAMES):
        im = render_screen_frame(i)
        im.save(SEQ_DIR / f"frame_{i+1:04d}.png")
    print(f"[SEQ] Saved {N_FRAMES} frames to {SEQ_DIR}")
    generate_audio()


if __name__ == "__main__":
    main()
