// Copies the curated committed-art set from /art into client/public/art so
// Vite can serve it. public/ is gitignored — /art stays the single source.
// Missing files are skipped: no code path may block on an asset existing.
// Standing cards use the DERIVED *-card_* alpha cutouts (art/AUDIT.md A1).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const SRC = path.join(REPO, 'art');
const DEST = path.join(HERE, '../public/art');
const PUBLIC = path.join(HERE, '../public');

// Files that must land at the public ROOT, not under /art — the favicon set
// the browser fetches by fixed path. public/ is gitignored, so these live in
// /art like every other committed asset and are copied out on dev/build.
const ROOT_FILES = [
  'ui/favicon/favicon.svg',
  'ui/favicon/favicon.ico',
  'ui/favicon/apple-touch-icon.png',
  'ui/favicon/favicon-512.png',
];

const MANIFEST = [
  // environment textures (512 + normal/AO)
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
  'textures/hab-block-wall_v1_normal.png',
  'textures/hab-block-wall_v1_ao.png',
  'textures/hab-block-cladding_v1_512.png',
  'textures/hab-block-cladding_v1_normal.png',
  'textures/hab-block-cladding_v1_ao.png',
  'textures/hab-block-roof_v1_512.png',
  'textures/hab-block-roof_v1_normal.png',
  'textures/hab-block-roof_v1_ao.png',
  'textures/colony-decking_v1_512.png',
  'textures/colony-decking_v1_normal.png',
  'textures/colony-decking_v1_ao.png',
  'textures/saloon-planking_v2_512.png',
  'textures/saloon-planking_v2_normal.png',
  'textures/saloon-planking_v2_ao.png',
  // character standing cards (derived alpha cutouts) + portraits
  'characters/gunslinger-card_v1.png',
  'characters/rancher-card_v1.png',
  'characters/sawbones-card_v2.png',
  'characters/colonist-card_v1.png',
  'characters/shambler-card_v1.png',
  'characters/ravager-card_v1.png',
  'characters/spitter-card_v2.png',
  'characters/burrower-card_v1.png',
  'characters/bull-behemoth-card_v1.png',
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
  'ui/title-background_v2_1672x941.png',
  // props / facades (+ derived window emissive masks, art/AUDIT.md)
  'props/saloon-hab-facade_v2_512.png',
  'props/saloon-hab-facade_v2_emissive.png',
  'props/chapel-hab-facade_v1_512.png',
  'props/chapel-hab-facade_v1_emissive.png',
  'props/homestead-hab-facade_v1_512.png',
  'props/homestead-hab-facade_v1_emissive.png',
  'props/lantern-post_v2_1024.png',
  'props/models/rooftop-landmarks/saloon-communications-beacon_v1.glb',
  'props/models/rooftop-landmarks/homestead-recycling-cistern_v1.glb',
  // in-world placement/range UI (asset-track drop #2)
  'ui/world/ghost-valid_v1_256.png',
  'ui/world/ghost-invalid_v1_256.png',
  'ui/world/range-ring_v1_512.png',
  'ui/world/entry-warning_v1_256.png',
  'ui/world/lost-hotspot_v1_256.png',
  // VFX sprite pack
  'vfx/muzzle-flash_v1_256.png',
  'vfx/hit-spark_v1_256.png',
  'vfx/explosion-core_v1_256.png',
  'vfx/explosion-ring_v1_256.png',
  'vfx/heal-pulse_v1_256.png',
  'vfx/slow-ring_v1_256.png',
  'vfx/respawn-ring_v1_256.png',
  'vfx/dust-mote_v1_256.png',
  'vfx/glow-soft_v1_256.png',
  'vfx/acid-glob_v1_256.png',
  'vfx/tracer-round_v1_256.png',
  'vfx/lasso-arc_v1_256.png',
  'vfx/whirl-arc_v1_256.png',
  'vfx/stampede-streak_v1_256.png',
  'vfx/deadeye-beam_v1_256.png',
  'vfx/bulwark-shell_v1_256.png',
  'ui/world/wave-cleared-stamp_v1_256.png',
  'props/breach-mouth_v1_512.png',
  'props/props-manifest.json',
  'placeables/barricade_v1_1024.png',
  'placeables/barricade_v1_1024_normal.png',
  'placeables/barricade-damaged_v1_1024.png',
  'placeables/barricade-damaged_v1_1024_normal.png',
  'placeables/spike-trap_v1_1024.png',
  'placeables/spike-trap_v1_1024_normal.png',
  'placeables/spike-trap-broken_v1_1024.png',
  'placeables/spike-trap-broken_v1_1024_normal.png',
  'placeables/dynamite-trap_v1_1024.png',
  'placeables/dynamite-trap_v1_1024_normal.png',
  'placeables/turret_v1_1024.png',
  'placeables/turret_v1_1024_normal.png',
  'placeables/med-station_v1_1024.png',
  'placeables/med-station_v1_1024_normal.png',
  'placeables/spawn-marker_v1_1024.png',
  'placeables/spawn-marker_v1_1024_normal.png',
  'props/breach-mouth_v1_1024_normal.png',
  'props/saloon-hab-facade_v2_emissive_inhabited.png',
  'props/chapel-hab-facade_v1_emissive_inhabited.png',
  'props/homestead-hab-facade_v1_emissive_inhabited.png',
  'textures/window-strip_v1_emissive_inhabited.png',
  // skyline window band + anti-tiling maps
  'textures/window-strip_v1_1024x256.png',
  'textures/window-strip_v1_emissive.png',
  'textures/macro-variation_v1_1024.png',
  // township tile set (06 brief — will warn-missing until the Comfy agent lands them)
  'textures/carved-home-wall_v1_512.png',
  'textures/carved-home-wall_v1_normal.png',
  'textures/carved-home-wall_v1_ao.png',
  'textures/stacked-masonry-wall_v1_512.png',
  'textures/stacked-masonry-wall_v1_normal.png',
  'textures/stacked-masonry-wall_v1_ao.png',
  'textures/township-lintel-wall_v1_512.png',
  'textures/township-lintel-wall_v1_normal.png',
  'textures/township-lintel-wall_v1_ao.png',
  'textures/stone-stairs_v1_512.png',
  'textures/stone-stairs_v1_normal.png',
  'textures/stone-stairs_v1_ao.png',
  'textures/bridge-planks_v1_512.png',
  'textures/bridge-planks_v1_normal.png',
  'textures/bridge-planks_v1_ao.png',
  'textures/bazaar-awning_v1_512.png',
  'textures/bazaar-awning_v1_normal.png',
  'textures/bazaar-awning_v1_ao.png',
  'textures/depot-door_v1_512.png',
  'textures/depot-door_v1_normal.png',
  'textures/depot-door_v1_ao.png',
  'textures/flat-rock-roof_v1_512.png',
  'textures/flat-rock-roof_v1_normal.png',
  'textures/flat-rock-roof_v1_ao.png',
  'textures/detail-noise_v1_512.png',
  // generated building-surface refresh
  'textures/hab-wall-base_v2_512.png',
  'textures/flat-hab-roof_v2_512.png',
  'textures/hab-window-wall_v2_512.png',
  // facade sprite normals
  'props/saloon-hab-facade_v2_1024_normal.png',
  'props/chapel-hab-facade_v1_1024_normal.png',
  'props/homestead-hab-facade_v1_1024_normal.png',
  'props/string-lights_v2_1344x512.png',
  'props/antenna-mast_v2_1024.png',
  'props/barrel-cluster_v1_1024.png',
  'props/water-tower_v1_1024.png',
  // recorded combat SFX (art/tools/build_sfx.py, CC0 — art/audio/CREDITS.md);
  // a missing clip just means that cue stays on its synth patch
  'audio/hero-sawbones-crunch_v1.wav',
  'audio/monster-death-shambler_v1_a.wav',
  'audio/monster-death-shambler_v1_b.wav',
  'audio/monster-death-shambler_v1_c.wav',
  'audio/monster-death-ravager_v1_a.wav',
  'audio/monster-death-ravager_v1_b.wav',
  'audio/monster-death-spitter_v1.wav',
  'audio/monster-death-burrower_v1.wav',
  'audio/monster-death-behemoth_v1.wav',
];

