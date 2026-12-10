import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type {
  FamilyMemberStats,
  MatchAction,
  MatchState,
  MatchSummary,
  ThemeId,
} from '../../shared/types';
import { getFirebaseRuntime } from './firebaseClient';
import type { CreateMatchInput, CreateMatchResponse, MatchPort } from './matchPort';

/**
 * Zero-trust Online Family Mode adapter.
 * Performs ZERO direct Firestore writes — every state change passes through
 * authoritative Cloud Functions callables, while UI listens read-only to Firestore.
 */
export class FirebaseMatchAdapter implements MatchPort {
  public readonly mode = 'firebase' as const;

  private requireRuntime() {
    const rt = getFirebaseRuntime();
    if (!rt) {
      throw new Error('Firebase environment variables are not configured.');
    }
    return rt;
  }

  async createMatch(input: CreateMatchInput): Promise<CreateMatchResponse> {
    const { functions } = this.requireRuntime();
    const fn = httpsCallable<unknown, CreateMatchResponse>(functions, 'createOrJoinMatch');
    const res = await fn({
      intent: 'create',
      config: input.config,
      themeId: input.whiteTheme,
      displayName: input.whiteName,
      spectatable: input.spectatable ?? true,
    });
    return res.data;
  }

  async joinMatch(inviteToken: string, displayName: string, themeId: ThemeId): Promise<MatchState> {
    const { functions } = this.requireRuntime();
    const fn = httpsCallable<unknown, { match: MatchState }>(functions, 'createOrJoinMatch');
    const res = await fn({
      intent: 'join',
      inviteToken,
      displayName,
      themeId,
    });
    return res.data.match;
  }

  async submitAction(matchId: string, _actorUid: string, action: MatchAction): Promise<MatchState> {
    const { functions } = this.requireRuntime();
    // Note: actorUid is NEVER sent to the server — Cloud Functions derive identity solely from request.auth.uid [S2].
    const fn = httpsCallable<unknown, { match: MatchState }>(functions, 'submitAction');
    const res = await fn({ matchId, action });
    return res.data.match;
  }

  async rematch(previousMatchId: string): Promise<MatchState> {
    const { functions } = this.requireRuntime();
    const fn = httpsCallable<unknown, { match: MatchState }>(functions, 'rematch');
    const res = await fn({ previousMatchId });
    return res.data.match;
  }

  subscribeMatch(matchId: string, onUpdate: (state: MatchState) => void): () => void {
    const { db } = this.requireRuntime();
    return onSnapshot(doc(db, 'matches', matchId), (snap) => {
      if (snap.exists()) {
        onUpdate(snap.data() as MatchState);
      }
    });
  }

  async getLeaderboard(): Promise<FamilyMemberStats[]> {
    const { db, auth } = this.requireRuntime();
    const uid = auth.currentUser?.uid;
    if (!uid) return [];
    const snap = await getDocs(query(collection(db, 'users'), limit(30)));
    return snap.docs
      .map((d) => d.data() as FamilyMemberStats)
      .sort((a, b) => (b.ratings?.rapid ?? 1200) - (a.ratings?.rapid ?? 1200));
  }

  async getHistory(): Promise<MatchSummary[]> {
    const { db, auth } = this.requireRuntime();
    const uid = auth.currentUser?.uid;
    if (!uid) return [];
    const snap = await getDocs(
      query(
        collection(db, 'history'),
        where('participantUids', 'array-contains', uid),
        orderBy('endedAtMs', 'desc'),
        limit(25)
      )
    );
    return snap.docs.map((d) => d.data() as MatchSummary);
  }
}
