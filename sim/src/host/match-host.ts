// MatchHost (T-10): the authority-side spine. Drives every sim tick the sim
// cannot schedule itself — planning timer, status effects, movement, monster
// attacks (gated through tryMonsterAttack, R-18), trap edge-triggering,
// defender movement and fire cadence, med stations, regen, respawns, death
// settling, interstitial
// auto-advance. Runs identically in the server room (co-op) and in-browser
// (solo). The shell NEVER mutates sim state directly — it calls the command
// wrappers here, and renders from replicated state + the drained event stream.

import { COLONY_MAP } from '../config/map.js';
import { HEROES } from '../config/heroes.js';
import { PLACEABLES, isDefender } from '../config/placeables.js';
import { distance, type AbilitySlot, type Vec2 } from '../types.js';
import type { CommandOutcome, SimEvent } from '../recorder.js';
import type { MatchSim } from '../match-sim.js';


export class MatchHost {
  private eventBuffer: SimEvent[] = [];
  /** Monsters currently standing on each trap (edge-triggering). */
  private trapOccupancy = new Map<string, Set<string>>();
  private interstitialUntil: number | null = null;

  constructor(readonly sim: MatchSim) {}

  /** Route a command outcome: buffer its events, react to lifecycle events. */
  private execute(outcome: CommandOutcome): CommandOutcome {
    this.eventBuffer.push(...outcome.events);
    for (const e of outcome.events) {
      if (e.type === 'wave_complete') {
        this.interstitialUntil = this.sim.state.simElapsed + this.sim.config.interstitialSeconds;
      } else if (e.type === 'combat_started') {
        this.execute(this.sim.spawnWave());
      } else if (e.type === 'match_defeat') {
        // Profiles persist at match end (R-43; level-up saves are sim-side).
        for (const profile of this.sim.state.profiles.values()) {
          this.sim.profileStore.save(profile);
        }
      }
    }
    return outcome;
  }

  /** Events emitted since the last drain — the shell's feel/UI stream. */
  drainEvents(): SimEvent[] {
    const out = this.eventBuffer;
    this.eventBuffer = [];
    return out;
  }

  // -- lifecycle ------------------------------------------------------------

  setupMatch(players: Parameters<MatchSim['setupMatch']>[0]): CommandOutcome {
    this.trapOccupancy.clear();
    this.interstitialUntil = null;
    return this.execute(this.sim.setupMatch(players));
  }

  /** Lobby → planning for wave 1. */
  startMatch(): CommandOutcome {
    return this.execute(this.sim.beginPlanningPhase());
  }

  resetMatch(): CommandOutcome {
    this.trapOccupancy.clear();
    this.interstitialUntil = null;
    return this.execute(this.sim.resetMatch());
  }

  // -- player commands (shell-facing wrappers; no rules here) ---------------

  setPlayerReady(playerId: string): CommandOutcome {
    const st = this.sim.state;
    if (st.phase === 'lobby') {
      const outcome = this.execute(this.sim.setPlayerReady(playerId));
      if ((outcome.result as { all_ready?: boolean }).all_ready) this.startMatch();
      return outcome;
    }
    if (this.interstitialUntil !== null) return { result: { ignored: true }, stateChanges: [], events: [], externalCalls: [] };
    return this.execute(this.sim.setPlayerReady(playerId));
  }

  purchasePlacement(req: Parameters<MatchSim['purchasePlacement']>[0]): CommandOutcome {
    return this.execute(this.sim.purchasePlacement(req));
  }

  sellPlacement(req: Parameters<MatchSim['sellPlacement']>[0]): CommandOutcome {
    return this.execute(this.sim.sellPlacement(req));
  }

  spendSkillPoint(req: Parameters<MatchSim['spendSkillPoint']>[0]): CommandOutcome {
    return this.execute(this.sim.spendSkillPoint(req));
  }

  moveHero(heroId: string, dir: Vec2, dt: number): void {
    this.sim.moveHero(heroId, dir, dt);
  }

  setHeroFacing(heroId: string, facing: number): void {
    this.sim.setHeroFacing(heroId, facing);
  }

  /** SPACE basic attack along the cursor aim line (T-25). Geometry decides
   * who is on the line; the sim decides who is hit and for how much. */
  basicAttack(heroId: string, aimDir: Vec2): CommandOutcome | null {
    const st = this.sim.state;
    if (st.phase !== 'combat') return null;
    const hero = st.heroes.get(heroId);
    if (!hero || !hero.alive) return null;
    const spec = HEROES[hero.heroClass].basic;
    const damage = spec.damage * (spec.pellets ?? 1);
    const line = this.aimLineEntities(hero.pos, aimDir, spec.range);
    return this.execute(
      this.sim.resolveHeroAttack({ attackerId: heroId, damage, entitiesOnLine: line }),
    );
  }

  castAbility(heroId: string, slot: AbilitySlot, aimDir: Vec2): CommandOutcome | null {
    const st = this.sim.state;
    if (st.phase !== 'combat') return null;
    const hero = st.heroes.get(heroId);
    if (!hero) return null;
    const range = 16;
    const line = this.aimLineEntities(hero.pos, aimDir, range);
    return this.execute(
      this.sim.castAbility({ casterId: heroId, slot, aimDir, entitiesOnLine: line }),
    );
  }

