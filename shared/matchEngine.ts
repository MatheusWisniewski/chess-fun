import { Chess } from 'chess.js';
import { calculateEloDelta } from './elo';
import {
  DEFAULT_RATING,
  MAX_PLIES,
  STARTING_FEN_PRESETS,
  isValidThemeId,
  normalizeMatchConfig,
} from './presets';
import type {
  EngineResult,
  MatchAction,
  MatchConfig,
  MatchState,
  MatchTermination,
  PieceType,
  PlayerSeat,
  RecordedMove,
  Side,
} from './types';

/**
 * Fast, deterministic FNV-1a 32-bit hash of a FEN string for optimistic concurrency checks.
 */
export function hashFen(fen: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < fen.length; i++) {
    hash ^= fen.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Sanitize user-supplied display names to prevent XSS / invisible-char spoofing [S7].
 */
export function sanitizeDisplayName(name: string, fallback = 'Family Player'): string {
  const cleaned = name
    .replace(/[<>&"'`\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
  return cleaned.length >= 1 ? cleaned : fallback;
}

export function createMatchState(params: {
  id: string;
  familyId: string | null;
  spectatable?: boolean;
  config: MatchConfig;
  white: PlayerSeat;
  black: PlayerSeat | null;
  nowMs: number;
}): MatchState {
  const config = normalizeMatchConfig(params.config);
  const initialFen = STARTING_FEN_PRESETS[config.startingFenPresetId].fen;
  const chess = new Chess(initialFen);
  const status = params.black ? 'active' : 'waiting';

  return {
    id: params.id,
    familyId: params.familyId,
    spectatable: params.spectatable ?? true,
    createdAtMs: params.nowMs,
    updatedAtMs: params.nowMs,
    config,
    players: {
      w: {
        ...params.white,
        displayName: sanitizeDisplayName(params.white.displayName, 'White'),
        ratingBefore: params.white.ratingBefore || DEFAULT_RATING,
      },
      b: params.black
        ? {
            ...params.black,
            displayName: sanitizeDisplayName(params.black.displayName, 'Black'),
            ratingBefore: params.black.ratingBefore || DEFAULT_RATING,
          }
        : null,
    },
    initialFen,
    fen: chess.fen(),
    fenHash: hashFen(chess.fen()),
    ply: 0,
    turn: chess.turn() as Side,
    uciMoves: [],
    sanMoves: [],
    lastMove: null,
    lastAction: null,
    clocks: {
      wMs: config.initialMs,
      bMs: config.initialMs,
      turnStartedAtMs: null, // Clock starts ticking after White's first move (or immediately for correspondence once active)
    },
    status,
    result: '*',
    termination: null,
    pendingRequest: null,
    ratedApplied: false,
    ratingDelta: null,
    rematchMatchId: null,
  };
}

/**
 * Compute authoritative remaining clock ms for both sides at `nowMs`.
 * Client display reads this pure function; Cloud Functions enforce it on every action.
 */
export function getLiveClocks(state: MatchState, nowMs: number): { wMs: number; bMs: number } {
  const { wMs, bMs, turnStartedAtMs } = state.clocks;
  if (state.status !== 'active' || state.config.initialMs <= 0 || turnStartedAtMs === null) {
    return { wMs, bMs };
  }
  const elapsed = Math.max(0, nowMs - turnStartedAtMs);
  if (state.turn === 'w') {
    return { wMs: Math.max(0, wMs - elapsed), bMs };
  }
  return { wMs, bMs: Math.max(0, bMs - elapsed) };
}

function getActorSide(state: MatchState, actorUid: string): Side | null {
  if (state.players.w.uid === actorUid) return 'w';
  if (state.players.b && state.players.b.uid === actorUid) return 'b';
  return null;
}

function finalizeMatch(
  state: MatchState,
  result: '1-0' | '0-1' | '1/2-1/2',
  termination: MatchTermination,
  nowMs: number
): MatchState {
  const wRating = state.players.w.ratingBefore ?? DEFAULT_RATING;
  const bRating = state.players.b?.ratingBefore ?? DEFAULT_RATING;
  const ratingDelta = state.config.rated ? calculateEloDelta(wRating, bRating, result) : null;

  return {
    ...state,
    status: 'completed',
    result,
    termination,
    pendingRequest: null,
    clocks: {
      ...state.clocks,
      turnStartedAtMs: null,
    },
    ratingDelta,
    updatedAtMs: nowMs,
  };
}

function resolveMoveDetails(
  chess: Chess,
  moveObj: ReturnType<Chess['move']>,
  ply: number,
  nowMs: number
): RecordedMove {
  const isKingCastle = moveObj.flags.includes('k');
  const isQueenCastle = moveObj.flags.includes('q');
  const isCastle = isKingCastle || isQueenCastle;
  const isEnPassant = moveObj.flags.includes('e');

  let rookFrom: string | null = null;
  let rookTo: string | null = null;
  if (isCastle) {
    const rank = moveObj.color === 'w' ? '1' : '8';
    rookFrom = isKingCastle ? `h${rank}` : `a${rank}`;
    rookTo = isKingCastle ? `f${rank}` : `d${rank}`;
  }

  let capturedSquare: string | null = null;
  if (moveObj.captured) {
    if (isEnPassant) {
      const targetFile = moveObj.to[0];
      const capturedRank = moveObj.color === 'w' ? '5' : '4';
      capturedSquare = `${targetFile}${capturedRank}`;
    } else {
      capturedSquare = moveObj.to;
    }
  }

  return {
    ply,
    from: moveObj.from,
    to: moveObj.to,
    piece: moveObj.piece as PieceType,
    color: moveObj.color as Side,
    captured: (moveObj.captured as PieceType | undefined) ?? null,
    capturedSquare,
    promotion: (moveObj.promotion as Exclude<PieceType, 'p' | 'k'> | undefined) ?? null,
    san: moveObj.san,
    uci: `${moveObj.from}${moveObj.to}${moveObj.promotion ?? ''}`,
    isCastle,
    castleSide: isKingCastle ? 'k' : isQueenCastle ? 'q' : null,
    rookFrom,
    rookTo,
    isEnPassant,
    isCheck: chess.inCheck(),
    isCheckmate: chess.isCheckmate(),
    timestampMs: nowMs,
  };
}

/**
 * Pure authoritative state transition function shared verbatim by
 * Firebase Cloud Functions (Online Mode) and LocalMatchAdapter (Couch Mode).
 */
export function applyAction(
  state: MatchState,
  actorUid: string,
  action: MatchAction,
  nowMs: number
): EngineResult {
  // 1. Idempotency check [S3]: replaying an already-applied clientMutationId returns cleanly without double debit.
  if (state.lastAction && state.lastAction.clientMutationId === action.clientMutationId) {
    return { ok: true, state, idempotent: true };
  }

  // 2. Authorization check [S2]: actor side is derived ONLY from server/state seat UIDs.
  const actorSide = getActorSide(state, actorUid);
  if (!actorSide) {
    return { ok: false, code: 'NOT_PARTICIPANT', message: 'You are not a player in this match.' };
  }

  // 3. Per-player theme switching is allowed at any time while waiting or active.
  if (action.type === 'setTheme') {
    if (!isValidThemeId(action.themeId)) {
      return { ok: false, code: 'INVALID_THEME', message: 'Unknown piece theme.' };
    }
    const nextPlayers =
      actorSide === 'w'
        ? { ...state.players, w: { ...state.players.w, themeId: action.themeId } }
        : {
            ...state.players,
            b: state.players.b ? { ...state.players.b, themeId: action.themeId } : null,
          };
    return {
      ok: true,
      state: {
        ...state,
        players: nextPlayers,
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  // 4. All other actions require an active match (or waiting for abort).
  if (action.type === 'abort') {
    if (state.status !== 'active' && state.status !== 'waiting') {
      return { ok: false, code: 'MATCH_NOT_ACTIVE', message: 'Match has already ended.' };
    }
    if (state.ply >= 2) {
      return {
        ok: false,
        code: 'INVALID_REQUEST',
        message: 'Matches can only be aborted before both players have moved.',
      };
    }
    return {
      ok: true,
      state: {
        ...state,
        status: 'aborted',
        result: '*',
        termination: 'aborted',
        pendingRequest: null,
        clocks: { ...state.clocks, turnStartedAtMs: null },
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  if (state.status !== 'active') {
    return { ok: false, code: 'MATCH_NOT_ACTIVE', message: 'This match is not active.' };
  }

  // 5. Resign: immediate loss for actorSide.
  if (action.type === 'resign') {
    const result = actorSide === 'w' ? '0-1' : '1-0';
    const ended = finalizeMatch(state, result, 'resign', nowMs);
    return {
      ok: true,
      state: {
        ...ended,
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
      },
    };
  }

  // 6. Claim timeout [S4]: strictly evaluated using server timestamp.
  if (action.type === 'claimTimeout') {
    if (state.config.initialMs <= 0 || state.clocks.turnStartedAtMs === null) {
      return { ok: false, code: 'TIME_NOT_EXPIRED', message: 'This match has no active clock.' };
    }
    const live = getLiveClocks(state, nowMs);
    const activeRemaining = state.turn === 'w' ? live.wMs : live.bMs;
    if (activeRemaining > 0) {
      return {
        ok: false,
        code: 'TIME_NOT_EXPIRED',
        message: 'Active player still has time remaining.',
      };
    }
    const result = state.turn === 'w' ? '0-1' : '1-0';
    const ended = finalizeMatch(
      {
        ...state,
        clocks: { wMs: live.wMs, bMs: live.bMs, turnStartedAtMs: null },
      },
      result,
      'timeout',
      nowMs
    );
    return {
      ok: true,
      state: {
        ...ended,
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
      },
    };
  }

  // 7. Draw offer / accept / decline state machine [S5] (offerer !== accepter).
  if (action.type === 'offerDraw') {
    if (!state.config.allowDrawOffers) {
      return { ok: false, code: 'RULE_DISABLED', message: 'Draw offers are disabled in this match.' };
    }
    if (state.pendingRequest?.type === 'draw' && state.pendingRequest.offeredBy === actorSide) {
      return { ok: false, code: 'INVALID_REQUEST', message: 'You already offered a draw.' };
    }
    return {
      ok: true,
      state: {
        ...state,
        pendingRequest: { type: 'draw', offeredBy: actorSide, createdAtMs: nowMs },
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  if (action.type === 'acceptDraw') {
    if (!state.pendingRequest || state.pendingRequest.type !== 'draw') {
      return { ok: false, code: 'INVALID_REQUEST', message: 'No draw offer is pending.' };
    }
    if (state.pendingRequest.offeredBy === actorSide) {
      return {
        ok: false,
        code: 'SELF_APPROVAL_FORBIDDEN',
        message: 'You cannot accept your own draw offer.',
      };
    }
    const ended = finalizeMatch(state, '1/2-1/2', 'draw_agreed', nowMs);
    return {
      ok: true,
      state: {
        ...ended,
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
      },
    };
  }

  if (action.type === 'declineDraw') {
    if (!state.pendingRequest || state.pendingRequest.type !== 'draw') {
      return { ok: false, code: 'INVALID_REQUEST', message: 'No draw offer is pending.' };
    }
    return {
      ok: true,
      state: {
        ...state,
        pendingRequest: null,
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  // 8. Takeback request / approve / decline state machine [S5] (offerer !== accepter).
  if (action.type === 'requestTakeback') {
    if (!state.config.allowTakebacks) {
      return { ok: false, code: 'RULE_DISABLED', message: 'Takebacks are disabled in this match.' };
    }
    if (state.ply < 1) {
      return { ok: false, code: 'INVALID_REQUEST', message: 'No moves to take back.' };
    }
    return {
      ok: true,
      state: {
        ...state,
        pendingRequest: { type: 'takeback', offeredBy: actorSide, createdAtMs: nowMs },
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  if (action.type === 'approveTakeback') {
    if (!state.config.allowTakebacks) {
      return { ok: false, code: 'RULE_DISABLED', message: 'Takebacks are disabled in this match.' };
    }
    if (!state.pendingRequest || state.pendingRequest.type !== 'takeback') {
      return { ok: false, code: 'INVALID_REQUEST', message: 'No takeback request is pending.' };
    }
    if (state.pendingRequest.offeredBy === actorSide) {
      return {
        ok: false,
        code: 'SELF_APPROVAL_FORBIDDEN',
        message: 'You cannot approve your own takeback request.',
      };
    }
    if (state.uciMoves.length === 0) {
      return { ok: false, code: 'INVALID_REQUEST', message: 'No moves to revert.' };
    }

    const nextUci = state.uciMoves.slice(0, -1);
    const replay = new Chess(state.initialFen);
    const nextSan: string[] = [];
    let nextLastMove: RecordedMove | null = null;
    for (let i = 0; i < nextUci.length; i++) {
      const uci = nextUci[i];
      const m = replay.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined,
      });
      if (!m) {
        return { ok: false, code: 'ILLEGAL_MOVE', message: 'Failed to replay match history.' };
      }
      nextSan.push(m.san);
      if (i === nextUci.length - 1) {
        nextLastMove = resolveMoveDetails(replay, m, i + 1, nowMs);
      }
    }

    const nextFen = replay.fen();
    return {
      ok: true,
      state: {
        ...state,
        fen: nextFen,
        fenHash: hashFen(nextFen),
        ply: nextUci.length,
        turn: replay.turn() as Side,
        uciMoves: nextUci,
        sanMoves: nextSan,
        lastMove: nextLastMove,
        pendingRequest: null,
        clocks: {
          ...state.clocks,
          turnStartedAtMs: nextUci.length > 0 && state.config.initialMs > 0 ? nowMs : null,
        },
        lastAction: { ply: nextUci.length, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  if (action.type === 'declineTakeback') {
    if (!state.pendingRequest || state.pendingRequest.type !== 'takeback') {
      return { ok: false, code: 'INVALID_REQUEST', message: 'No takeback request is pending.' };
    }
    return {
      ok: true,
      state: {
        ...state,
        pendingRequest: null,
        lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
        updatedAtMs: nowMs,
      },
    };
  }

  // 9. Authoritative Move Execution [S2, S3, S4, S8, S11].
  if (action.type === 'move') {
    if (actorSide !== state.turn) {
      return { ok: false, code: 'NOT_YOUR_TURN', message: 'Wait for your opponent to move.' };
    }
    if (action.expectedPly !== state.ply || action.expectedFenHash !== state.fenHash) {
      return {
        ok: false,
        code: 'STALE_STATE',
        message: 'Board state changed; please sync and retry.',
      };
    }

    // Check server-side clock expiration before applying move
    const live = getLiveClocks(state, nowMs);
    if (state.config.initialMs > 0 && state.clocks.turnStartedAtMs !== null) {
      const moverRemaining = actorSide === 'w' ? live.wMs : live.bMs;
      if (moverRemaining <= 0) {
        const result = actorSide === 'w' ? '0-1' : '1-0';
        const ended = finalizeMatch(
          {
            ...state,
            clocks: { wMs: live.wMs, bMs: live.bMs, turnStartedAtMs: null },
          },
          result,
          'timeout',
          nowMs
        );
        return {
          ok: true,
          state: {
            ...ended,
            lastAction: { ply: state.ply, clientMutationId: action.clientMutationId },
          },
        };
      }
    }

    // Reconstruct authoritative board (replaying moves preserves threefold repetition tracking)
    const chess = new Chess(state.initialFen);
    for (const uci of state.uciMoves) {
      chess.move({
        from: uci.slice(0, 2),
        to: uci.slice(2, 4),
        promotion: uci.length > 4 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined,
      });
    }

    // Verify if promotion is required [S11]
    const pieceAtFrom = chess.get(action.from as Parameters<Chess['get']>[0]);
    const targetRank = action.to[1];
    const requiresPromotion =
      pieceAtFrom?.type === 'p' &&
      ((pieceAtFrom.color === 'w' && targetRank === '8') ||
        (pieceAtFrom.color === 'b' && targetRank === '1'));

    if (requiresPromotion && !action.promotion) {
      return {
        ok: false,
        code: 'INVALID_PROMOTION',
        message: 'Promotion piece (q, r, b, n) is required.',
      };
    }
    if (action.promotion && !['q', 'r', 'b', 'n'].includes(action.promotion)) {
      return {
        ok: false,
        code: 'INVALID_PROMOTION',
        message: 'Invalid promotion piece.',
      };
    }

    let executed: ReturnType<Chess['move']> | null = null;
    try {
      executed = chess.move({
        from: action.from,
        to: action.to,
        promotion: requiresPromotion ? action.promotion : undefined,
      });
    } catch {
      executed = null;
    }

    if (!executed) {
      return { ok: false, code: 'ILLEGAL_MOVE', message: 'That move is not legal.' };
    }

    const nextPly = state.ply + 1;
    const nextFen = chess.fen();
    const nextFenHash = hashFen(nextFen);
    const recorded = resolveMoveDetails(chess, executed, nextPly, nowMs);

    // Update clocks server-side: apply increment or reset correspondence per-move timer
    let nextWMs = live.wMs;
    let nextBMs = live.bMs;
    if (state.config.initialMs > 0) {
      if (state.config.correspondenceDaysPerMove !== null) {
        // Correspondence: each player receives a fresh full window for their next move
        const fullWindow = state.config.correspondenceDaysPerMove * 86_400_000;
        if (actorSide === 'w') nextWMs = fullWindow;
        else nextBMs = fullWindow;
      } else if (state.clocks.turnStartedAtMs !== null) {
        if (actorSide === 'w') nextWMs = live.wMs + state.config.incrementMs;
        else nextBMs = live.bMs + state.config.incrementMs;
      }
    }

    let nextState: MatchState = {
      ...state,
      fen: nextFen,
      fenHash: nextFenHash,
      ply: nextPly,
      turn: chess.turn() as Side,
      uciMoves: [...state.uciMoves, recorded.uci],
      sanMoves: [...state.sanMoves, recorded.san],
      lastMove: recorded,
      lastAction: { ply: nextPly, clientMutationId: action.clientMutationId },
      pendingRequest: null,
      clocks: {
        wMs: nextWMs,
        bMs: nextBMs,
        turnStartedAtMs: state.config.initialMs > 0 ? nowMs : null,
      },
      updatedAtMs: nowMs,
    };

    // Detect terminal board conditions
    if (chess.isCheckmate()) {
      const result = actorSide === 'w' ? '1-0' : '0-1';
      nextState = finalizeMatch(nextState, result, 'checkmate', nowMs);
    } else if (chess.isStalemate()) {
      nextState = finalizeMatch(nextState, '1/2-1/2', 'stalemate', nowMs);
    } else if (chess.isThreefoldRepetition()) {
      nextState = finalizeMatch(nextState, '1/2-1/2', 'threefold', nowMs);
    } else if (chess.isInsufficientMaterial()) {
      nextState = finalizeMatch(nextState, '1/2-1/2', 'insufficient', nowMs);
    } else if (chess.isDraw()) {
      nextState = finalizeMatch(nextState, '1/2-1/2', 'fifty_move', nowMs);
    } else if (nextPly >= MAX_PLIES) {
      nextState = finalizeMatch(nextState, '1/2-1/2', 'max_plies', nowMs);
    }

    return { ok: true, state: nextState };
  }

  return { ok: false, code: 'INVALID_REQUEST', message: 'Unsupported action.' };
}

/**
 * Generates clean PGN text from a MatchState for review/sharing.
 */
export function exportMatchPgn(state: MatchState): string {
  const headers = [
    `[Event "${state.config.label}"]`,
    `[Site "Hearth & Crown Family Chess"]`,
    `[Date "${new Date(state.createdAtMs).toISOString().slice(0, 10).replace(/-/g, '.')}"]`,
    `[White "${state.players.w.displayName}"]`,
    `[Black "${state.players.b?.displayName ?? 'Waiting'}"]`,
    `[Result "${state.result}"]`,
  ];
  if (state.config.startingFenPresetId !== 'standard') {
    headers.push(`[SetUp "1"]`, `[FEN "${state.initialFen}"]`);
  }

  const moves: string[] = [];
  for (let i = 0; i < state.sanMoves.length; i += 2) {
    const moveNum = Math.floor(i / 2) + 1;
    const whiteMove = state.sanMoves[i];
    const blackMove = state.sanMoves[i + 1];
    moves.push(blackMove ? `${moveNum}. ${whiteMove} ${blackMove}` : `${moveNum}. ${whiteMove}`);
  }
  moves.push(state.result);
  return `${headers.join('\n')}\n\n${moves.join(' ')}`;
}