// Conditioned character card sets (owner contract): copy the whole tree.
const CARDS_SRC = path.join(SRC, 'characters/cards');
if (fs.existsSync(CARDS_SRC)) {
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const sp = path.join(dir, e.name);
      if (e.isDirectory()) walk(sp);
      else if (!e.name.endsWith('_depth.png')) {
        // _depth.png sidecars are a BUILD input (build_card_depth.py -> the
        // card builders' relief maths); the engine never loads them.
        const rel = path.relative(SRC, sp);
        const dp = path.join(DEST, rel);
        fs.mkdirSync(path.dirname(dp), { recursive: true });
        if (!fs.existsSync(dp) || fs.statSync(dp).mtimeMs < fs.statSync(sp).mtimeMs) {
          fs.copyFileSync(sp, dp);
        }
      }
    }
  };
  walk(CARDS_SRC);
  console.log('sync-art: character card sets synced');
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
  fs.copyFileSync(src, dest);
  copied++;
}
for (const rel of ROOT_FILES) {
  const src = path.join(SRC, rel);
  const dest = path.join(PUBLIC, path.basename(rel));
  if (!fs.existsSync(src)) {
    console.warn(`sync-art: missing ${rel} (favicon falls back to the browser default)`);
    missing++;
    continue;
  }
  const srcStat = fs.statSync(src);
  if (fs.existsSync(dest) && fs.statSync(dest).mtimeMs >= srcStat.mtimeMs) continue;
  fs.copyFileSync(src, dest);
  copied++;
}

console.log(`sync-art: ${copied} copied, ${missing} missing, ${MANIFEST.length + ROOT_FILES.length} total`);
