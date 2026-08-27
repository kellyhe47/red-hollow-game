#!/usr/bin/env python3
"""Repair the delivered character card defects, deterministically.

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


def figure_runs(alpha: np.ndarray) -> list:
    """Column spans holding a figure — a two-run back panel is two paintings."""
    col = (alpha > 32).sum(axis=0)
    runs, start = [], None
    for x, v in enumerate(col):
        if v and start is None:
            start = x
        elif not v and start is not None:
            runs.append((start, x - 1))
            start = None
    if start is not None:
        runs.append((start, len(col) - 1))
    return [r for r in runs if (alpha[:, r[0]:r[1] + 1] > 32).sum() > 5000]


def keep_one_figure(src: str, dst: str, index: int) -> str:
    """Crop a multi-figure panel down to one painting, centred on the canvas."""
    arr = np.asarray(Image.open(src).convert("RGBA"))
    runs = figure_runs(arr[..., 3])
    if len(runs) != 2:
        raise SystemExit(f"expected 2 figures in {src}, found {len(runs)}: {runs}")
    x0, x1 = runs[index]
    out = np.zeros_like(arr)
    w = x1 - x0 + 1
    left = arr.shape[1] // 2 - w // 2
    out[:, left:left + w] = arr[:, x0:x1 + 1]
    Image.fromarray(out).save(dst)
    return dst


def rancher_back() -> str:
    # the true back figure is the right-hand painting
    return keep_one_figure(os.path.join(ROOT, "rancher-card_v1_back.png"),
                           os.path.join(ROOT, "rancher-card_v2_back.png"), 1)


def spitter_back() -> str:
    # left painting is the real rear view; the right one is another front
    return keep_one_figure(os.path.join(ROOT, "spitter-card_v2_back.png"),
                           os.path.join(ROOT, "spitter-card_v3_back.png"), 0)


# skull ellipse (cx, cy, rx, ry) + crown sample box, measured off each front
SB_SKULL, SB_SCALP = (449.0, 143.0, 55.0, 56.0), (405, 96, 495, 132)
SH_SKULL, SH_SCALP = (519.0, 172.0, 80.0, 128.0), (470, 70, 570, 130)


def rear_skull(src: str, dst: str, skull: tuple, scalp: tuple,
               tone_pct: float = 34.0, tone_gain: float = 0.80) -> str:
    """Mirror a front painting and repaint the face as the back of a skull."""
    arr = np.asarray(Image.open(src).convert("RGBA")).astype(float).copy()
    H, W = arr.shape[:2]
    cx, cy, rx, ry = skull

    ell = Image.new("L", (W, H), 0)
    ImageDraw.Draw(ell).ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=255)
    mask = (np.asarray(ell) / 255.0) * (arr[..., 3] > 40)

    # dome normal from the blurred mask -> lambert shading
    dome = np.asarray(Image.fromarray((mask * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(20))).astype(float) / 255.0
    gy, gx = np.gradient(dome * 105.0)
    n = np.stack([-gx, -gy, np.ones_like(dome)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)

    sx0, sy0, sx1, sy1 = scalp
    band = arr[sy0:sy1, sx0:sx1]
    lum = 0.299 * band[..., 0] + 0.587 * band[..., 1] + 0.114 * band[..., 2]
    key_x = -1.0 if (lum * (np.arange(lum.shape[1]) - lum.shape[1] / 2)).sum() < 0 else 1.0
    L = np.array([key_x * 0.50, -0.66, 0.56])
    L /= np.linalg.norm(L)
    lam = np.clip((n * L).sum(-1), 0, 1)

    flat = band.reshape(-1, 4)
    skin = np.array([np.percentile(flat[:, c], tone_pct) for c in range(3)]) * tone_gain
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


def sawbones_back() -> str:
    return rear_skull(os.path.join(ROOT, "sawbones-card_v2_front.png"),
                      os.path.join(ROOT, "sawbones-card_v4_back.png"),
                      SB_SKULL, SB_SCALP)


def shambler_back() -> str:
    """Shambler's back panel is two paintings and NEITHER is a rear view (a
    left profile and a second front). Same treatment as sawbones — and a skull
    from behind is genuinely a smooth cranium, so it reads cleanly."""
    return rear_skull(os.path.join(ROOT, "shambler-card_v1_front.png"),
                      os.path.join(ROOT, "shambler-card_v2_back.png"),
                      SH_SKULL, SH_SCALP, tone_pct=45.0, tone_gain=0.88)


ANIM = os.path.join(ROOT, "anim")
# character -> [((source state, version) -> (published state, version)), ...]
DEATH_SWAPS = {
    "sawbones": [(("death-slump", 3), ("death-fall", 3)),
                 (("death-fall", 2), ("death-slump", 4))],
    "shambler": [(("death-slump", 3), ("death-fall", 2)),
                 (("death-fall", 1), ("death-slump", 4))],
}


def death_order(char: str) -> list:
    """Publish a character's death frames in the order the binder plays them."""
    out = []
    for (src_state, src_v), (dst_state, dst_v) in DEATH_SWAPS[char]:
        for suffix in ("", "_rgba"):
            src = os.path.join(ANIM, f"{char}-anim-{src_state}_v{src_v}{suffix}.png")
            dst = os.path.join(ANIM, f"{char}-anim-{dst_state}_v{dst_v}{suffix}.png")
            if not os.path.exists(src):
                raise SystemExit(f"missing {src}")
            Image.open(src).save(dst)
            out.append(dst)
    return out


