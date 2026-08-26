// Placeable/prop sprite library (art/placeables/ + art/props/props-manifest.json):
// single-view standee cards with feet anchors and sprite normals, same render
// contract as the character cards. Falls back silently when assets are absent.

import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Scene } from '@babylonjs/core/scene';

interface PropSpec {
  kind: string;
  feet_y: number;
  bbox: [number, number, number, number];
}

export interface LoadedProp {
  diffuse: Texture;
  normal: Texture | null;
  aspect: number;
}

const CANVAS = 1024;

export class PropCardLibrary {
  private manifest: Record<string, PropSpec> | null = null;
  private cache = new Map<string, LoadedProp>();
  ready = false;

  constructor(private readonly scene: Scene) {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const res = await fetch('/art/props/props-manifest.json');
      if (!res.ok) return;
      this.manifest = (await res.json()) as Record<string, PropSpec>;
      this.ready = true;
    } catch {
      // no manifest: primitive placeholders stay in charge
    }
  }

  has(sprite: string): boolean {
    return this.ready && !!this.manifest?.[sprite];
  }

  view(sprite: string, dir: 'placeables' | 'props' = 'placeables'): LoadedProp | null {
    const spec = this.manifest?.[sprite];
    if (!spec) return null;
    const cached = this.cache.get(sprite);
    if (cached) return cached;
    const [x0, y0, x1] = spec.bbox;
    const y1 = spec.feet_y;
    const crop = (tex: Texture): void => {
      tex.hasAlpha = true;
      tex.uOffset = x0 / CANVAS;
      tex.uScale = (x1 - x0) / CANVAS;
      tex.vOffset = 1 - y1 / CANVAS;
      tex.vScale = (y1 - y0) / CANVAS;
    };
    const diffuse = new Texture(`/art/${dir}/${sprite}.png`, this.scene);
    crop(diffuse);
    const normal = new Texture(
      `/art/${dir}/${sprite}_normal.png`,
      this.scene,
      undefined, undefined, undefined, undefined,
      () => { /* missing normal: flat-lit card, never blocks */ },
    );
    crop(normal);
    const loaded: LoadedProp = { diffuse, normal, aspect: (x1 - x0) / Math.max(1, y1 - y0) };
    this.cache.set(sprite, loaded);
    return loaded;
  }
}
