import { clampRating } from '../../shared/elo';
import { applyAction, createMatchState, exportMatchPgn, sanitizeDisplayName } from '../../shared/matchEngine';
import { DEFAULT_RATING, getRatingCategory } from '../../shared/presets';
import type {
  FamilyMemberStats,
  MatchAction,
  MatchState,
  MatchSummary,
  ThemeId,
} from '../../shared/types';
import type { CreateMatchInput, CreateMatchResponse, MatchPort } from './matchPort';

const STORAGE_MATCHES_KEY = 'hearth_crown_local_matches_v1';
const STORAGE_STATS_KEY = 'hearth_crown_local_stats_v1';
const STORAGE_HISTORY_KEY = 'hearth_crown_local_history_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors in private browsing
  }
}

function makeUidForName(name: string): string {
  const slug = sanitizeDisplayName(name, 'player')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `couch_${slug || 'player'}`;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Strictly local Couch Mode adapter (Pass-and-Play on one device).
 * Never imports Firebase or writes to Firestore — completely isolated from online trust boundaries [S1, O3].
 */
export class LocalMatchAdapter implements MatchPort {
  public readonly mode = 'local' as const;
  private matches = new Map<string, MatchState>();
  private listeners = new Map<string, Set<(state: MatchState) => void>>();

  constructor() {
    const saved = readJson<Record<string, MatchState>>(STORAGE_MATCHES_KEY, {});
    for (const [id, m] of Object.entries(saved)) {
      this.matches.set(id, m);
    }
  }

  private persistMatches(): void {
    const entries = Array.from(this.matches.entries()).slice(-12);
    writeJson(STORAGE_MATCHES_KEY, Object.fromEntries(entries));
  }

  private emit(match: MatchState): void {
    this.matches.set(match.id, match);
    this.persistMatches();
    const subs = this.listeners.get(match.id);
    if (subs) {
      subs.forEach((fn) => fn(match));
    }
  }

  private getOrCreateStat(
    map: Record<string, FamilyMemberStats>,
    uid: string,
    displayName: string,
    themeId: ThemeId,
    nowMs: number
  ): FamilyMemberStats {
    if (map[uid]) {
      return { ...map[uid], displayName, preferredThemeId: themeId };
    }
    return {
      uid,
      displayName,
      preferredThemeId: themeId,
      ratings: {
        bullet: DEFAULT_RATING,
        blitz: DEFAULT_RATING,
        rapid: DEFAULT_RATING,
        correspondence: DEFAULT_RATING,
      },
      wins: 0,
      losses: 0,
      draws: 0,
      gamesPlayed: 0,
      currentWinStreak: 0,
      bestWinStreak: 0,
      updatedAtMs: nowMs,
    };
  }

  private recordCompletedMatch(match: MatchState): MatchState {
    if (match.status !== 'completed' || match.ratedApplied || !match.players.b) {
      return match;
    }
    const nowMs = Date.now();
    const statsMap = readJson<Record<string, FamilyMemberStats>>(STORAGE_STATS_KEY, {});
    const wSeat = match.players.w;
    const bSeat = match.players.b;

    const wStat = this.getOrCreateStat(statsMap, wSeat.uid, wSeat.displayName, wSeat.themeId, nowMs);
    const bStat = this.getOrCreateStat(statsMap, bSeat.uid, bSeat.displayName, bSeat.themeId, nowMs);

    const wWon = match.result === '1-0';
    const bWon = match.result === '0-1';
    const isDraw = match.result === '1/2-1/2';

    wStat.wins += wWon ? 1 : 0;
    wStat.losses += bWon ? 1 : 0;
    wStat.draws += isDraw ? 1 : 0;
    wStat.gamesPlayed += 1;
    wStat.currentWinStreak = wWon ? wStat.currentWinStreak + 1 : 0;
    wStat.bestWinStreak = Math.max(wStat.bestWinStreak, wStat.currentWinStreak);
    wStat.updatedAtMs = nowMs;

    bStat.wins += bWon ? 1 : 0;
    bStat.losses += wWon ? 1 : 0;
    bStat.draws += isDraw ? 1 : 0;
    bStat.gamesPlayed += 1;
    bStat.currentWinStreak = bWon ? bStat.currentWinStreak + 1 : 0;
    bStat.bestWinStreak = Math.max(bStat.bestWinStreak, bStat.currentWinStreak);
    bStat.updatedAtMs = nowMs;

    const category = getRatingCategory(match.config);
    if (category && match.ratingDelta) {
      wStat.ratings[category] = clampRating(wStat.ratings[category] + match.ratingDelta.w);
      bStat.ratings[category] = clampRating(bStat.ratings[category] + match.ratingDelta.b);
    }

    statsMap[wSeat.uid] = wStat;
    statsMap[bSeat.uid] = bStat;
    writeJson(STORAGE_STATS_KEY, statsMap);

    const history = readJson<MatchSummary[]>(STORAGE_HISTORY_KEY, []);
    const summary: MatchSummary = {
      id: match.id,
      endedAtMs: nowMs,
      mode: match.config.mode,
      label: match.config.label,
      whiteName: wSeat.displayName,
      blackName: bSeat.displayName,
      whiteTheme: wSeat.themeId,
      blackTheme: bSeat.themeId,
      result: match.result,
      termination: match.termination,
      ply: match.ply,
      rated: match.config.rated,
      pgn: exportMatchPgn(match),
    };
    writeJson(STORAGE_HISTORY_KEY, [summary, ...history.filter((h) => h.id !== match.id)].slice(0, 40));

    return { ...match, ratedApplied: true };
  }

  async createMatch(input: CreateMatchInput): Promise<CreateMatchResponse> {
    const nowMs = Date.now();
    const wName = sanitizeDisplayName(input.whiteName, 'White');
    const bName = sanitizeDisplayName(input.blackName ?? 'Family Opponent', 'Black');
    const wUid = makeUidForName(wName);
    let bUid = makeUidForName(bName);
    if (bUid === wUid) bUid = `${bUid}_2`;

    const statsMap = readJson<Record<string, FamilyMemberStats>>(STORAGE_STATS_KEY, {});
    const category = getRatingCategory(input.config);
    const wRating = category ? statsMap[wUid]?.ratings[category] ?? DEFAULT_RATING : DEFAULT_RATING;
    const bRating = category ? statsMap[bUid]?.ratings[category] ?? DEFAULT_RATING : DEFAULT_RATING;

    const match = createMatchState({
      id: makeId('local'),
      familyId: 'local_couch',
      spectatable: true,
      config: input.config,
      white: {
        uid: wUid,
        displayName: wName,
        themeId: input.whiteTheme,
        ratingBefore: wRating,
      },
      black: {
        uid: bUid,
        displayName: bName,
        themeId: input.blackTheme ?? 'storybook-woodcraft',
        ratingBefore: bRating,
      },
      nowMs,
    });

    this.emit(match);
    return { match };
  }

  async joinMatch(): Promise<MatchState> {
    throw new Error('Invite links require Online Family Mode (Firebase).');
  }

  async submitAction(matchId: string, actorUid: string, action: MatchAction): Promise<MatchState> {
    const current = this.matches.get(matchId);
    if (!current) {
      throw new Error('Match not found.');
    }
    const outcome = applyAction(current, actorUid, action, Date.now());
    if (!outcome.ok) {
      throw new Error(outcome.message);
    }
    const finalized = this.recordCompletedMatch(outcome.state);
    this.emit(finalized);
    return finalized;
  }

  async rematch(previousMatchId: string): Promise<MatchState> {
    const prev = this.matches.get(previousMatchId);
    if (!prev || !prev.players.b) {
      throw new Error('Previous match not found.');
    }
    const res = await this.createMatch({
      config: prev.config,
      whiteName: prev.players.b.displayName,
      blackName: prev.players.w.displayName,
      whiteTheme: prev.players.b.themeId,
      blackTheme: prev.players.w.themeId,
    });
    this.emit({ ...prev, rematchMatchId: res.match.id });
    return res.match;
  }

  subscribeMatch(matchId: string, onUpdate: (state: MatchState) => void): () => void {
    let set = this.listeners.get(matchId);
    if (!set) {
      set = new Set();
      this.listeners.set(matchId, set);
    }
    set.add(onUpdate);
    const current = this.matches.get(matchId);
    if (current) onUpdate(current);
    return () => {
      set?.delete(onUpdate);
    };
  }

  async getLeaderboard(): Promise<FamilyMemberStats[]> {
    const statsMap = readJson<Record<string, FamilyMemberStats>>(STORAGE_STATS_KEY, {});
    return Object.values(statsMap).sort((a, b) => b.ratings.rapid - a.ratings.rapid);
  }

  async getHistory(): Promise<MatchSummary[]> {
    return readJson<MatchSummary[]>(STORAGE_HISTORY_KEY, []);
  }
}
