#!/usr/bin/env python3
"""Cut the committed combat SFX from their CC0 source packs.

Owner directive 2026-08-27: monster deaths (and the sawbones impact) use *real
recordings*, not the synthesized patches in client/src/feel/audio.ts (those
stay as the fallback when a sample is missing or the browser can't decode it).
The firearms were tried as recordings and reverted — they stay synthesized.

Source (CC0 / public domain — no attribution or share-alike required, see
art/audio/CREDITS.md):
  * "80 CC0 creature SFX" by rubberduck — creature vocalisations.
    https://opengameart.org/content/80-cc0-creature-sfx

The source pack is NOT committed (1.9 MB zip); this script downloads it to a
local cache on first run. Only the cut clips land in art/audio/.

Every clip is: onset-aligned, mono, peak-normalised, de-clicked (short fade in
and out), tail-trimmed. Ogg sources are decoded with macOS `afconvert` — no
ffmpeg in this environment.

    python3 art/tools/build_sfx.py [--cache DIR] [--dry-run]
"""

from __future__ import annotations

import argparse
import struct
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "art" / "audio"

PACKS = {
    "creature": (
        "https://opengameart.org/sites/default/files/80-CC0-creature-SFX_0.zip",
        "80 CC0 creature SFX — rubberduck — CC0",
    ),
}

# --- the cut list ----------------------------------------------------------
#
# `at` is the onset time to cut from, for sources holding more than one usable
# take; None means "use the whole file". `hold` is how much audio to keep after
# the onset.
#
# Picks are measured, not guessed — the deaths were chosen for duration and
# spectral centroid matching each monster's build (see the note beside each).
CUTS = [
    # ---- hero basic attacks ----
    # Firearms are NOT sampled: the owner reverted the recorded gunshots
    # (2026-08-27), so the revolver and scattergun stay synthesized in
    # client/src/feel/audio.ts.
    #
    # Sawbones has no recorded blade in the approved pack: the synth whoosh
    # in audio.ts carries the swing and this wet crunch lands the impact.
    ("creature", "eat_04.ogg", None, 0.40, "hero-sawbones-crunch_v1.wav"),
    # ---- monster deaths ----
    # shambler — the common grunt: low-centroid hurt vocals, three variants
    # because a wave kills a lot of them.
    ("creature", "hurt_03.ogg", None, 0.45, "monster-death-shambler_v1_a.wav"),
    ("creature", "hurt_04.ogg", None, 0.40, "monster-death-shambler_v1_b.wav"),
    ("creature", "hurt_05.ogg", None, 0.45, "monster-death-shambler_v1_c.wav"),
    # ravager — fast and bright: a 27 ms-onset shriek that breaks off.
    ("creature", "scream_01.ogg", None, 0.95, "monster-death-ravager_v1_a.wav"),
    ("creature", "scream_02.ogg", None, 0.95, "monster-death-ravager_v1_b.wav"),
    # spitter — wettest death in the pack, the acid sac letting go.
    ("creature", "burble_02.ogg", None, 0.85, "monster-death-spitter_v1.wav"),
    # burrower — dry insectile chitter, no vocal cords.
    ("creature", "bug_04.ogg", None, 0.40, "monster-death-burrower_v1.wav"),
    # bull behemoth — deepest vocal in the pack (433 Hz centroid), long enough
    # to read as a collapse.
    ("creature", "monster_07.ogg", None, 0.85, "monster-death-behemoth_v1.wav"),
]

FADE_IN = 0.002
FADE_OUT = 0.045
PRE_ROLL = 0.008  # keep a hair of air before the transient
PEAK = 0.95


def read_wav(path: Path) -> tuple[np.ndarray, int]:
    """Minimal RIFF reader — stdlib `wave` rejects WAVE_FORMAT_EXTENSIBLE."""
    b = path.read_bytes()
    if b[:4] != b"RIFF" or b[8:12] != b"WAVE":
        raise SystemExit(f"not a RIFF/WAVE file: {path}")
    pos, fmt, data = 12, None, None
    while pos + 8 <= len(b):
        cid = b[pos : pos + 4]
        size = struct.unpack("<I", b[pos + 4 : pos + 8])[0]
        if cid == b"fmt ":
            fmt = b[pos + 8 : pos + 8 + size]
        elif cid == b"data":
            data = b[pos + 8 : pos + 8 + size]
        pos += 8 + size + (size & 1)
    if fmt is None or data is None:
        raise SystemExit(f"missing fmt/data chunk: {path}")
    tag, ch, sr, _, _, bits = struct.unpack("<HHIIHH", fmt[:16])
    if tag == 0xFFFE:
        tag = struct.unpack("<H", fmt[24:26])[0]
    if bits == 16:
        a = np.frombuffer(data, "<i2").astype(np.float32) / 32768.0
    elif bits == 32 and tag == 3:
        a = np.frombuffer(data, "<f4").astype(np.float32)
    else:
        raise SystemExit(f"unsupported wav format tag={tag} bits={bits}: {path}")
    if ch > 1:
        a = a.reshape(-1, ch).mean(axis=1)
    return a, sr


