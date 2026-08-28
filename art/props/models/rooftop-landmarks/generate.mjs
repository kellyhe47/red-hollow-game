import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

const COMPONENT = { FLOAT: 5126, UNSIGNED_SHORT: 5123 };
const TARGET = { ARRAY_BUFFER: 34962, ELEMENT_ARRAY_BUFFER: 34963 };

function align4(value) {
  return (value + 3) & ~3;
}

function v3Add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function v3Sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function v3Scale(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function v3Length(v) {
  return Math.hypot(v[0], v[1], v[2]);
}

function v3Normalize(v) {
  const length = v3Length(v);
  return length > 1e-8 ? v3Scale(v, 1 / length) : [0, 1, 0];
}

function v3Cross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

function v3Dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function quatNormalize(q) {
  const length = Math.hypot(q[0], q[1], q[2], q[3]);
  return q.map((v) => v / length);
}

function quatFromTo(from, to) {
  const a = v3Normalize(from);
  const b = v3Normalize(to);
  const dot = v3Dot(a, b);
  if (dot > 0.999999) return [0, 0, 0, 1];
  if (dot < -0.999999) {
    const axis = Math.abs(a[0]) < 0.8
      ? v3Normalize(v3Cross(a, [1, 0, 0]))
      : v3Normalize(v3Cross(a, [0, 1, 0]));
    return [axis[0], axis[1], axis[2], 0];
  }
  const axis = v3Cross(a, b);
  return quatNormalize([axis[0], axis[1], axis[2], 1 + dot]);
}

function quatAxisAngle(axis, angle) {
  const n = v3Normalize(axis);
  const half = angle / 2;
  const sin = Math.sin(half);
  return [n[0] * sin, n[1] * sin, n[2] * sin, Math.cos(half)];
}

function boxGeometry() {
  const positions = [];
  const normals = [];
  const indices = [];
  const faces = [
    { n: [1, 0, 0], v: [[0.5, -0.5, -0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [0.5, 0.5, -0.5]] },
    { n: [-1, 0, 0], v: [[-0.5, -0.5, 0.5], [-0.5, -0.5, -0.5], [-0.5, 0.5, -0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, 1, 0], v: [[-0.5, 0.5, -0.5], [0.5, 0.5, -0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5]] },
    { n: [0, -1, 0], v: [[-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, -0.5, -0.5], [-0.5, -0.5, -0.5]] },
    { n: [0, 0, 1], v: [[0.5, -0.5, 0.5], [-0.5, -0.5, 0.5], [-0.5, 0.5, 0.5], [0.5, 0.5, 0.5]] },
    { n: [0, 0, -1], v: [[-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5]] },
  ];
  for (const face of faces) {
    const base = positions.length / 3;
    for (const vertex of face.v) {
      positions.push(...vertex);
      normals.push(...face.n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { positions, normals, indices };
}

function cylinderGeometry(segments = 16, topRadius = 0.5, bottomRadius = 0.5) {
  const positions = [];
  const normals = [];
  const indices = [];
  const slope = bottomRadius - topRadius;
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const normal = v3Normalize([c, slope, s]);
    positions.push(bottomRadius * c, -0.5, bottomRadius * s);
    normals.push(...normal);
    positions.push(topRadius * c, 0.5, topRadius * s);
    normals.push(...normal);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const addCap = (y, radius, normalY, reverse) => {
    const center = positions.length / 3;
    positions.push(0, y, 0);
    normals.push(0, normalY, 0);
    for (let i = 0; i <= segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      positions.push(radius * Math.cos(angle), y, radius * Math.sin(angle));
      normals.push(0, normalY, 0);
    }
    for (let i = 0; i < segments; i++) {
      const a = center + 1 + i;
      if (reverse) indices.push(center, a + 1, a);
      else indices.push(center, a, a + 1);
    }
  };
  addCap(-0.5, bottomRadius, -1, true);
  addCap(0.5, topRadius, 1, false);
  return { positions, normals, indices };
}

function sphereGeometry(segments = 16, rings = 10) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let y = 0; y <= rings; y++) {
    const v = y / rings;
    const phi = v * Math.PI;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments;
      const theta = u * Math.PI * 2;
      const normal = [
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta),
      ];
      positions.push(normal[0] * 0.5, normal[1] * 0.5, normal[2] * 0.5);
      normals.push(...normal);
    }
  }
  for (let y = 0; y < rings; y++) {
    for (let x = 0; x < segments; x++) {
      const a = y * (segments + 1) + x;
      const b = a + segments + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { positions, normals, indices };
}

function torusGeometry(majorRadius = 0.5, minorRadius = 0.055, majorSegments = 24, minorSegments = 8) {
  const positions = [];
  const normals = [];
  const indices = [];
  for (let i = 0; i <= majorSegments; i++) {
    const theta = (i / majorSegments) * Math.PI * 2;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    for (let j = 0; j <= minorSegments; j++) {
      const phi = (j / minorSegments) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const radius = majorRadius + minorRadius * cp;
      positions.push(radius * ct, minorRadius * sp, radius * st);
      normals.push(cp * ct, sp, cp * st);
    }
  }
  const stride = minorSegments + 1;
  for (let i = 0; i < majorSegments; i++) {
    for (let j = 0; j < minorSegments; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { positions, normals, indices };
}

function dishGeometry(segments = 28, rings = 7, depth = 0.22) {
  const positions = [0, 0, 0];
  const normals = [0, 0, 1];
  const indices = [];
  for (let ring = 1; ring <= rings; ring++) {
    const radius = ring / rings;
    const z = -depth * radius * radius;
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      const x = radius * Math.cos(angle);
      const y = radius * Math.sin(angle);
      const normal = v3Normalize([2 * depth * x, 2 * depth * y, 1]);
      positions.push(x, y, z);
      normals.push(...normal);
    }
  }
  for (let i = 0; i < segments; i++) {
    indices.push(0, 1 + i, 1 + ((i + 1) % segments));
  }
  for (let ring = 1; ring < rings; ring++) {
    const inner = 1 + (ring - 1) * segments;
    const outer = 1 + ring * segments;
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      indices.push(inner + i, outer + i, inner + next);
      indices.push(inner + next, outer + i, outer + next);
    }
  }
  return { positions, normals, indices };
}

class GLBBuilder {
  constructor(name) {
    this.name = name;
    this.chunks = [];
    this.byteLength = 0;
    this.bufferViews = [];
    this.accessors = [];
    this.meshes = [];
    this.nodes = [];
    this.materials = [];
    this.materialIndex = new Map();
    this.geometryIndex = new Map();
    this.lights = [];
    this.root = this.addNode(`${name}_ROOT`, { extras: { pivot: 'bottom-center', units: 'meters' } });
  }

  addMaterial(name, options) {
    if (this.materialIndex.has(name)) return this.materialIndex.get(name);
    const material = {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: options.baseColor,
        metallicFactor: options.metallic,
        roughnessFactor: options.roughness,
      },
      doubleSided: Boolean(options.doubleSided),
      extras: options.extras ?? {},
    };
    if (options.emissive) {
      material.emissiveFactor = options.emissive;
      material.extensions = { KHR_materials_emissive_strength: { emissiveStrength: options.emissiveStrength ?? 1 } };
    }
    if (options.alpha !== undefined) {
      material.pbrMetallicRoughness.baseColorFactor[3] = options.alpha;
      material.alphaMode = 'BLEND';
    }
    const index = this.materials.push(material) - 1;
    this.materialIndex.set(name, index);
    return index;
  }

  appendBuffer(buffer, target) {
    const offset = align4(this.byteLength);
    if (offset > this.byteLength) this.chunks.push(Buffer.alloc(offset - this.byteLength));
    this.chunks.push(buffer);
    this.byteLength = offset + buffer.length;
    const view = { buffer: 0, byteOffset: offset, byteLength: buffer.length };
    if (target) view.target = target;
    return this.bufferViews.push(view) - 1;
  }

  addAccessor(values, componentType, type, target, min, max) {
    const typed = componentType === COMPONENT.FLOAT
      ? new Float32Array(values)
      : new Uint16Array(values);
    const bytes = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bufferView = this.appendBuffer(bytes, target);
    const components = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type];
    const accessor = { bufferView, componentType, count: values.length / components, type };
    if (min) accessor.min = min;
    if (max) accessor.max = max;
    return this.accessors.push(accessor) - 1;
  }

  addGeometry(key, geometry) {
    if (this.geometryIndex.has(key)) return this.geometryIndex.get(key);
    const mins = [Infinity, Infinity, Infinity];
    const maxs = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < geometry.positions.length; i += 3) {
      for (let axis = 0; axis < 3; axis++) {
        mins[axis] = Math.min(mins[axis], geometry.positions[i + axis]);
        maxs[axis] = Math.max(maxs[axis], geometry.positions[i + axis]);
      }
    }
    const result = {
      position: this.addAccessor(geometry.positions, COMPONENT.FLOAT, 'VEC3', TARGET.ARRAY_BUFFER, mins, maxs),
      normal: this.addAccessor(geometry.normals, COMPONENT.FLOAT, 'VEC3', TARGET.ARRAY_BUFFER),
      indices: this.addAccessor(geometry.indices, COMPONENT.UNSIGNED_SHORT, 'SCALAR', TARGET.ELEMENT_ARRAY_BUFFER),
    };
    this.geometryIndex.set(key, result);
    return result;
  }

  addMesh(key, geometry, material, name = key) {
    const accessors = this.addGeometry(key, geometry);
    const mesh = {
      name,
      primitives: [{
        attributes: { POSITION: accessors.position, NORMAL: accessors.normal },
        indices: accessors.indices,
        material,
      }],
    };
    return this.meshes.push(mesh) - 1;
  }

  addNode(name, options = {}) {
    const node = { name };
    if (options.mesh !== undefined) node.mesh = options.mesh;
    if (options.translation) node.translation = options.translation;
    if (options.rotation) node.rotation = options.rotation;
    if (options.scale) node.scale = options.scale;
    if (options.children) node.children = options.children;
    if (options.extras) node.extras = options.extras;
    const index = this.nodes.push(node) - 1;
    if (options.parent !== undefined) {
      const parent = this.nodes[options.parent];
      parent.children ??= [];
      parent.children.push(index);
    }
    return index;
  }

  addPart(name, geometryKey, geometry, material, transform = {}, extras = {}) {
    const mesh = this.addMesh(geometryKey, geometry, material, geometryKey);
    return this.addNode(name, {
      mesh,
      translation: transform.translation,
      rotation: transform.rotation,
      scale: transform.scale,
      extras,
      parent: this.root,
    });
  }

  addSocket(name, translation, extras = {}) {
    return this.addNode(name, { translation, extras: { socket: true, ...extras }, parent: this.root });
  }

  addPointLight(name, translation, color, intensity, range) {
    const light = this.lights.push({ name, type: 'point', color, intensity, range }) - 1;
    const node = this.addNode(name, { translation, parent: this.root });
    this.nodes[node].extensions = { KHR_lights_punctual: { light } };
    return node;
  }

  addTube(name, start, end, radius, material, geometry, extras = {}) {
    const delta = v3Sub(end, start);
    const length = v3Length(delta);
    return this.addPart(name, 'cylinder16', geometry, material, {
      translation: v3Scale(v3Add(start, end), 0.5),
      rotation: quatFromTo([0, 1, 0], delta),
      scale: [radius * 2, length, radius * 2],
    }, extras);
  }

  async write(filename, metadata) {
    const binary = Buffer.concat([
      ...this.chunks,
      Buffer.alloc(align4(this.byteLength) - this.byteLength),
    ]);
    const used = [];
    if (this.lights.length) used.push('KHR_lights_punctual');
    if (this.materials.some((m) => m.extensions?.KHR_materials_emissive_strength)) {
      used.push('KHR_materials_emissive_strength');
    }
    const json = {
      asset: {
        version: '2.0',
        generator: 'The Red Hollow rooftop landmark generator',
        extras: metadata,
      },
      scene: 0,
      scenes: [{ name: `${this.name}_Scene`, nodes: [this.root] }],
      nodes: this.nodes,
      meshes: this.meshes,
      materials: this.materials,
      accessors: this.accessors,
      bufferViews: this.bufferViews,
      buffers: [{ byteLength: binary.length }],
    };
    if (used.length) json.extensionsUsed = used;
    if (this.lights.length) json.extensions = { KHR_lights_punctual: { lights: this.lights } };
    const jsonSource = Buffer.from(JSON.stringify(json));
    const jsonPadded = Buffer.concat([jsonSource, Buffer.alloc(align4(jsonSource.length) - jsonSource.length, 0x20)]);
    const totalLength = 12 + 8 + jsonPadded.length + 8 + binary.length;
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(totalLength, 8);
    const jsonHeader = Buffer.alloc(8);
    jsonHeader.writeUInt32LE(jsonPadded.length, 0);
    jsonHeader.writeUInt32LE(0x4e4f534a, 4);
    const binHeader = Buffer.alloc(8);
    binHeader.writeUInt32LE(binary.length, 0);
    binHeader.writeUInt32LE(0x004e4942, 4);
    const glb = Buffer.concat([header, jsonHeader, jsonPadded, binHeader, binary]);
    const output = resolve(HERE, filename);
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, glb);
    return { output, bytes: glb.length, nodes: this.nodes.length, meshes: this.meshes.length };
  }
}

