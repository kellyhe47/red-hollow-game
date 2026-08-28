// Co-op authority (T-11/T-20): a Colyseus client that satisfies the same
// Authority seam as solo. Remote entities interpolate between snapshots; the
// own hero is locally predicted and server-reconciled (R-52).

import { Client, Room } from 'colyseus.js';
import { HEROES, type LeaderboardEntry, type SimEvent, type StateSnapshot } from '@red-hollow/sim';
import type { Authority, FrameInput, LeaderboardRow, LobbyView } from '../authority/authority.js';

interface FrameMsg {
  snap: StateSnapshot;
  events: SimEvent[];
  tunnels: string[];
  interstitial: { wave: number; bounty_earned: number; civilians_remaining: number };
  hostId: string | null;
}

export function makeCoopConnector(serverUrl: string): {
  host(callsign: string): Promise<Authority>;
  join(callsign: string, code: string): Promise<Authority>;
  fetchLeaderboard(): Promise<LeaderboardRow[]>;
  submitRun(entry: LeaderboardEntry): Promise<LeaderboardRow[]>;
} {
  const httpUrl = serverUrl.replace(/^ws/, 'http');
  return {
    async fetchLeaderboard(): Promise<LeaderboardRow[]> {
      const res = await withTimeout(fetch(`${httpUrl}/leaderboard`), 2500);
      if (!res.ok) throw new Error('leaderboard unavailable');
      const data = (await res.json()) as { entries: LeaderboardRow[] };
      return data.entries;
    },

    /** Solo runs (R-50 client authority) join the shared board through here. */
    async submitRun(entry: LeaderboardEntry): Promise<LeaderboardRow[]> {
      const res = await withTimeout(
        fetch(`${httpUrl}/leaderboard`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(entry),
        }),
        2500,
      );
      if (!res.ok) throw new Error('leaderboard refused the run');
      const data = (await res.json()) as { entries: LeaderboardRow[] };
      return data.entries;
    },
    async host(callsign: string): Promise<Authority> {
      const res = await withTimeout(fetch(`${httpUrl}/rooms`, { method: 'POST' }), 2500);
      if (!res.ok) throw new Error('server refused to create a room');
      const { code, roomId } = (await res.json()) as { code: string; roomId: string };
      const client = new Client(serverUrl);
      const room = await client.joinById(roomId, { callsign });
      return new CoopAuthority(room, callsign, code, httpUrl);
    },
    async join(callsign: string, code: string): Promise<Authority> {
      const res = await withTimeout(fetch(`${httpUrl}/resolve/${encodeURIComponent(code)}`), 2500);
      if (!res.ok) throw new Error('bad or expired join code');
      const { roomId } = (await res.json()) as { roomId: string };
      const client = new Client(serverUrl);
      const room = await client.joinById(roomId, { callsign });
      return new CoopAuthority(room, callsign, code, httpUrl);
    },
  };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error('server timeout')), ms)),
  ]);
}

class CoopAuthority implements Authority {
  readonly mode = 'coop' as const;
  playerId = '';
  readonly callsign: string;

  private room: Room;
  private joinCode: string;
  private httpUrl: string;
  private hostId: string | null = null;
  private prev: StateSnapshot | null = null;
  private curr: StateSnapshot | null = null;
  private currAt = 0;
  private snapInterval = 0.1;
  private eventQueue: SimEvent[] = [];
  private tunnels: string[] = [];
  private interstitialData = { wave: 0, bounty_earned: 0, civilians_remaining: 20 };
  private input: FrameInput = { moveDir: [0, 0], aimDir: [1, 0], facing: 0, basicHeld: false };
  private inputTimer = 0;
  /** Locally-predicted own-hero offset since the last server snapshot. */
  private predicted: [number, number] | null = null;
  private clock = 0;
  private recordedResolve: ((rows: LeaderboardRow[]) => void) | null = null;

  constructor(room: Room, callsign: string, joinCode: string, httpUrl: string) {
    this.room = room;
    this.callsign = callsign;
    this.joinCode = joinCode;
    this.httpUrl = httpUrl;

    room.onMessage('welcome', (msg: { playerId: string; joinCode: string; hostId: string }) => {
      this.playerId = msg.playerId;
      this.joinCode = msg.joinCode || this.joinCode;
      this.hostId = msg.hostId;
    });
    room.onMessage('frame', (msg: FrameMsg) => {
      this.prev = this.curr;
      const nowMs = performance.now() / 1000;
      if (this.currAt > 0) this.snapInterval = Math.min(0.3, Math.max(0.04, nowMs - this.currAt));
      this.currAt = nowMs;
      this.curr = msg.snap;
      this.hostId = msg.hostId ?? this.hostId;
      this.tunnels = msg.tunnels;
      this.interstitialData = msg.interstitial;
      this.eventQueue.push(...msg.events);
      this.predicted = null; // reconcile: restart prediction from the server pos
    });
    room.onMessage('recorded', (msg: { rows: LeaderboardRow[] }) => {
      this.recordedResolve?.(msg.rows);
      this.recordedResolve = null;
    });
    room.onMessage('host_left', () => {
      this.eventQueue.push({ type: 'host_left' });
    });
    room.onLeave(() => {
      this.eventQueue.push({ type: 'connection_lost' });
    });
  }

