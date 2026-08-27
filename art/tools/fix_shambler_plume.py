#!/usr/bin/env python3
"""Shambler plume fix: the front painting (and the back panel derived from it)
kept a large flat near-white shape in the gap between the left arm and the
torso. It is unshaded generation fill, not painted cloth, so in engine it reads
as a hole punched in the card with white showing through.

Fix: region-grow the flat bright shape from its own core, fill the dark drip
strokes trapped inside it, then feather the alpha to zero over that region so
the gap reads as a real gap between arm and body.

Run: python3 art/tools/fix_shambler_plume.py, then build_character_cards.py.
"""
import os

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

CH = os.path.join(os.path.dirname(__file__), "..", "characters")

# (source, output) — the back panel is a mirror of the same painting
JOBS = [
    ("shambler-card_v1_front.png", "shambler-card_v2_front.png"),
    ("shambler-card_v2_back.png", "shambler-card_v3_back.png"),
]


def plume_mask(im: Image.Image, alpha: np.ndarray) -> np.ndarray:
    """The flat bright fill shape: bright low-sat core, grown to its own edge."""
    hsv = np.asarray(im.convert("RGB").convert("HSV")).astype(int)
    S, V = hsv[..., 1], hsv[..., 2]

    seed = ndimage.binary_closing((alpha > 128) & (V > 170) & (S < 80), np.ones((5, 5)))
    lab, n = ndimage.label(seed)
    sizes = ndimage.sum(seed, lab, range(1, n + 1))
    seed = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s > 2000])
    if not seed.any():
        return seed

    allow = (alpha > 96) & (V > 140) & (S < 110)   # the fill, not the brown rags
    grow = seed
    for _ in range(60):
        nxt = ndimage.binary_dilation(grow, np.ones((3, 3))) & allow
        if (nxt == grow).all():
            break
        grow = nxt
    grow = ndimage.binary_fill_holes(grow)          # drip strokes trapped inside
    return ndimage.binary_dilation(grow, np.ones((5, 5)))   # eat the bright fringe


for src_name, dst_name in JOBS:
    src = os.path.join(CH, src_name)
    im = Image.open(src).convert("RGBA")
    arr = np.asarray(im).astype(float)
    a = arr[..., 3]

    cut = plume_mask(im, a)
    soft = np.asarray(Image.fromarray((cut * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(1.6)), float) / 255.0
    arr[..., 3] = a * (1.0 - soft)

    dst = os.path.join(CH, dst_name)
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(dst)
    print(f"{dst_name}: plume pixels cut = {int(cut.sum())}")
print("done — rerun build_character_cards.py to refresh the conditioned set")
