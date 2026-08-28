#!/usr/bin/env python3
"""Prepare image-to-3D input views for a character.

Image-to-3D services (Tripo, Meshy, Rodin) want one subject, tightly framed,
on a clean background, square canvas. Our card cutouts are 1024^2 with the
subject floating in alpha at card-set framing, so re-crop to the alpha bbox,
pad to square with a margin, and emit both a transparent and a flat-white
variant (services differ on which they prefer).

    python3 art/tools/build_model_input.py gunslinger

Output: art/characters/models/<char>/input/{front,threequarter,back}{,_white}.png
"""
import sys
from pathlib import Path
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
VIEWS = ("front", "threequarter", "back")
SIZE = 1024
MARGIN = 0.06  # fraction of the square canvas left empty on the tight side


def prep(src: Path, dest_stem: Path) -> None:
    im = Image.open(src).convert("RGBA")
    bbox = im.getchannel("A").getbbox()
    if bbox is None:
        raise SystemExit(f"{src}: fully transparent, nothing to crop")
    sub = im.crop(bbox)

    inner = int(SIZE * (1 - 2 * MARGIN))
    scale = min(inner / sub.width, inner / sub.height)
    sub = sub.resize((max(1, round(sub.width * scale)), max(1, round(sub.height * scale))), Image.LANCZOS)

    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(sub, ((SIZE - sub.width) // 2, (SIZE - sub.height) // 2), sub)
    dest_stem.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dest_stem.with_name(dest_stem.name + ".png"))

    white = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 255))
    white.alpha_composite(canvas)
    white.convert("RGB").save(dest_stem.with_name(dest_stem.name + "_white.png"))

    # Tripo's multi-view slots are Front/Left/Right/Back at 90 degrees. We only
    # have one three-quarter view, so mirror it to stand in for the far side —
    # approximate, but better than leaving a slot empty (which blocks Generate).
    if dest_stem.name == "threequarter":
        mirrored = canvas.transpose(Image.FLIP_LEFT_RIGHT)
        mirrored.save(dest_stem.with_name("threequarter_mirror.png"))
        w2 = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 255))
        w2.alpha_composite(mirrored)
        w2.convert("RGB").save(dest_stem.with_name("threequarter_mirror_white.png"))

    print(f"{dest_stem.name}: bbox={bbox} subject={sub.width}x{sub.height}")


def main() -> None:
    char = sys.argv[1] if len(sys.argv) > 1 else "gunslinger"
    cards = REPO / "art/characters/cards" / char
    out = REPO / "art/characters/models" / char / "input"
    for view in VIEWS:
        src = cards / f"{view}.png"
        if not src.exists():
            print(f"skip {view}: {src} missing")
            continue
        prep(src, out / view)
    print(f"-> {out}")


if __name__ == "__main__":
    main()
