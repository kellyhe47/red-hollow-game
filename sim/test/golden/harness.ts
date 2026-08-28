// Golden-fixture harness: builds a MatchSim from a fixture's `given`, maps
// `when.operation` onto the production command surface, and returns the four
// observation surfaces canonicalized per eval/golden-manifest.json.
// The adapter never mutates eval/golden.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  HEROES,
  MONSTERS,
  MatchSim,
  MemoryLeaderboardStore,
  MemoryProfileStore,
  type CommandOutcome,
  type HeroClass,
  type MonsterType,
  type SimConfig,
  type Vec2,
} from '../../src/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, '../../..');
export const GOLDEN_DIR = path.join(REPO_ROOT, 'eval', 'golden');
const MANIFEST = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'eval', 'golden-manifest.json'), 'utf8'),
);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export function loadFixtures(): Json[] {
  return fs
    .readdirSync(GOLDEN_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(GOLDEN_DIR, f), 'utf8')));
}

const CONFIG_KEY_MAP: Record<string, keyof SimConfig> = {
  defender_aggro_radius: 'defenderAggroRadius',
  defender_retaliation_seconds: 'defenderRetaliationSeconds',
  spawn_batch_size: 'spawnBatchSize',
  monster_tier_waves: 'monsterTierWaves',
  monster_tier_hp_growth: 'monsterTierHpGrowth',
  monster_tier_damage_growth: 'monsterTierDamageGrowth',
  planning_duration_seconds: 'planningDurationSeconds',
  first_wave_planning_seconds: 'firstWavePlanningSeconds',
  respawn_delay_seconds: 'respawnDelaySeconds',
  sell_refund_ratio: 'sellRefundRatio',
  max_ability_rank: 'maxAbilityRank',
};

function mapConfig(configuration: Json): Partial<SimConfig> {
  const out: Partial<SimConfig> = {};
  for (const [key, value] of Object.entries(configuration ?? {})) {
    const mapped = CONFIG_KEY_MAP[key];
    if (mapped && typeof value === 'number') {
      (out as Json)[mapped] = value;
    }
    // Expression strings (e.g. "ceil(damage/10)") and values that restate
    // catalog constants (lasso_slow_multiplier, sawbones_damage_reduction,
    // friendly_fire:false) document the rule; the sim implements it.
  }
  return out;
}

export interface BuiltFixture {
  sim: MatchSim;
  dispatch: () => CommandOutcome;
}

