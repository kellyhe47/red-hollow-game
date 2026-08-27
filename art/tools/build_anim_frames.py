#!/usr/bin/env python3
"""Condition animation keyframes (art/characters/anim/) into the card set:
cards/<char>/anim_<state>.png (+ _normal, _height, and _mirror variants) and
merge `anim_*` entries into cards/<char>/manifest.json — the engine's card
loader treats any non-facing_map manifest key as a view, so no loader changes
are needed.

Run AFTER build_character_cards.py (that script rewrites manifest.json
wholesale and would drop the anim entries; this one re-adds them).
Same conditioning as the facing views: feet feather, dust cull, sprite
normal, silhouette height dome. Mirrors flip the normal map's R channel.

Input naming: art/characters/anim/<char>-anim-<state>_v<N>_rgba.png
(highest version per state wins; '-' in state becomes '_' in the view key).
"""
import glob, json, os, re
import numpy as np
from PIL import Image, ImageFilter

from card_relief import form_shade, load_depth, relief_maps

ROOT = os.path.join(os.path.dirname(__file__), "..", "characters")
ANIM = os.path.join(ROOT, "anim")
OUT = os.path.join(ROOT, "cards")


def feet_baseline(alpha):
    solid = (alpha > 128).sum(axis=1)
    rows = np.nonzero(solid >= alpha.shape[1] * 0.02)[0]
    return int(rows.max()) if len(rows) else alpha.shape[0] - 1


def bbox(alpha):
    ys, xs = np.nonzero(alpha > 16)
    return (int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())) if len(xs) else (0, 0, alpha.shape[1] - 1, alpha.shape[0] - 1)


def blurf(a, r):
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), dtype=float)


def condition(path, out_png, out_normal):
    im = Image.open(path).convert("RGBA")
    arr = np.asarray(im).astype(float)
    a = arr[..., 3]
    fy = feet_baseline(a)
    H = a.shape[0]
    for i, y in enumerate(range(fy + 1, min(fy + 7, H))):
        a[y] *= max(0.0, 1.0 - (i + 1) / 6.0)
    if fy + 7 < H:
        a[fy + 7:] = 0
    a[a < 24] = 0
    arr[..., 3] = a
    x0, y0, x1, y1 = bbox(a)
    depth = load_depth(out_png.replace(".png", "_depth.png"))
    hdisp, (R, G, B) = relief_maps(arr, depth)
    nrm = np.stack([R, G, B, a], -1).astype(np.uint8)
    # Bake depth-derived form shading into the card itself — the self-lit
    # card contract leaves scene lights almost no shading authority, so the
    # volume has to live in the painting (card_relief.form_shade).
    shaded = form_shade(arr, depth) if depth is not None else arr
    Image.fromarray(np.clip(shaded, 0, 255).astype(np.uint8)).save(out_png)
    Image.fromarray(nrm).save(out_normal)
    Image.fromarray(hdisp.astype(np.uint8)).save(out_png.replace(".png", "_height.png"))
    return {"feet_y": fy, "bbox": [x0, y0, x1, y1], "px_height": int(y1 - y0 + 1)}


def main():
    # collect highest-version rgba per (char, state)
    frames = {}
    for p in sorted(glob.glob(os.path.join(ANIM, "*_rgba.png"))):
        m = re.match(r"(.+)-anim-([\w-]+)_v(\d+)_rgba\.png$", os.path.basename(p))
        if not m:
            continue
        char, state, ver = m.group(1), m.group(2).replace("-", "_"), int(m.group(3))
        key = (char, state)
        if key not in frames or frames[key][0] < ver:
            frames[key] = (ver, p)

    touched = {}
    for (char, state), (ver, path) in sorted(frames.items()):
        d = os.path.join(OUT, char)
        os.makedirs(d, exist_ok=True)
        view = f"anim_{state}"
        entry = condition(path, os.path.join(d, f"{view}.png"), os.path.join(d, f"{view}_normal.png"))
        entry["source"] = os.path.relpath(path, os.path.join(ROOT, ".."))
        touched.setdefault(char, {})[view] = entry
        # mirror variant (other facing half) — same recipe as the card views
        w = Image.open(os.path.join(d, f"{view}.png")).width
        for suffix in ("", "_normal", "_height"):
            src = Image.open(os.path.join(d, f"{view}{suffix}.png"))
            mir = src.transpose(Image.FLIP_LEFT_RIGHT)
            if suffix == "_normal":
                arr = np.asarray(mir).copy()
                arr[..., 0] = 255 - arr[..., 0]
                mir = Image.fromarray(arr)
            mir.save(os.path.join(d, f"{view}_mirror{suffix}.png"))
        e2 = dict(entry)
        e2["bbox"] = [w - 1 - entry["bbox"][2], entry["bbox"][1], w - 1 - entry["bbox"][0], entry["bbox"][3]]
        e2["mirrored_from"] = view
        touched[char][f"{view}_mirror"] = e2
        print(f"{char}/{view} (v{ver}): feet_y={entry['feet_y']} px_height={entry['px_height']}")

    mpath = os.path.join(OUT, "manifest.json")
    with open(mpath) as f:
        manifest = json.load(f)
    for char, views in touched.items():
        manifest.setdefault(char, {}).update(views)
    with open(mpath, "w") as f:
        json.dump(manifest, f, indent=2)
    print(f"merged anim views into {mpath}")


if __name__ == "__main__":
    main()
