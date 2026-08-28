#!/usr/bin/env python3
"""Split and matte the generated 3x3 Colonist Defender pose sheet.

The image generator can return a visually transparent checkerboard as RGB.
This script removes that neutral bright plate, preserves the largest connected
figure in each cell, and publishes the exact source names consumed by the
existing character-card and animation conditioning scripts.

Run:
  python3 art/tools/split_colonist_sheet.py SOURCE.png
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


REPO = Path(__file__).resolve().parents[2]
CHARACTERS = REPO / "art" / "characters"
ANIM = CHARACTERS / "anim"
MASTER = CHARACTERS / "colonist-animation-sheet_v1.png"
MASTER_RGBA = CHARACTERS / "colonist-animation-sheet_v1_rgba.png"
TURNAROUND = CHARACTERS / "colonist-turnaround-sheet_v1.png"

CELLS = (
    ("front", "card"),
    ("threequarter", "card"),
    ("back", "card"),
    ("walk-a", "anim"),
    ("walk-b", "anim"),
    ("ready", "anim"),
    ("fire", "anim"),
    ("death-fall", "anim"),
    ("death-slump", "anim"),
)
FEET_Y = 994


def feet_baseline(alpha: np.ndarray) -> int:
    solid = (alpha > 128).sum(axis=1)
    rows = np.nonzero(solid >= alpha.shape[1] * 0.02)[0]
    return int(rows.max()) if len(rows) else alpha.shape[0] - 1


def align_feet(frame: Image.Image) -> Image.Image:
    alpha = np.asarray(frame)[..., 3]
    dy = FEET_Y - feet_baseline(alpha)
    aligned = Image.new("RGBA", frame.size)
    aligned.alpha_composite(frame, (0, dy))
    return aligned


def matte(cell: Image.Image) -> Image.Image:
    rgb = np.array(cell.convert("RGB"), dtype=np.float32, copy=True)
    value = rgb.mean(axis=2)
    chroma = rgb.max(axis=2) - rgb.min(axis=2)

    # The generated plate is nearly neutral RGB 236-255. Brown/charcoal figure
    # pixels separate through either darkness or chroma; enclosed pale details
    # (lamp glass/highlights) are recovered by fill_holes below.
    score = np.maximum(0.0, 246.0 - value) + chroma * 3.5
    seed = ndimage.binary_opening(score > 34.0, iterations=1)
    labels, count = ndimage.label(seed)
    if count == 0:
        raise RuntimeError("no foreground component found")
    areas = ndimage.sum(seed, labels, range(1, count + 1))
    mask = labels == (int(np.argmax(areas)) + 1)
    mask = ndimage.binary_closing(mask, iterations=2)

    # Replace only neutral-bright fringe pixels with the nearest interior
    # paint color. Shrinking the alpha would damage thin fingers and barrels.
    inner = ndimage.binary_erosion(mask, iterations=2)
    edge = mask & ~inner
    nearest = ndimage.distance_transform_edt(~inner, return_indices=True)[1]
    repair = edge & (value > 185.0) & (chroma < 35.0)
    rgb[repair] = rgb[nearest[0][repair], nearest[1][repair]]

    alpha = Image.fromarray((mask * 255).astype(np.uint8)).filter(
        ImageFilter.GaussianBlur(0.45)
    )
    alpha_arr = np.asarray(alpha).copy()
    alpha_arr[alpha_arr < 18] = 0

    rgba = np.dstack([rgb.astype(np.uint8), alpha_arr])
    rgba[alpha_arr == 0, :3] = 0
    return Image.fromarray(rgba)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: split_colonist_sheet.py SOURCE.png")
    source = Path(sys.argv[1]).resolve()
    image = Image.open(source).convert("RGB")
    if image.width != image.height or image.width % 3:
        raise SystemExit(f"expected a square 3x3 sheet, got {image.size}")

    CHARACTERS.mkdir(parents=True, exist_ok=True)
    ANIM.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, MASTER)

    cell_size = image.width // 3
    published: dict[str, Image.Image] = {}
    for index, (state, kind) in enumerate(CELLS):
        row, col = divmod(index, 3)
        crop = image.crop(
            (col * cell_size, row * cell_size, (col + 1) * cell_size, (row + 1) * cell_size)
        )
        frame = align_feet(
            matte(crop).resize((1024, 1024), Image.Resampling.LANCZOS)
        )
        published[state] = frame

        if kind == "card":
            frame.save(CHARACTERS / f"colonist-card_v1_{state}.png")
        else:
            base = ANIM / f"colonist-anim-{state}_v1"
            frame.save(base.with_suffix(".png"))
            frame.save(base.parent / f"{base.name}_rgba.png")

    # The unqualified card is the canonical three-quarter view used as the
    # fallback while the runtime card-set manifest loads.
    published["threequarter"].save(CHARACTERS / "colonist-card_v1.png")

    turnaround = Image.new("RGBA", (3072, 1024))
    for col, state in enumerate(("front", "threequarter", "back")):
        turnaround.alpha_composite(published[state], (col * 1024, 0))
    turnaround.save(TURNAROUND)

    master_rgba = Image.new("RGBA", (3072, 3072))
    for index, (state, _) in enumerate(CELLS):
        row, col = divmod(index, 3)
        master_rgba.alpha_composite(published[state], (col * 1024, row * 1024))
    master_rgba.save(MASTER_RGBA)

    print(f"published {len(CELLS)} colonist poses from {source}")


if __name__ == "__main__":
    main()
