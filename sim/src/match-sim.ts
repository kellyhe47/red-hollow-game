// MatchSim — the single authority for every fixture-covered rule (R-51).
// Commands mutate MatchState and return a CommandOutcome carrying the three
// observation surfaces the golden fixtures assert on. Executed by the
// server room authority (co-op) or in-browser (solo); never forked.

import { DEFAULT_CONFIG, levelForXp, xpThresholdForLevel, type SimConfig } from './config/sim-config.js';
import { COLONY_MAP } from './config/map.js';
import { waveSpec, waveSpecForPlayers } from './config/waves.js';
import { buildingFootprints, validatePlacementZone } from './placement.js';
import { MONSTERS, monsterStatsForTier, monsterTierForWave } from './config/monsters.js';
import { HEROES } from './config/heroes.js';
import { PLACEABLES, isDefender, isMobileDefender } from './config/placeables.js';
import { Recorder, type CommandOutcome } from './recorder.js';
import { StraightLineOracle, type IPathOracle } from './path-oracle.js';
import type { ILeaderboardStore, IProfileStore } from './stores.js';
import { MemoryLeaderboardStore, MemoryProfileStore } from './stores.js';
import {
  createMatchState,
  distance,
  type AbilitySlot,
  type HeroClass,
  type HeroState,
  type MatchState,
  type MonsterState,
  type MonsterType,
  type PlaceableState,
  type PlaceableType,
  type ProfileState,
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
  /** Fixture override; when omitted the sim validates the zone itself (R-24). */
  zoneValid?: boolean;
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

  /** Single removal path for every lifespan exit (DEC-030). The caller emits
   * the reason event, because the golden fixtures pin that vocabulary:
   * `placeable_broken` (trap used up), `placeable_destroyed` (HP chewed to 0),
   * `placeable_expired` (output budget spent). Returns false if already gone. */
  private removePlaceable(rec: Recorder, pl: PlaceableState): boolean {
    if (!pl.exists) return false;
    pl.exists = false;
    rec.change(pl.id, 'exists', true, false);
    return true;
  }

  /** Nearest living monster within `range` of a point; ties to lowest id. */
  private nearestMonsterInRange(from: Vec2, range: number): MonsterState | null {
    let best: MonsterState | null = null;
    let bestDist = Infinity;
    const living = [...this.state.monsters.values()]
      .filter((m) => m.alive)
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const m of living) {
      const d = distance(from, m.pos);
      if (d <= range && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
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
    // A defender enters the list two ways (DEC-030 + DEC-031):
    //   proximity   — it is standing in my way (aggro radius)
    //   retaliation — it is SHOOTING me, at any range
    // Retaliation is not a nicety: both defenders outrange the aggro radius
    // (colonist 6.0, turret 7.0 vs a 5.0 radius), so proximity alone let them
    // kill with impunity from outside the only band where a monster would ever
    // notice them. The radius still exists for the defender that has not fired
    // — a fresh colonist in a doorway is a wall worth chewing.
    if (!spec.ignoresDefenses) {
      const retaliating =
        m.lastShotByDefenderId !== null &&
        m.lastShotByDefenderAt !== null &&
        st.simElapsed - m.lastShotByDefenderAt <= this.config.defenderRetaliationSeconds
          ? m.lastShotByDefenderId
          : null;
      for (const pl of st.placeables.values()) {
        if (!pl.exists || pl.hp === null || pl.hp <= 0) continue;
        const inRadius = distance(m.pos, pl.pos) <= this.config.defenderAggroRadius;
        if (inRadius || pl.id === retaliating) {
          candidates.push({ id: pl.id, pos: pl.pos });
        }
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

    const targetId: string | null = best?.id ?? null;
    const targetDist = bestDist;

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
    if (req.killerHeroId) {
      st.killsByPlayer[req.killerHeroId] = (st.killsByPlayer[req.killerHeroId] ?? 0) + 1;
    }
    rec.emit({ type: 'monster_killed', monster_id: m.id, bounty });

    const living = st.wave.livingMonsterIds.length;
    const waveComplete =
      living === 0 && st.wave.spawnQueue.length === 0 && st.phase === 'combat';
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

  /** Placement window for a wave: wave 1 opens long, later waves are short. */
  planningSecondsForWave(wave: number): number {
    return wave <= 1 ? this.config.firstWavePlanningSeconds : this.config.planningDurationSeconds;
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
      duration_seconds: this.planningSecondsForWave(st.wave.number),
    });
    return rec.outcome({
      wave: st.wave.number,
      scrip: st.team.scrip,
      planning_seconds: this.planningSecondsForWave(st.wave.number),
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
    const zoneValid =
      req.zoneValid ?? validatePlacementZone(req.pos, st.placeables.values()).valid;
    if (!zoneValid) return reject('invalid_zone');

    const scripFrom = st.team.scrip;
    st.team.scrip -= spec.cost;
    st.team.scripSpent += spec.cost;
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
      budgetRemaining: spec.healBudget ?? null,
      budgetMax: spec.healBudget ?? null,
      placementPos: req.pos,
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
    st.team.scripSpent -= refund;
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
      if (pl.placedBy) m.lastCreditPlayerId = pl.placedBy;
      const from = pl.triggersRemaining ?? 0;
      pl.triggersRemaining = from - 1;
      rec.change(pl.id, 'triggers_remaining', from, pl.triggersRemaining);
      rec.emit({ type: 'placeable_triggered', placeable_id: pl.id, monster_id: m.id, damage });
      const broke = pl.triggersRemaining <= 0;
      if (broke && this.removePlaceable(rec, pl)) {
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
      for (const m of hit) {
        this.damageMonster(rec, m, damage);
        if (pl.placedBy) m.lastCreditPlayerId = pl.placedBy;
      }
      rec.emit({ type: 'placeable_triggered', placeable_id: pl.id, monster_id: req.monsterId, damage });
      if (this.removePlaceable(rec, pl)) {
        rec.emit({ type: 'placeable_broken', placeable_id: pl.id });
      }
      return rec.outcome({
        placeable_id: pl.id,
        monsters_hit: hit.map((m) => m.id),
        damage_each: damage,
      });
    }

    throw new Error(`trigger_placeable: ${pl.type} is not a trap`);
  }

  /** One shot from a defender (colonist or turret): nearest living monster in
   * range, ties to lowest id (R-23, G-028). Kills credit the placer (R-40). */
  defenderTick(defenderId: string): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const d = st.placeables.get(defenderId);
    if (!d || !d.exists || !isDefender(d.type)) {
      throw new Error(`defender_tick: unknown defender ${defenderId}`);
    }
    const spec = PLACEABLES[d.type];
    const range = spec.range!;
    const damage = spec.damage!;

    const best = this.nearestMonsterInRange(d.pos, range);
    if (!best) {
      return rec.outcome({
        defender_id: d.id,
        target_id: null,
        distance: null,
        damage_dealt: 0,
        target_hp_after: null,
      });
    }
    const bestDist = distance(d.pos, best.pos);
    this.damageMonster(rec, best, damage);
    best.lastCreditPlayerId = d.placedBy || best.lastCreditPlayerId;
    // being shot is what pulls aggro (DEC-031): remember the shooter so
    // selectTarget can turn this monster around even from outside the
    // proximity radius, which both defenders outrange.
    best.lastShotByDefenderId = d.id;
    best.lastShotByDefenderAt = st.simElapsed;
    d.lastFiredAt = st.simElapsed;
    rec.emit({ type: 'defender_fired', defender_id: d.id, target_id: best.id, damage });
    return rec.outcome({
      defender_id: d.id,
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

    // Basic-attack cadence (T-25): config interval per class, inclusive boundary.
    if (
      attacker.lastBasicAttackAt !== null &&
      st.simElapsed - attacker.lastBasicAttackAt < spec.basic.interval
    ) {
      return rec.outcome({
        attacker_id: attacker.id,
        hit_id: null,
        damage_dealt: 0,
        target_hp_after: null,
      });
    }
    attacker.lastBasicAttackAt = st.simElapsed;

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
      m.lastCreditPlayerId = attacker.playerId;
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
      const m = req.targetId ? st.monsters.get(req.targetId) : undefined;
      if (!m) throw new Error(`apply_ability lasso: unknown target ${req.targetId}`);
      this.applyLassoTo(rec, m, 1);
      const effect = m.statusEffects.find((e) => e.type === 'lasso_slow')!;
      return rec.outcome({
        target_id: m.id,
        speed_after: m.currentSpeed,
        slow_expires_at: effect.expires_at,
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

    const base = this.config.levelCurveBaseXp;
    const ramp = this.config.levelCurveRampXp;
    const newLevel = levelForXp(profile.lifetimeXp, base, ramp);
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
      xp_into_level: profile.lifetimeXp - xpThresholdForLevel(profile.level, base, ramp),
      xp_for_next_level:
        xpThresholdForLevel(profile.level + 1, base, ramp) -
        xpThresholdForLevel(profile.level, base, ramp),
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

    // Apply the allocation to the live hero too, if this account is in the
    // match: the level-up picker is a combat overlay, so a point spent at wave
    // 3 has to arm the ability now — not at the next match's setup.
    for (const hero of st.heroes.values()) {
      if (hero.accountId !== profile.accountId) continue;
      const rankNow = hero.abilities[slot];
      const rankNext = profile.abilities[slot];
      if (rankNow === rankNext) continue;
      hero.abilities[slot] = rankNext;
      rec.change(hero.id, `abilities.${slot}`, rankNow, rankNext);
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

  // =========================================================================
  // Runtime layer — match setup, spawning (T-17), movement (T-18), attack
  // cadence (T-15), ability kits (T-08), host-driven ticks (T-10).
  // =========================================================================

  private mergeInto(rec: Recorder, outcome: CommandOutcome): void {
    for (const c of outcome.stateChanges) rec.change(c.entity, c.field, c.from, c.to);
    for (const e of outcome.events) rec.emit(e);
    for (const x of outcome.externalCalls) rec.external(x);
  }

  private entityPos(id: string): Vec2 | null {
    const st = this.state;
    return (
      st.heroes.get(id)?.pos ??
      st.hotspots.get(id)?.pos ??
      st.placeables.get(id)?.pos ??
      st.monsters.get(id)?.pos ??
      null
    );
  }

  /** Building collision (owner directive): characters never enter hotspot
   * footprints. Footprints are inflated by the mover's body radius so the
   * card never overlaps a wall. Axis-separated slide — a blocked diagonal
   * keeps its free component, so movement hugs walls and rounds corners. A
   * character already inside a footprint (edge cases: knockback, legacy
   * state) is never trapped: blocking only applies when the move starts
   * outside. */
  private slideAgainstBuildings(from: Vec2, to: Vec2, radius = 0, slip = false): Vec2 {
    // strict inequality: resting exactly on the inflated boundary is legal
    // (a knockback that starts there must still be able to slide along it)
    const inside = (x: number, y: number) =>
      buildingFootprints().some(
        (b) =>
          Math.abs(x - b.pos[0]) < b.halfExtents[0] + radius &&
          Math.abs(y - b.pos[1]) < b.halfExtents[1] + radius,
      );
    if (inside(from[0], from[1]) || !inside(to[0], to[1])) return to;
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const stepLen = Math.hypot(dx, dy);
    const freeX = !inside(to[0], from[1]);
    const freeY = !inside(from[0], to[1]);
    // A commanded mover (a hero) keeps whatever the free axis carries, however
    // little — that is what wall-hugging feels like under the hand. An AI
    // steerer must not: aimed nearly dead-on at a wall its free component
    // shrinks toward zero as it closes, so it creeps to a halt instead of
    // rounding the corner (a monster levelling on a shelter behind a wall
    // would asymptote at the wall forever).
    const carries = (component: number) => !slip || Math.abs(component) >= 0.35 * stepLen;
    if (freeX && carries(dx)) return [to[0], from[1]];
    if (freeY && carries(dy)) return [from[0], to[1]];
    if (!slip) return [from[0], from[1]];
    // Pinned against a wall. Round it by the corner with the shorter total
    // detour (here -> corner -> target), not the nearer one: nearest-corner
    // flips as the mover slides and it dithers on the spot. Scoring against
    // the target is dominated by the corner->target leg, which barely moves,
    // so the mover commits to one way round with no state to carry.
    const blockerAt = (x: number, y: number) =>
      buildingFootprints().find(
        (b) =>
          Math.abs(x - b.pos[0]) < b.halfExtents[0] + radius &&
          Math.abs(y - b.pos[1]) < b.halfExtents[1] + radius,
      );
    const detour = (corner: Vec2) =>
      distance(from, corner) + distance(corner, [from[0] + (dx / stepLen) * 200, from[1] + (dy / stepLen) * 200]);
    const round = (b: { pos: Vec2; halfExtents: Vec2 }, axis: 0 | 1): Vec2 | null => {
      const half = b.halfExtents[axis] + radius;
      const sides = [1, -1].map((s) => {
        const corner: Vec2 = axis === 1 ? [from[0], b.pos[1] + s * half] : [b.pos[0] + s * half, from[1]];
        return { s, score: detour(corner) };
      });
      sides.sort((p, q) => p.score - q.score);
      for (const { s } of sides) {
        const c: Vec2 = axis === 1 ? [from[0], from[1] + s * stepLen] : [from[0] + s * stepLen, from[1]];
        if (!inside(c[0], c[1])) return c;
      }
      return null;
    };
    const bx = freeX ? undefined : blockerAt(to[0], from[1]);
    if (bx) {
      const c = round(bx, 1);
      if (c) return c;
    }
    const by = freeY ? undefined : blockerAt(from[0], to[1]);
    if (by) {
      const c = round(by, 0);
      if (c) return c;
    }
    // Cornered on both axes: perpendicular escape, fixed order so replays match.
    for (const [sx, sy] of [
      [-dy, dx],
      [dy, -dx],
    ] as const) {
      if (!inside(from[0] + sx, from[1] + sy)) return [from[0] + sx, from[1] + sy];
    }
    return [from[0], from[1]];
  }

  /** Large displacements (dash, knockback) sweep in substeps so they carry to
   * the wall instead of whiffing when the endpoint lands inside a building. */
  private sweepAgainstBuildings(from: Vec2, to: Vec2, radius = 0, stepLen = 0.5): Vec2 {
    const dist = distance(from, to);
    const steps = Math.max(1, Math.ceil(dist / stepLen));
    let pos: Vec2 = from;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      pos = this.slideAgainstBuildings(
        pos,
        [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t],
        radius,
      );
    }
    return pos;
  }

  /** Every live circle body on the field: heroes + monsters + mobile
   * defenders (owner physics rule: no creature crosses through another
   * creature). Deterministic order: heroes, monsters, colonists, each in Map
   * insertion order. */
  private collisionBodies(): { id: string; pos: Vec2; radius: number; mass: number; set: (p: Vec2) => void }[] {
    const st = this.state;
    const bodies: { id: string; pos: Vec2; radius: number; mass: number; set: (p: Vec2) => void }[] = [];
    for (const h of st.heroes.values()) {
      if (!h.alive) continue;
      const spec = HEROES[h.heroClass];
      bodies.push({ id: h.id, pos: h.pos, radius: spec.radius, mass: spec.mass, set: (p) => (h.pos = p) });
    }
    for (const m of st.monsters.values()) {
      if (!m.alive) continue;
      const spec = MONSTERS[m.type];
      bodies.push({ id: m.id, pos: m.pos, radius: spec.radius, mass: spec.mass, set: (p) => (m.pos = p) });
    }
    for (const pl of st.placeables.values()) {
      if (!pl.exists || !isMobileDefender(pl.type)) continue;
      const spec = PLACEABLES[pl.type];
      bodies.push({
        id: pl.id,
        pos: pl.pos,
        radius: spec.radius ?? 0.45,
        mass: spec.mass ?? 1,
        set: (p) => (pl.pos = p),
      });
    }
    return bodies;
  }

  /** Unit-vs-unit blocking for commanded movement: a move may not enter
   * another live body's circle. Same axis-separated slide + never-trapped
   * escape rule as buildings (an overlapped start moves freely — the
   * separation pass untangles it). */
  private slideAgainstUnits(selfId: string, from: Vec2, to: Vec2, radius: number): Vec2 {
    const others = this.collisionBodies().filter((b) => b.id !== selfId);
    const overlaps = (x: number, y: number) =>
      others.some((b) => {
        const rr = radius + b.radius;
        const dx = x - b.pos[0];
        const dy = y - b.pos[1];
        return dx * dx + dy * dy < rr * rr;
      });
    if (overlaps(from[0], from[1]) || !overlaps(to[0], to[1])) return to;
    if (!overlaps(to[0], from[1])) return [to[0], from[1]];
    if (!overlaps(from[0], to[1])) return [from[0], to[1]];
    return [from[0], from[1]];
  }

  /** Post-move separation pass (host tick): resolve every overlapping pair of
   * circle bodies by pushing them apart along the center line, weighted by
   * mass (heavier yields less), then re-clamp everyone out of buildings and
   * map bounds. Catches what commanded slides can't: spawn stacks, knockback
   * landings, monsters converging on one target. Deterministic: fixed body
   * order, two relaxation iterations. */
  resolveUnitCollisions(): void {
    const bodies = this.collisionBodies();
    for (let iter = 0; iter < 4; iter++) {
      for (let i = 0; i < bodies.length; i++) {
        for (let j = i + 1; j < bodies.length; j++) {
          const a = bodies[i]!;
          const b = bodies[j]!;
          const rr = a.radius + b.radius;
          let dx = b.pos[0] - a.pos[0];
          let dy = b.pos[1] - a.pos[1];
          const d2 = dx * dx + dy * dy;
          if (d2 >= rr * rr) continue;
          let d = Math.sqrt(d2);
          if (d < 1e-6) {
            // coincident (e.g. stacked spawn): split on a deterministic axis
            dx = 1;
            dy = 0;
            d = 0;
          } else {
            dx /= d;
            dy /= d;
          }
          const overlap = rr - d;
          const aShare = overlap * (b.mass / (a.mass + b.mass));
          const bShare = overlap - aShare;
          a.pos = [a.pos[0] - dx * aShare, a.pos[1] - dy * aShare];
          b.pos = [b.pos[0] + dx * bShare, b.pos[1] + dy * bShare];
        }
      }
    }
    // Separation must not shove a body into a wall or off the map.
    const [hx, hy] = COLONY_MAP.halfExtents;
    for (const body of bodies) {
      let [x, y] = body.pos;
      for (const b of buildingFootprints()) {
        const px = b.halfExtents[0] + body.radius - Math.abs(x - b.pos[0]);
        const py = b.halfExtents[1] + body.radius - Math.abs(y - b.pos[1]);
        if (px <= 0 || py <= 0) continue;
        // minimal-axis push out of the inflated footprint
        if (px <= py) x = b.pos[0] + Math.sign(x - b.pos[0] || 1) * (b.halfExtents[0] + body.radius);
        else y = b.pos[1] + Math.sign(y - b.pos[1] || 1) * (b.halfExtents[1] + body.radius);
      }
      body.set([Math.max(-hx, Math.min(hx, x)), Math.max(-hy, Math.min(hy, y))]);
    }
  }

  /** Effective stop/attack distance versus a target (hotspots are buildings). */
  private attackReach(monsterType: MonsterType, targetId: string): number {
    const base = MONSTERS[monsterType].attackRange;
    const hs = COLONY_MAP.hotspots.find((h) => h.id === targetId);
    if (hs) return base + Math.max(...hs.halfExtents);
    const pl = this.state.placeables.get(targetId);
    if (pl) return base + (PLACEABLES[pl.type].radius ?? 0.6);
    return base;
  }

  /** Create the colony, team pool, players, heroes and profiles (match start). */
  setupMatch(
    players: {
      playerId: string;
      callsign: string;
      accountId: string;
      heroClass: HeroClass;
      profile?: ProfileState;
    }[],
  ): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    st.monsters.clear();
    st.placeables.clear();
    st.hotspots.clear();
    for (const h of COLONY_MAP.hotspots) {
      st.hotspots.set(h.id, { id: h.id, pos: h.pos, civilians: h.civilians });
    }
    st.team.scrip = this.config.startingScrip;
    st.team.scripSpent = 0;
    st.killsByPlayer = {};
    st.wave = { number: 0, livingMonsterIds: [], spawnQueue: [], nextSpawnAt: null, bountyEarnedThisWave: 0 };
    st.phase = 'lobby';
    st.status = 'lobby';
    st.simElapsed = 0;
    st.planningStartedAt = 0;

    for (const p of players) {
      const existingProfile = st.profiles.get(p.accountId);
      const profile: ProfileState = p.profile ??
        existingProfile ?? {
          accountId: p.accountId,
          lifetimeXp: 0,
          level: 1,
          skillPoints: 0,
          abilities: { Q: 0, E: 0 },
        };
      st.profiles.set(p.accountId, profile);
      st.players.set(p.playerId, {
        id: p.playerId,
        callsign: p.callsign,
        accountId: p.accountId,
        heroClass: p.heroClass,
        ready: false,
        connected: true,
      });
      const spec = HEROES[p.heroClass];
      // Hero id == player id; saved ability allocations apply at match start (R-31/R-43).
      st.heroes.set(p.playerId, {
        id: p.playerId,
        playerId: p.playerId,
        accountId: p.accountId,
        heroClass: p.heroClass,
        pos: COLONY_MAP.teamSpawn,
        hp: spec.maxHp,
        maxHp: spec.maxHp,
        alive: true,
        respawnAt: null,
        facing: 0,
        lastDamagedAt: null,
        basicAttackCounter: 0,
        abilities: { Q: profile.abilities.Q, E: profile.abilities.E },
        cooldownUntil: { Q: 0, E: 0 },
        statusEffects: [],
        lastBasicAttackAt: null,
      });
    }
    rec.emit({ type: 'match_setup', players: players.map((p) => p.playerId) });
    return rec.outcome({ players: players.length });
  }

  /** Rematch (R-07): full match-state reset, same party/classes; profiles persist. */
  resetMatch(): CommandOutcome {
    const specs = [...this.state.players.values()]
      .filter((p) => p.connected)
      .map((p) => ({
        playerId: p.id,
        callsign: p.callsign,
        accountId: p.accountId,
        heroClass: p.heroClass ?? 'gunslinger',
      }));
    const outcome = this.setupMatch(specs);
    outcome.events.push({ type: 'match_reset' });
    return outcome;
  }

  private spawnOne(rec: Recorder, type: MonsterType, tunnelIndex: number, idx: number): string {
    const st = this.state;
    const tunnel = COLONY_MAP.entryTunnels[tunnelIndex]!;
    const mSpec = MONSTERS[type];
    // Stat tier for this wave (DEC-032): HP and damage climb every N waves,
    // bounty does not — that gap is what keeps late waves threatening instead
    // of drowning in the scrip they pay out.
    const tier = monsterTierForWave(st.wave.number, this.config.monsterTierWaves);
    const tuned = monsterStatsForTier(
      type,
      tier,
      this.config.monsterTierHpGrowth,
      this.config.monsterTierDamageGrowth,
    );
    // Deterministic jitter so spawns don't stack (R-54: same wave, same result).
    const jx = (((idx * 7) % 5) - 2) * 0.9;
    const jy = (((idx * 3) % 5) - 2) * 0.9;
    const id = `m${st.nextEntityId++}`;
    st.monsters.set(id, {
      id,
      type,
      pos: [tunnel.pos[0] + jx, tunnel.pos[1] + jy],
      hp: tuned.hp,
      maxHp: tuned.hp,
      alive: true,
      damage: tuned.damage,
      bounty: mSpec.bounty, // never tiered — see SimConfig.monsterTierWaves
      baseSpeed: mSpec.speed,
      currentSpeed: mSpec.speed,
      targetId: null,
      statusEffects: [],
      lastAttackAt: null,
      lastCreditPlayerId: null,
      lastShotByDefenderId: null,
      lastShotByDefenderAt: null,
    });
    st.wave.livingMonsterIds.push(id);
    rec.emit({
      type: 'monster_spawned',
      monster_id: id,
      monster_type: type,
      pos: [tunnel.pos[0] + jx, tunnel.pos[1] + jy],
      tunnel_id: tunnel.id,
      tier,
      hp: tuned.hp,
      damage: tuned.damage,
      bounty: mSpec.bounty,
    });
    return id;
  }

  /** Queue the current wave's monsters and release the first batch (T-17).
   * Remaining batches release over time via tickSpawnQueue — a wave is one
   * escalating assault, not a single wall (pressure curve, R-06/R-19). */
  spawnWave(): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    // Party-size scaling: 1.5x monsters per extra player (R-19 co-op pressure).
    const spec = waveSpecForPlayers(st.wave.number, st.players.size);
    const order: MonsterType[] = ['shambler', 'ravager', 'spitter', 'burrower', 'bull_behemoth'];
    // Interleave types across tunnels deterministically.
    st.wave.spawnQueue = [];
    let idx = 0;
    for (const type of order) {
      const count = spec.composition[type] ?? 0;
      for (let k = 0; k < count; k++) {
        st.wave.spawnQueue.push({
          type,
          tunnelIndex: spec.activeTunnels[idx % spec.activeTunnels.length]!,
        });
        idx++;
      }
    }
    const total = st.wave.spawnQueue.length;
    const spawned = this.releaseSpawnBatch(rec);
    rec.emit({ type: 'wave_spawned', wave: st.wave.number, count: total });
    return rec.outcome({ wave: st.wave.number, spawned, queued: st.wave.spawnQueue.length });
  }

  private releaseSpawnBatch(rec: Recorder): string[] {
    const st = this.state;
    const batch = st.wave.spawnQueue.splice(0, this.config.spawnBatchSize);
    const spawned = batch.map((b, i) =>
      this.spawnOne(rec, b.type, b.tunnelIndex, st.nextEntityId + i),
    );
    st.wave.nextSpawnAt =
      st.wave.spawnQueue.length > 0
        ? st.simElapsed + this.config.spawnBatchIntervalSeconds
        : null;
    return spawned;
  }

  /** Host-driven: release the next spawn batch when its time comes. */
  tickSpawnQueue(): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    if (
      st.phase === 'combat' &&
      st.wave.spawnQueue.length > 0 &&
      st.wave.nextSpawnAt !== null &&
      st.simElapsed >= st.wave.nextSpawnAt
    ) {
      this.releaseSpawnBatch(rec);
    }
    return rec.outcome({});
  }

  /** R-05 partial preview: which tunnels activate for the upcoming wave —
   * never the composition. */
  upcomingEntryTunnels(): { wave: number; tunnel_ids: string[] } {
    const wave = Math.max(1, this.state.wave.number);
    const spec = waveSpec(wave);
    return {
      wave,
      tunnel_ids: spec.activeTunnels.map((i) => COLONY_MAP.entryTunnels[i]!.id),
    };
  }

  /** S5 interstitial data (R-04). */
  interstitialData(): { wave: number; bounty_earned: number; civilians_remaining: number } {
    return {
      wave: this.state.wave.number,
      bounty_earned: this.state.wave.bountyEarnedThisWave,
      civilians_remaining: this.totalCivilians(),
    };
  }

  /** Chew down anything with an HP lifespan: colonists, turrets (DEC-030). */
  private damagePlaceable(rec: Recorder, pl: PlaceableState, damage: number): void {
    const from = pl.hp ?? 0;
    pl.hp = Math.max(0, from - damage);
    rec.change(pl.id, 'hp', from, pl.hp);
    rec.emit({ type: 'placeable_damaged', placeable_id: pl.id, amount: damage });
    if (pl.hp === 0 && this.removePlaceable(rec, pl)) {
      rec.emit({ type: 'placeable_destroyed', placeable_id: pl.id });
    }
  }

  /** Gate every monster hit through the once-per-second cadence (T-15, R-18).
   * The boundary is inclusive, matching the G-019 convention. Per monster. */
  tryMonsterAttack(monsterId: string): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const m = st.monsters.get(monsterId);
    if (!m || !m.alive) return rec.outcome({ attacked: false, reason: 'dead' });
    if (st.phase !== 'combat') return rec.outcome({ attacked: false, reason: 'wrong_phase' });
    if (!m.targetId) return rec.outcome({ attacked: false, reason: 'no_target' });
    if (
      m.lastAttackAt !== null &&
      st.simElapsed - m.lastAttackAt < this.config.monsterAttackIntervalSeconds
    ) {
      return rec.outcome({ attacked: false, reason: 'cooldown' });
    }

    const targetPos = this.entityPos(m.targetId);
    if (!targetPos) return rec.outcome({ attacked: false, reason: 'invalid_target' });
    const reach = this.attackReach(m.type, m.targetId);
    if (distance(m.pos, targetPos) > reach) {
      return rec.outcome({ attacked: false, reason: 'out_of_range' });
    }

    const hotspot = st.hotspots.get(m.targetId);
    const hero = st.heroes.get(m.targetId);
    const placeable = st.placeables.get(m.targetId);
    if (hotspot && hotspot.civilians >= 1) {
      this.mergeInto(
        rec,
        this.applyHotspotAttack({ attackerId: m.id, damage: m.damage, targetId: hotspot.id }),
      );
    } else if (hero && hero.alive) {
      this.mergeInto(
        rec,
        this.applyHeroDamage({ attackerId: m.id, damage: m.damage, targetId: hero.id }),
      );
    } else if (placeable && placeable.exists && placeable.hp !== null) {
      this.damagePlaceable(rec, placeable, m.damage);
    } else {
      return rec.outcome({ attacked: false, reason: 'invalid_target' });
    }
    m.lastAttackAt = st.simElapsed;
    rec.emit({ type: 'monster_attacked', monster_id: m.id, monster_type: m.type, target_id: m.targetId });
    return rec.outcome({ attacked: true, target_id: m.targetId });
  }

  /** Advance every living targeting monster toward its target (T-18). The sim
   * owns HOW FAR (speed × dt, honouring slows); the injected path oracle owns
   * WHICH WAY (R-18 navmesh stays in the shell). */
  moveMonsters(dt: number): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    if (st.phase !== 'combat') return rec.outcome({ moved: 0 });
    let moved = 0;
    for (const m of st.monsters.values()) {
      if (!m.alive || !m.targetId) continue;
      const targetPos = this.entityPos(m.targetId);
      if (!targetPos) continue;
      const stopAt = this.attackReach(m.type, m.targetId);
      const d = distance(m.pos, targetPos);
      if (d <= stopAt) continue;
      const dir = this.pathOracle.direction(m.pos, targetPos);
      const step = Math.min(m.currentSpeed * dt, d - stopAt);
      const radius = MONSTERS[m.type].radius;
      let next = this.slideAgainstBuildings(
        m.pos,
        [m.pos[0] + dir[0] * step, m.pos[1] + dir[1] * step],
        radius,
        true, // AI steerer: round the corner rather than press into it
      );
      // Monsters may not walk through heroes (monster-vs-monster crowding is
      // resolved by the separation pass so packs don't jam single-file).
      const heroBlock = (x: number, y: number) =>
        [...this.state.heroes.values()].some((h) => {
          if (!h.alive || h.id === m.targetId) return false;
          const rr = radius + HEROES[h.heroClass].radius;
          const dx = x - h.pos[0];
          const dy = y - h.pos[1];
          return dx * dx + dy * dy < rr * rr;
        });
      if (!heroBlock(m.pos[0], m.pos[1]) && heroBlock(next[0], next[1])) {
        if (!heroBlock(next[0], m.pos[1])) next = [next[0], m.pos[1]];
        else if (!heroBlock(m.pos[0], next[1])) next = [m.pos[0], next[1]];
        else next = m.pos;
      }
      m.pos = next;
      moved++;
    }
    return rec.outcome({ moved });
  }

  /** Hero movement on a commanded direction (R-30); dead heroes do not move. */
  moveHero(heroId: string, dir: Vec2, dt: number): CommandOutcome {
    const rec = new Recorder();
    const hero = this.state.heroes.get(heroId);
    if (!hero || !hero.alive) return rec.outcome({ moved: false });
    const len = Math.hypot(dir[0], dir[1]);
    if (len === 0) return rec.outcome({ moved: false });
    const spec = HEROES[hero.heroClass];
    const [hx, hy] = COLONY_MAP.halfExtents;
    const nx = hero.pos[0] + (dir[0] / len) * spec.moveSpeed * dt;
    const ny = hero.pos[1] + (dir[1] / len) * spec.moveSpeed * dt;
    let slid = this.slideAgainstBuildings(hero.pos, [nx, ny], spec.radius);
    slid = this.slideAgainstUnits(heroId, hero.pos, slid, spec.radius);
    hero.pos = [
      Math.max(-hx, Math.min(hx, slid[0])),
      Math.max(-hy, Math.min(hy, slid[1])),
    ];
    return rec.outcome({ moved: true, pos: hero.pos });
  }

  /** Set hero aim (faces mouse cursor, R-30). Shell-supplied each frame. */
  setHeroFacing(heroId: string, facing: number): void {
    const hero = this.state.heroes.get(heroId);
    if (hero) hero.facing = facing;
  }

  /** Med stations restore 15 HP/s in radius 5 out of a finite 270 HP budget
   * (R-23, DEC-030, DEC-033). The budget is spent in HP ACTUALLY RESTORED, so a
   * full-health target parked on the station costs it nothing, and the last tick
   * is clamped so exactly the budget is delivered before the station expires.
   *
   * Repairs colonists and turrets as well as heroes (DEC-033): once DEC-031 made
   * defenders take real fire there was no repair path at all, and a chewed-down
   * turret was 250 scrip that could only ever go down. HEROES ARE SERVED FIRST
   * within a tick, so a dying hero can never lose healing to a turret that
   * happens to sort earlier. */
  tickMedStations(dt: number): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    let healedTotal = 0;
    const expired: string[] = [];
    for (const pl of st.placeables.values()) {
      if (!pl.exists || pl.type !== 'med_station') continue;
      const rate = PLACEABLES.med_station.healPerSecond!;
      const radius = PLACEABLES.med_station.healRadius!;
      const budget = pl.budgetRemaining;
      let spent = 0;
      // Heroes first, then defenders; each group in id order so a shared budget
      // splits the same way every run (R-54 determinism).
      const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : 1);
      type HealTarget = { id: string; hp: number; maxHp: number; pos: Vec2; heal: (v: number) => void };
      const targets: HealTarget[] = [];
      for (const hero of [...st.heroes.values()].sort(byId)) {
        if (!hero.alive) continue;
        targets.push({
          id: hero.id, hp: hero.hp, maxHp: hero.maxHp, pos: hero.pos,
          heal: (v) => { hero.hp = v; },
        });
      }
      for (const d of [...st.placeables.values()].sort(byId)) {
        // hp !== null is exactly "a body monsters can chew" — colonists and
        // turrets. Traps and other med stations carry no hp and are skipped.
        if (!d.exists || d.hp === null || d.maxHp === null) continue;
        const body = d;
        targets.push({
          id: body.id, hp: body.hp!, maxHp: body.maxHp!, pos: body.pos,
          heal: (v) => { body.hp = v; },
        });
      }
      for (const t of targets) {
        if (t.hp >= t.maxHp) continue;
        if (distance(t.pos, pl.pos) > radius) continue;
        let amount = rate * dt;
        if (budget !== null) amount = Math.min(amount, budget - spent);
        if (amount <= 0) break;
        const before = t.hp;
        const after = Math.min(t.maxHp, before + amount);
        if (after !== before) {
          t.heal(after);
          rec.change(t.id, 'hp', before, after);
        }
        spent += after - before;
      }
      if (spent > 0) {
        if (budget !== null) {
          pl.budgetRemaining = Math.max(0, budget - spent);
          rec.change(pl.id, 'budget_remaining', budget, pl.budgetRemaining);
        }
        // sparse pulse event (~1/s per station) for the heal-pulse feel sprite
        if (pl.lastFiredAt === null || st.simElapsed - pl.lastFiredAt >= 1) {
          pl.lastFiredAt = st.simElapsed;
          rec.emit({ type: 'med_pulse', placeable_id: pl.id });
        }
      }
      if (pl.budgetRemaining !== null && pl.budgetRemaining <= 0) {
        if (this.removePlaceable(rec, pl)) {
          expired.push(pl.id);
          rec.emit({ type: 'placeable_expired', placeable_id: pl.id, reason: 'budget' });
        }
      }
      healedTotal += spent;
    }
    return rec.outcome({ healed_total: healedTotal, expired });
  }

  /** Colonists advance on what they can shoot and fall back to their post when
   * the field is clear (DEC-030). Leashed: a colonist never stands further
   * than `leash` from the spot it was placed on, so a defensive line holds its
   * shape instead of unravelling across the colony. Turrets never move. */
  moveDefenders(dt: number): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    if (st.phase !== 'combat') return rec.outcome({ moved: 0 });
    let moved = 0;
    for (const pl of st.placeables.values()) {
      if (!pl.exists || !isMobileDefender(pl.type)) continue;
      const spec = PLACEABLES[pl.type];
      const leash = spec.leash!;
      const radius = spec.radius ?? 0.45;
      // Scan from the POST, not the current position: the engageable set is
      // everything the colonist could reach without breaking its leash, so it
      // never chases a monster it would have to abandon a step later.
      const target = this.nearestMonsterInRange(pl.placementPos, leash + spec.range!);
      const goal: Vec2 = target ? target.pos : pl.placementPos;
      const stopAt = target ? spec.range! : 0;
      const d = distance(pl.pos, goal);
      if (d <= stopAt + 1e-9) continue;

      const dir = this.pathOracle.direction(pl.pos, goal);
      const step = Math.min(spec.moveSpeed! * dt, d - stopAt);
      let next: Vec2 = [pl.pos[0] + dir[0] * step, pl.pos[1] + dir[1] * step];

      const fromPost = distance(next, pl.placementPos);
      if (fromPost > leash) {
        const ux = (next[0] - pl.placementPos[0]) / fromPost;
        const uy = (next[1] - pl.placementPos[1]) / fromPost;
        next = [pl.placementPos[0] + ux * leash, pl.placementPos[1] + uy * leash];
      }
      next = this.slideAgainstBuildings(pl.pos, next, radius);
      next = this.slideAgainstUnits(pl.id, pl.pos, next, radius);
      if (next[0] === pl.pos[0] && next[1] === pl.pos[1]) continue;
      pl.pos = next;
      moved++;
    }
    const defenders = [...st.placeables.values()]
      .filter((pl) => pl.exists && isMobileDefender(pl.type))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((pl) => ({ id: pl.id, pos: pl.pos }));
    return rec.outcome({ moved, defenders });
  }

  /** Out-of-combat regen: 2 HP/s after 5s untouched (R-35); stacks with med. */
  tickHeroRegen(dt: number): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    for (const hero of st.heroes.values()) {
      if (!hero.alive || hero.hp >= hero.maxHp) continue;
      const untouched =
        hero.lastDamagedAt === null ||
        st.simElapsed - hero.lastDamagedAt >= this.config.heroRegenDelaySeconds;
      if (untouched) {
        hero.hp = Math.min(hero.maxHp, hero.hp + this.config.heroRegenPerSecond * dt);
      }
    }
    return rec.outcome({});
  }

  private applyLassoTo(rec: Recorder, m: MonsterState, durationMult: number): void {
    const spec = HEROES.rancher.abilities.Q;
    const mult = spec.slowMultiplier ?? 0.5;
    const duration = (spec.slowDurationSeconds ?? 3.0) * durationMult;
    const expiresAt = this.state.simElapsed + duration;
    const effectsFrom = m.statusEffects;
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
  }

  /** Production Q/E cast path: unlock + cooldown gated, rank-scaled (R-31/32). */
  castAbility(req: {
    casterId: string;
    slot: AbilitySlot;
    aimDir?: Vec2;
    targetId?: string;
    entitiesOnLine?: string[];
  }): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const hero = st.heroes.get(req.casterId);
    if (!hero || !hero.alive) {
      rec.emit({ type: 'ability_rejected', reason: 'dead', hero_id: req.casterId });
      return rec.outcome({ accepted: false, slot: req.slot, rejection_reason: 'dead' });
    }
    const rank = hero.abilities[req.slot];
    const reject = (reason: string): CommandOutcome => {
      rec.emit({ type: 'ability_rejected', reason, hero_id: hero.id, slot: req.slot });
      return rec.outcome({ accepted: false, slot: req.slot, rejection_reason: reason });
    };
    if (rank === 0) return reject('locked');
    if (st.simElapsed < hero.cooldownUntil[req.slot]) return reject('cooldown');

    const classSpec = HEROES[hero.heroClass];
    const ability = classSpec.abilities[req.slot];
    const rankMult = 1 + classSpec.rankMultiplier * (rank - 1);
    const cooldown = classSpec.cooldowns[req.slot];
    hero.cooldownUntil[req.slot] = st.simElapsed + cooldown;
    rec.emit({ type: 'ability_cast', hero_id: hero.id, slot: req.slot, ability: ability.name });

    const line = req.entitiesOnLine ?? [];
    const creditAndDamage = (m: MonsterState, dmg: number): void => {
      this.damageMonster(rec, m, dmg);
      m.lastCreditPlayerId = hero.playerId;
      rec.emit({ type: 'monster_damaged', monster_id: m.id, amount: dmg, by: hero.id });
    };
    const firstLivingOnLine = (): MonsterState | null => {
      for (const id of line) {
        const m = st.monsters.get(id);
        if (m?.alive) return m;
      }
      return null;
    };

    switch (ability.name) {
      case 'fan_the_hammer': {
        const dmg = Math.round((ability.damage ?? 15) * rankMult);
        for (let shot = 0; shot < (ability.shots ?? 6); shot++) {
          const m = firstLivingOnLine();
          if (!m) break;
          creditAndDamage(m, dmg);
        }
        break;
      }
      case 'deadeye': {
        const dmg = Math.round((ability.damage ?? 60) * rankMult);
        for (const id of line) {
          const m = st.monsters.get(id);
          if (m?.alive) creditAndDamage(m, dmg); // piercing: every monster on the line
        }
        break;
      }
      case 'lasso': {
        // One throw ropes several bodies (owner directive 2026-08-27): the
        // aimed monster first, then down the aim line to the target cap.
        // `applyAbility` stays the single-target primitive G-018 pins.
        const max = ability.maxTargets ?? 1;
        const roped: MonsterState[] = [];
        const direct = req.targetId ? st.monsters.get(req.targetId) : undefined;
        if (direct?.alive) roped.push(direct);
        for (const id of line) {
          if (roped.length >= max) break;
          const m = st.monsters.get(id);
          if (m?.alive && !roped.includes(m)) roped.push(m);
        }
        for (const m of roped) this.applyLassoTo(rec, m, rankMult);
        break;
      }
      case 'stampede': {
        const dir = req.aimDir ?? [1, 0];
        const len = Math.hypot(dir[0], dir[1]) || 1;
        const ux = dir[0] / len;
        const uy = dir[1] / len;
        const dash = ability.dashDistance ?? 6;
        const [hx, hy] = COLONY_MAP.halfExtents;
        const from: Vec2 = [hero.pos[0], hero.pos[1]];
        const dashed = this.sweepAgainstBuildings(
          from,
          [from[0] + ux * dash, from[1] + uy * dash],
          HEROES[hero.heroClass].radius,
        );
        hero.pos = [
          Math.max(-hx, Math.min(hx, dashed[0])),
          Math.max(-hy, Math.min(hy, dashed[1])),
        ];

        // A charge is a body, not a ray (owner directive 2026-08-27): everything
        // in the corridor actually run through takes the hit and the shove — the
        // swept span is the distance the dash TRAVELLED, so a charge stopped
        // short by a wall cannot hit what is beyond it. Computed here, from sim
        // state, the same way whirl picks its AoE — `line` is a 16-unit aim ray
        // and describes neither the width nor the length of a stampede.
        const halfWidth = ability.radius ?? 1.8;
        const travelled = Math.hypot(hero.pos[0] - from[0], hero.pos[1] - from[1]);
        const dmg = Math.round((ability.damage ?? 30) * rankMult);
        const kb = ability.knockback ?? 3;
        const caught = [...st.monsters.values()]
          .filter((m) => {
            if (!m.alive) return false;
            const dx = m.pos[0] - from[0];
            const dy = m.pos[1] - from[1];
            const along = dx * ux + dy * uy;
            if (along < -halfWidth || along > travelled + halfWidth) return false;
            const lateral = Math.abs(dx * uy - dy * ux);
            return lateral <= halfWidth + MONSTERS[m.type].radius;
          })
          .sort((a, b) => (a.id < b.id ? -1 : 1));
        for (const m of caught) {
          creditAndDamage(m, dmg);
          if (m.alive) {
            m.pos = this.sweepAgainstBuildings(
              m.pos,
              [m.pos[0] + ux * kb, m.pos[1] + uy * kb],
              MONSTERS[m.type].radius,
            );
          }
        }
        break;
      }
      case 'whirl': {
        const dmg = Math.round((ability.damage ?? 35) * rankMult);
        const radius = ability.radius ?? 3.5;
        const targets = [...st.monsters.values()]
          .filter((m) => m.alive && distance(m.pos, hero.pos) <= radius)
          .sort((a, b) => (a.id < b.id ? -1 : 1));
        for (const m of targets) creditAndDamage(m, dmg);
        break;
      }
      case 'bulwark': {
        const expiresAt = st.simElapsed + (ability.durationSeconds ?? 2.0) * rankMult;
        const effectsFrom = hero.statusEffects;
        const newEffects = [
          ...effectsFrom.filter((e) => e.type !== 'bulwark'),
          { type: 'bulwark', expires_at: expiresAt },
        ];
        rec.change(hero.id, 'status_effects', effectsFrom, newEffects);
        hero.statusEffects = newEffects;
        rec.emit({ type: 'status_applied', status: 'bulwark', target_id: hero.id });
        break;
      }
    }

    return rec.outcome({
      accepted: true,
      slot: req.slot,
      ability: ability.name,
      cooldown_until: hero.cooldownUntil[req.slot],
    });
  }

  /** Reap monsters that died to traps/turrets/abilities: pay bounty, credit XP,
   * complete the wave — the composition the fixtures test as two operations. */
  settleDeaths(): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    for (const id of [...st.wave.livingMonsterIds]) {
      const m = st.monsters.get(id);
      if (!m || m.alive) continue;
      const bounty = m.bounty;
      const credit = m.lastCreditPlayerId;
      this.mergeInto(rec, this.recordMonsterKill({ monsterId: id, killerHeroId: credit }));
      if (credit) {
        const player = st.players.get(credit);
        if (player && st.profiles.has(player.accountId)) {
          this.mergeInto(
            rec,
            this.awardKillXp({ heroId: credit, accountId: player.accountId, bounty }),
          );
        }
      }
    }
    return rec.outcome({});
  }

  /** Mid-match disconnect (R-53): hero despawns, monsters retarget naturally. */
  setPlayerDisconnected(playerId: string): CommandOutcome {
    const rec = new Recorder();
    const st = this.state;
    const player = st.players.get(playerId);
    if (!player) return rec.outcome({});
    player.connected = false;
    const hero = st.heroes.get(playerId);
    if (hero && hero.alive) {
      hero.alive = false;
      rec.change(hero.id, 'alive', true, false);
    }
    rec.emit({ type: 'player_disconnected', player_id: playerId });
    return rec.outcome({ player_id: playerId });
  }
}

export { MONSTERS, HEROES, PLACEABLES, distance };
export type { SimConfig };
export type { HeroState };
