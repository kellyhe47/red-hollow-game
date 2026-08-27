#!/usr/bin/env python3
"""Depth pass for the character cards — the thing that makes them stop reading
as flat paint on a quad.

Until now `<view>_height.png` was `blur(alpha, 25)`: a silhouette-shaped
pillow, identical in structure for every character, because nothing in the
pipeline knew the revolver was in front of the coat. This runs Depth Anything
V2 (ONNX, CPU) over each conditioned card and writes a real per-pixel depth
sidecar that build_character_cards.py / build_anim_frames.py turn into the
displacement and normal maps (see card_relief.py).

Sidecars are 16-bit `<view>_depth.png` next to the card. They are an input to
the builders, not an output of them — the builders leave them alone, so the
normal order is:

    python3 art/tools/build_character_cards.py   # cards exist
    python3 art/tools/build_anim_frames.py
    python3 art/tools/build_card_depth.py        # depth sidecars (slow, once)
    python3 art/tools/build_character_cards.py   # relief now comes from depth
    python3 art/tools/build_anim_frames.py
    node client/scripts/sync-art.mjs

Only base views are processed; `_mirror` variants inherit the flipped maps
from the builders, exactly as they already do for height/normal.

The model (~390MB) is downloaded once to art/tools/.models/ (gitignored).
Run: python3 art/tools/build_card_depth.py [--force] [<character> ...]
"""
import glob
import os
import sys
import urllib.request

import numpy as np
from PIL import Image

CARDS = os.path.join(os.path.dirname(__file__), "..", "characters", "cards")
MODEL_DIR = os.path.join(os.path.dirname(__file__), ".models")
MODEL = os.path.join(MODEL_DIR, "depth-anything-v2-base.onnx")
MODEL_URL = ("https://huggingface.co/onnx-community/depth-anything-v2-base/"
             "resolve/main/onnx/model.onnx")

SIZE = 518                                    # DPT patch grid: 37 * 14
MEAN = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)


def ensure_model() -> str:
    if not os.path.exists(MODEL):
        os.makedirs(MODEL_DIR, exist_ok=True)
        print(f"fetching {MODEL_URL} -> {MODEL} (~390MB, once)")
        urllib.request.urlretrieve(MODEL_URL, MODEL)
    return MODEL


def predict(sess, card_path: str) -> np.ndarray:
    """Raw relative-inverse-depth for one card, at card resolution."""
    im = Image.open(card_path).convert("RGBA")
    # The model expects a scene, not a cutout: composite onto neutral grey so
    # the transparent surround doesn't read as a near-black wall in front.
    plate = Image.new("RGBA", im.size, (128, 128, 128, 255))
    plate.alpha_composite(im)
    rgb = plate.convert("RGB").resize((SIZE, SIZE), Image.BICUBIC)
    x = (np.asarray(rgb, np.float32) / 255.0 - MEAN) / STD
    d = sess.run(None, {"pixel_values": x.transpose(2, 0, 1)[None]})[0][0]
    return np.asarray(Image.fromarray(d.astype(np.float32)).resize(im.size, Image.BICUBIC))


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("-")]
    force = "--force" in sys.argv[1:]

    import onnxruntime as ort   # imported late: only the depth pass needs it
    sess = ort.InferenceSession(ensure_model(), providers=["CPUExecutionProvider"])

    cards = []
    for p in sorted(glob.glob(os.path.join(CARDS, "*", "*.png"))):
        stem = os.path.basename(p)[:-4]
        if stem.endswith(("_normal", "_height", "_depth", "_mirror")):
            continue
        if args and os.path.basename(os.path.dirname(p)) not in args:
            continue
        cards.append(p)

    for i, p in enumerate(cards, 1):
        out = p[:-4] + "_depth.png"
        if os.path.exists(out) and not force:
            continue
        d = predict(sess, p)
        # store as 16-bit, normalised over the figure only — the surround is
        # background depth and would eat the useful range
        alpha = np.asarray(Image.open(p).convert("RGBA"))[..., 3]
        mask = alpha > 16
        lo, hi = (np.percentile(d[mask], 1), np.percentile(d[mask], 99)) if mask.any() else (d.min(), d.max())
        q = np.clip((d - lo) / max(1e-6, hi - lo), 0, 1) * 65535.0
        Image.fromarray(q.astype(np.uint16)).save(out)
        rel = os.path.relpath(p, CARDS)
        print(f"[{i}/{len(cards)}] {rel}")
    print(f"done — {len(cards)} cards; rerun the card builders to pick the depth up")


if __name__ == "__main__":
    main()
