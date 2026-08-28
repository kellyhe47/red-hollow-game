# Rooftop landmark 3D handoff

These are real mesh assets for DEC-028. The concept PNGs are modeling references only; do not place them in the world as cards or billboards.

## Files

- `saloon-communications-beacon_v1.glb` — caged amber beacon, short gantry, antenna mast, directional dish, junction box, and cables.
- `homestead-recycling-cistern_v1.glb` — pressurized recycling tank, pump, pipe manifold, gauges, valves, condensation coil, hatch, and status lamp.
- `manifest.json` — placement, scale, pivot, socket, collision, and building-ID contract.
- `generate.mjs` — dependency-free source generator. Run `node generate.mjs` from any directory to rebuild both GLBs.

The original visual references remain at:

- `art/props/saloon-communications-beacon_v1_1024.png`
- `art/props/homestead-recycling-cistern_v1_1024.png`

## Import contract

- glTF 2.0 binary (`.glb`), meter units, Y-up, -Z forward.
- Bottom-center pivot; place the root at the top-tier roof center plus `0.02 m` on Y.
- Rotate the root to the building's top-tier yaw. Do not rotate child meshes individually.
- Materials and amber point lights are embedded. The light sockets are also named if the runtime prefers to create its own Babylon `PointLight`.
- All parts use unique, semantic node names. `SOCKET_ROOF`, `SOCKET_LIGHT_AMBER`, and `SOCKET_INTERACT` are transform-only nodes.
- Use a simple box collider from `manifest.json`; decorative pipes, cage ribs, gauges, and cables should not collide.

## Babylon.js placement sketch

```ts
const result = await SceneLoader.ImportMeshAsync(
  '',
  '/art/props/models/rooftop-landmarks/',
  'saloon-communications-beacon_v1.glb',
  scene,
);

const root = result.transformNodes.find(
  (node) => node.name === 'SaloonCommunicationsBeacon_ROOT',
);
if (!root) throw new Error('missing SaloonCommunicationsBeacon_ROOT');

root.position.set(cluster.topX, cluster.topY + 0.02, cluster.topZ);
root.rotationQuaternion = null;
root.rotation.y = cluster.topRot;
```

Repeat with `homestead-recycling-cistern_v1.glb` and `HomesteadRecyclingCistern_ROOT` for `hs_homestead`.

## Art-direction notes

- The geometry carries the approved 70% utilitarian colony / 30% brass-frontier wear mix.
- Materials are deliberately matte and dusty. Avoid increasing metallic reflections or adding cool fill light.
- `Amber_Glass_Emissive` and `Amber_Core_Emissive` are the only saturated highlights.
- Preserve the silhouette difference: the Saloon beacon is tall and signal-like; the Homestead cistern is low, wide, and mechanical.
