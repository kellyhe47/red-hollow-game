#!/usr/bin/env python3
"""Shelter-presence variants (agent needs list #2): civilian window silhouettes.

Inhabited shelters read alive; LOST shelters go dark (existing behavior) — the
contrast is the stakes. Adds figure silhouettes INTO lit windows:
- facades: _emissive_inhabited.png (2 silhouetted windows per facade)
- window-strip: window-strip_v1_emissive_inhabited.png (sparse silhouettes)
Silhouette = dark head+shoulders shape cut into the emissive (and slightly into
albedo glow) — classic 'someone is home' read at game scale.
Run: python3 art/tools/build_shelter_presence.py"""
import os
import numpy as np
from PIL import Image, ImageFilter

PROPS = os.path.join(os.path.dirname(__file__), "..", "props")
TEX = os.path.join(os.path.dirname(__file__), "..", "textures")
rng = np.random.default_rng(20260824)

def figure_mask(h, w):
    """head+shoulders silhouette in an h x w box."""
    yy, xx = np.mgrid[0:h, 0:w]
    cx = w / 2
    head_r = h * 0.16
    head = ((xx - cx) ** 2 + (yy - h * 0.30) ** 2) < head_r ** 2
    shoulders = (yy > h * 0.42) & (np.abs(xx - cx) < (w * 0.30) * np.clip((yy - h * 0.36) / (h * 0.25), 0, 1) + w * 0.06)
    return (head | shoulders).astype(float)

def carve(emis, x0, y0, h, w, strength=0.85):
    m = figure_mask(h, w)
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), float) / 255.0
    emis[y0:y0+h, x0:x0+w] *= (1 - m * strength)

def bright_blocks(emis, cell=64, top=2, min_mean=60):
    """coarse scan: return top-N brightest cell origins."""
    H, W = emis.shape
    scores = []
    for y in range(0, H - cell, cell // 2):
        for x in range(0, W - cell, cell // 2):
            s = emis[y:y+cell, x:x+cell].mean()
            if s > min_mean:
                scores.append((s, x, y))
    scores.sort(reverse=True)
    picked = []
    for s, x, y in scores:
        if all(abs(x - px) > cell or abs(y - py) > cell for px, py in picked):
            picked.append((x, y))
        if len(picked) == top:
            break
    return picked, cell

for name in ["saloon-hab-facade_v2", "chapel-hab-facade_v1", "homestead-hab-facade_v1"]:
    p = os.path.join(PROPS, f"{name}_emissive.png")
    emis = np.asarray(Image.open(p).convert("L"), float)
    picks, cell = bright_blocks(emis)
    for x, y in picks:
        carve(emis, x + cell // 6, y, int(cell * 0.95), int(cell * 0.7))
    Image.fromarray(np.clip(emis, 0, 255).astype(np.uint8)) \
        .save(os.path.join(PROPS, f"{name}_emissive_inhabited.png"))
    print(f"inhabited emissive: {name} ({len(picks)} silhouettes)")

# window strip: silhouettes in ~15% of lit windows
p = os.path.join(TEX, "window-strip_v1_emissive.png")
emis = np.asarray(Image.open(p).convert("L"), float)
H, W = emis.shape
cols, rows = 16, 3
cw, rh = W // cols, H // rows
n = 0
for j in range(rows):
    for i in range(cols):
        block = emis[j*rh:(j+1)*rh, i*cw:(i+1)*cw]
        if block.mean() > 22 and rng.random() < 0.30:
            carve(emis, i*cw + cw//3, j*rh + rh//4, int(rh*0.6), int(cw*0.35))
            n += 1
Image.fromarray(np.clip(emis, 0, 255).astype(np.uint8)) \
    .save(os.path.join(TEX, "window-strip_v1_emissive_inhabited.png"))
print(f"inhabited window-strip ({n} silhouettes)")
print("done")
