// Balance probe (web port, T-14): drives the REAL MatchSim + MatchHost through
// a faithful mirror of the shell's host schedule with scripted players —
// perfect aim and uptime, no human movement finesse (see FINDINGS.md).
// Run: npx tsx tools/balance-probe/probe.ts

import { COLONY_MAP, HEROES, MatchHost, MatchSim } from '../../sim/src/index.js';
import type { HeroClass, MonsterState, Vec2 } from '../../sim/src/index.js';

type AimPolicy = 'nearest' | 'threat';

interface Policy {
  name: string;
  players: HeroClass[];
  buy: boolean;
  aim: AimPolicy;
  basicsOnly?: boolean;
}

const POLICIES: Policy[] = [
  { name: 'solo, basics only, no purchases', players: ['gunslinger'], buy: false, aim: 'nearest', basicsOnly: true },
  { name: 'solo, full kit, nearest-monster aim', players: ['gunslinger'], buy: true, aim: 'nearest' },
  { name: 'solo, full kit + THREAT-priority aim', players: ['gunslinger'], buy: true, aim: 'threat' },
  { name: 'two players, full kit', players: ['gunslinger', 'sawbones'], buy: true, aim: 'threat' },
];

const DT = 1 / 30;
const SIM_CAP_SECONDS = 45 * 60;
const WAVE_CAP = 15;

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function pickTarget(sim: MatchSim, heroPos: Vec2, aim: AimPolicy): MonsterState | null {
  const living = [...sim.state.monsters.values()].filter((m) => m.alive);
  if (living.length === 0) return null;
  if (aim === 'threat') {
    // kill what is about to land damage: monsters at/near their attack range
    // of a shelter first (spitters on their line, walkers at the door)
    const threats = living
      .map((m) => {
        let best = Infinity;
        for (const hs of sim.state.hotspots.values()) {
          if (hs.civilians < 1) continue;
          const spec = sim.state.monsters.get(m.id)!;
          void spec;
          const d = dist(m.pos, hs.pos);
          best = Math.min(best, d);
        }
        return { m, shelterDist: best };
      })
      .sort((a, b) => a.shelterDist - b.shelterDist);
    const urgent = threats.filter((t) => t.shelterDist < 14);
    if (urgent.length > 0) return urgent[0]!.m;
  }
  return living.sort((a, b) => dist(a.pos, heroPos) - dist(b.pos, heroPos))[0]!;
}

function planPurchases(host: MatchHost, sim: MatchSim): void {
  // turret nests by each shelter still standing, spikes at active tunnels
  const shelters = [...sim.state.hotspots.values()].filter((h) => h.civilians > 0);
  for (const hs of shelters) {
    if (sim.state.team.scrip < 250) break;
    host.purchasePlacement({
      playerId: 'p1',
      placeableType: 'turret',
      pos: [hs.pos[0] + 2, hs.pos[1] - 5],
    });
  }
  const tunnels = sim.upcomingEntryTunnels().tunnel_ids;
  for (const tid of tunnels) {
    if (sim.state.team.scrip < 75) break;
    const tunnel = COLONY_MAP.entryTunnels.find((t) => t.id === tid)!;
    const toward = [
      tunnel.pos[0] * 0.8,
      tunnel.pos[1] * 0.8,
    ] as Vec2;
    host.purchasePlacement({ playerId: 'p1', placeableType: 'spike_trap', pos: toward });
  }
}

function runPolicy(policy: Policy): { waveReached: number; minutes: number; civilians: number } {
  const sim = new MatchSim();
  const host = new MatchHost(sim);
  host.setupMatch(
    policy.players.map((cls, i) => ({
      playerId: `p${i + 1}`,
      callsign: `bot${i + 1}`,
      accountId: `bot${i + 1}`,
      heroClass: cls,
      profile: {
        accountId: `bot${i + 1}`,
        lifetimeXp: 0,
        level: 1,
        skillPoints: 0,
        abilities: { Q: policy.basicsOnly ? 0 : 1, E: policy.basicsOnly ? 0 : 1 },
      },
    })),
  );
  host.startMatch();

  while (sim.state.phase !== 'defeat' && sim.state.simElapsed < SIM_CAP_SECONDS) {
    if (sim.state.wave.number > WAVE_CAP) break;
    if (sim.state.phase === 'planning') {
      if (policy.buy) planPurchases(host, sim);
      for (const pid of sim.state.players.keys()) host.setPlayerReady(pid);
      host.step(DT);
      continue;
    }
    if (sim.state.phase === 'combat') {
      for (const [pid, hero] of sim.state.heroes) {
        if (!hero.alive) continue;
        const target = pickTarget(sim, hero.pos, policy.aim);
        if (target) {
          const range = HEROES[hero.heroClass].basic.range - 0.5;
          const d = dist(hero.pos, target.pos);
          const aimDir: Vec2 = [target.pos[0] - hero.pos[0], target.pos[1] - hero.pos[1]];
          if (d > range) {
            host.moveHero(pid, aimDir, DT);
          } else {
            host.basicAttack(pid, aimDir);
            if (!policy.basicsOnly) {
              host.castAbility(pid, 'Q', aimDir);
              host.castAbility(pid, 'E', aimDir);
            }
          }
        }
      }
    }
    host.step(DT);
    host.drainEvents();
  }

  const civilians = [...sim.state.hotspots.values()].reduce((a, h) => a + h.civilians, 0);
  return {
    waveReached: sim.state.wave.number,
    minutes: sim.state.simElapsed / 60,
    civilians,
  };
}

console.log('# Balance probe (TypeScript sim) —', new Date().toISOString().slice(0, 10));
console.log('| policy | outcome | wave reached | sim minutes | civilians |');
console.log('|---|---|---|---|---|');
for (const policy of POLICIES) {
  const r = runPolicy(policy);
  const outcome =
    r.waveReached > WAVE_CAP ? `survived past wave ${WAVE_CAP}` : 'defeat';
  console.log(
    `| ${policy.name} | ${outcome} | ${r.waveReached} | ${r.minutes.toFixed(1)} | ${r.civilians}/20 |`,
  );
}
