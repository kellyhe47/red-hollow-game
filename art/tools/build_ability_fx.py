#!/usr/bin/env python3
"""Ability-cast sprites (agent needs list #4) + S5 wave-cleared stamp (#5).
Deterministic. Run: python3 art/tools/build_ability_fx.py -> art/vfx/, art/ui/world/"""
import os
import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(__file__)
VFX = os.path.join(HERE, "..", "vfx")
WUI = os.path.join(HERE, "..", "ui", "world")
ICONS = os.path.join(HERE, "..", "icons")

def soft(a, rad=2):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(rad)), dtype=float) / 255.0

def save(path, name, S, rgb, alpha):
    a = np.clip(alpha, 0, 1)
    img = np.zeros((S, S, 4), np.uint8)
    for i in range(3):
        img[..., i] = np.clip(rgb[i] * 255, 0, 255)
    img[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(img).save(os.path.join(path, f"{name}_v1_{S}.png"))
    print("fx:", name)

S = 256
yy, xx = np.mgrid[0:S, 0:S]
c = (S - 1) / 2
r = np.sqrt((xx - c) ** 2 + (yy - c) ** 2) / (S / 2)
th = np.arctan2(yy - c, xx - c)

# lasso-arc: rope ring with twist stripes + knot (Rancher Q travel/impact)
rope = np.exp(-((r - 0.72) ** 2) / 0.0016)
twist = (np.sin(th * 40) * 0.5 + 0.75)
knot = np.exp(-(((xx - c - 0.72 * S / 2) ** 2 + (yy - c) ** 2)) / 180)
save(VFX, "lasso-arc", S, (0.85, 0.62, 0.35), soft(rope * twist + knot, 1))

# whirl-arc: three trailing swoosh arcs (Sawbones Whirl)
whirl = np.zeros((S, S))
for k in range(3):
    a0 = k * 2 * np.pi / 3
    dth = (th - a0) % (2 * np.pi)          # 0..2pi trailing fade
    band = np.exp(-((r - 0.66) ** 2) / 0.004)
    whirl += band * np.clip(1 - dth / 2.2, 0, 1) ** 1.5
save(VFX, "whirl-arc", S, (0.95, 0.82, 0.6), soft(whirl, 1))

# stampede-streak: layered horizontal motion streaks (Rancher E dash)
streak = np.zeros((S, S))
rng = np.random.default_rng(20260824)
for y0, w, s0 in [(0.3, 90, 0.9), (0.45, 140, 1.0), (0.6, 90, 0.8), (0.75, 60, 0.6)]:
    streak += np.exp(-((yy - y0 * S) ** 2) / w) * \
              np.clip(1 - np.abs(xx - c) / (S * 0.5), 0, 1) ** 0.7 * s0
save(VFX, "stampede-streak", S, (0.9, 0.6, 0.3), soft(streak, 2))

# deadeye-beam: long thin piercing line (Gunslinger E)
beam = np.exp(-((yy - c) ** 2) / 40) + np.exp(-((yy - c) ** 2) / 8) * 0.9
save(VFX, "deadeye-beam", S, (1.0, 0.9, 0.6), soft(beam * np.clip(1 - np.abs(xx - c) / (S * 0.5), 0, 1) ** 0.3, 1))

# bulwark-shell: hemispheric shield shimmer ring (Sawbones E)
shell = np.exp(-((r - 0.8) ** 2) / 0.002) * (0.7 + 0.3 * np.sin(th * 18))
save(VFX, "bulwark-shell", S, (1.0, 0.78, 0.4), soft(shell + np.clip(1 - r, 0, 1) ** 3 * 0.25, 1))

# wave-cleared stamp: wave-skull icon medallion in a gold double ring (S5)
ic = Image.open(os.path.join(ICONS, "wave-skull_v1_256.png")).convert("RGBA")
arr = np.asarray(ic).astype(float)
mask = np.clip(1 - r * 1.28, 0, 1) > 0            # circle crop
stamp = np.zeros((S, S, 4), float)
stamp[..., :3] = arr[..., :3]
stamp[..., 3] = np.where(mask, 235, 0)
ring = np.exp(-((r - 0.86) ** 2) / 0.0008) + np.exp(-((r - 0.78) ** 2) / 0.0004) * 0.7
gold = np.zeros((S, S, 4), float)
gold[..., 0] = 255; gold[..., 1] = 205; gold[..., 2] = 100
gold[..., 3] = soft(ring, 1) * 255
out = Image.alpha_composite(Image.fromarray(stamp.astype(np.uint8)),
                            Image.fromarray(gold.astype(np.uint8)))
out.save(os.path.join(WUI, "wave-cleared-stamp_v1_256.png"))
print("fx: wave-cleared-stamp")
print("done")
