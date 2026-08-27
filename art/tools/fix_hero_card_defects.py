#!/usr/bin/env python3
"""Repair the delivered hero card defects, deterministically.

Two are turnaround-panel defects that `build_character_cards.py` cropped
straight into the card set (it takes whatever alpha it finds), so they only
showed up in engine at a rear facing:

  rancher  — the v1 back panel holds TWO figures (a left profile plus the true
             back). Both were cropped, so rancher rendered as a doubled body at
             N/NE/NW. Fix: keep the true back figure, centred on the canvas.
  sawbones — the v3 back was a gunslinger back pose with a bald head inpainted
             on (see art/asset-log.csv), so he turned into a different character
             whenever he walked north. Everything he wears reads the same from
             behind (pauldrons, fur collar, apron + red cross, gauntlets, skirt,
             ears); only the face gives the front away. Fix: mirror his own
             front painting and repaint the face as the shaded back of a bald
             skull, keeping the painted rim, ears and collar. Interim — a real
             painted rear panel is queued in art/BACKLOG.md.

The third is a death-timeline defect. The binder plays `anim_death_fall` for
DEATH_FALL_S and then holds `anim_death_slump` while the card fades, so the
first frame must be the taller mid-collapse pose and the second the settled
one — gunslinger 874px -> 543px, rancher 872px -> 495px. Sawbones shipped them
the other way round (689px -> 899px), so he dropped flat and then rose onto one
knee. Fix: publish the kneeling frame as the higher-versioned `death-fall` and
the flat one as the higher-versioned `death-slump`; the originals stay put and
`build_anim_frames.py` takes the highest version per (character, state).

Outputs land next to the other source art; the builders pick the highest
version per (character, view/state), so nothing else needs to change:

    python3 art/tools/build_hero_back_cards.py
    python3 art/tools/build_character_cards.py    # rewrites the manifest
    python3 art/tools/build_anim_frames.py        # re-adds the anim_* views
    node client/scripts/sync-art.mjs
"""
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.join(os.path.dirname(__file__), "..", "characters")


def rancher_back() -> str:
    src = os.path.join(ROOT, "rancher-card_v1_back.png")
    dst = os.path.join(ROOT, "rancher-card_v2_back.png")
    arr = np.asarray(Image.open(src).convert("RGBA"))
    col = (arr[..., 3] > 32).sum(axis=0)

    runs, start = [], None
    for x, v in enumerate(col):
        if v and start is None:
            start = x
        elif not v and start is not None:
            runs.append((start, x - 1))
            start = None
    if start is not None:
        runs.append((start, len(col) - 1))
    if len(runs) != 2:
        raise SystemExit(f"expected 2 figures in {src}, found {len(runs)}: {runs}")

    x0, x1 = runs[-1]                      # the true back figure is the right one
    out = np.zeros_like(arr)
    w = x1 - x0 + 1
    left = arr.shape[1] // 2 - w // 2
    out[:, left:left + w] = arr[:, x0:x1 + 1]
    Image.fromarray(out).save(dst)
    return dst


# skull ellipse + scalp sample measured off sawbones-card_v2_front.png
SB_SKULL = (449.0, 143.0, 55.0, 56.0)      # cx, cy, rx, ry
SB_SCALP = (405, 96, 495, 132)             # bald dome band: skin tone + key direction


def sawbones_back() -> str:
    src = os.path.join(ROOT, "sawbones-card_v2_front.png")
    dst = os.path.join(ROOT, "sawbones-card_v4_back.png")
    arr = np.asarray(Image.open(src).convert("RGBA")).astype(float).copy()
    H, W = arr.shape[:2]
    cx, cy, rx, ry = SB_SKULL

    ell = Image.new("L", (W, H), 0)
    ImageDraw.Draw(ell).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
    mask = (np.asarray(ell) / 255.0) * (arr[..., 3] > 40)

    # dome normal from the blurred mask -> lambert shading
    dome = np.asarray(Image.fromarray((mask * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(20))).astype(float) / 255.0
    gy, gx = np.gradient(dome * 105.0)
    n = np.stack([-gx, -gy, np.ones_like(dome)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)

    sx0, sy0, sx1, sy1 = SB_SCALP
    band = arr[sy0:sy1, sx0:sx1]
    lum = 0.299 * band[..., 0] + 0.587 * band[..., 1] + 0.114 * band[..., 2]
    key_x = -1.0 if (lum * (np.arange(lum.shape[1]) - lum.shape[1] / 2)).sum() < 0 else 1.0
    L = np.array([key_x * 0.50, -0.66, 0.56])
    L /= np.linalg.norm(L)
    lam = np.clip((n * L).sum(-1), 0, 1)

    flat = band.reshape(-1, 4)
    skin = np.array([np.percentile(flat[:, c], 34) for c in range(3)]) * 0.80
    skull = skin[None, None, :] * (0.52 + 0.62 * lam)[..., None]
    # nape rolls into the collar shadow
    ramp = np.clip((np.arange(H) - (cy + 0.10 * ry)) / (0.95 * ry), 0, 1)[:, None, None]
    skull *= 1 - 0.46 * ramp
    # soft occipital crease so it isn't a bare egg
    crease = np.exp(-(((np.arange(W)[None, :] - cx) / (rx * 0.55)) ** 2
                      + ((np.arange(H)[:, None] - (cy + ry * 0.34)) / (ry * 0.30)) ** 2))
    skull *= (1 - 0.13 * crease)[..., None]

    # feather inwards so the inked rim, ears and fur edge survive
    wgt = np.asarray(Image.fromarray((mask * 255).astype(np.uint8))
                     .filter(ImageFilter.MinFilter(7))
                     .filter(ImageFilter.GaussianBlur(7))).astype(float) / 255.0
    wgt = (wgt * (arr[..., 3] > 40))[..., None]
    arr[..., :3] = arr[..., :3] * (1 - wgt) + np.clip(skull, 0, 255) * wgt

    (Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
     .transpose(Image.FLIP_LEFT_RIGHT).save(dst))
    return dst


ANIM = os.path.join(ROOT, "anim")
# (source state, source version) -> (published state, published version)
SB_DEATH_SWAP = [(("death-slump", 3), ("death-fall", 3)),
                 (("death-fall", 2), ("death-slump", 4))]


def sawbones_death_order() -> list:
    """Publish sawbones' death frames in the order the binder plays them."""
    out = []
    for (src_state, src_v), (dst_state, dst_v) in SB_DEATH_SWAP:
        for suffix in ("", "_rgba"):
            src = os.path.join(ANIM, f"sawbones-anim-{src_state}_v{src_v}{suffix}.png")
            dst = os.path.join(ANIM, f"sawbones-anim-{dst_state}_v{dst_v}{suffix}.png")
            if not os.path.exists(src):
                raise SystemExit(f"missing {src}")
            Image.open(src).save(dst)
            out.append(dst)
    return out


if __name__ == "__main__":
    for path in [rancher_back(), sawbones_back(), *sawbones_death_order()]:
        print("wrote", os.path.relpath(path, os.path.join(ROOT, "..", "..")))
