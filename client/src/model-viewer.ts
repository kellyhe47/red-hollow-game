// Standalone GLB inspection harness — verifies a rigged/animated character
// export outside the game loop. Reports the facts that decide whether an
// image-to-3D + auto-rig asset is usable: tri budget, bone count, clip names
// and durations, and world height (our world is metres, heroes ~1.8).
//
//   /model-viewer.html?src=/art/characters/models/gunslinger/gunslinger_v1.glb

import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import type { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import '@babylonjs/core/Animations/animatable';
import '@babylonjs/core/Rendering/boundingBoxRenderer';
import '@babylonjs/loaders/glTF';

const DEFAULT_SRC = '/art/characters/models/gunslinger/gunslinger_v1.glb';
const HERO_HEIGHT_M = 1.8;

const report = document.getElementById('report') as HTMLDivElement;
const canvas = document.getElementById('stage') as HTMLCanvasElement;

const src = new URLSearchParams(location.search).get('src') ?? DEFAULT_SRC;

// preserveDrawingBuffer keeps the WebGL surface readable after the frame, so
// screenshots (and canvas.toDataURL) actually capture the model. Debug-only
// harness — the perf cost does not matter here.
const engine = new Engine(canvas, true, { adaptToDeviceRatio: true, preserveDrawingBuffer: true, stencil: true });
const scene = new Scene(engine);
scene.clearColor = new Color4(0.08, 0.06, 0.055, 1);

const camera = new ArcRotateCamera('cam', -Math.PI / 2, Math.PI / 2.6, 5, new Vector3(0, 0.9, 0), scene);
camera.lowerRadiusLimit = 1;
camera.upperRadiusLimit = 40;
camera.wheelDeltaPercentage = 0.02;
camera.attachControl(canvas, true);

const hemi = new HemisphericLight('hemi', new Vector3(0.2, 1, 0.1), scene);
hemi.intensity = 0.75;
hemi.groundColor = new Color3(0.18, 0.12, 0.1);
const key = new DirectionalLight('key', new Vector3(-0.6, -1, 0.4), scene);
key.intensity = 1.4;

// scale reference: 1m grid + a 1.8m post beside the model
const groundMat = new StandardMaterial('gm', scene);
groundMat.diffuseColor = new Color3(0.16, 0.13, 0.11);
groundMat.specularColor = Color3.Black();
const ground = CreateGround('ground', { width: 10, height: 10, subdivisions: 10 }, scene);
ground.material = groundMat;

const refMat = new StandardMaterial('rm', scene);
refMat.diffuseColor = new Color3(0.85, 0.64, 0.25);
refMat.specularColor = Color3.Black();
const ref = CreateBox('ref', { width: 0.08, depth: 0.08, height: HERO_HEIGHT_M }, scene);
ref.position.set(1.1, HERO_HEIGHT_M / 2, 0);
ref.material = refMat;

function row(dl: HTMLDListElement, k: string, v: string): void {
  const dt = document.createElement('dt');
  dt.textContent = k;
  const dd = document.createElement('dd');
  dd.textContent = v;
  dl.append(dt, dd);
}

function worldBounds(meshes: AbstractMesh[]): { min: Vector3; max: Vector3 } | null {
  let min: Vector3 | null = null;
  let max: Vector3 | null = null;
  for (const m of meshes) {
    if (!m.getTotalVertices()) continue;
    m.computeWorldMatrix(true);
    const b = m.getBoundingInfo().boundingBox;
    min = min ? Vector3.Minimize(min, b.minimumWorld) : b.minimumWorld.clone();
    max = max ? Vector3.Maximize(max, b.maximumWorld) : b.maximumWorld.clone();
  }
  return min && max ? { min, max } : null;
}

async function main(): Promise<void> {
  const t0 = performance.now();
  let result: Awaited<ReturnType<typeof SceneLoader.ImportMeshAsync>>;
  try {
    const slash = src.lastIndexOf('/') + 1;
    result = await SceneLoader.ImportMeshAsync('', src.slice(0, slash), src.slice(slash), scene);
  } catch (err) {
    report.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'err';
    p.dataset.state = 'missing';
    p.textContent = `could not load\n  ${src}\n\n${String(err)}\n\nDrop the exported .glb at that path (see art/characters/models/README.md), then reload.`;
    report.append(p);
    return;
  }
  const loadMs = Math.round(performance.now() - t0);

  const meshes = result.meshes.filter((m) => m.getTotalVertices() > 0);
  const tris = meshes.reduce((n, m) => n + (m.getTotalIndices() / 3 || 0), 0);
  const skeleton = result.skeletons[0] ?? null;
  const groups = scene.animationGroups;
  const bounds = worldBounds(meshes);

  const dl = document.createElement('dl');
  row(dl, 'src', src);
  row(dl, 'load', `${loadMs} ms`);
  row(dl, 'meshes', String(meshes.length));
  row(dl, 'tris', Math.round(tris).toLocaleString());
  row(dl, 'materials', String(new Set(meshes.map((m) => m.material?.name ?? '—')).size));
  row(dl, 'skeleton', skeleton ? `${skeleton.bones.length} bones` : 'NONE — not rigged');
  row(dl, 'clips', String(groups.length));
  if (bounds) {
    const size = bounds.max.subtract(bounds.min);
    row(dl, 'height', `${size.y.toFixed(2)} m  (hero ref ${HERO_HEIGHT_M})`);
    row(dl, 'footprint', `${size.x.toFixed(2)} x ${size.z.toFixed(2)} m`);
    row(dl, 'floor y', bounds.min.y.toFixed(3));
    camera.setTarget(new Vector3(0, bounds.min.y + size.y / 2, 0));
    camera.radius = Math.max(2.5, size.y * 2.2);
  }
  engine.resize();
  report.innerHTML = '';
  report.dataset.state = skeleton && groups.length ? 'rigged-animated' : skeleton ? 'rigged-static' : 'unrigged';
  report.append(dl);

  if (!groups.length) {
    const p = document.createElement('p');
    p.className = 'err';
    p.textContent = 'No animation clips in this file — export with animations enabled.';
    report.append(p);
    return;
  }

  for (const g of groups) g.stop();
  const bar = document.createElement('div');
  const buttons: HTMLButtonElement[] = [];
  const play = (g: AnimationGroup | null): void => {
    for (const other of groups) other.stop();
    if (g) g.play(true);
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.clip === (g?.name ?? '')));
  };
  for (const g of groups) {
    const b = document.createElement('button');
    b.dataset.clip = g.name;
    b.textContent = `${g.name} (${((g.to - g.from) / 60).toFixed(1)}s)`;
    b.onclick = () => play(g);
    buttons.push(b);
    bar.append(b);
  }
  const stop = document.createElement('button');
  stop.dataset.clip = '';
  stop.textContent = 'stop';
  stop.onclick = () => play(null);
  buttons.push(stop);
  bar.append(stop);
  report.append(bar);
  play(groups[0]);
}

// exposed for console inspection while validating an asset
(window as unknown as { scene: Scene }).scene = scene;

void main();
engine.runRenderLoop(() => scene.render());
addEventListener('resize', () => engine.resize());
