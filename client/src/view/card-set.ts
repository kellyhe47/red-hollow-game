// Conditioned character card sets (owner render contract): per-view textures
// with feet-row pivots, sprite normal maps, and an 8-way facing map — loaded
// from art/characters/cards/manifest.json. Never blocks: callers fall back to
// the flat single-card path until the library is ready (or forever if absent).

import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';

export interface CardViewSpec {
  feet_y: number;
  bbox: [number, number, number, number];
  px_height: number;
  source: string;
  mirrored_from?: string;
}

export type FacingSector = 'E' | 'NE' | 'N' | 'NW' | 'W' | 'SW' | 'S' | 'SE';

interface CharacterEntry {
  views: Record<string, CardViewSpec>;
  facing_map: Record<FacingSector, string>;
}

export interface LoadedView {
  diffuse: Texture;
  normal: Texture | null;
  /** world width per 1 world height (from the cropped bbox aspect). */
  aspect: number;
  spec: CardViewSpec;
}

const CANVAS = 1024;

export class CardLibrary {
  private manifest: Record<string, CharacterEntry> | null = null;
  private textures = new Map<string, LoadedView>();
  ready = false;

  constructor(
    private readonly scene: Scene,
    base = '/art/characters/cards',
  ) {
    void this.load(base);
  }

  private base = '/art/characters/cards';

  private async load(base: string): Promise<void> {
    this.base = base;
    try {
      const res = await fetch(`${base}/manifest.json`);
      if (!res.ok) return;
      const raw = (await res.json()) as Record<string, Record<string, unknown>>;
      this.manifest = {};
      for (const [char, entry] of Object.entries(raw)) {
        const { facing_map, ...views } = entry as {
          facing_map: Record<FacingSector, string>;
        } & Record<string, CardViewSpec>;
        this.manifest[char] = { views: views as Record<string, CardViewSpec>, facing_map };
      }
      this.ready = true;
    } catch {
      // no card sets available — flat single-card fallback stays in charge
    }
  }

  has(character: string): boolean {
    return this.ready && !!this.manifest?.[character];
  }

  facingMap(character: string): Record<FacingSector, string> | null {
    return this.manifest?.[character]?.facing_map ?? null;
  }

  /** Load (and cache) one view's textures with the bbox crop applied.
   * The crop bottom is the FEET row — the plane's bottom edge IS the feet. */
  view(character: string, viewName: string): LoadedView | null {
    const spec = this.manifest?.[character]?.views[viewName];
    if (!spec) return null;
    const key = `${character}/${viewName}`;
    const cached = this.textures.get(key);
    if (cached) return cached;

    const [x0, y0, x1] = spec.bbox;
    const y1 = spec.feet_y; // bottom of the visible span = feet
    const applyCrop = (tex: Texture): void => {
      tex.hasAlpha = true;
      tex.uOffset = x0 / CANVAS;
      tex.uScale = (x1 - x0) / CANVAS;
      tex.vOffset = 1 - y1 / CANVAS;
      tex.vScale = (y1 - y0) / CANVAS;
    };
    const diffuse = new Texture(`${this.base}/${character}/${viewName}.png`, this.scene);
    applyCrop(diffuse);
    const normal = new Texture(
      `${this.base}/${character}/${viewName}_normal.png`,
      this.scene,
      undefined,
      undefined,
      undefined,
      undefined,
      () => {
        // missing normal map: card still renders, just without relight volume
      },
    );
    applyCrop(normal);
    const loaded: LoadedView = {
      diffuse,
      normal,
      aspect: (x1 - x0) / Math.max(1, y1 - y0),
      spec,
    };
    this.textures.set(key, loaded);
    return loaded;
  }
}

const SECTORS: FacingSector[] = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];

export function sectorForAngle(angle: number): FacingSector {
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return SECTORS[idx]!;
}

export function sectorCenter(sector: FacingSector): number {
  return SECTORS.indexOf(sector) * (Math.PI / 4);
}

/** Sector switch with hysteresis (~10°) so facing doesn't flicker. */
export function updateSector(current: FacingSector | null, angle: number): FacingSector {
  if (current === null) return sectorForAngle(angle);
  const center = sectorCenter(current);
  let diff = Math.abs(angle - center);
  while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
  const HALF_SECTOR = Math.PI / 8; // 22.5°
  const HYSTERESIS = (10 * Math.PI) / 180;
  return diff > HALF_SECTOR + HYSTERESIS ? sectorForAngle(angle) : current;
}
