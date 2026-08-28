// $0 spike: is a 3D character crowd viable — and does it read better than the
// standing cards — at the game's locked isometric rig? Renders the same count
// three ways so the comparison is like-for-like:
//
//   skinned  N independent skinned meshes   (the naive path; expect it to fold)
//   vat      1 mesh, N thin instances, animation baked to a texture
//   cards    N billboarded quads            (what ships today, DEC-026)
//
// Camera/lighting values are copied from scene/environment.ts so the answer is
// about the characters, not about a prettier test scene.
//
//   /crowd-spike.html?src=/art/characters/models/_spike/<file>.glb

import { Engine } from '@babylonjs/core/Engines/engine';
import { Scene } from '@babylonjs/core/scene';
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight';
import { Vector3, Vector4, Matrix, Quaternion } from '@babylonjs/core/Maths/math.vector';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { SceneLoader } from '@babylonjs/core/Loading/sceneLoader';
import { SceneInstrumentation } from '@babylonjs/core/Instrumentation/sceneInstrumentation';
import { VertexAnimationBaker } from '@babylonjs/core/BakedVertexAnimation/vertexAnimationBaker';
import { BakedVertexAnimationManager } from '@babylonjs/core/BakedVertexAnimation/bakedVertexAnimationManager';
import { AnimationRange } from '@babylonjs/core/Animations/animationRange';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import '@babylonjs/core/Animations/animatable';
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { HeroModelLibrary } from './view/hero-models.js';
import '@babylonjs/loaders/glTF';

const DEFAULT_SRC = '/art/characters/models/_spike/character.glb';
const CARD_TEX = '/art/characters/cards/gunslinger/front.png';
const COUNTS = [1, 4, 25, 100, 400];
const CAM_BETA = (26 * Math.PI) / 180;
const CAM_RADIUS = 26;
/** Cards stand 3.0 world units (resolver.ts) — characters are drawn
 * oversized on purpose at this camera. The model must match. */
const HERO_H = 3.0;
const CARD_RENDER_GROUP = 2;

type Mode = 'hero' | 'vat' | 'cards';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const canvas = $('stage') as HTMLCanvasElement;
const src = new URLSearchParams(location.search).get('src') ?? DEFAULT_SRC;

const engine = new Engine(canvas, true, { adaptToDeviceRatio: true, preserveDrawingBuffer: true });
const scene = new Scene(engine);
scene.clearColor = Color4.FromHexString('#0d0603ff');
scene.ambientColor = Color3.FromHexString('#3a2412');

const camera = new ArcRotateCamera('camera', -Math.PI / 2, CAM_BETA, CAM_RADIUS, Vector3.Zero(), scene);
camera.attachControl(canvas, true);

const ambient = new HemisphericLight('ambient', new Vector3(0, 1, 0), scene);
ambient.intensity = 0.85;
ambient.diffuse = Color3.FromHexString('#8a5c36');
ambient.groundColor = Color3.FromHexString('#4a3320');
ambient.specular = Color3.Black();
const key = new DirectionalLight('key', new Vector3(0.45, -0.85, 0.6), scene);
key.intensity = 0.55;
key.diffuse = Color3.FromHexString('#c9925a');
key.specular = Color3.Black();

const groundMat = new StandardMaterial('gm', scene);
groundMat.diffuseColor = Color3.FromHexString('#3a2a1c');
groundMat.specularColor = Color3.Black();
const ground = CreateGround('ground', { width: 60, height: 60 }, scene);
ground.material = groundMat;

const instrument = new SceneInstrumentation(scene);
instrument.captureFrameTime = true;
instrument.captureRenderTime = true;

/** Grid slots, spaced like a real wave rather than a tight cluster. */
function slots(n: number): Vector3[] {
  const cols = Math.ceil(Math.sqrt(n));
  const gap = 1.6;
  const out: Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const c = i % cols;
    const r = Math.floor(i / cols);
    out.push(new Vector3((c - (cols - 1) / 2) * gap, 0, (r - (cols - 1) / 2) * gap));
  }
  return out;
}

