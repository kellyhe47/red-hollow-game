import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { attachRooftopLandmark } from '../src/scene/rooftop-landmarks.js';

const CASES = [
  {
    hotspotId: 'hs_saloon',
    file: '../../art/props/models/rooftop-landmarks/saloon-communications-beacon_v1.glb',
    root: 'SaloonCommunicationsBeacon_ROOT',
    minHeight: 3.2,
    maxHeight: 3.8,
    light: 'LIGHT_BeaconAmber',
  },
  {
    hotspotId: 'hs_homestead',
    file: '../../art/props/models/rooftop-landmarks/homestead-recycling-cistern_v1.glb',
    root: 'HomesteadRecyclingCistern_ROOT',
    minHeight: 1.8,
    maxHeight: 2.3,
    light: 'LIGHT_StatusAmber',
  },
] as const;

describe('rooftop landmark GLBs', () => {
  for (const fixture of CASES) {
    it(`loads and places ${fixture.hotspotId} as real 3D geometry`, async () => {
      const bytes = readFileSync(fileURLToPath(new URL(fixture.file, import.meta.url)));
      const source = `data:;base64,${bytes.toString('base64')}`;
      const engine = new NullEngine();
      const scene = new Scene(engine);
      const placement = { x: 4, y: 7.25, z: -3, yaw: 0.38 };

      const handle = await attachRooftopLandmark(scene, fixture.hotspotId, placement, source);

      expect(handle).not.toBeNull();
      expect(handle!.root.name).toBe(fixture.root);
      expect(handle!.container.position.asArray()).toEqual([placement.x, placement.y, placement.z]);
      expect(handle!.container.rotation.y).toBeCloseTo(placement.yaw);
      expect(handle!.meshes.length).toBeGreaterThan(20);
      expect(handle!.meshes.every((mesh) => mesh.isPickable === false)).toBe(true);
      expect(handle!.root.getChildTransformNodes().map((node) => node.name)).toEqual(
        expect.arrayContaining(['SOCKET_ROOF', 'SOCKET_LIGHT_AMBER', 'SOCKET_INTERACT']),
      );
      expect(scene.getLightByName(fixture.light)).toBeTruthy();

      let minY = Infinity;
      let maxY = -Infinity;
      for (const mesh of handle!.meshes) {
        mesh.computeWorldMatrix(true);
        const bounds = mesh.getBoundingInfo().boundingBox;
        minY = Math.min(minY, bounds.minimumWorld.y);
        maxY = Math.max(maxY, bounds.maximumWorld.y);
      }
      expect(minY).toBeCloseTo(placement.y, 2);
      expect(maxY - minY).toBeGreaterThan(fixture.minHeight);
      expect(maxY - minY).toBeLessThan(fixture.maxHeight);

      handle!.dispose();
      expect(handle!.container.isDisposed()).toBe(true);
      expect(scene.getLightByName(fixture.light)).toBeNull();
      engine.dispose();
    });
  }

  it('leaves buildings without a landmark mapping untouched', async () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const before = scene.meshes.length;
    const handle = await attachRooftopLandmark(
      scene,
      'hs_chapel',
      { x: 0, y: 0, z: 0, yaw: 0 },
    );
    expect(handle).toBeNull();
    expect(scene.meshes.length).toBe(before);
    engine.dispose();
  });
});