  step(dt: number): void {
    this.clock += dt;
    // local prediction for the own hero
    const hero = this.curr?.heroes.find((h) => h.id === this.playerId);
    if (hero?.alive && this.curr?.phase === 'combat') {
      const [mx, my] = this.input.moveDir;
      const len = Math.hypot(mx, my);
      if (len > 0) {
        const speed = HEROES[hero.heroClass].moveSpeed;
        const p = this.predicted ?? [hero.pos[0], hero.pos[1]];
        this.predicted = [p[0] + (mx / len) * speed * dt, p[1] + (my / len) * speed * dt];
      }
    }
    this.inputTimer += dt;
    if (this.inputTimer >= 1 / 30) {
      this.inputTimer = 0;
      this.room.send('input', this.input);
    }
  }

  snapshot(): StateSnapshot {
    if (!this.curr) return emptySnapshot();
    const now = performance.now() / 1000;
    const t = Math.min(1, (now - this.currAt) / this.snapInterval);
    const snap: StateSnapshot = JSON.parse(JSON.stringify(this.curr));
    // interpolate remote movers from prev → curr
    if (this.prev) {
      const prevMonsters = new Map(this.prev.monsters.map((m) => [m.id, m]));
      for (const m of snap.monsters) {
        const pm = prevMonsters.get(m.id);
        if (pm) m.pos = lerp2(pm.pos, m.pos, t);
      }
      const prevHeroes = new Map(this.prev.heroes.map((h) => [h.id, h]));
      for (const h of snap.heroes) {
        if (h.id === this.playerId) continue;
        const ph = prevHeroes.get(h.id);
        if (ph) h.pos = lerp2(ph.pos, h.pos, t);
      }
    }
    // own hero: predicted position
    if (this.predicted) {
      const own = snap.heroes.find((h) => h.id === this.playerId);
      if (own) own.pos = [this.predicted[0], this.predicted[1]];
    }
    return snap;
  }

  drainEvents(): SimEvent[] {
    const out = this.eventQueue;
    this.eventQueue = [];
    return out;
  }

  lobby(): LobbyView {
    return {
      joinCode: this.joinCode,
      players: (this.curr?.players ?? []).map((p) => ({
        id: p.id,
        callsign: p.callsign,
        heroClass: p.heroClass,
        ready: p.ready,
      })),
      isHost: this.playerId === this.hostId,
    };
  }

  pickClass(cls: string): void {
    this.room.send('pick_class', { cls });
  }

  ready(): void {
    this.room.send('ready');
  }

  setInput(input: FrameInput): void {
    this.input = input;
  }

  castAbility(slot: 'Q' | 'E', aimDir: [number, number]): void {
    this.room.send('cast', { slot, aimDir });
  }

  purchase(type: string, pos: [number, number]): void {
    this.room.send('purchase', { type, pos });
  }

  sell(placeableId: string): void {
    this.room.send('sell', { placeableId });
  }

  spendSkillPoint(choice: string): void {
    this.room.send('spend', { choice });
  }

  recordDefeat(partyName: string): Promise<LeaderboardRow[]> {
    return new Promise((resolve) => {
      this.recordedResolve = resolve;
      this.room.send('record_run', { name: partyName });
      setTimeout(() => {
        if (this.recordedResolve) {
          this.recordedResolve = null;
          void this.fetchLeaderboard().then(resolve);
        }
      }, 4000);
    });
  }

  async fetchLeaderboard(): Promise<LeaderboardRow[]> {
    const res = await fetch(`${this.httpUrl}/leaderboard`);
    const data = (await res.json()) as { entries: LeaderboardRow[] };
    return data.entries;
  }

  rematch(): void {
    this.room.send('rematch');
  }

  leave(): void {
    void this.room.leave();
  }

  upcomingTunnelIds(): string[] {
    return this.tunnels;
  }

  interstitial(): { wave: number; bounty_earned: number; civilians_remaining: number } {
    return this.interstitialData;
  }
}

function lerp2(a: readonly [number, number], b: readonly [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function emptySnapshot(): StateSnapshot {
  return {
    phase: 'lobby', status: 'lobby', simElapsed: 0, planningStartedAt: 0,
    wave: { number: 0, livingMonsterIds: [], spawnQueue: [], nextSpawnAt: null, bountyEarnedThisWave: 0 },
    team: { scrip: 0, scripSpent: 0 }, killsByPlayer: {},
    heroes: [], monsters: [], hotspots: [], placeables: [], players: [], profiles: [],
  };
}
