#!/usr/bin/env python3
"""Procedural VFX sprite pack — Lantern Deep palette, additive-friendly PNGs.

Deterministic (fixed seed). 256x256 RGBA, premultiplied-looking soft edges.
Run: python3 art/tools/build_vfx_pack.py
"""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "vfx")
os.makedirs(OUT, exist_ok=True)
S = 256
yy, xx = np.mgrid[0:S, 0:S]
cx = cy = (S - 1) / 2
r = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (S / 2)   # 0..~1.4
th = np.arctan2(yy - cy, xx - cx)
rng = np.random.default_rng(20260824)

def save(name, rgb, alpha):
    a = np.clip(alpha, 0, 1)
    img = np.zeros((S, S, 4), np.uint8)
    for i in range(3):
        img[..., i] = np.clip(rgb[i] * 255 * np.clip(a * 1.15, 0, 1) ** 0.7, 0, 255)
    img[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(img).save(os.path.join(OUT, f"{name}_v1_256.png"))
    print("vfx:", name)

def soft(a, rad=2):
    return np.asarray(Image.fromarray((np.clip(a,0,1)*255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(rad)), dtype=float)/255.0

# 1. muzzle flash — star burst, white-gold
spikes = np.clip(np.cos(th * 6) * 0.5 + 0.6, 0, 1) ** 3
flash = np.clip(1 - r * 1.6, 0, 1) ** 1.5 + spikes * np.clip(1 - r * 1.1, 0, 1) ** 2 * 0.9
save("muzzle-flash", (1.0, 0.86, 0.55), soft(flash))

# 2. hit spark — small tight burst, amber
spikes = np.clip(np.cos(th * 5 + 1.3) * 0.5 + 0.55, 0, 1) ** 4
spark = np.clip(1 - r * 2.6, 0, 1) ** 1.6 + spikes * np.clip(1 - r * 1.9, 0, 1) ** 2.5
save("hit-spark", (1.0, 0.65, 0.28), soft(spark))

# 3. explosion core — noisy fireball
noise = soft(rng.random((S, S)), 6)
core = np.clip(1 - r * 1.25, 0, 1) ** 1.2 * (0.65 + 0.5 * noise)
save("explosion-core", (1.0, 0.5, 0.16), soft(core, 1))

# 4. explosion / AoE ring
ring = np.exp(-((r - 0.78) ** 2) / 0.004)
save("explosion-ring", (1.0, 0.55, 0.2), soft(ring))

# 5. heal pulse — soft green-gold cross glow (med station)
cross = np.exp(-((xx - cx) ** 2) / 900) + np.exp(-((yy - cy) ** 2) / 900)
heal = np.clip(1 - r * 1.5, 0, 1) ** 2 * 0.7 + np.clip(cross, 0, 1) * np.clip(1 - r * 1.2, 0, 1) * 0.5
save("heal-pulse", (0.55, 1.0, 0.55), soft(heal))

# 6. slow ring — pale cold ring (lasso slow readability; deliberate cool accent)
ring2 = np.exp(-((r - 0.7) ** 2) / 0.006) + np.exp(-((r - 0.5) ** 2) / 0.003) * 0.5
save("slow-ring", (0.6, 0.78, 1.0), soft(ring2))

# 7. respawn ring — golden double ring
ring3 = np.exp(-((r - 0.8) ** 2) / 0.003) + np.exp(-((r - 0.62) ** 2) / 0.002) * 0.7
save("respawn-ring", (1.0, 0.82, 0.4), soft(ring3))

# 8. dust mote — soft blob for drift particles
save("dust-mote", (0.85, 0.62, 0.45), soft(np.clip(1 - r * 1.3, 0, 1) ** 2.4, 4))

# 9. soft glow — generic lantern/window halo sprite
save("glow-soft", (1.0, 0.68, 0.32), soft(np.clip(1 - r, 0, 1) ** 2.0, 3))

# 10. acid glob — spitter projectile (sickly green, noisy blob)
glob_a = np.clip(1 - r * 2.0, 0, 1) ** 1.4 * (0.7 + 0.45 * soft(rng.random((S, S)), 4))
save("acid-glob", (0.62, 0.9, 0.3), soft(glob_a, 1))

# 11. tracer round — elongated bullet streak
streak = np.exp(-((yy - cy) ** 2) / 120) * np.clip(1 - np.abs(xx - cx) / (S * 0.48), 0, 1) ** 0.8
save("tracer-round", (1.0, 0.85, 0.55), soft(streak))
print("done")
