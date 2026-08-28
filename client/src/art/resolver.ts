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
      /** Conditioned 8-way card set (art/characters/cards/, owner contract).
       * Falls back to the flat single card until the manifest loads. */
      kind: 'cardset';
      character: string;
      height: number;
      fallbackUrl: string | null;
      alphaCutOff?: number;
    }
  | {
      kind: 'box';
      size: [number, number, number];
      color: string;
      emissive?: string;
      textureUrl?: string | null;
    }
  | { kind: 'cylinder'; diameter: number; height: number; color: string; emissive?: string }
  | {
      /** Single-view standee from art/placeables/ (props-manifest anchors). */
      kind: 'propcard';
      sprite: string;
      height: number;
      /** Swapped in when hp fraction drops below 0.5 (battle damage). */
      damagedSprite?: string;
      fallback: VisualDef;
    };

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
      // Fallback only — ArtResolver answers placeable/colonist with the real
      // card set. This is what shows if the conditioned art fails to load, and
      // it is a BODY rather than an untextured billboard on purpose: a blank
      // card renders as a flat lit-from-nowhere slab that fights the palette.
      if (key.includes('colonist')) {
        return { kind: 'cylinder', diameter: 0.9, height: 2.2, color: '#6b4f30', emissive: '#c07a34' };
      }
      if (key.includes('turret')) return { kind: 'cylinder', diameter: 1.1, height: 1.6, color: '#8a7a5a', emissive: '#ff9a3d' };
      if (key.includes('med_station')) return { kind: 'cylinder', diameter: 1.4, height: 1.0, color: '#4a6a4a', emissive: '#7dd87d' };
      if (key.includes('dynamite')) return { kind: 'box', size: [0.9, 0.5, 0.9], color: '#a03a2a', emissive: '#ff5a2d' };
      return { kind: 'box', size: [1.2, 0.25, 1.2], color: '#6a6a72', emissive: '#c9762f' }; // spike trap
    }
    return { kind: 'box', size: [1, 1, 1], color: '#888888' };
  }
}

/** Committed-art catalog: conditioned 8-way card sets for heroes/monsters
 * (DEC-026 + owner render contract), flat cutouts as their fallback. */
export class ArtResolver implements VisualResolver {
  private catalog = new Map<string, VisualDef>();

  constructor(base = '/art') {
    const cards = (
      character: string,
      fallback: string,
      height: number,
      alphaCutOff?: number,
    ): VisualDef => ({
      kind: 'cardset',
      character,
      height,
      fallbackUrl: `${base}/${fallback}`,
      alphaCutOff,
    });
    this.catalog.set('hero/gunslinger', cards('gunslinger', 'characters/gunslinger-card_v1.png', 3.0));
    this.catalog.set('hero/rancher', cards('rancher', 'characters/rancher-card_v1.png', 3.0));
    this.catalog.set('hero/sawbones', cards('sawbones', 'characters/sawbones-card_v2.png', 3.1));
    // shambler: painted robe fades at the ground — higher cutoff kills the smudge
    this.catalog.set('monster/shambler', cards('shambler', 'characters/shambler-card_v1.png', 2.7, 0.08));
    this.catalog.set('monster/ravager', cards('ravager', 'characters/ravager-card_v1.png', 2.1));
    this.catalog.set('monster/spitter', cards('spitter', 'characters/spitter-card_v2.png', 2.7));
    this.catalog.set('monster/burrower', cards('burrower', 'characters/burrower-card_v1.png', 2.2));
    this.catalog.set('monster/bull_behemoth', cards('bull-behemoth', 'characters/bull-behemoth-card_v1.png', 4.4));
    // 2.6, not the heroes' 3.0 — and NOT because the colonist is 0.4 shorter.
    // This number is the CARD side; the figure only fills part of it, so what
    // lands on screen is px_height/1024 * height. The colonist painting fills
    // 958px against the gunslinger's 860, so a card height that looks smaller
    // than a hero's still renders taller than one: 2.9 put an ordinary
    // settlement worker at 2.71 against the gunslinger's 2.52. 2.6 gives ~2.43
    // — a civilian who reads a little shorter than everyone armed, which is the
    // point of him. Pinned by the proportion test in colonist-cardset.test.ts.
    this.catalog.set('placeable/colonist', cards('colonist', 'characters/colonist-card_v1.png', 2.6));

    // placeable standees (art/placeables/, asset-track keepers); primitive fallback
    const ph = new PlaceholderResolver();
    const prop = (key: string, sprite: string, height: number, damagedSprite?: string): void => {
      this.catalog.set(key, {
        kind: 'propcard', sprite, height, damagedSprite, fallback: ph.resolve(key),
      });
    };
    // The retired barricade paintings (barricade_v1_1024 + damaged) stay
    // committed and unreferenced.
    prop('placeable/spike_trap', 'spike-trap_v1_1024', 0.9);
    prop('placeable/dynamite_trap', 'dynamite-trap_v1_1024', 0.9);
    prop('placeable/turret', 'turret_v1_1024', 1.9);
    prop('placeable/med_station', 'med-station_v1_1024', 1.7);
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
