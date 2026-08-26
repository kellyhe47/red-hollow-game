// Server-local persistence (R-43..R-45): JSON files keyed by callsign.
// Trust-based accounts, accepted for scope (R-44).

import fs from 'node:fs';
import path from 'node:path';
import type {
  ILeaderboardStore,
  IProfileStore,
  LeaderboardEntry,
  ProfileState,
} from '@red-hollow/sim';

const DATA_DIR = process.env.RED_HOLLOW_DATA ?? path.resolve(process.cwd(), 'data');

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

export class JsonProfileStore implements IProfileStore {
  private file = path.join(DATA_DIR, 'profiles.json');

  save(profile: ProfileState): void {
    const all = readJson<Record<string, ProfileState>>(this.file, {});
    all[profile.accountId] = profile;
    writeJson(this.file, all);
  }

  load(accountId: string): ProfileState | null {
    const all = readJson<Record<string, ProfileState>>(this.file, {});
    return all[accountId] ?? null;
  }
}

export class JsonLeaderboardStore implements ILeaderboardStore {
  private file = path.join(DATA_DIR, 'leaderboard.json');

  record(entry: LeaderboardEntry): void {
    const all = this.all();
    all.push(entry);
    writeJson(this.file, all);
  }

  all(): LeaderboardEntry[] {
    return readJson<LeaderboardEntry[]>(this.file, []);
  }

  ranked(): (LeaderboardEntry & { rank: number })[] {
    return this.all()
      .sort((a, b) => b.wave_reached - a.wave_reached || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((e, i) => ({ rank: i + 1, ...e }));
  }
}