function addMaterials(builder) {
  return {
    iron: builder.addMaterial('Iron_Dark', {
      baseColor: [0.08, 0.035, 0.016, 1], metallic: 0.62, roughness: 0.76,
      extras: { role: 'structure', palette: 'warm-near-black' },
    }),
    brass: builder.addMaterial('Brass_Tarnished', {
      baseColor: [0.42, 0.19, 0.055, 1], metallic: 0.72, roughness: 0.62,
      extras: { role: 'accent', palette: 'frontier-wear' },
    }),
    rust: builder.addMaterial('Rust_Plate', {
      baseColor: [0.34, 0.095, 0.032, 1], metallic: 0.42, roughness: 0.86,
      extras: { role: 'painted-colony-metal', palette: 'burnt-sienna' },
    }),
    cable: builder.addMaterial('Cable_Rubber', {
      baseColor: [0.018, 0.012, 0.009, 1], metallic: 0.08, roughness: 0.96,
      extras: { role: 'cable-and-hose' },
    }),
    amber: builder.addMaterial('Amber_Glass_Emissive', {
      baseColor: [0.96, 0.29, 0.035, 0.92], metallic: 0, roughness: 0.28,
      emissive: [1, 0.22, 0.025], emissiveStrength: 3.5, alpha: 0.92, doubleSided: true,
      extras: { role: 'emissive-lens', colorSpace: 'linear-factor' },
    }),
    amberCore: builder.addMaterial('Amber_Core_Emissive', {
      baseColor: [1, 0.42, 0.055, 1], metallic: 0, roughness: 0.38,
      emissive: [1, 0.31, 0.035], emissiveStrength: 5,
      extras: { role: 'emissive-core' },
    }),
    gauge: builder.addMaterial('Gauge_Dusty_Apricot', {
      baseColor: [0.72, 0.48, 0.28, 1], metallic: 0.05, roughness: 0.82,
      extras: { role: 'gauge-face', text: 'none' },
    }),
    copper: builder.addMaterial('Copper_Oxidized_Warm', {
      baseColor: [0.42, 0.12, 0.04, 1], metallic: 0.67, roughness: 0.7,
      extras: { role: 'coil-and-small-pipe' },
    }),
  };
}