  setPlayerDisconnected(playerId: string): CommandOutcome {
    return this.execute(this.sim.setPlayerDisconnected(playerId));
  }

  recordDefeatToLeaderboard(req: Parameters<MatchSim['recordDefeatToLeaderboard']>[0]): CommandOutcome {
    return this.execute(this.sim.recordDefeatToLeaderboard(req));
  }

  /** Monster ids crossed by the aim ray, nearest first, from sim state only. */
  aimLineEntities(origin: Vec2, dir: Vec2, range: number, halfWidth = 0.9): string[] {
    const len = Math.hypot(dir[0], dir[1]) || 1;
    const ux = dir[0] / len;
    const uy = dir[1] / len;
    const hits: { id: string; along: number }[] = [];
    for (const m of this.sim.state.monsters.values()) {
      if (!m.alive) continue;
      const dx = m.pos[0] - origin[0];
      const dy = m.pos[1] - origin[1];
      const along = dx * ux + dy * uy;
      if (along < 0 || along > range) continue;
      const lateral = Math.abs(dx * uy - dy * ux);
      if (lateral <= halfWidth) hits.push({ id: m.id, along });
    }
    hits.sort((a, b) => a.along - b.along || (a.id < b.id ? -1 : 1));
    return hits.map((h) => h.id);
  }

  // -- the tick -------------------------------------------------------------

  step(dt: number): void {
    const st = this.sim.state;
    st.simElapsed += dt;

    if (st.phase === 'planning') {
      // Recovery keeps running between waves (DEC-034). These sat inside the
      // combat-only block below, which made a Med Station inert during the one
      // stretch where repair is both visible and useful: you place it beside a
      // chewed turret, the timer runs down, and nothing happens. It also broke
      // R-35 outright — "out-of-combat regen, 2 HP/s after 5s untouched" — since
      // planning is the most out-of-combat the match ever gets.
      this.execute(this.sim.tickMedStations(dt));
      this.sim.tickHeroRegen(dt);
      if (this.interstitialUntil !== null) {
        if (st.simElapsed >= this.interstitialUntil) {
          this.interstitialUntil = null;
          this.execute(this.sim.beginPlanningPhase());
        }
      } else if (
        st.simElapsed - st.planningStartedAt >=
        this.sim.planningSecondsForWave(st.wave.number)
      ) {
        this.execute(this.sim.expirePlanningTimer());
      }
      return;
    }

    if (st.phase !== 'combat') return;

    this.execute(this.sim.tickSpawnQueue());
    this.execute(this.sim.tickStatusEffects());

    // Retarget every step: cheap at wave scale, keeps targets valid (T-02 rules).
    for (const m of st.monsters.values()) {
      if (m.alive) this.execute(this.sim.selectTarget(m.id));
    }

    this.sim.moveMonsters(dt);
    // Colonists walk too (DEC-030) — before separation, so the same pass
    // untangles them from the bodies they just closed on.
    this.execute(this.sim.moveDefenders(dt));
    // Body separation: no creature interpenetrates another (spawn stacks,
    // knockback landings, packs converging on one target all untangle here).
    this.sim.resolveUnitCollisions();
    this.tickTraps();

    for (const m of st.monsters.values()) {
      if (m.alive) this.execute(this.sim.tryMonsterAttack(m.id));
      if ((st.phase as string) !== 'combat') break; // defeat mid-loop ends the wave
    }

    if ((st.phase as string) === 'combat') {
      for (const d of [...st.placeables.values()]) {
        if (!d.exists || !isDefender(d.type)) continue;
        const interval = PLACEABLES[d.type].fireInterval ?? 1.0;
        if (d.lastFiredAt === null || st.simElapsed - d.lastFiredAt >= interval) {
          this.execute(this.sim.defenderTick(d.id));
        }
      }
      this.execute(this.sim.tickMedStations(dt));
      this.sim.tickHeroRegen(dt);
      this.execute(this.sim.tickRespawns(COLONY_MAP.teamSpawn));
      this.execute(this.sim.settleDeaths());
    }
  }

  /** Edge-triggered traps: fire when a monster ENTERS the trigger radius. */
  private tickTraps(): void {
    const st = this.sim.state;
    for (const pl of [...st.placeables.values()]) {
      if (!pl.exists || (pl.type !== 'spike_trap' && pl.type !== 'dynamite_trap')) continue;
      let occupancy = this.trapOccupancy.get(pl.id);
      if (!occupancy) {
        occupancy = new Set();
        this.trapOccupancy.set(pl.id, occupancy);
      }
      const inside = new Set<string>();
      for (const m of st.monsters.values()) {
        if (!m.alive) continue;
        const trigger = PLACEABLES[pl.type].triggerRadius ?? 1.2;
        if (distance(m.pos, pl.pos) <= trigger) inside.add(m.id);
      }
      for (const id of inside) {
        if (!occupancy.has(id) && pl.exists) {
          this.execute(this.sim.triggerPlaceable({ placeableId: pl.id, monsterId: id }));
          if (!pl.exists) break; // dynamite detonated / spike broke
        }
      }
      this.trapOccupancy.set(pl.id, inside);
      if (!pl.exists) this.trapOccupancy.delete(pl.id);
    }
  }
}