interface Loaded {
  root: AbstractMesh;
  skinned: Mesh | null;
  tris: number;
  bones: number;
  clips: { name: string; from: number; to: number }[];
  scale: number;
}

let loaded: Loaded | null = null;
let disposeCurrent: (() => void) | null = null;
let mode: Mode = 'hero';
let count = 1;
let viewMode = 'game rig';

async function loadAsset(): Promise<Loaded | null> {
  const slash = src.lastIndexOf('/') + 1;
  const r = await SceneLoader.ImportMeshAsync('', src.slice(0, slash), src.slice(slash), scene);
  const meshes = r.meshes.filter((m) => m.getTotalVertices() > 0);
  if (!meshes.length) return null;
  const root = r.meshes[0];
  const skinned = (meshes.find((m) => m.skeleton) ?? meshes[0]) as Mesh;

  let min = Infinity;
  let max = -Infinity;
  for (const m of meshes) {
    m.computeWorldMatrix(true);
    const b = m.getBoundingInfo().boundingBox;
    min = Math.min(min, b.minimumWorld.y);
    max = Math.max(max, b.maximumWorld.y);
  }
  const scale = max > min ? HERO_H / (max - min) : 1;

  const clips = scene.animationGroups.map((g) => ({ name: g.name, from: g.from, to: g.to }));
  for (const g of scene.animationGroups) g.stop();
  root.setEnabled(false);

  return {
    root,
    skinned: skinned.skeleton ? skinned : null,
    tris: Math.round(meshes.reduce((n, m) => n + m.getTotalIndices() / 3, 0)),
    bones: skinned.skeleton?.bones.length ?? 0,
    clips,
    scale,
  };
}

function buildCards(n: number): () => void {
  const mat = new StandardMaterial('cardmat', scene);
  const tex = new Texture(CARD_TEX, scene, false, false);
  tex.hasAlpha = true;
  mat.diffuseTexture = tex;
  mat.opacityTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.emissiveColor = new Color3(0.5, 0.4, 0.32);
  mat.specularColor = Color3.Black();
  mat.backFaceCulling = false;

  const quad = CreatePlane('card', { width: HERO_H * 0.78, height: HERO_H }, scene);
  quad.material = mat;
  // DEC-026: cards tilt back by the camera pitch so they sit in the world
  quad.rotation.x = -(Math.PI / 2 - CAM_BETA);

  const m = new Float32Array(n * 16);
  slots(n).forEach((p, i) => {
    Matrix.Compose(
      new Vector3(1, 1, 1),
      Quaternion.FromEulerAngles(-(Math.PI / 2 - CAM_BETA), 0, 0),
      new Vector3(p.x, HERO_H / 2, p.z),
    ).copyToArray(m, i * 16);
  });
  quad.thinInstanceSetBuffer('matrix', m, 16);
  return () => { quad.dispose(); mat.dispose(); tex.dispose(); };
}

/**
 * Exercises the PRODUCTION path (hero-models.ts): same scale rule, same
 * self-lit material treatment, same render group the binder uses. This is the
 * mode to judge "does the hero read in game", because nothing here is a
 * harness-only approximation.
 */
async function buildHero(n: number): Promise<() => void> {
  const lib = new HeroModelLibrary(scene, '/art/characters/models', CARD_RENDER_GROUP);
  for (let i = 0; i < 60 && !lib.ready; i++) await new Promise((r) => setTimeout(r, 50));
  const anchors: TransformNode[] = [];
  const handles: Array<{ dispose(): void }> = [];
  for (const p of slots(n)) {
    const anchor = new TransformNode(`heroanchor_${anchors.length}`, scene);
    anchor.position.copyFrom(p);
    anchors.push(anchor);
    const h = await lib.attach('gunslinger', anchor, HERO_H);
    if (h) {
      h.play(n === 1 ? 'idle' : 'walk');
      handles.push(h);
    }
  }
  return () => {
    for (const h of handles) h.dispose();
    for (const a of anchors) a.dispose();
  };
}