export function buildFixture(fixture: Json): BuiltFixture {
  const given = fixture.given ?? {};
  const inputs = given.inputs ?? {};
  const pre = given.preexisting_state ?? {};

  const leaderboardStore = new MemoryLeaderboardStore(pre.leaderboard ?? []);
  const profileStore = new MemoryProfileStore();

  const sim = new MatchSim({
    config: mapConfig(given.configuration),
    profileStore,
    leaderboardStore,
  });
  const st = sim.state;

  // Clock: fixtures express time as seconds of sim_elapsed.
  st.simElapsed = given.clock?.sim_elapsed ?? 0;

  // Match phase/status. Fixtures run mid-combat unless stated otherwise.
  const phase = pre.match?.phase ?? pre.match?.status ?? 'combat';
  st.phase = phase;
  st.status = pre.match?.status ?? phase;
  st.planningStartedAt = 0;

  if (pre.team?.scrip !== undefined) st.team.scrip = pre.team.scrip;
  if (pre.wave) {
    st.wave.number = pre.wave.number ?? st.wave.number;
    st.wave.livingMonsterIds = [...(pre.wave.living_monster_ids ?? [])];
    for (const id of st.wave.livingMonsterIds) addMonster(sim, { id, type: 'shambler' });
  }
  for (const p of pre.players ?? []) {
    st.players.set(p.id, {
      id: p.id,
      callsign: p.callsign ?? p.id,
      accountId: p.account_id ?? `acct_${p.id}`,
      heroClass: null,
      ready: p.ready ?? false,
      connected: p.connected ?? true,
    });
  }

  // ---- inputs ----
  if (inputs.monster) addMonster(sim, inputs.monster);
  for (const m of inputs.monsters ?? []) addMonster(sim, m);
  for (const c of inputs.candidates ?? []) {
    if (c.kind === 'hero') addHero(sim, c);
    else if (c.kind === 'hotspot') addHotspot(sim, c);
  }
  for (const d of inputs.defenders ?? []) addPlaceable(sim, d);
  for (const h of inputs.hotspots ?? []) addHotspot(sim, h);
  if (inputs.hero) addHero(sim, inputs.hero);
  if (inputs.placeable) addPlaceable(sim, inputs.placeable);
  if (inputs.defender) addPlaceable(sim, inputs.defender);
  if (inputs.profile) {
    st.profiles.set(inputs.profile.account_id, {
      accountId: inputs.profile.account_id,
      lifetimeXp: inputs.profile.lifetime_xp ?? 0,
      level: inputs.profile.level ?? 1,
      skillPoints: inputs.profile.skill_points ?? 0,
      abilities: { Q: inputs.profile.abilities?.Q ?? 0, E: inputs.profile.abilities?.E ?? 0 },
    });
    if (inputs.profile.hero_id) {
      addHero(sim, { id: inputs.profile.hero_id });
      const hero = st.heroes.get(inputs.profile.hero_id)!;
      hero.accountId = inputs.profile.account_id;
    }
  }
  if (inputs.attack) {
    const a = inputs.attack;
    if (a.attacker_type && !st.monsters.has(a.attacker_id)) {
      addMonster(sim, { id: a.attacker_id, type: a.attacker_type, damage: a.damage });
    }
    if (a.attacker_class && !st.heroes.has(a.attacker_id)) {
      addHero(sim, { id: a.attacker_id, class: a.attacker_class });
    }
  }
  for (const e of inputs.entities_on_line ?? []) {
    if (e.kind === 'hero') addHero(sim, e);
    else if (e.kind === 'monster') addMonster(sim, e);
    else addPlaceable(sim, { ...e, type: e.kind });
  }
  if (inputs.kill) {
    const k = inputs.kill;
    if (!st.monsters.has(k.monster_id)) addMonster(sim, { id: k.monster_id, type: k.monster_type });
    const m = st.monsters.get(k.monster_id)!;
    if (k.monster_type) m.type = k.monster_type;
    if (k.bounty !== undefined) m.bounty = k.bounty;
    else m.bounty = MONSTERS[m.type].bounty;
  }
  for (const p of inputs.players ?? []) {
    st.players.set(p.id, {
      id: p.id,
      callsign: p.callsign ?? p.id,
      accountId: `acct_${p.callsign ?? p.id}`,
      heroClass: null,
      ready: false,
      connected: true,
    });
  }

  // Status effects attach after entities exist.
  for (const [entityId, effects] of Object.entries(pre.status_effects ?? {})) {
    const m = st.monsters.get(entityId);
    if (m) m.statusEffects = JSON.parse(JSON.stringify(effects));
    const h = st.heroes.get(entityId);
    if (h) h.statusEffects = JSON.parse(JSON.stringify(effects));
  }

  const op = fixture.when.operation as string;
  const dispatch = (): CommandOutcome => {
    switch (op) {
      case 'select_target':
        return sim.selectTarget(inputs.monster.id);
      case 'apply_hotspot_attack':
        return sim.applyHotspotAttack({
          attackerId: inputs.attack.attacker_id,
          damage: inputs.attack.damage,
          targetId: inputs.attack.target_id,
        });
      case 'record_monster_kill':
        return sim.recordMonsterKill({
          monsterId: inputs.kill.monster_id,
          killerHeroId: inputs.kill.killer_hero_id ?? null,
        });
      case 'begin_planning_phase':
        return sim.beginPlanningPhase();
      case 'set_player_ready':
        return sim.setPlayerReady(inputs.ready.player_id);
      case 'purchase_placement':
        return sim.purchasePlacement({
          playerId: inputs.purchase.player_id,
          placeableType: inputs.purchase.placeable_type,
          pos: inputs.purchase.pos,
          zoneValid: inputs.purchase.zone === 'valid',
        });
      case 'sell_placement':
        return sim.sellPlacement({
          playerId: inputs.sell.player_id,
          placeableId: inputs.sell.placeable_id,
        });
      case 'apply_ability':
        return sim.applyAbility({
          casterId: inputs.ability.caster_id,
          ability: inputs.ability.ability,
          targetId: inputs.ability.target_id,
        });
      case 'tick_status_effects':
        return sim.tickStatusEffects();
      case 'apply_hero_damage':
        return sim.applyHeroDamage({
          attackerId: inputs.attack.attacker_id,
          damage: inputs.attack.damage,
          targetId: inputs.attack.target_id,
        });
      case 'award_kill_xp':
        return sim.awardKillXp({
          heroId: inputs.kill.killer_hero_id,
          accountId: inputs.profile.account_id,
          bounty: inputs.kill.bounty,
        });
      case 'spend_skill_point':
        return sim.spendSkillPoint({
          accountId: inputs.spend.account_id,
          heroId: inputs.spend.hero_id,
          choice: inputs.spend.choice,
        });
      case 'trigger_placeable':
        return sim.triggerPlaceable({
          placeableId: inputs.crossing.placeable_id,
          monsterId: inputs.crossing.monster_id,
        });
      case 'defender_tick':
        return sim.defenderTick(inputs.defender.id);
      case 'try_monster_attack':
        return sim.tryMonsterAttack(inputs.monster.id);
      case 'tick_med_stations':
        return sim.tickMedStations(inputs.dt);
      case 'move_defenders':
        return sim.moveDefenders(inputs.dt);
      case 'spawn_wave':
        return sim.spawnWave();
      case 'resolve_hero_attack':
        return sim.resolveHeroAttack({
          attackerId: inputs.attack.attacker_id,
          damage: inputs.attack.damage,
          entitiesOnLine: (inputs.entities_on_line ?? []).map((e: Json) => e.id),
        });
      case 'record_defeat_to_leaderboard':
        return sim.recordDefeatToLeaderboard({
          partyName: inputs.party_name,
          playerIds: (inputs.players ?? []).map((p: Json) => p.id),
        });
      default:
        throw new Error(`Unknown fixture operation: ${op}`);
    }
  };

  return { sim, dispatch };
}