function addBox(builder, name, size, position, material, rotation, extras) {
  return builder.addPart(name, 'box', boxGeometry(), material, {
    translation: position,
    rotation,
    scale: size,
  }, extras);
}

function addCylinder(builder, name, diameter, height, position, material, direction = [0, 1, 0], extras) {
  return builder.addPart(name, 'cylinder16', cylinderGeometry(16), material, {
    translation: position,
    rotation: quatFromTo([0, 1, 0], direction),
    scale: [diameter, height, diameter],
  }, extras);
}

function addSphere(builder, name, diameter, position, material, scale = [1, 1, 1], extras) {
  return builder.addPart(name, 'sphere16', sphereGeometry(), material, {
    translation: position,
    scale: [diameter * scale[0], diameter * scale[1], diameter * scale[2]],
  }, extras);
}

function addTorus(builder, name, diameter, position, material, direction = [0, 1, 0], thickness = 'medium', extras) {
  const geometryKey = thickness === 'thin' ? 'torusThin' : 'torusMedium';
  const geometry = thickness === 'thin'
    ? torusGeometry(0.5, 0.035, 24, 8)
    : torusGeometry(0.5, 0.06, 24, 8);
  return builder.addPart(name, geometryKey, geometry, material, {
    translation: position,
    rotation: quatFromTo([0, 1, 0], direction),
    scale: [diameter, diameter, diameter],
  }, extras);
}