async function buildVat(n: number, l: Loaded): Promise<() => void> {
  if (!l.skinned) throw new Error('asset has no skeleton — VAT needs one');
  const mesh = l.skinned;
  mesh.setEnabled(true);
  const ranges = l.clips.length
    ? l.clips.map((c) => new AnimationRange(c.name, Math.floor(c.from), Math.floor(c.to)))
    : [new AnimationRange('all', 0, 30)];

  const baker = new VertexAnimationBaker(scene, mesh);
  const data = await baker.bakeVertexData(ranges);
  const texture = baker.textureFromBakedVertexData(data);

  const manager = new BakedVertexAnimationManager(scene);
  manager.texture = texture;
  manager.animationParameters = new Vector4(ranges[0].from, ranges[0].to, 0, 30);
  mesh.bakedVertexAnimationManager = manager;
  mesh.skeleton = null;
  mesh.scaling.setAll(l.scale);

  const m = new Float32Array(n * 16);
  const anim = new Float32Array(n * 4);
  slots(n).forEach((p, i) => {
    Matrix.Compose(new Vector3(l.scale, l.scale, l.scale), Quaternion.Identity(), p).copyToArray(m, i * 16);
    const r = ranges[i % ranges.length];
    anim.set([r.from, r.to, (i * 7) % 60, 30], i * 4); // staggered offsets
  });
  mesh.thinInstanceSetBuffer('matrix', m, 16);
  mesh.thinInstanceSetBuffer('bakedVertexAnimationSettingsInstanced', anim, 4);

  scene.registerBeforeRender(() => manager.time += engine.getDeltaTime() / 1000);
  return () => {
    mesh.thinInstanceCount = 0;
    mesh.bakedVertexAnimationManager = null;
    mesh.setEnabled(false);
    texture.dispose();
    manager.dispose();
  };
}

async function rebuild(): Promise<void> {
  disposeCurrent?.();
  disposeCurrent = null;
  const status = $('status');
  status.textContent = '';
  try {
    if (mode === 'cards') disposeCurrent = buildCards(count);
    else if (mode === 'hero') disposeCurrent = await buildHero(count);
    else if (!loaded) throw new Error('no model loaded — cards only');
    else disposeCurrent = await buildVat(count, loaded);
    status.textContent = `${mode} × ${count}`;
  } catch (err) {
    status.innerHTML = '';
    const p = document.createElement('p');
    p.className = 'err';
    p.textContent = String(err);
    status.append(p);
  }
}

function toggles(host: HTMLElement, values: string[], get: () => string, set: (v: string) => void): void {
  host.innerHTML = '';
  for (const v of values) {
    const b = document.createElement('button');
    b.textContent = v;
    b.onclick = async () => { set(v); await rebuild(); paint(); };
    host.append(b);
  }
  paint();
  function paint(): void {
    for (const b of Array.from(host.children) as HTMLButtonElement[]) {
      b.setAttribute('aria-pressed', String(b.textContent === get()));
    }
  }
}

function row(dl: HTMLElement, k: string, v: string): void {
  const dt = document.createElement('dt'); dt.textContent = k;
  const dd = document.createElement('dd'); dd.textContent = v;
  dl.append(dt, dd);
}

