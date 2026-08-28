#!/usr/bin/env python3
"""Rename animation clips inside a .glb, in place.

Tripo exports its rig through Blender, so clips arrive named NlaTrack,
NlaTrack.001, ... — export plumbing, not meaning. Game code should ask for
"walk", not "NlaTrack.001", so rewrite the names in the asset itself rather
than carrying a lookup table in the engine.

    python3 art/tools/name_glb_clips.py <file.glb> NlaTrack=shoot NlaTrack.001=walk

Only the JSON chunk changes; the binary chunk is copied through untouched.
"""
import json
import struct
import sys
from pathlib import Path


def main() -> None:
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1])
    renames = dict(arg.split("=", 1) for arg in sys.argv[2:])

    raw = path.read_bytes()
    if raw[:4] != b"glTF":
        raise SystemExit(f"{path}: not a GLB")
    json_len = struct.unpack_from("<I", raw, 12)[0]
    gltf = json.loads(raw[20 : 20 + json_len])
    rest = raw[20 + json_len :]                      # BIN chunk header + payload

    found = []
    for anim in gltf.get("animations", []):
        if anim.get("name") in renames:
            found.append(f"{anim['name']} -> {renames[anim['name']]}")
            anim["name"] = renames[anim["name"]]
    missing = set(renames) - {f.split(" -> ")[0] for f in found}
    if missing:
        raise SystemExit(f"clip(s) not in {path.name}: {', '.join(sorted(missing))}")

    chunk = json.dumps(gltf, separators=(",", ":")).encode()
    chunk += b" " * (-len(chunk) % 4)
    out = b"glTF" + struct.pack("<II", 2, 12 + 8 + len(chunk) + len(rest))
    out += struct.pack("<I", len(chunk)) + b"JSON" + chunk + rest
    path.write_bytes(out)

    print("\n".join(found))
    print(f"{path.name}: {len(out)} bytes")


if __name__ == "__main__":
    main()
