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
# Card canvas edge, and the engine's displacement ratio (card-set.ts:197 —
# applyDisplacementMap(..., height * 0.2)). Together they turn a normalised
# height gradient into a real world-space slope.
CANVAS = 1024
DISPLACE_RATIO = 0.2
NORMAL_STRENGTH = 0.5      # dial on the derived slope; 1.0 = literal geometry

# Baked form shading (form_shade) — see its docstring for why this is baked.
AO_STRENGTH = 0.62
AO_GAIN = 4.2
KEY_DIR = (-0.45, 0.35, 0.82)   # warm upper-left, matching the lantern read
KEY_STRENGTH = 0.34
SHADE_FLOOR = 0.42
SHADE_CEIL = 1.12
# Baked rim: a warm light wrapping the surfaces that turn away from the
# viewer. This is the cue that separates a figure from dark rock, and baking
# it is the only way to guarantee it — the engine's rim-halo twin was retired
# for painting ghosts behind the card.
RIM_DIR = (-0.55, 0.62)         # xy the rim wraps from (upper-left)
RIM_POW = 2.6
RIM_STRENGTH = 46.0             # 0-255 add at full wrap
RIM_TINT = (1.0, 0.82, 0.58)
# Final grade on the card itself. The scene is an amber cavern under ACES
# tone mapping, which pulls saturation out of everything; characters are the
# thing the player reads, so they get their colour and midtones back HERE
# rather than by brightening the whole scene.
MIDTONE_GAMMA = 0.88            # <1 lifts midtones without touching white
SATURATION = 1.22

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

    # TRUE surface slopes, not an arbitrary normalisation. One texel is
    # (card_height / CANVAS) world units across, and the relief spans
    # DISPLACE_RATIO * card_height along the view axis, so a unit change in
    # normalised height per texel is DISPLACE_RATIO * CANVAS world units of
    # rise. Deriving the scale this way is what lets the normal map describe
    # a body instead of a faint emboss — the old adaptive 46/std hack threw
    # the real magnitude away and left every card nearly flat.
    dy, dx = np.gradient(surface)
    slope = DISPLACE_RATIO * CANVAS * NORMAL_STRENGTH
    nx, ny, nz = -dx * slope, -dy * slope, np.ones_like(dx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    R = np.clip(127.5 + 127.5 * nx * inv, 0, 255)
    G = np.clip(127.5 - 127.5 * ny * inv, 0, 255)
    B = np.clip(127.5 + 127.5 * nz * inv, 0, 255)
    height = np.clip(h * (a > 0) * 255.0, 0, 255)
    return height, (R, G, B)


def form_shade(rgba: np.ndarray, depth: np.ndarray) -> np.ndarray:
    """Bake depth-derived form shading into the card's own RGB.

    The renderer's card contract is SELF-LIT (emissiveTexture = albedo, high
    emissive floor) so that paintings stay readable away from lanterns. The
    cost is that scene lights barely shade the card — measured in engine, a
    normal map at level 0 and level 4 render identically. So the volume has
    to live in the painting, exactly as a pre-rendered sprite carries its own
    AO. Two terms, both from the depth map:

      AO   — darken where the surface sits below its neighbourhood (the gap
             between arm and coat, under the hat brim, inside folds).
      KEY  — a soft directional term off the relief normal, warm upper-left
             to match the lantern rig's dominant read.

    Deliberately gentle: the painting already carries its own light, this
    only has to make the form separate.
    """
    a = rgba[..., 3]
    d = relief_from_depth(depth, a)

    local = blurf(d * 255.0, 26) / 255.0
    ao = 1.0 - AO_STRENGTH * np.clip((local - d) * AO_GAIN, 0.0, 1.0)

    dy, dx = np.gradient(d)
    slope = DISPLACE_RATIO * CANVAS * NORMAL_STRENGTH
    nx, ny, nz = -dx * slope, -dy * slope, np.ones_like(dx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    L = np.array(KEY_DIR, float)
    L /= np.linalg.norm(L)
    ndl = np.clip((nx * inv) * L[0] + (ny * inv) * L[1] + (nz * inv) * L[2], 0.0, 1.0)
    key = (1.0 - KEY_STRENGTH) + KEY_STRENGTH * (ndl ** 0.7) * 2.0

    shade = np.clip(ao * key, SHADE_FLOOR, SHADE_CEIL)[..., None]

    # rim: strongest where the surface turns edge-on to the viewer (nz small),
    # weighted toward the side it wraps from
    nzn = nz * inv
    wrap = np.clip(1.0 - nzn, 0.0, 1.0) ** RIM_POW
    side = np.clip(0.5 + 0.5 * ((nx * inv) * RIM_DIR[0] + (ny * inv) * RIM_DIR[1]), 0.0, 1.0)
    rim = (wrap * side * (a > 16))[..., None] * np.array(RIM_TINT) * RIM_STRENGTH

    lit = np.clip(rgba[..., :3] * shade + rim, 0, 255)
    lit = 255.0 * np.power(lit / 255.0, MIDTONE_GAMMA)
    grey = lit.mean(axis=-1, keepdims=True)
    lit = grey + (lit - grey) * SATURATION

    out = rgba.copy()
    out[..., :3] = np.clip(lit, 0, 255)
    return out


def load_depth(path: str):
    """Raw depth sidecar as float, or None when the depth pass hasn't run."""
    try:
        return np.asarray(Image.open(path).convert("I;16"), dtype=float)
    except Exception:
        return None