async function main(): Promise<void> {
  try {
    loaded = await loadAsset();
  } catch (err) {
    const p = document.createElement('p');
    p.className = 'err';
    p.textContent = `no model at ${src}\n${String(err)}\n\nCards mode still works.`;
    $('status').append(p);
  }

  const assetDl = $('asset');
  if (loaded) {
    row(assetDl, 'src', src.split('/').pop() ?? src);
    row(assetDl, 'tris', loaded.tris.toLocaleString());
    row(assetDl, 'bones', String(loaded.bones));
    row(assetDl, 'clips', loaded.clips.map((c) => c.name).join(', ') || '—');
    row(assetDl, 'fit scale', loaded.scale.toFixed(3));
  } else {
    row(assetDl, 'src', 'none');
  }

  toggles($('modes'), ['hero', 'cards', 'vat'], () => mode, (v) => { mode = v as Mode; });
  // 'game rig' is the honest answer to "how big does this read in play".
  // 'inspect' exists only to judge the model itself — it is NOT how it looks
  // in game, so never draw conclusions about readability from it.
  toggles($('views'), ['game rig', 'inspect'], () => viewMode, (v) => {
    viewMode = v;
    if (v === 'inspect') {
      camera.radius = 5.5;
      camera.beta = (68 * Math.PI) / 180;
      camera.setTarget(new Vector3(0, HERO_H * 0.5, 0));
    } else {
      camera.radius = CAM_RADIUS;
      camera.beta = CAM_BETA;
      camera.setTarget(Vector3.Zero());
    }
  });
  toggles($('counts'), COUNTS.map(String), () => String(count), (v) => { count = Number(v); });
  await rebuild();
  engine.resize(); // canvas is laid out after the panel fills in

  const perf = $('perf');
  let acc = 0;
  scene.onAfterRenderObservable.add(() => {
    if (++acc % 30) return;
    perf.innerHTML = '';
    row(perf, 'fps', engine.getFps().toFixed(0));
    row(perf, 'frame', `${instrument.frameTimeCounter.lastSecAverage.toFixed(1)} ms`);
    row(perf, 'render', `${instrument.renderTimeCounter.lastSecAverage.toFixed(1)} ms`);
    row(perf, 'draws', String(instrument.drawCallsCounter.current));
    row(perf, 'active', String(scene.getActiveMeshes().length));
  });
}

/**
 * Deterministic cost measurement: render a fixed number of frames back to back
 * and time them. rAF is vsync-capped (and throttled outright when the pane is
 * not the active view), so "60 fps" says nothing until you are already losing.
 * ms/frame says how much headroom is left.
 *
 *   await window.bench(240)      // from the console
 */
const BENCH_W = 1600;
const BENCH_H = 900;

async function bench(frames = 180): Promise<Record<string, unknown>> {
  // Pin the render target. Cards are alpha-blended quads and 3D crowds are
  // geometry+skinning, so the two trade places as resolution changes — and the
  // pane hands us a 300x150 canvas when it is not the active view. Fixing the
  // size is what makes the comparison mean anything.
  const prev: [number, number] = [engine.getRenderWidth(), engine.getRenderHeight()];
  engine.setSize(BENCH_W, BENCH_H);
  // WebGL only QUEUES commands, so timing scene.render() alone measures CPU
  // submission and reports absurd frame rates. gl.finish() blocks until the
  // GPU has actually drained the queue — that is the number that matters.
  const gl = (engine as unknown as { _gl?: WebGLRenderingContext })._gl;
  const sync = (): void => gl?.finish();

  scene.render();                                  // warm shaders/buffers
  sync();
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) scene.render();
  sync();
  const ms = (performance.now() - t0) / frames;
  const active = scene.getActiveMeshes().length;
  engine.setSize(prev[0], prev[1]);
  return {
    mode,
    count,
    res: `${BENCH_W}x${BENCH_H}`,
    msPerFrame: Number(ms.toFixed(3)),
    fpsHeadroom: Math.round(1000 / ms),
    activeMeshes: active,
    tris: loaded && mode !== 'cards' ? loaded.tris * count : count * 2,
  };
}

(window as unknown as { scene: Scene; bench: typeof bench; setMode: (m: Mode, n: number) => Promise<void> }).scene = scene;
(window as unknown as { bench: typeof bench }).bench = bench;
(window as unknown as { setMode: (m: Mode, n: number) => Promise<void> }).setMode = async (m, n) => {
  mode = m; count = n; await rebuild();
};

void main();
engine.runRenderLoop(() => scene.render());
addEventListener('resize', () => engine.resize());
