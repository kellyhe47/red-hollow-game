// Occluder fade: the tilted iso camera regularly puts township geometry
// between the view and a character card (cards were rendering buried inside
// buildings). Any registered occluder group whose bounds cross the
// camera→card segment fades to a dim ghost so the character reads through;
// groups fade as a unit — a building dims whole, not one tier, so window
// strips and awnings never float alone. The complementary x-ray silhouette
// pass lives in card-set.ts (silhouetteMaster) + binder.ts.

import { Scene } from '@babylonjs/core/scene';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';

interface Group {
  meshes: Mesh[];
  min: Vector3;
  max: Vector3;
  visibility: number;
}

const FADED = 0.18;
const FADE_RATE = 9; // exponential approach, ~1/9s to settle

export class OccluderFader {
  private groups: Group[] = [];

  constructor(
    scene: Scene,
    private readonly camera: ArcRotateCamera,
    occluderGroups: Mesh[][],
    /** Mid-card world points to keep visible (re-read every frame). */
    private readonly targets: () => Vector3[],
  ) {
    for (const meshes of occluderGroups) {
      if (!meshes.length) continue;
      const min = new Vector3(Infinity, Infinity, Infinity);
      const max = new Vector3(-Infinity, -Infinity, -Infinity);
      for (const m of meshes) {
        m.computeWorldMatrix(true);
        const bb = m.getBoundingInfo().boundingBox;
        min.minimizeInPlace(bb.minimumWorld);
        max.maximizeInPlace(bb.maximumWorld);
      }
      this.groups.push({ meshes, min, max, visibility: 1 });
    }
    scene.onBeforeRenderObservable.add(() => {
      this.update(scene.getEngine().getDeltaTime() / 1000);
    });
  }

  private update(dt: number): void {
    const cam = this.camera.globalPosition;
    const pts = this.targets();
    const k = Math.min(1, (dt > 0 ? dt : 1 / 60) * FADE_RATE); // dt=0 on manually-pumped frames
    for (const g of this.groups) {
      let blocked = false;
      for (const p of pts) {
        if (segmentHitsAabb(cam, p, g.min, g.max)) {
          blocked = true;
          break;
        }
      }
      const want = blocked ? FADED : 1;
      let next = g.visibility + (want - g.visibility) * k;
      if (Math.abs(want - next) < 0.01) next = want; // snap so opaque means opaque
      if (next === g.visibility) continue;
      g.visibility = next;
      for (const m of g.meshes) m.visibility = next;
    }
  }
}

const AXES = ['x', 'y', 'z'] as const;

/** Slab test: does the segment a→b cross the AABB [min,max]? */
export function segmentHitsAabb(a: Vector3, b: Vector3, min: Vector3, max: Vector3): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const ax of AXES) {
    const d = b[ax] - a[ax];
    if (Math.abs(d) < 1e-9) {
      if (a[ax] < min[ax] || a[ax] > max[ax]) return false;
    } else {
      let near = (min[ax] - a[ax]) / d;
      let far = (max[ax] - a[ax]) / d;
      if (near > far) {
        const swap = near;
        near = far;
        far = swap;
      }
      t0 = Math.max(t0, near);
      t1 = Math.min(t1, far);
      if (t0 > t1) return false;
    }
  }
  return true;
}