function addPolyline(builder, prefix, points, radius, material, extras) {
  for (let i = 0; i < points.length - 1; i++) {
    builder.addTube(`${prefix}_${i}`, points[i], points[i + 1], radius, material, cylinderGeometry(16), extras);
    if (i > 0) addSphere(builder, `${prefix}_joint_${i}`, radius * 2.15, points[i], material);
  }
}

function buildSaloonBeacon() {
  const builder = new GLBBuilder('SaloonCommunicationsBeacon');
  const mat = addMaterials(builder);
  const corners = [
    [-1.12, -0.82], [1.12, -0.82], [1.12, 0.82], [-1.12, 0.82],
  ];

  addBox(builder, 'Gantry_Deck', [2.8, 0.18, 2.2], [0, 0.94, 0], mat.rust, undefined, { collision: 'simple-box' });
  addBox(builder, 'Gantry_Deck_Underframe', [2.5, 0.13, 1.9], [0, 0.82, 0], mat.iron);
  corners.forEach(([x, z], index) => {
    addBox(builder, `Gantry_FootPad_${index + 1}`, [0.48, 0.1, 0.48], [x, 0.05, z], mat.iron);
    addBox(builder, `Gantry_Leg_${index + 1}`, [0.24, 0.72, 0.24], [x, 0.45, z], mat.iron);
    addCylinder(builder, `Gantry_LegCollar_${index + 1}`, 0.34, 0.1, [x, 0.79, z], mat.brass);
  });
  builder.addTube('Gantry_Brace_LeftA', [-1.12, 0.16, -0.82], [-1.12, 0.72, 0.82], 0.035, mat.iron, cylinderGeometry(16));
  builder.addTube('Gantry_Brace_LeftB', [-1.12, 0.72, -0.82], [-1.12, 0.16, 0.82], 0.035, mat.iron, cylinderGeometry(16));
  builder.addTube('Gantry_Brace_RightA', [1.12, 0.16, -0.82], [1.12, 0.72, 0.82], 0.035, mat.iron, cylinderGeometry(16));
  builder.addTube('Gantry_Brace_RightB', [1.12, 0.72, -0.82], [1.12, 0.16, 0.82], 0.035, mat.iron, cylinderGeometry(16));

  const railCorners = [[-1.25, -0.95], [1.25, -0.95], [1.25, 0.95], [-1.25, 0.95]];
  railCorners.forEach(([x, z], index) => {
    builder.addTube(`Deck_RailPost_${index + 1}`, [x, 1.02, z], [x, 1.28, z], 0.022, mat.iron, cylinderGeometry(16));
    const next = railCorners[(index + 1) % railCorners.length];
    builder.addTube(`Deck_Rail_${index + 1}`, [x, 1.27, z], [next[0], 1.27, next[1]], 0.022, mat.iron, cylinderGeometry(16));
  });

  addCylinder(builder, 'Beacon_Base', 1.08, 0.14, [0, 1.1, 0], mat.iron);
  addCylinder(builder, 'Beacon_LowerBrassBand', 1.16, 0.08, [0, 1.18, 0], mat.brass);
  addCylinder(builder, 'Beacon_AmberCore', 0.88, 1.08, [0, 1.76, 0], mat.amberCore, [0, 1, 0], { emissive: true });
  addCylinder(builder, 'Beacon_AmberLens', 0.96, 1.14, [0, 1.76, 0], mat.amber, [0, 1, 0], { emissive: true, transparent: true });
  for (const y of [1.22, 1.75, 2.3]) addTorus(builder, `Beacon_CageRing_${y}`, 1.05, [0, y, 0], mat.iron, [0, 1, 0], 'thin');
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const x = Math.cos(angle) * 0.505;
    const z = Math.sin(angle) * 0.505;
    builder.addTube(`Beacon_CageRib_${i + 1}`, [x, 1.21, z], [x, 2.31, z], 0.025, mat.iron, cylinderGeometry(16));
  }
  addCylinder(builder, 'Beacon_TopPlate', 1.12, 0.14, [0, 2.38, 0], mat.iron);
  addCylinder(builder, 'Beacon_TopStepA', 0.82, 0.15, [0, 2.5, 0], mat.rust);
  addCylinder(builder, 'Beacon_TopStepB', 0.5, 0.16, [0, 2.64, 0], mat.iron);
  addTorus(builder, 'Beacon_ServiceEye', 0.3, [0, 2.82, 0], mat.brass, [0, 0, 1], 'medium', { socketHint: 'lifting-eye' });

  builder.addTube('Antenna_Mast', [-0.92, 1.05, 0.24], [-0.92, 3.24, 0.24], 0.055, mat.iron, cylinderGeometry(16));
  addCylinder(builder, 'Antenna_MastBase', 0.3, 0.18, [-0.92, 1.12, 0.24], mat.brass);
  builder.addTube('Antenna_CrossArm', [-1.52, 2.82, 0.24], [-0.32, 2.82, 0.24], 0.035, mat.brass, cylinderGeometry(16));
  builder.addTube('Antenna_TopBoom', [-0.92, 3.17, 0.24], [-0.05, 3.38, 0.44], 0.045, mat.iron, cylinderGeometry(16));
  addCylinder(builder, 'Antenna_TopTip', 0.14, 0.24, [-0.01, 3.39, 0.45], mat.brass, [0.87, 0.21, 0.2]);
  addCylinder(builder, 'Antenna_CrossTipL', 0.12, 0.18, [-1.57, 2.82, 0.24], mat.brass, [1, 0, 0]);
  addCylinder(builder, 'Antenna_CrossTipR', 0.12, 0.18, [-0.27, 2.82, 0.24], mat.brass, [1, 0, 0]);

  const dishNormal = v3Normalize([0.72, 0.16, -0.68]);
  const dishCenter = [0.92, 2.24, 0.24];
  builder.addTube('Dish_Support', [0.82, 1.1, 0.28], [0.82, 2.22, 0.28], 0.055, mat.iron, cylinderGeometry(16));
  builder.addPart('Communications_Dish', 'dish', dishGeometry(), mat.iron, {
    translation: dishCenter,
    rotation: quatFromTo([0, 0, 1], dishNormal),
    scale: [0.58, 0.58, 0.58],
  }, { function: 'directional-communications-dish', doubleSided: true });
  builder.addTube('Dish_FeedHorn', dishCenter, v3Add(dishCenter, v3Scale(dishNormal, 0.48)), 0.025, mat.brass, cylinderGeometry(16));
  addSphere(builder, 'Dish_FeedHead', 0.13, v3Add(dishCenter, v3Scale(dishNormal, 0.5)), mat.brass);

  addBox(builder, 'Junction_Box', [0.58, 0.5, 0.42], [0.52, 1.29, -0.62], mat.iron, undefined, { function: 'cable-junction' });
  addBox(builder, 'Junction_Box_Plate', [0.48, 0.36, 0.025], [0.52, 1.29, -0.842], mat.rust);
  addPolyline(builder, 'Cable_MastToBox', [[-0.92, 1.2, 0.2], [-0.82, 1.08, -0.42], [0.22, 1.06, -0.66], [0.23, 1.28, -0.66]], 0.024, mat.cable);
  addPolyline(builder, 'Cable_DishToBox', [[0.82, 2.0, 0.25], [1.03, 1.6, -0.12], [0.92, 1.08, -0.6], [0.81, 1.28, -0.66]], 0.021, mat.cable);
  addPolyline(builder, 'Cable_ServiceLoop', [[0.2, 1.05, 0.56], [0.45, 0.72, 0.72], [0.92, 0.72, 0.52], [1.08, 1.04, 0.3]], 0.022, mat.cable);

  builder.addSocket('SOCKET_ROOF', [0, 0, 0], { usage: 'place-on-roof', footprintMeters: [2.8, 2.2] });
  builder.addSocket('SOCKET_LIGHT_AMBER', [0, 1.76, 0], { usage: 'optional-engine-light' });
  builder.addSocket('SOCKET_INTERACT', [0.52, 1.3, -0.86], { usage: 'optional-interaction-marker' });
  builder.addPointLight('LIGHT_BeaconAmber', [0, 1.76, 0], [1, 0.28, 0.04], 55, 6);
  return builder;
}