function addMonster(sim: MatchSim, m: Json): void {
  const type: MonsterType = m.type ?? 'shambler';
  const spec = MONSTERS[type];
  const existing = sim.state.monsters.get(m.id);
  if (existing) {
    if (m.type) existing.type = type;
    if (m.pos) existing.pos = m.pos as Vec2;
    if (m.hp !== undefined) existing.hp = m.hp;
    if (m.alive !== undefined) existing.alive = m.alive;
    if (m.damage !== undefined) existing.damage = m.damage;
    if (m.base_speed !== undefined) existing.baseSpeed = m.base_speed;
    if (m.current_speed !== undefined) existing.currentSpeed = m.current_speed;
    if (m.last_shot_by !== undefined) existing.lastShotByDefenderId = m.last_shot_by;
    if (m.last_shot_at !== undefined) existing.lastShotByDefenderAt = m.last_shot_at;
    return;
  }
  sim.state.monsters.set(m.id, {
    id: m.id,
    type,
    pos: (m.pos ?? [0, 0]) as Vec2,
    hp: m.hp ?? spec.hp,
    maxHp: spec.hp,
    alive: m.alive ?? true,
    damage: m.damage ?? spec.damage,
    bounty: m.bounty ?? spec.bounty,
    baseSpeed: m.base_speed ?? spec.speed,
    currentSpeed: m.current_speed ?? m.base_speed ?? spec.speed,
    targetId: m.target_id ?? null,
    statusEffects: [],
    lastAttackAt: null,
    lastCreditPlayerId: null,
    lastShotByDefenderId: m.last_shot_by ?? null,
    lastShotByDefenderAt: m.last_shot_at ?? null,
  });
}

function addHero(sim: MatchSim, h: Json): void {
  if (sim.state.heroes.has(h.id)) return;
  const heroClass: HeroClass = h.class ?? 'gunslinger';
  const spec = HEROES[heroClass];
  sim.state.heroes.set(h.id, {
    id: h.id,
    playerId: h.player_id ?? h.id,
    accountId: h.account_id ?? `acct_${h.id}`,
    heroClass,
    pos: (h.pos ?? [0, 0]) as Vec2,
    hp: h.hp ?? spec.maxHp,
    maxHp: h.max_hp ?? spec.maxHp,
    alive: h.alive ?? true,
    respawnAt: null,
    facing: 0,
    lastDamagedAt: null,
    basicAttackCounter: 0,
    abilities: { Q: 0, E: 0 },
    cooldownUntil: { Q: 0, E: 0 },
    statusEffects: [],
    lastBasicAttackAt: null,
  });
}

function addHotspot(sim: MatchSim, h: Json): void {
  sim.state.hotspots.set(h.id, {
    id: h.id,
    pos: (h.pos ?? [0, 0]) as Vec2,
    civilians: h.civilians ?? 0,
  });
}

function addPlaceable(sim: MatchSim, p: Json): void {
  if (sim.state.placeables.has(p.id)) return;
  sim.state.placeables.set(p.id, {
    id: p.id,
    type: p.type,
    pos: (p.pos ?? [0, 0]) as Vec2,
    exists: true,
    purchaseCost: p.purchase_cost ?? 0,
    placedBy: p.placed_by ?? '',
    hp: p.hp ?? null,
    maxHp: p.max_hp ?? p.hp ?? null,
    triggersRemaining: p.triggers_remaining ?? null,
    budgetRemaining: p.budget_remaining ?? null,
    budgetMax: p.budget_max ?? p.budget_remaining ?? null,
    placementPos: (p.placement_pos ?? p.pos ?? [0, 0]) as Vec2,
    lastFiredAt: p.last_fired_at ?? null,
  });
}

// ---- canonicalization (per eval/golden-manifest.json) ----------------------

type SortSpec = { path: string; sort_by: string[] };

function sortByKeys(list: Json[], keys: string[]): Json[] {
  return [...list].sort((a, b) => {
    for (const k of keys) {
      const av = a?.[k];
      const bv = b?.[k];
      if (av === bv) continue;
      if (av === undefined || av === null) return -1;
      if (bv === undefined || bv === null) return 1;
      if (av < bv) return -1;
      if (av > bv) return 1;
    }
    return 0;
  });
}

export function canonicalize(surface: {
  result: Json;
  state_changes: Json[];
  emitted_events: Json[];
  external_calls: Json[];
}): Json {
  const out = JSON.parse(JSON.stringify(surface));
  for (const spec of MANIFEST.canonicalization as SortSpec[]) {
    if (spec.path === 'result.state_changes') {
      out.state_changes = sortByKeys(out.state_changes, spec.sort_by);
    } else if (spec.path === 'emitted_events') {
      out.emitted_events = sortByKeys(out.emitted_events, spec.sort_by);
    }
  }
  return out;
}
