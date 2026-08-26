// Solo persistence (R-44 trust-based callsign accounts): localStorage-backed
// profile + leaderboard stores so solo works fully offline in-browser (R-50).

import type {
  ILeaderboardStore,
  IProfileStore,
  LeaderboardEntry,
  ProfileState,
} from '@red-hollow/sim';

const PROFILE_PREFIX = 'red-hollow/profile/';
const BOARD_KEY = 'red-hollow/leaderboard';

export class LocalProfileStore implements IProfileStore {
  save(profile: ProfileState): void {
    try {
      localStorage.setItem(PROFILE_PREFIX + profile.accountId, JSON.stringify(profile));
    } catch {
      // storage unavailable (private mode): play on without persistence
    }
  }

  load(accountId: string): ProfileState | null {
    try {
      const raw = localStorage.getItem(PROFILE_PREFIX + accountId);
      return raw ? (JSON.parse(raw) as ProfileState) : null;
    } catch {
      return null;
    }
  }
}

export class LocalLeaderboardStore implements ILeaderboardStore {
  record(entry: LeaderboardEntry): void {
    const all = this.all();
    all.push(entry);
    try {
      localStorage.setItem(BOARD_KEY, JSON.stringify(all));
    } catch {
      // ignore
    }
  }

  all(): LeaderboardEntry[] {
    try {
      const raw = localStorage.getItem(BOARD_KEY);
      return raw ? (JSON.parse(raw) as LeaderboardEntry[]) : [];
    } catch {
      return [];
    }
  }
}
