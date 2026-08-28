#!/usr/bin/env python3
"""Emit a minimal skinned + animated GLB to prove the runtime path.

Nothing to do with art direction: this is a 1.8 m two-bone post that bends, so
the Babylon loader, skeleton binding, AnimationGroup discovery and the model
viewer's reporting can all be verified with no external asset, no account and
no credits. If the real character GLB then fails, the fault is the asset's.

    python3 art/tools/build_rig_probe.py
"""
import json
import struct
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "art/characters/models/_probe/rig-probe_v1.glb"

HEIGHT = 1.8
HALF = 0.16
RINGS = 5           # 5 rings of 4 verts
JOINT_Y = 0.9       # elbow height
BLEND = 0.45        # half-width of the weight ramp around JOINT_Y


def build_geometry():
    positions, normals, joints, weights = [], [], [], []
    for r in range(RINGS):
        y = HEIGHT * r / (RINGS - 1)
        w1 = min(1.0, max(0.0, (y - (JOINT_Y - BLEND)) / (2 * BLEND)))
        for cx, cz in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            positions.append((cx * HALF, y, cz * HALF))
            n = (cx, 0.0, cz)
            inv = 1.0 / (2 ** 0.5)
            normals.append((n[0] * inv, 0.0, n[2] * inv))
            joints.append((0, 1, 0, 0))
            weights.append((1.0 - w1, w1, 0.0, 0.0))

    indices = []
    for r in range(RINGS - 1):
        a, b = r * 4, (r + 1) * 4
        for i in range(4):
            j = (i + 1) % 4
            indices += [a + i, b + i, b + j, a + i, b + j, a + j]
    top = (RINGS - 1) * 4
    indices += [0, 2, 1, 0, 3, 2]                      # bottom cap
    indices += [top, top + 1, top + 2, top, top + 2, top + 3]
    return positions, normals, joints, weights, indices


def pad4(b: bytes, fill: bytes = b"\x00") -> bytes:
    return b + fill * (-len(b) % 4)


def main() -> None:
    positions, normals, joints, weights, indices = build_geometry()

    blobs = []          # (bytes, target)
    def add(data: bytes, target=None) -> int:
        blobs.append((pad4(data), target))
        return len(blobs) - 1

    pos_b = b"".join(struct.pack("<3f", *p) for p in positions)
    nrm_b = b"".join(struct.pack("<3f", *n) for n in normals)
    jnt_b = b"".join(struct.pack("<4B", *j) for j in joints)
    wgt_b = b"".join(struct.pack("<4f", *w) for w in weights)
    idx_b = b"".join(struct.pack("<H", i) for i in indices)
    # inverse bind matrices, column-major: joint0 identity, joint1 translate(0,-0.9,0)
    ibm_b = struct.pack("<16f", 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1)
    ibm_b += struct.pack("<16f", 1,0,0,0, 0,1,0,0, 0,0,1,0, 0,-JOINT_Y,0,1)

    times = [0.0, 0.5, 1.0, 1.5, 2.0]
    angles = [0.0, 0.32, 0.0, -0.32, 0.0]              # radians about Z
    t_b = b"".join(struct.pack("<f", t) for t in times)
    q_b = b"".join(
        struct.pack("<4f", 0.0, 0.0, __import__("math").sin(a / 2), __import__("math").cos(a / 2))
        for a in angles
    )

    v_pos = add(pos_b, 34962); v_nrm = add(nrm_b, 34962)
    v_jnt = add(jnt_b, 34962); v_wgt = add(wgt_b, 34962)
    v_idx = add(idx_b, 34963); v_ibm = add(ibm_b)
    v_t = add(t_b); v_q = add(q_b)

    bin_chunk, views, offset = b"", [], 0
    for data, target in blobs:
        view = {"buffer": 0, "byteOffset": offset, "byteLength": len(data)}
        if target:
            view["target"] = target
        views.append(view)
        bin_chunk += data
        offset += len(data)

    xs = [p[0] for p in positions]; ys = [p[1] for p in positions]; zs = [p[2] for p in positions]
    n = len(positions)
    accessors = [
        {"bufferView": v_pos, "componentType": 5126, "count": n, "type": "VEC3",
         "min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]},
        {"bufferView": v_nrm, "componentType": 5126, "count": n, "type": "VEC3"},
        {"bufferView": v_jnt, "componentType": 5121, "count": n, "type": "VEC4"},
        {"bufferView": v_wgt, "componentType": 5126, "count": n, "type": "VEC4"},
        {"bufferView": v_idx, "componentType": 5123, "count": len(indices), "type": "SCALAR"},
        {"bufferView": v_ibm, "componentType": 5126, "count": 2, "type": "MAT4"},
        {"bufferView": v_t, "componentType": 5126, "count": len(times), "type": "SCALAR",
         "min": [min(times)], "max": [max(times)]},
        {"bufferView": v_q, "componentType": 5126, "count": len(angles), "type": "VEC4"},
    ]

    gltf = {
        "asset": {"version": "2.0", "generator": "red-hollow build_rig_probe.py"},
        "scene": 0,
        "scenes": [{"nodes": [0, 2]}],
        "nodes": [
            {"name": "hip", "translation": [0, 0, 0], "children": [1]},
            {"name": "spine", "translation": [0, JOINT_Y, 0]},
            {"name": "probe", "mesh": 0, "skin": 0},
        ],
        "skins": [{"name": "probe_rig", "joints": [0, 1], "inverseBindMatrices": 5}],
        "meshes": [{"name": "probe_mesh", "primitives": [{
            "attributes": {"POSITION": 0, "NORMAL": 1, "JOINTS_0": 2, "WEIGHTS_0": 3},
            "indices": 4, "material": 0}]}],
        "materials": [{"name": "probe_mat", "pbrMetallicRoughness": {
            "baseColorFactor": [0.72, 0.45, 0.22, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.8}}],
        "animations": [{
            "name": "sway",
            "samplers": [{"input": 6, "output": 7, "interpolation": "LINEAR"}],
            "channels": [{"sampler": 0, "target": {"node": 1, "path": "rotation"}}],
        }],
        "bufferViews": views,
        "accessors": accessors,
        "buffers": [{"byteLength": len(bin_chunk)}],
    }

    json_chunk = pad4(json.dumps(gltf, separators=(",", ":")).encode(), b" ")
    glb = b"glTF" + struct.pack("<II", 2, 12 + 8 + len(json_chunk) + 8 + len(bin_chunk))
    glb += struct.pack("<I", len(json_chunk)) + b"JSON" + json_chunk
    glb += struct.pack("<I", len(bin_chunk)) + b"BIN\x00" + bin_chunk

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(glb)
    print(f"{OUT.relative_to(REPO)}  {len(glb)} bytes  "
          f"{len(indices)//3} tris, 2 bones, 1 clip ({times[-1]}s)")


if __name__ == "__main__":
    main()
