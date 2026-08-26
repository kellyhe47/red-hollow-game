// Copies the curated committed-art set from /art into client/public/art so
// Vite can serve it. public/ is gitignored — /art stays the single source.
// Missing files are skipped: no code path may block on an asset existing.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const SRC = path.join(REPO, 'art');
const DEST = path.join(HERE, '../public/art');

const MANIFEST = [
  // environment textures (512 + normal/AO where present)
  'textures/cavern-ground_v1_512.png',
  'textures/cavern-ground_v1_normal.png',
  'textures/cavern-ground_v1_ao.png',
  'textures/cracked-soil_v1_512.png',
  'textures/cracked-soil_v1_normal.png',
  'textures/cracked-soil_v1_ao.png',
  'textures/street-dirt_v2_512.png',
  'textures/street-dirt_v2_normal.png',
  'textures/street-dirt_v2_ao.png',
  'textures/gravel-border_v1_512.png',
  'textures/gravel-border_v1_normal.png',
  'textures/gravel-border_v1_ao.png',
  'textures/metal-floor-plate_v2_512.png',
  'textures/metal-floor-plate_v2_normal.png',
  'textures/metal-floor-plate_v2_ao.png',
  'textures/colony-wall_v1_512.png',
  'textures/colony-wall_v1_normal.png',
  'textures/colony-wall_v1_ao.png',
  'textures/sandstone-wall_v1_512.png',
  'textures/sandstone-wall_v1_normal.png',
  'textures/sandstone-wall_v1_ao.png',
  'textures/hab-block-wall_v1_512.png',
  'textures/hab-block-cladding_v1_512.png',
  'textures/hab-block-roof_v1_512.png',
  'textures/colony-decking_v1_512.png',
  'textures/saloon-planking_v1_512.png',
  // character standing cards + portraits
  'characters/gunslinger-canon_v1.png',
  'characters/rancher-canon_v1.png',
  'characters/sawbones-canon_v2.png',
  'characters/shambler-canon_v1.png',
  'characters/ravager-canon_v1.png',
  'characters/spitter-canon_v1.png',
  'characters/burrower-canon_v1.png',
  'characters/bull-behemoth-canon_v1.png',
  'characters/gunslinger-portrait_v1_512.png',
  'characters/rancher-portrait_v1_512.png',
  'characters/sawbones-portrait_v2_512.png',
  // item/ability/state icons (256)
  'icons/wooden-barricade_v1_256.png',
  'icons/spike-trap_v1_256.png',
  'icons/dynamite-trap_v1_256.png',
  'icons/auto-turret_v1_256.png',
  'icons/med-station_v1_256.png',
  'icons/scrip-coin_v1_256.png',
  'icons/civilian_v1_256.png',
  'icons/wave-skull_v1_256.png',
  'icons/xp-vial_v1_256.png',
  'icons/skill-star_v1_256.png',
  'icons/sell-tag_v1_256.png',
  'icons/breach-warning_v1_256.png',
  'icons/hotspot-shield_v1_256.png',
  'icons/state-cooldown_v1_256.png',
  'icons/state-locked_v1_256.png',
  'icons/state-respawn_v1_256.png',
  'icons/state-slow_v1_256.png',
  'icons/gs-revolver-shot_v1_256.png',
  'icons/gs-fan-hammer_v1_256.png',
  'icons/gs-deadeye_v1_256.png',
  'icons/rn-shotgun-blast_v1_256.png',
  'icons/rn-lasso_v1_256.png',
  'icons/rn-stampede_v1_256.png',
  'icons/sb-saw-cleave_v1_256.png',
  'icons/sb-whirl_v1_256.png',
  'icons/sb-bulwark_v1_256.png',
  // UI chrome
  'ui/button-normal_v1_320x96.png',
  'ui/button-hover_v1_320x96.png',
  'ui/button-pressed_v1_320x96.png',
  'ui/dialog-panel_v2_800x600.png',
  'ui/hud-topbar_v1_1920x120.png',
  'ui/shop-bar_v1_1200x160.png',
  'ui/slot-frame_v2_96x96.png',
  'ui/slot-frame-locked_v1_96x96.png',
  'ui/hp-bar-frame_v1_320x32.png',
  'ui/hp-bar-fill_v1_320x32.png',
  'ui/xp-bar-frame_v1_480x24.png',
  'ui/xp-bar-fill_v1_480x24.png',
  'ui/wave-banner_v3_800x200.png',
  'ui/defeat-banner_v3_1000x400.png',
  'ui/toast-banner_v2_640x96.png',
  'ui/spawn-banner_v2_256x256.png',
  'ui/levelup-card_v1_360x480.png',
  'ui/crosshair_v1_64x64.png',
  'ui/cursor_v1_64x64.png',
  // props / facades
  'props/saloon-hab-facade_v2_512.png',
  'props/chapel-hab-facade_v1_512.png',
  'props/homestead-hab-facade_v1_512.png',
  'props/lantern-post_v2_1024.png',
  'props/string-lights_v2_1344x512.png',
  'props/antenna-mast_v2_1024.png',
  'props/barrel-cluster_v1_1024.png',
  'props/water-tower_v1_1024.png',
];

// Canon standing cards ship as RGB paintings on a smooth light backdrop
// (no alpha). Key the backdrop out here — row-adaptive background estimate
// from the edge columns, alpha by color distance — so the cards billboard
// cleanly (DEC-026). Committed originals are never modified.
function keyCard(srcBuf) {
  const png = PNG.sync.read(srcBuf);
  const { width, height, data } = png;
  const edge = 8;
  for (let y = 0; y < height; y++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (const x of [...Array(edge).keys(), ...Array.from({ length: edge }, (_, i) => width - 1 - i)]) {
      const i = (y * width + x) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
    r /= n; g /= n; b /= n;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const d = Math.hypot(data[i] - r, data[i + 1] - g, data[i + 2] - b);
      const t = Math.min(1, Math.max(0, (d - 16) / 30));
      data[i + 3] = Math.round(255 * t * t * (3 - 2 * t)); // smoothstep
    }
  }
  return PNG.sync.write(png);
}

let copied = 0;
let missing = 0;
for (const rel of MANIFEST) {
  const src = path.join(SRC, rel);
  const dest = path.join(DEST, rel);
  if (!fs.existsSync(src)) {
    console.warn(`sync-art: missing ${rel} (placeholder path will cover it)`);
    missing++;
    continue;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const srcStat = fs.statSync(src);
  if (fs.existsSync(dest) && fs.statSync(dest).mtimeMs >= srcStat.mtimeMs) continue;
  if (rel.includes('-canon_')) {
    fs.writeFileSync(dest, keyCard(fs.readFileSync(src)));
  } else {
    fs.copyFileSync(src, dest);
  }
  copied++;
}
console.log(`sync-art: ${copied} copied, ${missing} missing, ${MANIFEST.length} total`);
