// Injected persistence seams. Fixture tests use fixture-backed fakes;
// production uses the server-local SQLite/JSON stores (R-43..R-45).

import type { LeaderboardEntry, ProfileState } from './types.js';

export interface IProfileStore {
  save(profile: ProfileState): void;
}

export interface ILeaderboardStore {
  record(entry: LeaderboardEntry): void;
  all(): LeaderboardEntry[];
}

export class MemoryProfileStore implements IProfileStore {
  readonly saved: ProfileState[] = [];
  save(profile: ProfileState): void {
    this.saved.push(JSON.parse(JSON.stringify(profile)));
  }
}

export class MemoryLeaderboardStore implements ILeaderboardStore {
  private entries: LeaderboardEntry[] = [];
  constructor(seed: LeaderboardEntry[] = []) {
    this.entries = JSON.parse(JSON.stringify(seed));
  }
  record(entry: LeaderboardEntry): void {
    this.entries.push(JSON.parse(JSON.stringify(entry)));
  }
  all(): LeaderboardEntry[] {
    return JSON.parse(JSON.stringify(this.entries));
  }
}
