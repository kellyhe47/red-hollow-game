#!/usr/bin/env python3
"""Keeper QA gate for generated character frames (all pipelines, owner
directive 2026-08-26): every candidate must PASS this script before it is
called a keeper, committed, or shown for review. Catches the "looks wrong to
a human" classes objectively so we stop burning review rounds on them:

  1. CONNECTIVITY — the figure must be ONE connected alpha component (legs
     detached from the torso, floating gun fragments, split bodies all fail).
     Small satellites (dust flecks) below 2% of figure area are tolerated but
     reported.
  2. FEET BASELINE — lowest solid row within tolerance of the canon's
     (default ±40px @1024); catches floaters and sunk figures.
  3. SCALE — figure bbox height within ±12% of the canon's; catches drift.
  4. HOLES — large fully-transparent holes inside the torso region (matting
     ate the body) fail.
  5. STYLE DISTANCE — hue/value histogram distance vs the canon (opaque
     pixels only). Above threshold = restyled output (the "inkier" drift);
     warns at 0.25, fails at 0.40.

Usage:
  python3 art/tools/qa_pose_frame.py CANDIDATE_RGBA.png [--canon CANON_RGBA.png]
  python3 art/tools/qa_pose_frame.py DIR_OR_GLOB --canon ...       # batch
Exit code 0 = all pass, 1 = any fail. Prints PASS/WARN/FAIL per check.
Frames must be matted RGBA (isnet-general-use for extended-limb poses — u2net
cuts off outstretched guns/arms; see 02-characters-agent.md).
"""
import argparse, glob, os, sys
import numpy as np
from PIL import Image

DEFAULT_CANON = os.path.join(
    os.path.dirname(__file__), "..", "characters", "cards", "gunslinger", "threequarter.png"
)


def components(mask):
    """4-connected component labelling (no scipy dependency)."""
    lab = np.zeros(mask.shape, dtype=np.int32)
    cur = 0
    stack = []
    H, W = mask.shape
    for sy, sx in zip(*np.nonzero(mask)):
        if lab[sy, sx]:
            continue
        cur += 1
        stack.append((sy, sx))
        lab[sy, sx] = cur
        while stack:
            y, x = stack.pop()
            if y > 0 and mask[y-1, x] and not lab[y-1, x]:
                lab[y-1, x] = cur; stack.append((y-1, x))
            if y < H-1 and mask[y+1, x] and not lab[y+1, x]:
                lab[y+1, x] = cur; stack.append((y+1, x))
            if x > 0 and mask[y, x-1] and not lab[y, x-1]:
                lab[y, x-1] = cur; stack.append((y, x-1))
            if x < W-1 and mask[y, x+1] and not lab[y, x+1]:
                lab[y, x+1] = cur; stack.append((y, x+1))
    return lab, cur


def style_hist(arr):
    """Hue+value histogram of opaque pixels, normalized."""
    rgb = arr[..., :3].astype(float) / 255.0
    a = arr[..., 3] > 128
    if not a.any():
        return None
    px = rgb[a]
    mx, mn = px.max(axis=1), px.min(axis=1)
    v = mx
    d = mx - mn
    h = np.zeros(len(px))
    m = d > 1e-5
    r, g, b = px[:, 0], px[:, 1], px[:, 2]
    idx = m & (mx == r); h[idx] = ((g - b)[idx] / d[idx]) % 6
    idx = m & (mx == g); h[idx] = (b - r)[idx] / d[idx] + 2
    idx = m & (mx == b); h[idx] = (r - g)[idx] / d[idx] + 4
    h /= 6.0
    hist_h, _ = np.histogram(h, bins=24, range=(0, 1), density=True)
    hist_v, _ = np.histogram(v, bins=24, range=(0, 1), density=True)
    hh = np.concatenate([hist_h, hist_v])
    return hh / (hh.sum() + 1e-9)


