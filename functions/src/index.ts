import * as crypto from 'node:crypto';
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { z } from 'zod';
import { clampRating } from '../../shared/elo';
import { applyAction, createMatchState, exportMatchPgn, sanitizeDisplayName } from '../../shared/matchEngine';
import {
  DEFAULT_RATING,
  GAME_MODE_PRESETS,
  STARTING_FEN_PRESETS,
  THEME_IDS,
  getRatingCategory,
  normalizeMatchConfig,
} from '../../shared/presets';
import type {
  FamilyMemberStats,
  MatchAction,
  MatchConfig,
  MatchState,
  StartingFenPresetId,
  ThemeId,
} from '../../shared/types';

admin.initializeApp();
const db = admin.firestore();

const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK === 'true';
const MAX_ACTIVE_MATCHES_PER_USER = 12;
const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const SHORT_CODE_TTL_MS = 15 * 60 * 1000;

const ThemeIdSchema = z.enum(THEME_IDS as [ThemeId, ...ThemeId[]]);
const StartingFenSchema = z.enum(
  Object.keys(STARTING_FEN_PRESETS) as [StartingFenPresetId, ...StartingFenPresetId[]]
);

const MatchConfigSchema = z.object({
  mode: z.enum(['bullet', 'blitz', 'rapid', 'correspondence', 'casual', 'custom']),
  label: z.string().min(1).max(36),
  initialMs: z.number().int().min(0).max(14 * 86_400_000),
  incrementMs: z.number().int().min(0).max(300_000),
  correspondenceDaysPerMove: z.number().int().min(1).max(14).nullable(),
  allowTakebacks: z.boolean(),
  allowDrawOffers: z.boolean(),
  showLegalHints: z.boolean(),
  rated: z.boolean(),
  startingFenPresetId: StartingFenSchema,
});

const SquareSchema = z.string().regex(/^[a-h][1-8]$/);
const MutationIdSchema = z.string().min(6).max(64).regex(/^[a-zA-Z0-9_-]+$/);

const MatchActionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('move'),
    from: SquareSchema,
    to: SquareSchema,
    promotion: z.enum(['q', 'r', 'b', 'n']).optional(),
    expectedPly: z.number().int().min(0).max(500),
    expectedFenHash: z.string().regex(/^[0-9a-f]{8}$/),
    clientMutationId: MutationIdSchema,
  }),
  z.object({ type: z.literal('claimTimeout'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('resign'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('abort'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('offerDraw'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('acceptDraw'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('declineDraw'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('requestTakeback'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('approveTakeback'), clientMutationId: MutationIdSchema }),
  z.object({ type: z.literal('declineTakeback'), clientMutationId: MutationIdSchema }),
  z.object({
    type: z.literal('setTheme'),
    themeId: ThemeIdSchema,
    clientMutationId: MutationIdSchema,
  }),
]);

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function generateShortRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function defaultMemberStats(uid: string, displayName: string, nowMs: number): FamilyMemberStats {
  return {
    uid,
    displayName: sanitizeDisplayName(displayName, 'Family Player'),
    preferredThemeId: 'royal-atelier',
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

/**
 * Per-UID sliding-window rate limiter stored in server-only `rateLimits/{bucket}` [S6, S8].
 */
async function enforceRateLimit(
  uid: string,
  actionKey: string,
  maxCount: number,
  windowMs: number,
  nowMs: number
): Promise<void> {
  const ref = db.collection('rateLimits').doc(`${actionKey}_${uid}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as { timestamps?: number[] } | undefined;
    const recent = (data?.timestamps ?? []).filter((ts) => nowMs - ts < windowMs);
    if (recent.length >= maxCount) {
      throw new HttpsError('resource-exhausted', 'Too many requests. Please pause briefly.');
    }
    recent.push(nowMs);
    tx.set(ref, { timestamps: recent, updatedAtMs: nowMs });
  });
}

async function ensureUserProfile(
  tx: FirebaseFirestore.Transaction,
  uid: string,
  fallbackName: string,
  nowMs: number
): Promise<FamilyMemberStats & { familyId?: string | null }> {
  const ref = db.collection('users').doc(uid);
  const snap = await tx.get(ref);
  if (snap.exists) {
    return snap.data() as FamilyMemberStats & { familyId?: string | null };
  }
  const fresh = defaultMemberStats(uid, fallbackName, nowMs);
  tx.set(ref, { ...fresh, familyId: null });
  return { ...fresh, familyId: null };
}

/**
 * Apply terminal Elo + family leaderboard updates inside the same match-end transaction [S5, O10].
 */
async function applyTerminalStatsInTx(
  tx: FirebaseFirestore.Transaction,
  nextState: MatchState,
  nowMs: number
): Promise<MatchState> {
  if (nextState.status !== 'completed' || nextState.ratedApplied || !nextState.players.b) {
    return nextState;
  }

  const wUid = nextState.players.w.uid;
  const bUid = nextState.players.b.uid;
  const wRef = db.collection('users').doc(wUid);
  const bRef = db.collection('users').doc(bUid);

  const [wSnap, bSnap] = await Promise.all([tx.get(wRef), tx.get(bRef)]);
  const wProfile = (wSnap.data() as FamilyMemberStats | undefined) ??
    defaultMemberStats(wUid, nextState.players.w.displayName, nowMs);
  const bProfile = (bSnap.data() as FamilyMemberStats | undefined) ??
    defaultMemberStats(bUid, nextState.players.b.displayName, nowMs);

  const category = getRatingCategory(nextState.config);
  const wWon = nextState.result === '1-0';
  const bWon = nextState.result === '0-1';
  const isDraw = nextState.result === '1/2-1/2';

  const nextW: FamilyMemberStats = {
    ...wProfile,
    wins: wProfile.wins + (wWon ? 1 : 0),
    losses: wProfile.losses + (bWon ? 1 : 0),
    draws: wProfile.draws + (isDraw ? 1 : 0),
    gamesPlayed: wProfile.gamesPlayed + 1,
    currentWinStreak: wWon ? wProfile.currentWinStreak + 1 : 0,
    bestWinStreak: wWon
      ? Math.max(wProfile.bestWinStreak, wProfile.currentWinStreak + 1)
      : wProfile.bestWinStreak,
    ratings: { ...wProfile.ratings },
    updatedAtMs: nowMs,
  };

  const nextB: FamilyMemberStats = {
    ...bProfile,
    wins: bProfile.wins + (bWon ? 1 : 0),
    losses: bProfile.losses + (wWon ? 1 : 0),
    draws: bProfile.draws + (isDraw ? 1 : 0),
    gamesPlayed: bProfile.gamesPlayed + 1,
    currentWinStreak: bWon ? bProfile.currentWinStreak + 1 : 0,
    bestWinStreak: bWon
      ? Math.max(bProfile.bestWinStreak, bProfile.currentWinStreak + 1)
      : bProfile.bestWinStreak,
    ratings: { ...bProfile.ratings },
    updatedAtMs: nowMs,
  };

  if (category && nextState.ratingDelta) {
    nextW.ratings[category] = clampRating(wProfile.ratings[category] + nextState.ratingDelta.w);
    nextB.ratings[category] = clampRating(bProfile.ratings[category] + nextState.ratingDelta.b);
  }

  tx.set(wRef, nextW, { merge: true });
  tx.set(bRef, nextB, { merge: true });

  // Write sanitized match history entry (zero emails/PII [S12])
  const historyRef = db.collection('history').doc(nextState.id);
  tx.set(historyRef, {
    id: nextState.id,
    familyId: nextState.familyId,
    participantUids: [wUid, bUid],
    endedAtMs: nowMs,
    mode: nextState.config.mode,
    label: nextState.config.label,
    whiteName: nextState.players.w.displayName,
    blackName: nextState.players.b.displayName,
    whiteTheme: nextState.players.w.themeId,
    blackTheme: nextState.players.b.themeId,
    result: nextState.result,
    termination: nextState.termination,
    ply: nextState.ply,
    rated: nextState.config.rated,
    pgn: exportMatchPgn(nextState),
  });

  return { ...nextState, ratedApplied: true };
}

/**
 * Update player's sanitized display name and preferred piece theme (never writable directly in Firestore).
 */
export const updateProfile = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Please sign in first.');
    }
    const nowMs = Date.now();
    await enforceRateLimit(request.auth.uid, 'profile', 20, 60_000, nowMs);

    const parsed = z
      .object({
        displayName: z.string().min(1).max(24).optional(),
        preferredThemeId: ThemeIdSchema.optional(),
      })
      .safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid profile input.');
    }

    const uid = request.auth.uid;
    const ref = db.collection('users').doc(uid);

    const updated = await db.runTransaction(async (tx) => {
      const profile = await ensureUserProfile(
        tx,
        uid,
        parsed.data.displayName ?? request.auth?.token.name ?? 'Family Player',
        nowMs
      );
      const next = {
        ...profile,
        displayName: parsed.data.displayName
          ? sanitizeDisplayName(parsed.data.displayName, profile.displayName)
          : profile.displayName,
        preferredThemeId: parsed.data.preferredThemeId ?? profile.preferredThemeId,
        updatedAtMs: nowMs,
      };
      tx.set(ref, next, { merge: true });
      return next;
    });

    return { profile: updated };
  }
);

/**
 * Create a new online match (returning 128-bit single-use invite token + optional rate-limited short code)
 * OR join an existing match by cryptographic invite token / short room code [O1, S6, P5].
 */
export const createOrJoinMatch = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Sign in to play online with family.');
    }
    const uid = request.auth.uid;
    const nowMs = Date.now();
    const parsed = z
      .discriminatedUnion('intent', [
        z.object({
          intent: z.literal('create'),
          config: MatchConfigSchema.optional(),
          themeId: ThemeIdSchema.optional(),
          displayName: z.string().min(1).max(24).optional(),
          spectatable: z.boolean().optional(),
        }),
        z.object({
          intent: z.literal('join'),
          inviteToken: z.string().min(6).max(64),
          themeId: ThemeIdSchema.optional(),
          displayName: z.string().min(1).max(24).optional(),
        }),
      ])
      .safeParse(request.data);

    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid match request payload.');
    }

    if (parsed.data.intent === 'create') {
      const createData = parsed.data;
      await enforceRateLimit(uid, 'createMatch', 15, 10 * 60_000, nowMs);

      // Guard against runaway concurrent game creation [S8]
      const activeSnap = await db
        .collection('matches')
        .where('status', 'in', ['waiting', 'active'])
        .where('players.w.uid', '==', uid)
        .limit(MAX_ACTIVE_MATCHES_PER_USER + 1)
        .get();
      if (activeSnap.size >= MAX_ACTIVE_MATCHES_PER_USER) {
        throw new HttpsError(
          'failed-precondition',
          'You already have the maximum number of active matches.'
        );
      }

      const rawConfig: MatchConfig = createData.config ?? GAME_MODE_PRESETS[3].config;
      const config = normalizeMatchConfig(rawConfig);
      const matchId = db.collection('matches').doc().id;
      const inviteToken = crypto.randomBytes(16).toString('base64url'); // 128-bit cryptographic token [S6]
      const shortCode = generateShortRoomCode();
      const category = getRatingCategory(config);

      const matchState = await db.runTransaction(async (tx) => {
        const profile = await ensureUserProfile(
          tx,
          uid,
          createData.displayName ?? request.auth?.token.name ?? 'Host',
          nowMs
        );
        const themeId: ThemeId = createData.themeId ?? profile.preferredThemeId ?? 'royal-atelier';
        const state = createMatchState({
          id: matchId,
          familyId: profile.familyId ?? null,
          spectatable: createData.spectatable ?? true,
          config,
          white: {
            uid,
            displayName: sanitizeDisplayName(createData.displayName ?? profile.displayName, 'White'),
            themeId,
            ratingBefore: category ? profile.ratings[category] : DEFAULT_RATING,
          },
          black: null,
          nowMs,
        });

        tx.set(db.collection('matches').doc(matchId), state);
        tx.set(db.collection('invites').doc(sha256(inviteToken)), {
          matchId,
          createdBy: uid,
          familyId: profile.familyId ?? null,
          used: false,
          expiresAtMs: nowMs + INVITE_TTL_MS,
        });
        tx.set(db.collection('invites').doc(sha256(`CODE:${shortCode}`)), {
          matchId,
          createdBy: uid,
          familyId: profile.familyId ?? null,
          isShortCode: true,
          used: false,
          expiresAtMs: nowMs + SHORT_CODE_TTL_MS,
        });
        return state;
      });

      return { match: matchState, inviteToken, shortCode };
    }

    // JOIN FLOW: strictly rate-limited (5 attempts / 15 min) against brute-forcing [S6]
    await enforceRateLimit(uid, 'joinInvite', 5, 15 * 60_000, nowMs);

    const tokenInput = parsed.data.inviteToken.trim();
    const isShort = /^[A-Za-z0-9]{6}$/.test(tokenInput);
    const inviteKey = isShort ? sha256(`CODE:${tokenInput.toUpperCase()}`) : sha256(tokenInput);
    const inviteRef = db.collection('invites').doc(inviteKey);

    const joined = await db.runTransaction(async (tx) => {
      const inviteSnap = await tx.get(inviteRef);
      if (!inviteSnap.exists) {
        throw new HttpsError('not-found', 'Invite link or room code is invalid or expired.');
      }
      const invite = inviteSnap.data() as {
        matchId: string;
        createdBy: string;
        used: boolean;
        expiresAtMs: number;
      };
      if (invite.used || invite.expiresAtMs < nowMs) {
        throw new HttpsError('failed-precondition', 'This invite has expired or was already used.');
      }
      if (invite.createdBy === uid) {
        throw new HttpsError('failed-precondition', 'You cannot join your own match as opponent.');
      }

      const matchRef = db.collection('matches').doc(invite.matchId);
      const matchSnap = await tx.get(matchRef);
      if (!matchSnap.exists) {
        throw new HttpsError('not-found', 'Match no longer exists.');
      }
      const match = matchSnap.data() as MatchState;
      if (match.status !== 'waiting' || match.players.b !== null) {
        throw new HttpsError('failed-precondition', 'This match already has two players.');
      }

      const profile = await ensureUserProfile(
        tx,
        uid,
        parsed.data.displayName ?? request.auth?.token.name ?? 'Challenger',
        nowMs
      );
      const category = getRatingCategory(match.config);
      const themeId: ThemeId = parsed.data.themeId ?? profile.preferredThemeId ?? 'storybook-woodcraft';

      const activeMatch: MatchState = {
        ...match,
        status: 'active',
        players: {
          ...match.players,
          b: {
            uid,
            displayName: sanitizeDisplayName(parsed.data.displayName ?? profile.displayName, 'Black'),
            themeId,
            ratingBefore: category ? profile.ratings[category] : DEFAULT_RATING,
          },
        },
        clocks: {
          ...match.clocks,
          turnStartedAtMs:
            match.config.correspondenceDaysPerMove !== null ? nowMs : null,
        },
        updatedAtMs: nowMs,
      };

      tx.set(matchRef, activeMatch);
      tx.update(inviteRef, { used: true, usedBy: uid, usedAtMs: nowMs });
      return activeMatch;
    });

    return { match: joined };
  }
);

/**
 * Single authoritative action endpoint: move, claimTimeout, resign, abort,
 * offerDraw/acceptDraw/declineDraw, requestTakeback/approveTakeback/declineTakeback, setTheme [S2–S5, P5].
 */
export const submitAction = onCall(
  {
    enforceAppCheck: ENFORCE_APP_CHECK,
    // Set minInstances: 1 in production if you want zero cold-start latency for Bullet games [S4].
  },
  async (request) => {
    const serverReceiptMs = Date.now(); // Capture authoritative receipt timestamp immediately [S4]
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Authentication required.');
    }
    const uid = request.auth.uid;

    const parsed = z
      .object({
        matchId: z.string().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/),
        action: MatchActionSchema,
      })
      .safeParse(request.data);

    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Malformed action payload.');
    }

    await enforceRateLimit(uid, 'submitAction', 120, 60_000, serverReceiptMs);

    const matchRef = db.collection('matches').doc(parsed.data.matchId);
    const result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(matchRef);
      if (!snap.exists) {
        throw new HttpsError('not-found', 'Match not found.');
      }
      const current = snap.data() as MatchState;
      const outcome = applyAction(current, uid, parsed.data.action as MatchAction, serverReceiptMs);
      if (!outcome.ok) {
        throw new HttpsError('failed-precondition', `${outcome.code}: ${outcome.message}`);
      }
      if (outcome.idempotent) {
        return outcome.state;
      }

      const finalized = await applyTerminalStatsInTx(tx, outcome.state, serverReceiptMs);
      tx.set(matchRef, finalized);
      return finalized;
    });

    return { match: result };
  }
);

/**
 * One-tap color-swapped rematch creator for completed/aborted matches [O5, P5].
 */
export const rematch = onCall(
  { enforceAppCheck: ENFORCE_APP_CHECK },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError('unauthenticated', 'Authentication required.');
    }
    const uid = request.auth.uid;
    const nowMs = Date.now();
    await enforceRateLimit(uid, 'rematch', 20, 5 * 60_000, nowMs);

    const parsed = z
      .object({
        previousMatchId: z.string().min(4).max(64).regex(/^[a-zA-Z0-9_-]+$/),
      })
      .safeParse(request.data);
    if (!parsed.success) {
      throw new HttpsError('invalid-argument', 'Invalid previousMatchId.');
    }

    const prevRef = db.collection('matches').doc(parsed.data.previousMatchId);
    const nextMatch = await db.runTransaction(async (tx) => {
      const prevSnap = await tx.get(prevRef);
      if (!prevSnap.exists) {
        throw new HttpsError('not-found', 'Previous match not found.');
      }
      const prev = prevSnap.data() as MatchState;
      if (!prev.players.b) {
        throw new HttpsError('failed-precondition', 'Cannot rematch an unjoined game.');
      }
      if (prev.players.w.uid !== uid && prev.players.b.uid !== uid) {
        throw new HttpsError('permission-denied', 'Only match participants can start a rematch.');
      }
      if (prev.status !== 'completed' && prev.status !== 'aborted') {
        throw new HttpsError('failed-precondition', 'Finish the current match before rematching.');
      }
      if (prev.rematchMatchId) {
        const existingSnap = await tx.get(db.collection('matches').doc(prev.rematchMatchId));
        if (existingSnap.exists) {
          return existingSnap.data() as MatchState;
        }
      }

      const newId = db.collection('matches').doc().id;
      const category = getRatingCategory(prev.config);
      const [newWProfile, newBProfile] = await Promise.all([
        ensureUserProfile(tx, prev.players.b.uid, prev.players.b.displayName, nowMs),
        ensureUserProfile(tx, prev.players.w.uid, prev.players.w.displayName, nowMs),
      ]);

      // Swap colors automatically!
      const fresh = createMatchState({
        id: newId,
        familyId: prev.familyId,
        spectatable: prev.spectatable,
        config: prev.config,
        white: {
          ...prev.players.b,
          ratingBefore: category ? newWProfile.ratings[category] : DEFAULT_RATING,
        },
        black: {
          ...prev.players.w,
          ratingBefore: category ? newBProfile.ratings[category] : DEFAULT_RATING,
        },
        nowMs,
      });

      tx.set(db.collection('matches').doc(newId), fresh);
      tx.update(prevRef, { rematchMatchId: newId, updatedAtMs: nowMs });
      return fresh;
    });

    return { match: nextMatch };
  }
);

/**
 * Scheduled sweeper for multi-day correspondence games so stalling players auto-forfeit [S4].
 */
export const sweepExpiredCorrespondence = onSchedule('every 15 minutes', async () => {
  const nowMs = Date.now();
  const snap = await db
    .collection('matches')
    .where('status', '==', 'active')
    .where('config.mode', '==', 'correspondence')
    .limit(50)
    .get();

  for (const docSnap of snap.docs) {
    await db.runTransaction(async (tx) => {
      const freshSnap = await tx.get(docSnap.ref);
      if (!freshSnap.exists) return;
      const match = freshSnap.data() as MatchState;
      if (match.status !== 'active' || !match.players.b) return;

      // Evaluate timeout using opponent's UID as claimant
      const claimantUid = match.turn === 'w' ? match.players.b.uid : match.players.w.uid;
      const outcome = applyAction(
        match,
        claimantUid,
        { type: 'claimTimeout', clientMutationId: `sweep_${nowMs}` },
        nowMs
      );
      if (!outcome.ok || outcome.idempotent) return;
      const finalized = await applyTerminalStatsInTx(tx, outcome.state, nowMs);
      tx.set(docSnap.ref, finalized);
    });
  }
});
