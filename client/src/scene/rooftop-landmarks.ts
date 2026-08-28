// Real 3D rooftop landmarks for the protected Saloon and Homestead (DEC-028).
// GLBs are optional at runtime: a missing model never blocks the environment,
// while a successful load is attached to the exact top-tier roof transform.

import { Scene } from '@babylonjs/core/scene';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import '@babylonjs/loaders/glTF';

const MODEL_ROOT = '/art/props/models/rooftop-landmarks/';

interface LandmarkEntry {
  file: string;
  rootNode: string;
}

export const ROOFTOP_LANDMARKS: Readonly<Record<string, LandmarkEntry>> = {
  hs_saloon: {
    file: 'saloon-communications-beacon_v1.glb',
    rootNode: 'SaloonCommunicationsBeacon_ROOT',
  },
  hs_homestead: {
    file: 'homestead-recycling-cistern_v1.glb',
    rootNode: 'HomesteadRecyclingCistern_ROOT',
  },
};

export interface RooftopLandmarkPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface RooftopLandmarkHandle {
  container: TransformNode;
  root: TransformNode;
  meshes: Mesh[];
  dispose(): void;
}

function sourceParts(source: string): { rootUrl: string; filename: string } {
  if (source.startsWith('data:')) return { rootUrl: '', filename: source };
  const slash = source.lastIndexOf('/') + 1;
  return { rootUrl: source.slice(0, slash), filename: source.slice(slash) };
}

type LoadedLandmark = Awaited<ReturnType<typeof SceneLoader.ImportMeshAsync>>;

function disposeLoaded(loaded: LoadedLandmark): void {
  for (const group of loaded.animationGroups) group.dispose();
  for (const light of loaded.lights) {
    if (!light.isDisposed()) light.dispose();
  }
  for (const mesh of loaded.meshes) {
    if (!mesh.isDisposed()) mesh.dispose(false, true);
  }
  for (const node of loaded.transformNodes) {
    if (!node.isDisposed()) node.dispose(false, true);
  }
}

/**
 * Load and place a hotspot landmark. Resolves null for Chapel, missing files,
 * malformed models, or a scene disposed while the asynchronous load ran.
 * `sourceOverride` exists for headless validation of the committed GLBs.
 */
export async function attachRooftopLandmark(
  scene: Scene,
  hotspotId: string,
  placement: RooftopLandmarkPlacement,
  sourceOverride?: string,
): Promise<RooftopLandmarkHandle | null> {
  const entry = ROOFTOP_LANDMARKS[hotspotId];
  if (!entry || scene.isDisposed) return null;

  const source = sourceOverride ?? `${MODEL_ROOT}${entry.file}`;
  const { rootUrl, filename } = sourceParts(source);
  let loaded: LoadedLandmark;
  try {
    loaded = await SceneLoader.ImportMeshAsync('', rootUrl, filename, scene, undefined, '.glb');
  } catch {
    return null;
  }
  if (scene.isDisposed) {
    disposeLoaded(loaded);
    return null;
  }

  const root = loaded.transformNodes.find((node) => node.name === entry.rootNode);
  const loaderRoot = loaded.meshes[0];
  if (!root || !loaderRoot) {
    disposeLoaded(loaded);
    return null;
  }

  // Babylon's glTF __root__ owns the handedness conversion. Parent that node
  // under a clean game-space transform instead of altering the authored root.
  const container = new TransformNode(`landmark_${hotspotId}`, scene);
  container.position = new Vector3(placement.x, placement.y, placement.z);
  container.rotation.y = placement.yaw;
  loaderRoot.parent = container;

  const meshes = loaded.meshes.filter(
    (mesh): mesh is Mesh => mesh instanceof Mesh && mesh.getTotalVertices() > 0,
  );
  for (const mesh of meshes) {
    mesh.isPickable = false;
    mesh.receiveShadows = true;
  }
  return {
    container,
    root,
    meshes,
    dispose(): void {
      disposeLoaded(loaded);
      container.dispose(false, true);
    },
  };
}
