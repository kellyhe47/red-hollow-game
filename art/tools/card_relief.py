"""Shared relief maths for the character card builders.

The card renderer displaces a subdivided quad by `<view>_height.png` and
relights it through `<view>_normal.png`. Both builders (facing views and anim
keyframes) derive those the same way, so the maths lives here once.

Two relief sources, in preference order:

  DEPTH  — `<view>_depth.png` from build_card_depth.py (Depth Anything V2).
           Real per-pixel depth: the revolver and the forward hand stand off
           the coat, the hat brim reads as a brim. This is what makes the card
           shade like a figure instead of a pillow.
  DOME   — fallback when no depth sidecar exists: blur(alpha), i.e. a
           silhouette-shaped bulge. Identical for every character; kept only
           so the pipeline never blocks on the depth pass having been run.

Either way the relief is rolled off at the silhouette (`falloff`) so the
displaced shell closes at its edge instead of ending on a cliff.
"""
from __future__ import annotations

import numpy as np
from PIL import Image, ImageFilter

# Relief floor: even the flattest region stands off the card plane a little,
# so the shell has thickness and its edge normals still bend.
RELIEF_FLOOR = 0.15
# Painted micro-detail mixed into the NORMAL map only (never displacement).
# Small: luminance is paint, not surface — at high weight it embosses
# brushstrokes into fake geometry.
DETAIL_WEIGHT = 0.15


def blurf(a, r):
    im = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    return np.asarray(im.filter(ImageFilter.GaussianBlur(r)), dtype=float)


def detrend_vertical(d: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Remove the standing-figure depth ramp (feet nearer than head).

    The depth model sees a figure on a receding floor, so it returns a global
    top-to-bottom gradient. The engine already tilts the card back by the
    camera pitch, so keeping that ramp would tilt it twice — and the residual
    ramp dominates the per-pixel structure we actually want.
    """
    rows = np.nonzero(mask.any(axis=1))[0]
    if len(rows) < 2:
        return d
    means = np.array([d[y][mask[y]].mean() for y in rows], dtype=float)
    slope, intercept = np.polyfit(rows.astype(float), means, 1)
    ramp = np.arange(d.shape[0], dtype=float)[:, None] * slope + intercept
    return d - ramp


def relief_from_depth(depth: np.ndarray, alpha: np.ndarray) -> np.ndarray:
    """Normalised 0..1 relief from a raw depth sidecar."""
    mask = alpha > 16
    if not mask.any():
        return np.zeros_like(depth, dtype=float)
    d = detrend_vertical(depth.astype(float), mask)
    lo, hi = np.percentile(d[mask], 2), np.percentile(d[mask], 98)
    return np.clip((d - lo) / max(1e-6, hi - lo), 0.0, 1.0)


def relief_maps(rgba: np.ndarray, depth: np.ndarray | None):
    """-> (height 0..255, normal RGB planes) for one conditioned card.

    `rgba` is the already-conditioned card (feet feathered, dust culled).
    `depth` is the raw depth sidecar as float, or None for the dome fallback.
    """
    a = rgba[..., 3]
    shape = blurf(a, 25) / 255.0          # silhouette dome / edge falloff
    falloff = np.clip(shape * 1.6, 0.0, 1.0)

    if depth is not None:
        core = relief_from_depth(depth, a)
        h = (RELIEF_FLOOR + (1.0 - RELIEF_FLOOR) * core) * falloff
    else:
        h = shape

    lum = 0.299 * rgba[..., 0] + 0.587 * rgba[..., 1] + 0.114 * rgba[..., 2]
    detail = (blurf(lum, 1.5) - blurf(lum, 7.0)) / 255.0
    surface = h + detail * (DETAIL_WEIGHT if depth is not None else 0.6)

    dy, dx = np.gradient(surface * 255.0)
    # Normalise slope strength from the INTERIOR only. The silhouette falloff
    # band carries the steepest gradients on the card; letting it set the
    # scale crushes the depth structure we actually want to shade (the
    # revolver standing off the coat) down to nothing.
    interior = (a > 200) & (falloff > 0.98)
    ref = np.percentile(np.hypot(dx, dy)[interior], 90) if interior.any() else max(dx.std(), dy.std())
    s = 46.0 / max(float(ref), 1e-6)
    R = np.clip(127.5 + dx * s, 0, 255)
    G = np.clip(127.5 - dy * s, 0, 255)
    B = np.full_like(R, 200.0)
    height = np.clip(h * (a > 0) * 255.0, 0, 255)
    return height, (R, G, B)


def load_depth(path: str):
    """Raw depth sidecar as float, or None when the depth pass hasn't run."""
    try:
        return np.asarray(Image.open(path).convert("I;16"), dtype=float)
    except Exception:
        return None
