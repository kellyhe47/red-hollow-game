#!/usr/bin/env python3
"""Prop/facade conditioning: sprite normal maps + ground-anchor manifest.

Same recipe as the character card pipeline (silhouette-inflation dome + painted
detail) so near-camera props shade volumetrically under lantern light.
Outputs <name>_normal.png next to each source and art/props/props-manifest.json
with feet_y / bbox per ground-standing prop.
Run: python3 art/tools/build_prop_maps.py
"""
import glob, json, os
import numpy as np
from PIL import Image, ImageFilter

PROPS = os.path.join(os.path.dirname(__file__), "..", "props")

# ground-standing props get a feet baseline; facades are wall-mounted (no baseline)
GROUND = {"antenna-mast_v2_1024", "breach-mouth_v1_1024", "barrel-cluster_v1_1024", "cactus-pot_v1_1024",
          "lantern-post_v2_1024", "water-tower_v1_1024", "saloon-sign_v1_1024"}
FACADES = {"saloon-hab-facade_v2_1024", "chapel-hab-facade_v1_1024",
           "homestead-hab-facade_v1_1024"}
# placeable defense sprites (ground-standing), sourced from art/placeables/
PLACEABLES_DIR = os.path.join(os.path.dirname(__file__), "..", "placeables")
PLACEABLES = {os.path.splitext(os.path.basename(p))[0]
              for p in glob.glob(os.path.join(PLACEABLES_DIR, "*.png"))
              if not p.endswith("_normal.png")}

def blurf(a, r):
    return np.asarray(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(r)), dtype=float)

manifest = {}
for name in sorted(GROUND | FACADES | PLACEABLES):
    base = PLACEABLES_DIR if name in PLACEABLES else PROPS
    src = os.path.join(base, name + ".png")
    if not os.path.exists(src):
        print("skip (missing):", name); continue
    im = Image.open(src).convert("RGBA")
    arr = np.asarray(im).astype(float)
    a = arr[..., 3]
    lum = 0.299*arr[...,0] + 0.587*arr[...,1] + 0.114*arr[...,2]
    shape = blurf(a, 25) / 255.0
    detail = (blurf(lum, 1.5) - blurf(lum, 7.0)) / 255.0
    h = shape * 0.8 + detail * 0.6
    dy, dx = np.gradient(h * 255.0)
    s = 46.0 / max(dx.std(), dy.std(), 1e-6)
    n = np.stack([np.clip(127.5+dx*s,0,255), np.clip(127.5-dy*s,0,255),
                  np.full_like(dx, 200.0), a], -1).astype(np.uint8)
    Image.fromarray(n).save(os.path.join(base, name + "_normal.png"))
    entry = {"kind": "facade" if name in FACADES else "ground"}
    if name in GROUND or name in PLACEABLES:
        solid = (a > 128).sum(axis=1)
        rows = np.nonzero(solid >= a.shape[1] * 0.01)[0]
        entry["feet_y"] = int(rows.max()) if len(rows) else a.shape[0]-1
    ys, xs = np.nonzero(a > 16)
    entry["bbox"] = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
    manifest[name] = entry
    print("conditioned:", name, entry)

with open(os.path.join(PROPS, "props-manifest.json"), "w") as f:
    json.dump(manifest, f, indent=2)
print("wrote props-manifest.json")
