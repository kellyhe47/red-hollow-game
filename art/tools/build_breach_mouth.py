#!/usr/bin/env python3
"""Breach-mouth card (agent needs list #3): tunnel entrance dressing composited
from committed textures (sandstone arch + dark maw + bent metal frame + rubble).
v1 local composite; Comfy repaint only if the snapshot gate says it reads weak.
Run: python3 art/tools/build_breach_mouth.py -> art/props/breach-mouth_v1_1024.png"""
import os
import numpy as np
from PIL import Image, ImageFilter

TEX = os.path.join(os.path.dirname(__file__), "..", "textures")
PROPS = os.path.join(os.path.dirname(__file__), "..", "props")
S = 1024
yy, xx = np.mgrid[0:S, 0:S]
rng = np.random.default_rng(20260824)

def arch_mask(scale, top_y=0.30, half_w=0.46):
    """arch = rect below center + semicircle top; scaled about bottom-center."""
    cx = S / 2
    hw = half_w * S * scale
    ty = S * (1 - (1 - top_y) * scale)      # scaled about the bottom
    cy = ty + hw * 0.0
    rect = (np.abs(xx - cx) < hw) & (yy > ty + hw)
    dome = ((xx - cx) ** 2 + (yy - (ty + hw)) ** 2) < hw ** 2
    dome &= yy <= ty + hw
    return (rect | dome) & (yy < S * 0.985)

outer = arch_mask(1.0)
inner = arch_mask(0.70)
ring = outer & ~inner

sand = np.asarray(Image.open(os.path.join(TEX, "sandstone-wall_v1_1024.png")).convert("RGB"), float)
metal = np.asarray(Image.open(os.path.join(TEX, "metal-floor-plate_v2_1024.png")).convert("RGB"), float)
gravel = np.asarray(Image.open(os.path.join(TEX, "gravel-border_v1_1024.png")).convert("RGB"), float)

out = np.zeros((S, S, 4), float)
# stone arch ring, darkened toward the maw
out[..., :3][ring] = sand[ring] * 0.85
dist_in = np.asarray(Image.fromarray((inner * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(40)), float) / 255.0
out[..., :3] *= (1 - dist_in[..., None] * 0.45)
# maw: near-black with a faint deep warm floor glow
maw_col = np.zeros((S, S, 3))
depth = np.clip((yy / S - 0.35) * 1.4, 0, 1)
maw_col[..., 0] = 16 + 26 * depth ** 2
maw_col[..., 1] = 7 + 10 * depth ** 2
maw_col[..., 2] = 4 + 5 * depth ** 2
out[..., :3][inner] = maw_col[inner]
# bent metal door-frame strips at the inner edge
edge = inner ^ arch_mask(0.76)
out[..., :3][edge] = metal[edge] * 0.5
# rubble band at the maw base
rub = inner & (yy > S * 0.88) & (np.asarray(Image.fromarray((rng.random((S, S)) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(6)), float) > 120)
out[..., :3][rub] = gravel[rub] * 0.75
out[..., 3] = np.where(outer, 255, 0)
# feather alpha edge
a = Image.fromarray(out[..., 3].astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
out[..., 3] = np.asarray(a, float)

img = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8))
img.save(os.path.join(PROPS, "breach-mouth_v1_1024.png"))
img.resize((512, 512), Image.LANCZOS).save(os.path.join(PROPS, "breach-mouth_v1_512.png"))
print("breach-mouth: 1024 + 512")
