// MatchSim — the single authority for every fixture-covered rule (R-51).
// Commands mutate MatchState and return a CommandOutcome carrying the three
// observation surfaces the golden fixtures assert on. Executed by the
// server room authority (co-op) or in-browser (solo); never forked.

import { DEFAULT_CONFIG, levelForXp, xpThresholdForLevel, type SimConfig } from './config/sim-config.js';
import { MONSTERS } from './config/monsters.js';
import { HEROES } from './config/heroes.js';
import { PLACEABLES } from './config/placeables.js';
import { Recorder, type CommandOutcome } from './recorder.js';
import { StraightLineOracle, type IPathOracle } from './path-oracle.js';
import type { ILeaderboardStore, IProfileStore } from './stores.js';
import { MemoryLeaderboardStore, MemoryProfileStore } from './stores.js';
import {
  createMatchState,
  distance,
  type AbilitySlot,
  type HeroState,
  type MatchState,
  type MonsterState,
  type PlaceableType,
  type Vec2,
} from './types.js';

export class NotImplementedError extends Error {
  constructor(operation: string) {
    super(`NotImplemented: ${operation}`);
    this.name = 'NotImplemented';
  }
}

export interface MatchSimDeps {
  config?: Partial<SimConfig>;
  pathOracle?: IPathOracle;
  profileStore?: IProfileStore;
  leaderboardStore?: ILeaderboardStore;
}

export interface HotspotAttackRequest {
  attackerId: string;
  damage: number;
  targetId: string;
}

export interface MonsterKillRequest {
  monsterId: string;
  killerHeroId: string | null;
}

export interface PurchaseRequest {
  playerId: string;
  placeableType: string;
  pos: Vec2;
  zoneValid: boolean;
}

export interface SellRequest {
  playerId: string;
  placeableId: string;
}

export interface AbilityRequest {
  casterId: string;
  ability: string;
  targetId?: string;
}

export interface HeroDamageRequest {
  attackerId: string;
  damage: number;
  targetId: string;
}

export interface KillXpRequest {
  heroId: string;
  accountId: string;
  bounty: number;
}

export interface SpendSkillPointRequest {
  accountId: string;
  heroId: string;
  choice: string;
}

export interface TriggerPlaceableRequest {
  placeableId: string;
  monsterId: string;
}

export interface HeroAttackRequest {
  attackerId: string;
  damage: number;
  /** Entity ids crossed by the aim line, nearest first (shell geometry). */
  entitiesOnLine: string[];
}

export interface DefeatRecordRequest {
  partyName: string;
  playerIds: string[];
}

export class MatchSim {
  readonly state: MatchState;
  readonly config: SimConfig;
  pathOracle: IPathOracle;
  readonly profileStore: IProfileStore;
  readonly leaderboardStore: ILeaderboardStore;

  constructor(deps: MatchSimDeps = {}) {
    this.state = createMatchState();
    this.config = { ...DEFAULT_CONFIG, ...deps.config };
    this.pathOracle = deps.pathOracle ?? new StraightLineOracle();
    this.profileStore = deps.profileStore ?? new MemoryProfileStore();
    this.leaderboardStore = deps.leaderboardStore ?? new MemoryLeaderboardStore();
  }

  // -- shared helpers -------------------------------------------------------

  /** Damage a monster: HP floor at 0, alive flips at 0. No bounty here —
   * kills are settled through recordMonsterKill (host composes the two). */
  private damageMonster(rec: Recorder, m: MonsterState, damage: number): void {
    const from = m.hp;
    m.hp = Math.max(0, m.hp - damage);
    rec.change(m.id, 'hp', from, m.hp);
    if (m.hp === 0 && m.alive) {
      m.alive = false;
      rec.change(m.id, 'alive', true, false);
    }
  }

  private totalCivilians(): number {
    let total = 0;
    for (const h of this.state.hotspots.values()) total += h.civilians;
    return total;
  }

  // -- T-02: monster AI (R-16, DEC-003; G-001..G-005) -----------------------

  selectTarget(monsterId: string): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const m = st.monsters.get(monsterId);
    if (!m) throw new Error(`select_target: unknown monster ${monsterId}`);
    const spec = MONSTERS[m.type];

