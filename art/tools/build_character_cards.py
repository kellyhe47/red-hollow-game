#!/usr/bin/env python3
"""Card-conditioning pipeline: turn matted character cutouts into 3D-reading
directional card sets for the 2.5D renderer.

Per character view (front / threequarter / back + mirrors):
  1. Feet-baseline + bbox detection (engine pivots the card at the feet —
     killing the ground seam — and scales by bbox height).
  2. Bottom cleanup: hard-cut the alpha a few px below the feet baseline with a
     short feather, so no semi-transparent smudge ever touches the ground.
  3. Sprite normal map: silhouette inflation (blurred alpha dome) + painted
     luminance detail -> tangent-space normal, so scene point lights shade the
     figure volumetrically instead of flatly.
Outputs: art/characters/cards/<char>/<view>.png (+ _normal.png) and
         art/characters/cards/<char>/manifest.json
Run: python3 art/tools/build_character_cards.py
"""
import glob, json, os, re, sys
import numpy as np
from PIL import Image, ImageFilter

from card_relief import form_shade, load_depth, relief_maps

ROOT = os.path.join(os.path.dirname(__file__), "..", "characters")
OUT = os.path.join(ROOT, "cards")

CHARS = {}
for p in sorted(glob.glob(os.path.join(ROOT, "*-card_v*.png"))):
    b = os.path.basename(p)
    m = re.match(r"(.+)-card_v(\d+)(?:_(front|back|threequarter))?\.png$", b)
    if not m:
        continue
    char, ver, view = m.group(1), int(m.group(2)), m.group(3) or "canon"
    # keep highest version per (char, view)
    key = (char, view)
    if key not in CHARS or CHARS[key][0] < ver:
        CHARS[key] = (ver, p)

def feet_baseline(alpha):
    """Lowest row where the silhouette is solidly present (>=2% of width)."""
    solid = (alpha > 128).sum(axis=1)
    rows = np.nonzero(solid >= alpha.shape[1] * 0.02)[0]
    return int(rows.max()) if len(rows) else alpha.shape[0] - 1

def bbox(alpha):
    ys, xs = np.nonzero(alpha > 16)
    return (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())) if len(xs) else (0, 0, alpha.shape[1]-1, alpha.shape[0]-1)

def blur(a, r):
    return np.asarray(Image.fromarray(a.astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), dtype=float)

def blurf(a, r):
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), dtype=float)

def condition(path, out_png, out_normal):
    im = Image.open(path).convert("RGBA")
    arr = np.asarray(im).astype(float)
    a = arr[..., 3]

    fy = feet_baseline(a)
    # bottom cleanup: feather to zero over 6px below the baseline, hard cut after
    H = a.shape[0]
    for i, y in enumerate(range(fy + 1, min(fy + 7, H))):
        a[y] *= max(0.0, 1.0 - (i + 1) / 6.0)
    if fy + 7 < H:
        a[fy + 7:] = 0
    # kill stray low-alpha dust everywhere (matting noise)
    a[a < 24] = 0
    arr[..., 3] = a
    x0, y0, x1, y1 = bbox(a)

    # --- relief: displacement + sprite normal map ---
    # Depth sidecar from build_card_depth.py when present (real per-pixel
    # depth), silhouette dome otherwise. See card_relief.py.
    depth = load_depth(out_png.replace(".png", "_depth.png"))
    hdisp, (R, G, B) = relief_maps(arr, depth)
    nrm = np.stack([R, G, B, a], -1).astype(np.uint8)   # alpha mirrors the card

    # Bake depth-derived form shading into the card itself — the self-lit
    # card contract leaves scene lights almost no shading authority, so the
    # volume has to live in the painting (card_relief.form_shade).
    shaded = form_shade(arr, depth) if depth is not None else arr
    Image.fromarray(np.clip(shaded, 0, 255).astype(np.uint8)).save(out_png)
    Image.fromarray(nrm).save(out_normal)
    Image.fromarray(hdisp.astype(np.uint8)).save(out_png.replace('.png', '_height.png'))
    return {"feet_y": fy, "bbox": [x0, y0, x1, y1], "px_height": int(y1 - y0 + 1)}

manifest_all = {}
for (char, view), (ver, path) in sorted(CHARS.items()):
    d = os.path.join(OUT, char)
    os.makedirs(d, exist_ok=True)
    entry = condition(path, os.path.join(d, f"{view}.png"), os.path.join(d, f"{view}_normal.png"))
    entry["source"] = os.path.relpath(path, os.path.join(ROOT, ".."))
    manifest_all.setdefault(char, {})[view] = entry
    # mirrored variants for E/W facing (threequarter) and NE/NW variance (back)
    if view in ("threequarter", "back"):
        for suffix in ("", "_normal", "_height"):
            src = Image.open(os.path.join(d, f"{view}{suffix}.png"))
            mir = src.transpose(Image.FLIP_LEFT_RIGHT)
            if suffix == "_normal":   # mirroring flips X slope sign: invert R
                m = np.asarray(mir).copy()
                m[..., 0] = 255 - m[..., 0]
                mir = Image.fromarray(m)
            mir.save(os.path.join(d, f"{view}_mirror{suffix}.png"))
        e2 = dict(manifest_all[char][view])
        e2["bbox"] = [src.width - 1 - entry["bbox"][2], entry["bbox"][1],
                      src.width - 1 - entry["bbox"][0], entry["bbox"][3]]
        e2["mirrored_from"] = view
        manifest_all[char][f"{view}_mirror"] = e2
    print(f"{char}/{view}: feet_y={entry['feet_y']} px_height={entry['px_height']}")

# facing -> view table the engine can use directly (8-way from 3 paintings)
for char, views in manifest_all.items():
    views["facing_map"] = {
        "S": "front", "SE": "threequarter", "SW": "threequarter_mirror",
        "E": "threequarter", "W": "threequarter_mirror",
        "N": "back", "NE": "back", "NW": "back_mirror",
    }
with open(os.path.join(OUT, "manifest.json"), "w") as f:
    json.dump(manifest_all, f, indent=2)
print(f"\nwrote {os.path.join(OUT, 'manifest.json')}")