function addGauge(builder, prefix, center, radius, mat, direction = [0, 0, -1]) {
  addCylinder(builder, `${prefix}_Housing`, radius * 2.25, 0.16, center, mat.iron, direction);
  const face = v3Add(center, v3Scale(direction, 0.095));
  addCylinder(builder, `${prefix}_Face`, radius * 1.92, 0.025, face, mat.gauge, direction, { text: 'none' });
  const needleEnd = v3Add(face, [radius * 0.42, radius * 0.28, direction[2] * 0.02]);
  builder.addTube(`${prefix}_Needle`, face, needleEnd, radius * 0.035, mat.iron, cylinderGeometry(16));
  addSphere(builder, `${prefix}_NeedleHub`, radius * 0.16, v3Add(face, v3Scale(direction, 0.025)), mat.brass);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const tick = [
      face[0] + Math.cos(angle) * radius * 0.72,
      face[1] + Math.sin(angle) * radius * 0.72,
      face[2] + direction[2] * 0.02,
    ];
    addBox(builder, `${prefix}_Tick_${i + 1}`, [radius * 0.045, radius * 0.13, 0.018], tick, mat.iron, quatAxisAngle([0, 0, 1], -angle));
  }
}

function addValve(builder, prefix, center, diameter, mat, direction = [0, 0, -1]) {
  addTorus(builder, `${prefix}_Wheel`, diameter, center, mat.brass, direction, 'medium', { function: 'manual-valve' });
  const axisEnd = v3Add(center, v3Scale(direction, 0.16));
  builder.addTube(`${prefix}_Axle`, center, axisEnd, diameter * 0.055, mat.iron, cylinderGeometry(16));
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const end = [
      center[0] + Math.cos(angle) * diameter * 0.42,
      center[1] + Math.sin(angle) * diameter * 0.42,
      center[2],
    ];
    builder.addTube(`${prefix}_Spoke_${i + 1}`, center, end, diameter * 0.028, mat.brass, cylinderGeometry(16));
  }
  addSphere(builder, `${prefix}_Hub`, diameter * 0.18, axisEnd, mat.brass);
}

