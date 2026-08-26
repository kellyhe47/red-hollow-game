#!/usr/bin/env python3
"""Spitter halo fix: the v1 matte kept a baked white rim-light fringe around the
silhouette. Derive v2 cards: erode alpha ~3px, then kill bright low-sat rim
pixels in the edge band (darken + desaturate toward the body read).
Run: python3 art/tools/fix_spitter_halo.py, then build_character_cards.py.
"""
import glob, os
import numpy as np
from PIL import Image, ImageFilter

CH = os.path.join(os.path.dirname(__file__), "..", "characters")

for src in sorted(glob.glob(os.path.join(CH, "spitter-card_v1*.png"))):
    im = Image.open(src).convert("RGBA")
    arr = np.asarray(im).astype(float)
    a = arr[..., 3]

    # 1. erode alpha (~3px) to cut the fringe itself
    a_er = np.asarray(Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.MinFilter(7)), float)

    # 2. edge band = still-opaque pixels near the new silhouette edge
    a_blur = np.asarray(Image.fromarray(a_er.astype(np.uint8)).filter(ImageFilter.GaussianBlur(8)), float)
    band = (a_er > 40) & (a_blur < 235)

    hsv = np.asarray(im.convert("RGB").convert("HSV")).astype(float)
    S, V = hsv[..., 1], hsv[..., 2]
    rim = band & (V > 165) & (S < 120)          # bright, whitish = baked rim light

    # darken + desaturate rim pixels toward the murky body read
    rgb = arr[..., :3]
    grey = rgb.mean(axis=-1, keepdims=True)
    fixed = rgb.copy()
    fixed[rim] = (rgb[rim] * 0.30 + grey[rim] * 0.25)

    out = np.dstack([np.clip(fixed, 0, 255), a_er]).astype(np.uint8)
    dst = src.replace("_v1", "_v2")
    Image.fromarray(out).save(dst)
    print(f"{os.path.basename(dst)}: rim pixels fixed = {int(rim.sum())}")
print("done — rerun build_character_cards.py to refresh the conditioned set")
