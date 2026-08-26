#!/usr/bin/env python3
"""In-world placement/range UI sprites (R-63, R-24): deterministic, additive-friendly.
Run: python3 art/tools/build_placement_ui.py  ->  art/ui/world/*.png"""
import os
import numpy as np
from PIL import Image, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "ui", "world")
os.makedirs(OUT, exist_ok=True)

def canvas(S):
    yy, xx = np.mgrid[0:S, 0:S]
    c = (S - 1) / 2
    r = np.sqrt((xx - c) ** 2 + (yy - c) ** 2) / (S / 2)
    th = np.arctan2(yy - c, xx - c)
    return yy, xx, c, r, th

def soft(a, rad=2):
    return np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(rad)), dtype=float) / 255.0

def save(name, S, rgb, alpha):
    a = np.clip(alpha, 0, 1)
    img = np.zeros((S, S, 4), np.uint8)
    for i in range(3):
        img[..., i] = np.clip(rgb[i] * 255, 0, 255)
    img[..., 3] = (a * 255).astype(np.uint8)
    Image.fromarray(img).save(os.path.join(OUT, f"{name}_v1_{S}.png"))
    print("world-ui:", name)

# ghost-valid: amber ring + soft fill (placement ok)
_, _, _, r, th = canvas(256)
ring = np.exp(-((r - 0.86) ** 2) / 0.0012)
fill = np.clip(1 - r * 1.05, 0, 1) ** 2 * 0.22
save("ghost-valid", 256, (1.0, 0.72, 0.3), soft(ring + fill, 1))

# ghost-invalid: red ring + X
yy, xx, c, r, th = canvas(256)
ring = np.exp(-((r - 0.86) ** 2) / 0.0012)
d1 = np.abs((xx - c) - (yy - c)) / 256
d2 = np.abs((xx - c) + (yy - c)) / 256
X = (np.exp(-(d1 ** 2) / 0.0004) + np.exp(-(d2 ** 2) / 0.0004)) * (r < 0.72)
save("ghost-invalid", 256, (1.0, 0.25, 0.18), soft(ring + X * 0.9, 1))

# range-ring: thin dashed circle (turret range 8 / med radius 5 display)
_, _, _, r, th = canvas(512)
dashes = (np.sin(th * 24) > -0.25).astype(float)
ring = np.exp(-((r - 0.9) ** 2) / 0.0004) * dashes
save("range-ring", 512, (1.0, 0.8, 0.45), soft(ring, 1))

# entry-warning: red concentric pulse marker (active entry points pulse red, R-63)
_, _, _, r, th = canvas(256)
m = np.exp(-((r - 0.85) ** 2) / 0.002) + np.exp(-((r - 0.55) ** 2) / 0.0015) * 0.7 \
    + np.clip(1 - r * 2.2, 0, 1) ** 2 * 0.5
save("entry-warning", 256, (1.0, 0.22, 0.14), soft(m, 1))

# lost-hotspot: dark smoke ring marker (emptied shelter marking, R-12)
_, _, _, r, th = canvas(256)
wob = 1 + 0.06 * np.sin(th * 5 + 1.0)
m = np.exp(-((r - 0.8 * wob) ** 2) / 0.004)
save("lost-hotspot", 256, (0.25, 0.12, 0.08), soft(m, 3))
print("done")
