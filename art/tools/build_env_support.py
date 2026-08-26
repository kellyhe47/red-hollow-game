#!/usr/bin/env python3
"""Environment support textures (deterministic):
1. window-strip: horizontally-tileable lit-window band for background hab blocks
   (albedo + emissive mask) — the seed-env 'hundreds of tiny windows' skyline.
2. macro-variation / detail-noise: perfectly tileable FFT noise maps for
   anti-tiling overlay mixing (AUDIT A4).
Run: python3 art/tools/build_env_support.py -> art/textures/
"""
import os
import numpy as np
from PIL import Image, ImageFilter

TEX = os.path.join(os.path.dirname(__file__), "..", "textures")
rng = np.random.default_rng(20260824)

# ---------- 1. window strip (1024x256, tiles horizontally) ----------
W, H = 1024, 256
base = np.zeros((H, W, 3), float)
# dark cladding base with subtle horizontal panel bands
band = (np.sin(np.arange(H) / 14.0) * 0.5 + 0.5) * 8
base[..., 0] = 46 + band[:, None];  base[..., 1] = 26 + band[:, None] * 0.6
base[..., 2] = 16 + band[:, None] * 0.4
base += rng.normal(0, 3.5, (H, W, 1))
emis = np.zeros((H, W), float)

cols, rows = 16, 3          # window grid — periodic in x so the strip tiles
cw, rh = W // cols, H // rows
for j in range(rows):
    for i in range(cols):
        if rng.random() < 0.28:          # some windows dark
            continue
        wx = int(i * cw + cw * 0.28 + rng.integers(-3, 4))
        wy = int(j * rh + rh * 0.30 + rng.integers(-3, 4))
        ww = int(cw * 0.44); wh = int(rh * 0.42)
        warm = 0.75 + 0.25 * rng.random()          # varied brightness
        hue = rng.random() * 0.12
        col = np.array([255, 170 + 50 * hue, 70 + 90 * hue]) * warm
        base[wy:wy+wh, wx:wx+ww] = col * 0.92
        emis[wy:wy+wh, wx:wx+ww] = 235 * warm
        # frame line
        base[wy:wy+wh, wx+ww//2-1:wx+ww//2+1] *= 0.35
        emis[wy:wy+wh, wx+ww//2-1:wx+ww//2+1] *= 0.3

alb = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6))
alb.save(os.path.join(TEX, "window-strip_v1_1024x256.png"))
Image.fromarray(np.clip(emis, 0, 255).astype(np.uint8)).convert("L") \
    .filter(ImageFilter.GaussianBlur(1.0)).save(os.path.join(TEX, "window-strip_v1_emissive.png"))
print("window-strip: albedo + emissive (tiles horizontally)")

# ---------- 2. tileable FFT noise maps ----------
def tileable_noise(S, cutoff_lo, cutoff_hi):
    """Band-pass filtered white noise via FFT -> perfectly periodic."""
    n = rng.normal(0, 1, (S, S))
    F = np.fft.fft2(n)
    fy = np.fft.fftfreq(S)[:, None]; fx = np.fft.fftfreq(S)[None, :]
    freq = np.sqrt(fx * fx + fy * fy)
    mask = (freq >= cutoff_lo) & (freq < cutoff_hi)
    out = np.real(np.fft.ifft2(F * mask))
    out = (out - out.min()) / (out.max() - out.min() + 1e-9)
    return out

macro = tileable_noise(1024, 0.001, 0.008)      # broad blotches
Image.fromarray((macro * 110 + 92).astype(np.uint8)).convert("L") \
    .save(os.path.join(TEX, "macro-variation_v1_1024.png"))
detail = tileable_noise(512, 0.05, 0.35)        # fine grain
Image.fromarray((detail * 90 + 105).astype(np.uint8)).convert("L") \
    .save(os.path.join(TEX, "detail-noise_v1_512.png"))
print("macro-variation (1024, multiply overlay ~mid-gray) + detail-noise (512)")
print("done")