    type Candidate = { id: string; pos: Vec2 };
    const candidates: Candidate[] = [];
    for (const hs of st.hotspots.values()) {
      if (hs.civilians >= 1) candidates.push({ id: hs.id, pos: hs.pos });
    }
    if (!spec.targetsHotspotsOnly) {
      for (const hero of st.heroes.values()) {
        if (hero.alive) candidates.push({ id: hero.id, pos: hero.pos });
      }
    }

    let best: Candidate | null = null;
    let bestDist = Infinity;
    for (const c of [...candidates].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const d = distance(m.pos, c.pos);
      if (d < bestDist) {
        best = c;
        bestDist = d;
      }
    }

    let targetId: string | null = best?.id ?? null;
    let targetDist = bestDist;
    if (best && !spec.ignoresBarricades) {
      const blocker = this.pathOracle.blockingBarricade(m.id, m.pos, best.id, best.pos);
      if (blocker !== null) {
        const bar = st.placeables.get(blocker);
        if (bar && bar.exists) {
          targetId = bar.id;
          targetDist = distance(m.pos, bar.pos);
        }
      }
    }

    if (targetId !== m.targetId) {
      rec.change(m.id, 'target_id', m.targetId, targetId);
      m.targetId = targetId;
    }
    return rec.outcome({
      monster_id: m.id,
      target_id: targetId,
      distance: targetId === null ? null : targetDist,
    });
  }

  // -- T-03: hotspots + defeat (R-11..R-13; G-006..G-009) -------------------

  applyHotspotAttack(req: HotspotAttackRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const hs = st.hotspots.get(req.targetId);
    if (!hs) throw new Error(`apply_hotspot_attack: unknown hotspot ${req.targetId}`);

    const wouldKill = Math.ceil(req.damage / this.config.civilianKillDamageDivisor);
    const killed = Math.min(wouldKill, hs.civilians);
    const from = hs.civilians;
    hs.civilians -= killed;
    rec.change(hs.id, 'civilians', from, hs.civilians);
    rec.emit({ type: 'civilians_killed', hotspot_id: hs.id, count: killed });
    if (hs.civilians === 0 && killed > 0) {
      rec.emit({ type: 'hotspot_emptied', hotspot_id: hs.id });
    }

    const total = this.totalCivilians();
    if (total === 0 && st.status !== 'defeat') {
      rec.change('match', 'status', st.status, 'defeat');
      st.status = 'defeat';
      st.phase = 'defeat';
      rec.emit({ type: 'match_defeat', reason: 'all_civilians_dead' });
    }

    return rec.outcome({
      hotspot_id: hs.id,
      civilians_killed: killed,
      civilians_remaining: hs.civilians,
      total_civilians_remaining: total,
    });
  }

  // -- T-04: match FSM / waves (R-01..R-05; G-010..G-012, G-016, G-017) -----

  recordMonsterKill(req: MonsterKillRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const m = st.monsters.get(req.monsterId);
    if (!m) throw new Error(`record_monster_kill: unknown monster ${req.monsterId}`);

    if (m.alive) {
      m.alive = false;
      rec.change(m.id, 'alive', true, false);
    }
    st.wave.livingMonsterIds = st.wave.livingMonsterIds.filter((id) => id !== m.id);

    const bounty = m.bounty;
    const scripFrom = st.team.scrip;
    st.team.scrip += bounty;
    st.wave.bountyEarnedThisWave += bounty;
    rec.change('team', 'scrip', scripFrom, st.team.scrip);
    rec.emit({ type: 'monster_killed', monster_id: m.id, bounty });

    const living = st.wave.livingMonsterIds.length;
    const waveComplete = living === 0 && st.phase === 'combat';
    if (waveComplete) {
      rec.change('match', 'phase', st.phase, 'planning');
      st.phase = 'planning';
      st.status = 'planning';
      rec.emit({ type: 'wave_complete', wave: st.wave.number });
    }

    return rec.outcome({
      monster_id: m.id,
      bounty_awarded: bounty,
      scrip_after: st.team.scrip,
      living_monsters_remaining: living,
      wave_complete: waveComplete,
    });
  }

  beginPlanningPhase(): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const from = st.wave.number;
    st.wave.number += 1;
    rec.change('wave', 'number', from, st.wave.number);
    st.phase = 'planning';
    st.status = 'planning';
    st.planningStartedAt = st.simElapsed;
    st.wave.bountyEarnedThisWave = 0;
    for (const p of st.players.values()) p.ready = false;
    rec.emit({
      type: 'planning_started',
      wave: st.wave.number,
      duration_seconds: this.config.planningDurationSeconds,
    });
    return rec.outcome({
      wave: st.wave.number,
      scrip: st.team.scrip,
      planning_seconds: this.config.planningDurationSeconds,
    });
  }

  setPlayerReady(playerId: string): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const player = st.players.get(playerId);
    if (!player) throw new Error(`set_player_ready: unknown player ${playerId}`);
    if (!player.ready) {
      rec.change(player.id, 'ready', false, true);
      player.ready = true;
    }

    const connected = [...st.players.values()].filter((p) => p.connected);
    const allReady = connected.length > 0 && connected.every((p) => p.ready);
    const planningElapsed = st.simElapsed - st.planningStartedAt;
    let combatStarted = false;
    if (allReady && st.phase === 'planning') {
      rec.change('match', 'phase', st.phase, 'combat');
      st.phase = 'combat';
      st.status = 'combat';
      combatStarted = true;
      rec.emit({ type: 'combat_started', wave: st.wave.number, trigger: 'all_ready' });
    }
    return rec.outcome({
      all_ready: allReady,
      combat_started: combatStarted,
      planning_elapsed: planningElapsed,
    });
  }

  /** Planning timer expiry — the host loop calls this when 60s elapse (R-03). */
  expirePlanningTimer(): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    if (st.phase !== 'planning') return rec.outcome({ combat_started: false });
    rec.change('match', 'phase', st.phase, 'combat');
    st.phase = 'combat';
    st.status = 'combat';
    rec.emit({ type: 'combat_started', wave: st.wave.number, trigger: 'timer' });
    return rec.outcome({ combat_started: true });
  }

  // -- T-05: economy (R-20..R-25; G-013..G-015, G-022) ----------------------

  purchasePlacement(req: PurchaseRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const type = req.placeableType as PlaceableType;
    const spec = PLACEABLES[type];
    if (!spec) throw new Error(`purchase_placement: unknown type ${req.placeableType}`);

    const reject = (reason: string): CommandOutcome => {
      rec.emit({ type: 'purchase_rejected', reason, by: req.playerId });
      return rec.outcome({
        accepted: false,
        placeable_type: type,
        scrip_after: st.team.scrip,
        rejection_reason: reason,
      });
    };

    if (st.phase !== 'planning') return reject('wrong_phase');
    if (st.team.scrip < spec.cost) return reject('insufficient_scrip');
    if (!req.zoneValid) return reject('invalid_zone');

    const scripFrom = st.team.scrip;
    st.team.scrip -= spec.cost;
    rec.change('team', 'scrip', scripFrom, st.team.scrip);

    const countFrom = [...st.placeables.values()].filter((p) => p.exists).length;
    const id = `pl_${st.nextEntityId++}`;
    st.placeables.set(id, {
      id,
      type,
      pos: req.pos,
      exists: true,
      purchaseCost: spec.cost,
      placedBy: req.playerId,
      hp: spec.hp ?? null,
      maxHp: spec.hp ?? null,
      triggersRemaining: spec.triggers ?? null,
      lastFiredAt: null,
    });
    rec.change('placeables', 'count', countFrom, countFrom + 1);
    rec.emit({ type: 'placeable_created', placeable_type: type, pos: req.pos, by: req.playerId });

    return rec.outcome({
      accepted: true,
      placeable_type: type,
      scrip_after: st.team.scrip,
      rejection_reason: null,
    });
  }

  sellPlacement(req: SellRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const pl = st.placeables.get(req.placeableId);
    if (!pl || !pl.exists) throw new Error(`sell_placement: unknown placeable ${req.placeableId}`);

    if (st.phase !== 'planning') {
      rec.emit({ type: 'sell_rejected', reason: 'wrong_phase', by: req.playerId });
      return rec.outcome({ accepted: false, refund: 0, scrip_after: st.team.scrip });
    }

    const refund = Math.floor(pl.purchaseCost * this.config.sellRefundRatio);
    const scripFrom = st.team.scrip;
    st.team.scrip += refund;
    rec.change('team', 'scrip', scripFrom, st.team.scrip);
    pl.exists = false;
    rec.change(pl.id, 'exists', true, false);
    rec.emit({ type: 'placeable_sold', placeable_id: pl.id, refund, by: req.playerId });

    return rec.outcome({ accepted: true, refund, scrip_after: st.team.scrip });
  }

  // -- T-06: placeable combat effects (R-23; G-027..G-029) ------------------

  triggerPlaceable(req: TriggerPlaceableRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const pl = st.placeables.get(req.placeableId);
    if (!pl || !pl.exists) throw new Error(`trigger_placeable: unknown placeable ${req.placeableId}`);

    if (pl.type === 'spike_trap') {
      const damage = PLACEABLES.spike_trap.damage!;
      const m = st.monsters.get(req.monsterId);
      if (!m) throw new Error(`trigger_placeable: unknown monster ${req.monsterId}`);
      this.damageMonster(rec, m, damage);
      const from = pl.triggersRemaining ?? 0;
      pl.triggersRemaining = from - 1;
      rec.change(pl.id, 'triggers_remaining', from, pl.triggersRemaining);
      rec.emit({ type: 'placeable_triggered', placeable_id: pl.id, monster_id: m.id, damage });
      const broke = pl.triggersRemaining <= 0;
      if (broke) {
        pl.exists = false;
        rec.change(pl.id, 'exists', true, false);
        rec.emit({ type: 'placeable_broken', placeable_id: pl.id });
      }
      return rec.outcome({
        placeable_id: pl.id,
        damage_dealt: damage,
        monster_hp_after: m.hp,
        triggers_remaining: pl.triggersRemaining,
        broke,
      });
    }

    if (pl.type === 'dynamite_trap') {
      const damage = PLACEABLES.dynamite_trap.damage!;
      const radius = PLACEABLES.dynamite_trap.blastRadius!;
      const hit = [...st.monsters.values()]
        .filter((m) => m.alive && distance(m.pos, pl.pos) <= radius)
        .sort((a, b) => (a.id < b.id ? -1 : 1));
      for (const m of hit) this.damageMonster(rec, m, damage);
      pl.exists = false;
      rec.change(pl.id, 'exists', true, false);
      rec.emit({ type: 'placeable_triggered', placeable_id: pl.id, monster_id: req.monsterId, damage });
      rec.emit({ type: 'placeable_broken', placeable_id: pl.id });
      return rec.outcome({
        placeable_id: pl.id,
        monsters_hit: hit.map((m) => m.id),
        damage_each: damage,
      });
    }

    throw new Error(`trigger_placeable: ${pl.type} is not a trap`);
  }

  turretTick(turretId: string): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const t = st.placeables.get(turretId);
    if (!t || !t.exists || t.type !== 'turret') {
      throw new Error(`turret_tick: unknown turret ${turretId}`);
    }
    const range = PLACEABLES.turret.range!;
    const damage = PLACEABLES.turret.dps!;

    let best: MonsterState | null = null;
    let bestDist = Infinity;
    const living = [...st.monsters.values()]
      .filter((m) => m.alive)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const m of living) {
      const d = distance(t.pos, m.pos);
      if (d <= range && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    if (!best) {
      return rec.outcome({
        turret_id: t.id,
        target_id: null,
        distance: null,
        damage_dealt: 0,
        target_hp_after: null,
      });
    }
    this.damageMonster(rec, best, damage);
    rec.emit({ type: 'turret_fired', turret_id: t.id, target_id: best.id, damage });
    return rec.outcome({
      turret_id: t.id,
      target_id: best.id,
      distance: bestDist,
      damage_dealt: damage,
      target_hp_after: best.hp,
    });
  }

  // -- T-07: hero damage / respawn / friendly fire (R-26, R-33; G-020/21/30)

  applyHeroDamage(req: HeroDamageRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const hero = st.heroes.get(req.targetId);
    if (!hero) throw new Error(`apply_hero_damage: unknown hero ${req.targetId}`);

    const passiveDr = HEROES[hero.heroClass].passive.damageReduction ?? 0;
    const bulwark = hero.statusEffects.find((e) => e.type === 'bulwark');
    const bulwarkDr = bulwark ? (HEROES.sawbones.abilities.E.damageReduction ?? 0) : 0;
    const totalDr = 1 - (1 - passiveDr) * (1 - bulwarkDr);
    const taken = Math.floor(req.damage * (1 - totalDr));

    const hpFrom = hero.hp;
    hero.hp = Math.max(0, hero.hp - taken);
    hero.lastDamagedAt = st.simElapsed;
    rec.change(hero.id, 'hp', hpFrom, hero.hp);
    rec.emit({ type: 'hero_damaged', hero_id: hero.id, amount: taken });

    const downed = hero.hp === 0;
    if (downed && hero.alive) {
      hero.alive = false;
      hero.respawnAt = st.simElapsed + this.config.respawnDelaySeconds;
      rec.change(hero.id, 'alive', true, false);
      rec.emit({ type: 'hero_died', hero_id: hero.id, respawn_at: hero.respawnAt });
      return rec.outcome({
        hero_id: hero.id,
        damage_taken: taken,
        hp_after: hero.hp,
        downed: true,
        respawn_at: hero.respawnAt,
      });
    }
    return rec.outcome({
      hero_id: hero.id,
      damage_taken: taken,
      hp_after: hero.hp,
      downed,
    });
  }

  /** Respawn any dead hero whose timer has elapsed (host loop; R-33). */
  tickRespawns(teamSpawn: Vec2): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const respawned: string[] = [];
    for (const hero of st.heroes.values()) {
      if (!hero.alive && hero.respawnAt !== null && st.simElapsed >= hero.respawnAt) {
        rec.change(hero.id, 'alive', false, true);
        rec.change(hero.id, 'hp', hero.hp, hero.maxHp);
        hero.alive = true;
        hero.hp = hero.maxHp;
        hero.pos = teamSpawn;
        hero.respawnAt = null;
        rec.emit({ type: 'hero_respawned', hero_id: hero.id });
        respawned.push(hero.id);
      }
    }
    return rec.outcome({ respawned });
  }

  resolveHeroAttack(req: HeroAttackRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const attacker = st.heroes.get(req.attackerId);
    if (!attacker) throw new Error(`resolve_hero_attack: unknown hero ${req.attackerId}`);
    const spec = HEROES[attacker.heroClass];

    let damage = req.damage;
    attacker.basicAttackCounter += 1;
    if (
      spec.passive.critEveryNth &&
      attacker.basicAttackCounter % spec.passive.critEveryNth === 0
    ) {
      damage *= spec.passive.critMultiplier ?? 2;
    }

    const maxTargets = spec.passive.basicMaxTargets ?? 1;
    let firstHit: MonsterState | null = null;
    let hits = 0;
    for (const id of req.entitiesOnLine) {
      // No friendly fire (DEC-019): heroes and placeables pass through.
      const m = st.monsters.get(id);
      if (!m || !m.alive) continue;
      this.damageMonster(rec, m, damage);
      rec.emit({ type: 'monster_damaged', monster_id: m.id, amount: damage, by: attacker.id });
      if (!firstHit) firstHit = m;
      hits += 1;
      if (hits >= maxTargets) break;
    }

    return rec.outcome({
      attacker_id: attacker.id,
      hit_id: firstHit ? firstHit.id : null,
      damage_dealt: firstHit ? damage : 0,
      target_hp_after: firstHit ? firstHit.hp : null,
    });
  }

  // -- T-08: abilities + status effects (R-31, R-32; G-018, G-019) ----------

  applyAbility(req: AbilityRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;

    if (req.ability === 'lasso') {
      const spec = HEROES.rancher.abilities.Q;
      const m = req.targetId ? st.monsters.get(req.targetId) : undefined;
      if (!m) throw new Error(`apply_ability lasso: unknown target ${req.targetId}`);
      const mult = spec.slowMultiplier ?? 0.5;
      const duration = spec.slowDurationSeconds ?? 3.0;
      const expiresAt = st.simElapsed + duration;

      const effectsFrom = m.statusEffects;
      // Reapplication computes from BASE speed — never stacks on a slow.
      const speedFrom = m.currentSpeed;
      const newSpeed = m.baseSpeed * mult;
      m.currentSpeed = newSpeed;
      rec.change(m.id, 'current_speed', speedFrom, newSpeed);
      const newEffects = [
        ...effectsFrom.filter((e) => e.type !== 'lasso_slow'),
        { type: 'lasso_slow', expires_at: expiresAt },
      ];
      rec.change(m.id, 'status_effects', effectsFrom, newEffects);
      m.statusEffects = newEffects;
      rec.emit({ type: 'status_applied', status: 'lasso_slow', target_id: m.id });

      return rec.outcome({
        target_id: m.id,
        speed_after: newSpeed,
        slow_expires_at: expiresAt,
      });
    }

    if (req.ability === 'bulwark') {
      const hero = st.heroes.get(req.casterId);
      if (!hero) throw new Error(`apply_ability bulwark: unknown caster ${req.casterId}`);
      const spec = HEROES.sawbones.abilities.E;
      const expiresAt = st.simElapsed + (spec.durationSeconds ?? 2.0);
      const effectsFrom = hero.statusEffects;
      const newEffects = [
        ...effectsFrom.filter((e) => e.type !== 'bulwark'),
        { type: 'bulwark', expires_at: expiresAt },
      ];
      rec.change(hero.id, 'status_effects', effectsFrom, newEffects);
      hero.statusEffects = newEffects;
      rec.emit({ type: 'status_applied', status: 'bulwark', target_id: hero.id });
      return rec.outcome({ target_id: hero.id, expires_at: expiresAt });
    }

    throw new NotImplementedError(`apply_ability:${req.ability}`);
  }

  tickStatusEffects(): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const expired: { target_id: string; status: string }[] = [];

    for (const m of [...st.monsters.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const expiring = m.statusEffects.filter((e) => st.simElapsed >= e.expires_at);
      if (expiring.length === 0) continue;
      const effectsFrom = m.statusEffects;
      const remaining = m.statusEffects.filter((e) => st.simElapsed < e.expires_at);
      for (const e of expiring) {
        if (e.type === 'lasso_slow') {
          const speedFrom = m.currentSpeed;
          m.currentSpeed = m.baseSpeed;
          rec.change(m.id, 'current_speed', speedFrom, m.currentSpeed);
        }
        rec.emit({ type: 'status_expired', status: e.type, target_id: m.id });
        expired.push({ target_id: m.id, status: e.type });
      }
      rec.change(m.id, 'status_effects', effectsFrom, remaining);
      m.statusEffects = remaining;
    }

    for (const h of [...st.heroes.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
      const expiring = h.statusEffects.filter((e) => st.simElapsed >= e.expires_at);
      if (expiring.length === 0) continue;
      const effectsFrom = h.statusEffects;
      const remaining = h.statusEffects.filter((e) => st.simElapsed < e.expires_at);
      for (const e of expiring) {
        rec.emit({ type: 'status_expired', status: e.type, target_id: h.id });
        expired.push({ target_id: h.id, status: e.type });
      }
      rec.change(h.id, 'status_effects', effectsFrom, remaining);
      h.statusEffects = remaining;
    }

    return rec.outcome({ expired });
  }

  // -- T-09: progression + leaderboard (R-40..R-45; G-023..G-026, G-031) ----

  awardKillXp(req: KillXpRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const profile = st.profiles.get(req.accountId);
    if (!profile) throw new Error(`award_kill_xp: unknown account ${req.accountId}`);

    const xp = req.bounty;
    const xpFrom = profile.lifetimeXp;
    profile.lifetimeXp += xp;
    rec.change(profile.accountId, 'lifetime_xp', xpFrom, profile.lifetimeXp);
    rec.emit({ type: 'xp_awarded', hero_id: req.heroId, amount: xp });

    const coeff = this.config.levelCurveCoefficient;
    const newLevel = levelForXp(profile.lifetimeXp, coeff);
    const leveledUp = newLevel > profile.level;
    if (leveledUp) {
      const gained = newLevel - profile.level;
      rec.change(profile.accountId, 'level', profile.level, newLevel);
      rec.change(profile.accountId, 'skill_points', profile.skillPoints, profile.skillPoints + gained);
      profile.level = newLevel;
      profile.skillPoints += gained;
      rec.emit({ type: 'level_up', hero_id: req.heroId, new_level: newLevel });
      this.profileStore.save(profile);
      rec.external({ service: 'profile_store', op: 'save', account_id: profile.accountId });
    }

    return rec.outcome({
      hero_id: req.heroId,
      xp_awarded: xp,
      lifetime_xp: profile.lifetimeXp,
      level: profile.level,
      leveled_up: leveledUp,
      skill_points: profile.skillPoints,
      xp_into_level: profile.lifetimeXp - xpThresholdForLevel(profile.level, coeff),
      xp_for_next_level:
        xpThresholdForLevel(profile.level + 1, coeff) - xpThresholdForLevel(profile.level, coeff),
    });
  }

  spendSkillPoint(req: SpendSkillPointRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const profile = st.profiles.get(req.accountId);
    if (!profile) throw new Error(`spend_skill_point: unknown account ${req.accountId}`);

    const reject = (reason: string): CommandOutcome => {
      rec.emit({ type: 'spend_rejected', reason, account_id: profile.accountId });
      return rec.outcome({
        accepted: false,
        choice: req.choice,
        skill_points_after: profile.skillPoints,
        rejection_reason: reason,
      });
    };

    if (profile.skillPoints <= 0) return reject('no_skill_points');

    const match = /^(unlock|rank_up)_([QE])$/.exec(req.choice);
    if (!match) return reject('invalid_choice');
    const action = match[1]!;
    const slot = match[2] as AbilitySlot;
    const rankFrom = profile.abilities[slot];

    if (action === 'unlock') {
      if (rankFrom !== 0) return reject('already_unlocked');
      profile.abilities[slot] = 1;
      rec.change(profile.accountId, `abilities.${slot}`, 0, 1);
      rec.emit({ type: 'ability_unlocked', hero_id: req.heroId, ability: slot, rank: 1 });
    } else {
      if (rankFrom === 0) return reject('not_unlocked');
      if (rankFrom >= this.config.maxAbilityRank) return reject('max_rank');
      profile.abilities[slot] = rankFrom + 1;
      rec.change(profile.accountId, `abilities.${slot}`, rankFrom, rankFrom + 1);
      rec.emit({
        type: 'ability_ranked_up',
        hero_id: req.heroId,
        ability: slot,
        rank: rankFrom + 1,
      });
    }

    const pointsFrom = profile.skillPoints;
    profile.skillPoints -= 1;
    rec.change(profile.accountId, 'skill_points', pointsFrom, profile.skillPoints);
    this.profileStore.save(profile);
    rec.external({ service: 'profile_store', op: 'save', account_id: profile.accountId });

    return rec.outcome({
      accepted: true,
      choice: req.choice,
      skill_points_after: profile.skillPoints,
      abilities: { Q: profile.abilities.Q, E: profile.abilities.E },
    });
  }

  recordDefeatToLeaderboard(req: DefeatRecordRequest): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const waveReached = st.wave.number;

    const max = this.config.partyNameMaxLength;
    const name = req.partyName.trim().slice(0, max) || 'unnamed';
    const members = req.playerIds
      .map((id) => st.players.get(id)?.callsign ?? id)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

    const entry = { name, members, wave_reached: waveReached };
    const countFrom = this.leaderboardStore.all().length;
    this.leaderboardStore.record(entry);
    rec.external({
      target: 'leaderboard_store',
      op: 'record',
      name,
      members,
      wave_reached: waveReached,
    });
    rec.change('leaderboard', 'entry_count', countFrom, countFrom + 1);
    rec.emit({ type: 'leaderboard_updated', wave_reached: waveReached });

    const ranked = this.leaderboardStore
      .all()
      .sort((a, b) =>
        b.wave_reached !== a.wave_reached
          ? b.wave_reached - a.wave_reached
          : a.name < b.name
            ? -1
            : a.name > b.name
              ? 1
              : 0,
      )
      .map((e, i) => ({
        rank: i + 1,
        name: e.name,
        members: e.members,
        wave_reached: e.wave_reached,
      }));

    return rec.outcome({ wave_reached: waveReached, entry, entries: ranked });
  }
}

export { MONSTERS, HEROES, PLACEABLES, distance };
export type { SimConfig };
export type { HeroState };
