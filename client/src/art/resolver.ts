// Swappable visual resolver seam (BOARD rule 4): every visual loads through
// here. The placeholder resolver answers EVERY key with a primitive, so no
// code path ever blocks on an asset existing; the art resolver is chained in
// front and answers only for assets it registers.

export type VisualDef =
  | {
      kind: 'billboard';
      url: string | null;
      /** World height of the standing card. */
      height: number;
      tint: string;
    }
  | {
      kind: 'box';
      size: [number, number, number];
      color: string;
      emissive?: string;
      textureUrl?: string | null;
    }
  | { kind: 'cylinder'; diameter: number; height: number; color: string; emissive?: string };

export interface VisualResolver {
  resolve(key: string): VisualDef | null;
}

/** Answers every entity key with an untextured primitive. Always last in the chain. */
export class PlaceholderResolver implements VisualResolver {
  resolve(key: string): VisualDef {
    if (key.startsWith('hero/')) {
      return { kind: 'billboard', url: null, height: 2.2, tint: '#e8a33d' };
    }
    if (key.startsWith('monster/')) {
      const big = key.includes('bull_behemoth');
      return { kind: 'billboard', url: null, height: big ? 3.4 : 2.0, tint: '#b04030' };
    }
    if (key.startsWith('placeable/')) {
      if (key.includes('barricade')) return { kind: 'box', size: [2.2, 1.2, 0.5], color: '#7a5a33' };
      if (key.includes('turret')) return { kind: 'cylinder', diameter: 1.1, height: 1.6, color: '#8a7a5a', emissive: '#ff9a3d' };
      if (key.includes('med_station')) return { kind: 'cylinder', diameter: 1.4, height: 1.0, color: '#4a6a4a', emissive: '#7dd87d' };
      if (key.includes('dynamite')) return { kind: 'box', size: [0.9, 0.5, 0.9], color: '#a03a2a', emissive: '#ff5a2d' };
      return { kind: 'box', size: [1.2, 0.25, 1.2], color: '#6a6a72', emissive: '#c9762f' }; // spike trap
    }
    return { kind: 'box', size: [1, 1, 1], color: '#888888' };
  }
}

/** Committed-art catalog: standing cards for heroes/monsters (DEC-026). */
export class ArtResolver implements VisualResolver {
  private catalog = new Map<string, VisualDef>();

  constructor(base = '/art') {
    const card = (url: string, height: number): VisualDef => ({
      kind: 'billboard',
      url: `${base}/${url}`,
      height,
      tint: '#ffffff',
    });
    this.catalog.set('hero/gunslinger', card('characters/gunslinger-canon_v1.png', 2.4));
    this.catalog.set('hero/rancher', card('characters/rancher-canon_v1.png', 2.4));
    this.catalog.set('hero/sawbones', card('characters/sawbones-canon_v2.png', 2.5));
    this.catalog.set('monster/shambler', card('characters/shambler-canon_v1.png', 2.1));
    this.catalog.set('monster/ravager', card('characters/ravager-canon_v1.png', 1.7));
    this.catalog.set('monster/spitter', card('characters/spitter-canon_v1.png', 2.1));
    this.catalog.set('monster/burrower', card('characters/burrower-canon_v1.png', 1.8));
    this.catalog.set('monster/bull_behemoth', card('characters/bull-behemoth-canon_v1.png', 3.6));
  }

  resolve(key: string): VisualDef | null {
    return this.catalog.get(key) ?? null;
  }
}

/** First resolver that answers wins; placeholder answers everything. */
export class ChainResolver implements VisualResolver {
  constructor(private readonly chain: VisualResolver[]) {}
  resolve(key: string): VisualDef {
    for (const r of this.chain) {
      const def = r.resolve(key);
      if (def) return def;
    }
    throw new Error(`unresolvable visual key ${key} — placeholder must answer everything`);
  }
}