def bull_behemoth_front(T: float = 118.0, S: float = 30.0, max_hole: int = 2500) -> str:
    """Re-matte the front card: the delivered one keeps the whole backlit orange
    backdrop (56% of the canvas opaque vs 32% for canon), so the behemoth
    rendered as a glowing slab. The creature is a dark silhouette against a
    bright wash, so a luminance cut plus a largest-parts / small-holes cleanup
    separates it. (threequarter has the same defect but its body is lit from
    behind THROUGH the silhouette — no luminance cut survives it; queued for a
    real matte in art/BACKLOG.md.)"""
    from scipy import ndimage

    src = os.path.join(ROOT, "bull-behemoth-card_v1_front.png")
    dst = os.path.join(ROOT, "bull-behemoth-card_v2_front.png")
    arr = np.asarray(Image.open(src).convert("RGBA")).astype(float).copy()
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]

    dark = (np.clip((T - lum) / S, 0, 1) * (arr[..., 3] / 255.0)) > 0.5
    dark = ndimage.binary_closing(dark, np.ones((5, 5)))
    lab, n = ndimage.label(dark)
    if n:                                   # keep limbs the glow separates out
        sizes = ndimage.sum(dark, lab, range(1, n + 1))
        dark = np.isin(lab, [i + 1 for i, v in enumerate(sizes) if v >= sizes.max() * 0.04])
    holes = ndimage.binary_fill_holes(dark) & ~dark
    hl, hn = ndimage.label(holes)
    if hn:                                  # fill rim-light specks, not the fire gaps
        hs = ndimage.sum(holes, hl, range(1, hn + 1))
        dark = dark | np.isin(hl, [i + 1 for i, v in enumerate(hs) if v < max_hole])

    soft = np.asarray(Image.fromarray((dark * 255).astype(np.uint8))
                      .filter(ImageFilter.GaussianBlur(1.3))).astype(float) / 255.0
    arr[..., 3] = np.clip(soft * 1.2, 0, 1) * 255
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(dst)
    return dst


if __name__ == "__main__":
    for path in [rancher_back(), sawbones_back(), spitter_back(), shambler_back(),
                 bull_behemoth_front(), *death_order("sawbones"), *death_order("shambler")]:
        print("wrote", os.path.relpath(path, os.path.join(ROOT, "..", "..")))