def check(path, canon_arr, canon_stats, args):
    arr = np.array(Image.open(path).convert("RGBA"))
    # downsample for the flood fill (speed) but keep px thresholds in 1024 space
    scale = arr.shape[0] / 1024.0
    a = arr[..., 3]
    # threshold = the engine's alpha-test cutoff (~0.35): pixels below it never
    # render, so soft shadow smudges don't count as disconnected pieces
    mask = a > 100
    results = []
    ok = True

    # 1. connectivity
    lab, n = components(mask[::4, ::4])
    if n == 0:
        results.append(("FAIL", "connectivity", "no figure found"))
        ok = False
    else:
        sizes = np.array([(lab == i).sum() for i in range(1, n + 1)])
        main = sizes.max()
        stray = sizes[sizes < main]
        big_stray = (stray > main * 0.02).sum()
        if big_stray:
            results.append(("FAIL", "connectivity",
                            f"{big_stray} disconnected piece(s) >2% of figure "
                            f"(sizes {sorted(stray[stray > main*0.02].tolist(), reverse=True)[:4]} vs main {main})"))
            ok = False
        elif len(stray):
            results.append(("WARN", "connectivity", f"{len(stray)} tiny satellite fleck(s), largest {int(stray.max())}px/16"))
        else:
            results.append(("PASS", "connectivity", "single component"))

    # grounded poses (death / collapse / fall) are legitimately shorter and
    # off-baseline: relax feet, skip scale. Inferred from filename, or forced
    # with --pose-class.
    name = os.path.basename(path).lower()
    grounded = args.pose_class == "grounded" or (
        args.pose_class == "auto" and any(k in name for k in ("death", "slump", "fall", "collapse"))
    )
    ys, xs = np.nonzero(mask)
    if len(ys):
        feet = ys.max() / scale
        height = (ys.max() - ys.min()) / scale
        # 2. feet baseline
        feet_tol = args.feet_tol * (3 if grounded else 1)
        d = abs(feet - canon_stats["feet"])
        tag = "PASS" if d <= feet_tol else "FAIL"
        if tag == "FAIL":
            ok = False
        results.append((tag, "feet-baseline", f"{feet:.0f} vs canon {canon_stats['feet']:.0f} (Δ{d:.0f}px, tol {feet_tol:.0f})"))
        # 3. scale
        if grounded:
            results.append(("PASS", "scale", "skipped (grounded pose)"))
        else:
            rel = height / canon_stats["height"]
            tag = "PASS" if abs(rel - 1) <= args.scale_tol else ("WARN" if abs(rel - 1) <= args.scale_tol * 1.6 else "FAIL")
            if tag == "FAIL":
                ok = False
            results.append((tag, "scale", f"height {height:.0f} = {rel*100:.0f}% of canon (tol ±{args.scale_tol*100:.0f}%)"))
        # 4. torso holes: transparent fraction inside the core bbox (25-60% height band, middle half width)
        y0, y1 = ys.min(), ys.max()
        x0, x1 = xs.min(), xs.max()
        ty0, ty1 = int(y0 + (y1 - y0) * 0.25), int(y0 + (y1 - y0) * 0.60)
        tx0, tx1 = int(x0 + (x1 - x0) * 0.30), int(x0 + (x1 - x0) * 0.70)
        core = mask[ty0:ty1, tx0:tx1]
        hole = 1 - core.mean() if core.size else 1
        tag = "PASS" if hole < 0.35 else ("WARN" if hole < 0.5 else "FAIL")
        if tag == "FAIL":
            ok = False
        results.append((tag, "torso-holes", f"{hole*100:.0f}% transparent in torso core"))
    # 5. style distance
    hs = style_hist(arr)
    if hs is not None and canon_stats["hist"] is not None:
        dist = 0.5 * np.abs(hs - canon_stats["hist"]).sum()
        tag = "PASS" if dist < args.style_warn else ("WARN" if dist < args.style_fail else "FAIL")
        if tag == "FAIL":
            ok = False
        results.append((tag, "style-distance", f"{dist:.3f} vs canon (warn {args.style_warn}, fail {args.style_fail})"))
    return ok, results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("target", help="RGBA frame, directory, or glob")
    ap.add_argument("--canon", default=DEFAULT_CANON, help="matted canon RGBA to compare against")
    ap.add_argument("--pose-class", choices=["auto", "standing", "grounded"], default="auto")
    ap.add_argument("--feet-tol", type=float, default=40)
    ap.add_argument("--scale-tol", type=float, default=0.12)
    ap.add_argument("--style-warn", type=float, default=0.25)
    ap.add_argument("--style-fail", type=float, default=0.40)
    args = ap.parse_args()

    canon_arr = np.array(Image.open(args.canon).convert("RGBA"))
    ca = canon_arr[..., 3] > 60
    cys, _ = np.nonzero(ca)
    cscale = canon_arr.shape[0] / 1024.0
    canon_stats = {
        "feet": cys.max() / cscale,
        "height": (cys.max() - cys.min()) / cscale,
        "hist": style_hist(canon_arr),
    }

    if os.path.isdir(args.target):
        files = sorted(glob.glob(os.path.join(args.target, "*_rgba.png")))
    else:
        files = sorted(glob.glob(args.target)) or [args.target]

    all_ok = True
    for f in files:
        ok, res = check(f, canon_arr, canon_stats, args)
        all_ok &= ok
        print(f"{'PASS' if ok else 'FAIL'}  {os.path.basename(f)}")
        for tag, name, msg in res:
            print(f"      [{tag}] {name}: {msg}")
    sys.exit(0 if all_ok else 1)


if __name__ == "__main__":
    main()