function buildHomesteadCistern() {
  const builder = new GLBBuilder('HomesteadRecyclingCistern');
  const mat = addMaterials(builder);

  const tankDirection = [1, 0, 0];
  addCylinder(builder, 'Cistern_MainTank', 1.35, 2.35, [0.1, 1.02, 0.08], mat.rust, tankDirection, { function: 'pressurized-water-air-reservoir' });
  addSphere(builder, 'Cistern_EndCap_Left', 1.35, [-1.08, 1.02, 0.08], mat.rust, [0.35, 1, 1]);
  addSphere(builder, 'Cistern_EndCap_Right', 1.35, [1.28, 1.02, 0.08], mat.rust, [0.35, 1, 1]);
  for (const x of [-0.68, 0.78]) addTorus(builder, `Cistern_Band_${x}`, 1.38, [x, 1.02, 0.08], mat.brass, tankDirection, 'thin');

  for (const x of [-0.78, 0.85]) {
    addBox(builder, `Cistern_Cradle_${x}`, [0.22, 0.56, 1.22], [x, 0.48, 0.08], mat.iron);
    addBox(builder, `Cistern_FootFront_${x}`, [0.52, 0.1, 0.48], [x, 0.05, -0.62], mat.iron);
    addBox(builder, `Cistern_FootBack_${x}`, [0.52, 0.1, 0.48], [x, 0.05, 0.78], mat.iron);
    builder.addTube(`Cistern_BraceFront_${x}`, [x, 0.1, -0.62], [x, 0.68, -0.42], 0.045, mat.iron, cylinderGeometry(16));
    builder.addTube(`Cistern_BraceBack_${x}`, [x, 0.1, 0.78], [x, 0.68, 0.58], 0.045, mat.iron, cylinderGeometry(16));
  }

  addCylinder(builder, 'Inspection_HatchOuter', 0.86, 0.12, [1.43, 1.02, 0.08], mat.iron, tankDirection, { function: 'inspection-hatch' });
  addCylinder(builder, 'Inspection_HatchInner', 0.64, 0.14, [1.5, 1.02, 0.08], mat.rust, tankDirection);
  addBox(builder, 'Inspection_HatchHandle', [0.05, 0.34, 0.18], [1.59, 1.02, 0.08], mat.brass);
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    addCylinder(builder, `Inspection_Bolt_${i + 1}`, 0.055, 0.05, [1.51, 1.02 + Math.cos(angle) * 0.36, 0.08 + Math.sin(angle) * 0.36], mat.brass, tankDirection);
  }

  addCylinder(builder, 'Pump_Motor', 0.64, 0.72, [-1.22, 0.48, -0.72], mat.rust, tankDirection, { function: 'recycling-pump' });
  addCylinder(builder, 'Pump_EndHousing', 0.76, 0.18, [-1.56, 0.48, -0.72], mat.iron, tankDirection);
  addBox(builder, 'Pump_Base', [1.0, 0.12, 0.72], [-1.22, 0.12, -0.72], mat.iron);
  addCylinder(builder, 'Filter_Canister', 0.34, 0.72, [-0.38, 0.65, -0.74], mat.iron);
  addCylinder(builder, 'Filter_Glass', 0.27, 0.48, [-0.38, 0.65, -0.74], mat.gauge);
  addBox(builder, 'Manifold_Block', [0.7, 0.48, 0.32], [0.34, 0.67, -0.7], mat.rust);

  addPolyline(builder, 'Pipe_TankToFilter', [[-0.72, 1.48, -0.14], [-0.72, 1.72, -0.48], [-0.38, 1.72, -0.72], [-0.38, 1.02, -0.74]], 0.085, mat.iron);
  addPolyline(builder, 'Pipe_PumpToManifold', [[-0.85, 0.48, -0.72], [-0.68, 0.48, -0.72], [-0.38, 0.34, -0.74], [0.05, 0.34, -0.7]], 0.075, mat.iron);
  addPolyline(builder, 'Pipe_ReturnLoop', [[0.68, 0.68, -0.7], [1.05, 0.68, -0.58], [1.18, 1.18, -0.4], [0.82, 1.48, -0.18]], 0.065, mat.iron);
  addPolyline(builder, 'Pipe_TopIntake', [[-1.1, 1.36, 0.32], [-1.42, 1.66, 0.42], [-1.42, 1.8, 0.82], [-0.76, 1.8, 0.82]], 0.1, mat.iron);

  addGauge(builder, 'Gauge_AirPressure', [-0.3, 1.43, -0.68], 0.25, mat);
  addGauge(builder, 'Gauge_WaterPressure', [0.24, 1.5, -0.68], 0.34, mat);
  addValve(builder, 'Valve_Intake', [-1.68, 0.53, -0.78], 0.52, mat);
  addValve(builder, 'Valve_Return', [0.68, 0.38, -0.88], 0.4, mat);

  for (let i = 0; i < 4; i++) {
    addTorus(builder, `Condensation_Coil_${i + 1}`, 0.35, [0.73, 0.66 + i * 0.15, -0.9], mat.copper, [0, 0, 1], 'thin', { function: 'condensation-coil' });
  }
  builder.addTube('Condensation_Coil_HeaderL', [0.55, 0.64, -0.9], [0.55, 1.14, -0.9], 0.025, mat.copper, cylinderGeometry(16));
  builder.addTube('Condensation_Coil_HeaderR', [0.91, 0.64, -0.9], [0.91, 1.14, -0.9], 0.025, mat.copper, cylinderGeometry(16));

  addCylinder(builder, 'StatusLamp_Base', 0.28, 0.12, [0.72, 1.75, -0.2], mat.brass);
  addCylinder(builder, 'StatusLamp_Amber', 0.22, 0.3, [0.72, 1.94, -0.2], mat.amberCore, [0, 1, 0], { emissive: true });
  addTorus(builder, 'StatusLamp_CageTop', 0.25, [0.72, 2.08, -0.2], mat.iron, [0, 1, 0], 'thin');
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2;
    const x = 0.72 + Math.cos(angle) * 0.115;
    const z = -0.2 + Math.sin(angle) * 0.115;
    builder.addTube(`StatusLamp_CageRib_${i + 1}`, [x, 1.8, z], [x, 2.08, z], 0.012, mat.iron, cylinderGeometry(16));
  }

  addCylinder(builder, 'Service_HatchTop', 0.48, 0.1, [0.18, 1.75, 0.2], mat.iron);
  addTorus(builder, 'Service_HatchLiftEye', 0.22, [0.18, 1.92, 0.2], mat.brass, [0, 0, 1], 'medium');

  builder.addSocket('SOCKET_ROOF', [0, 0, 0], { usage: 'place-on-roof', footprintMeters: [3.4, 2.4] });
  builder.addSocket('SOCKET_LIGHT_AMBER', [0.72, 1.94, -0.2], { usage: 'optional-engine-light' });
  builder.addSocket('SOCKET_INTERACT', [0.24, 1.48, -1.02], { usage: 'optional-interaction-marker' });
  builder.addPointLight('LIGHT_StatusAmber', [0.72, 1.94, -0.2], [1, 0.3, 0.045], 8, 2.2);
  return builder;
}

async function main() {
  const beacon = await buildSaloonBeacon().write('saloon-communications-beacon_v1.glb', {
    assetId: 'saloon-communications-beacon', buildingId: 'hs_saloon', version: 1,
    units: 'meters', upAxis: 'Y', forwardAxis: '-Z', sourceReference: '../../saloon-communications-beacon_v1_1024.png',
  });
  const cistern = await buildHomesteadCistern().write('homestead-recycling-cistern_v1.glb', {
    assetId: 'homestead-recycling-cistern', buildingId: 'hs_homestead', version: 1,
    units: 'meters', upAxis: 'Y', forwardAxis: '-Z', sourceReference: '../../homestead-recycling-cistern_v1_1024.png',
  });
  for (const result of [beacon, cistern]) {
    console.log(`${result.output}: ${result.bytes} bytes, ${result.nodes} nodes, ${result.meshes} meshes`);
  }
}

await main();