def write_wav(path: Path, a: np.ndarray, sr: int) -> None:
    pcm = (np.clip(a, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    header = (
        b"RIFF"
        + struct.pack("<I", 36 + len(pcm))
        + b"WAVEfmt "
        + struct.pack("<IHHIIHH", 16, 1, 1, sr, sr * 2, 2, 16)
        + b"data"
        + struct.pack("<I", len(pcm))
    )
    path.write_bytes(header + pcm)


def fetch(cache: Path) -> dict[str, Path]:
    """Download + unzip each source pack once. Returns pack -> extracted dir."""
    dirs = {}
    for name, (url, label) in PACKS.items():
        dest = cache / name
        if not dest.is_dir() or not any(dest.rglob("*")):
            zip_path = cache / f"{name}.zip"
            if not zip_path.exists():
                print(f"fetching {label}\n  {url}")
                cache.mkdir(parents=True, exist_ok=True)
                urllib.request.urlopen(url, timeout=60)  # noqa: S310 — pinned CC0 URLs
                with urllib.request.urlopen(url, timeout=60) as r:  # noqa: S310
                    zip_path.write_bytes(r.read())
            with zipfile.ZipFile(zip_path) as z:
                z.extractall(dest)
        dirs[name] = dest
    return dirs


def source_samples(path: Path, cache: Path) -> tuple[np.ndarray, int]:
    """Load a source clip, decoding Ogg Vorbis through afconvert if needed."""
    if path.suffix.lower() == ".wav":
        return read_wav(path)
    decoded = cache / "decoded" / (path.stem + ".wav")
    decoded.parent.mkdir(parents=True, exist_ok=True)
    if not decoded.exists():
        subprocess.run(
            ["afconvert", "-f", "WAVE", "-d", "LEI16", str(path), str(decoded)],
            check=True,
            capture_output=True,
        )
    return read_wav(decoded)


def cut(a: np.ndarray, sr: int, at: float | None, hold: float) -> np.ndarray:
    """Onset-align, trim, de-click and normalise one clip."""
    env = np.abs(a)
    win = max(1, int(sr * 0.004))
    env = np.convolve(env, np.ones(win) / win, "same")

    if at is None:
        onset = int(np.argmax(env > env.max() * 0.02))
    else:
        centre = int(at * sr)
        span = slice(max(0, centre - int(sr * 0.05)), centre + int(sr * 0.05))
        peak = span.start + int(np.argmax(env[span]))
        onset = peak
        while onset > span.start and env[onset] > env[peak] * 0.08:
            onset -= 1

    start = max(0, onset - int(sr * PRE_ROLL))
    seg = a[start : start + int(sr * hold)].copy()
    if seg.size == 0:
        raise SystemExit("empty cut")

    # trim a silent tail so nothing carries dead air
    senv = np.convolve(np.abs(seg), np.ones(win) / win, "same")
    quiet = np.where(senv > senv.max() * 0.02)[0]
    if quiet.size:
        seg = seg[: min(len(seg), quiet[-1] + int(sr * 0.03))]

    n_in, n_out = int(sr * FADE_IN), min(int(sr * FADE_OUT), len(seg) // 2)
    if n_in:
        seg[:n_in] *= np.linspace(0, 1, n_in, dtype=np.float32)
    if n_out:
        seg[-n_out:] *= np.linspace(1, 0, n_out, dtype=np.float32)

    peak = float(np.max(np.abs(seg)))
    if peak > 0:
        seg *= PEAK / peak
    return seg


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=None, help="where source packs are unpacked")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    cache = Path(args.cache) if args.cache else REPO / ".cache" / "sfx-src"
    dirs = fetch(cache)
    OUT.mkdir(parents=True, exist_ok=True)

    total = 0
    for pack, rel, at, hold, out_name in CUTS:
        src = dirs[pack] / rel
        if not src.exists():
            matches = list(dirs[pack].rglob(Path(rel).name))
            if not matches:
                print(f"  MISSING source {pack}/{rel} — skipped")
                continue
            src = matches[0]
        a, sr = source_samples(src, cache)
        seg = cut(a, sr, at, hold)
        dest = OUT / out_name
        if not args.dry_run:
            write_wav(dest, seg, sr)
        total += dest.stat().st_size if dest.exists() else 0
        print(f"  {out_name:38} {len(seg)/sr:5.2f}s {sr}Hz  <- {pack}/{rel}")
    print(f"build_sfx: {len(CUTS)} clips, {total/1024:.0f} KB total")
    return 0


if __name__ == "__main__":
    sys.exit(main())
