export type Side = 'w' | 'b';

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type ThemeId = 'royal-atelier' | 'storybook-woodcraft' | 'origami-garden';

export type MatchMode =
  | 'bullet'
  | 'blitz'
  | 'rapid'
  | 'correspondence'
  | 'casual'
  | 'custom';

export type StartingFenPresetId =
  | 'standard'
  | 'white_no_queen'
  | 'black_no_queen'
  | 'white_no_rook'
  | 'black_no_rook'
  | 'white_no_knight'
  | 'black_no_knight'
  | 'white_no_f2_pawn';

export type MatchStatus = 'waiting' | 'active' | 'completed' | 'aborted';

export type MatchResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export type MatchTermination =
  | 'checkmate'
  | 'stalemate'
  | 'threefold'
  | 'insufficient'
  | 'fifty_move'
  | 'max_plies'
  | 'timeout'
  | 'resign'
  | 'draw_agreed'
  | 'aborted';

export type RatingCategory = 'bullet' | 'blitz' | 'rapid' | 'correspondence';

export interface MatchConfig {
  mode: MatchMode;
  label: string;
  /** Base clock in ms per player (0 for untimed casual). */
  initialMs: number;
  /** Fischer increment in ms per move. */
  incrementMs: number;
  /** For correspondence games: resets active player's clock to this many days each turn. */
  correspondenceDaysPerMove: number | null;
  allowTakebacks: boolean;
  allowDrawOffers: boolean;
  showLegalHints: boolean;
  rated: boolean;
  startingFenPresetId: StartingFenPresetId;
}

export interface PlayerSeat {
  uid: string;
  displayName: string;
  themeId: ThemeId;
  ratingBefore: number;
}

export interface RecordedMove {
  ply: number;
  from: string;
  to: string;
  piece: PieceType;
  color: Side;
  captured: PieceType | null;
  capturedSquare: string | null;
  promotion: Exclude<PieceType, 'p' | 'k'> | null;
  san: string;
  uci: string;
  isCastle: boolean;
  castleSide: 'k' | 'q' | null;
  rookFrom: string | null;
  rookTo: string | null;
  isEnPassant: boolean;
  isCheck: boolean;
  isCheckmate: boolean;
  timestampMs: number;
}

export interface PendingRequest {
  type: 'draw' | 'takeback';
  offeredBy: Side;
  createdAtMs: number;
}

export interface MatchClocks {
  wMs: number;
  bMs: number;
  /** Authoritative timestamp (ms) when the current turn started ticking (null before move 1 or when untimed/ended). */
  turnStartedAtMs: number | null;
}

export interface MatchState {
  id: string;
  familyId: string | null;
  spectatable: boolean;
  createdAtMs: number;
  updatedAtMs: number;
  config: MatchConfig;
  players: {
    w: PlayerSeat;
    b: PlayerSeat | null;
  };
  initialFen: string;
  fen: string;
  fenHash: string;
  ply: number;
  turn: Side;
  uciMoves: string[];
  sanMoves: string[];
  lastMove: RecordedMove | null;
  lastAction: {
    ply: number;
    clientMutationId: string;
  } | null;
  clocks: MatchClocks;
  status: MatchStatus;
  result: MatchResult;
  termination: MatchTermination | null;
  pendingRequest: PendingRequest | null;
  ratedApplied: boolean;
  ratingDelta: { w: number; b: number } | null;
  rematchMatchId: string | null;
}

export type MatchAction =
  | {
      type: 'move';
      from: string;
      to: string;
      promotion?: Exclude<PieceType, 'p' | 'k'>;
      expectedPly: number;
      expectedFenHash: string;
      clientMutationId: string;
    }
  | {
      type: 'claimTimeout';
      clientMutationId: string;
    }
  | {
      type: 'resign';
      clientMutationId: string;
    }
  | {
      type: 'abort';
      clientMutationId: string;
    }
  | {
      type: 'offerDraw';
      clientMutationId: string;
    }
  | {
      type: 'acceptDraw';
      clientMutationId: string;
    }
  | {
      type: 'declineDraw';
      clientMutationId: string;
    }
  | {
      type: 'requestTakeback';
      clientMutationId: string;
    }
  | {
      type: 'approveTakeback';
      clientMutationId: string;
    }
  | {
      type: 'declineTakeback';
      clientMutationId: string;
    }
  | {
      type: 'setTheme';
      themeId: ThemeId;
      clientMutationId: string;
    };

export type EngineErrorCode =
  | 'NOT_PARTICIPANT'
  | 'NOT_YOUR_TURN'
  | 'MATCH_NOT_ACTIVE'
  | 'STALE_STATE'
  | 'ILLEGAL_MOVE'
  | 'INVALID_PROMOTION'
  | 'INVALID_REQUEST'
  | 'SELF_APPROVAL_FORBIDDEN'
  | 'TIME_NOT_EXPIRED'
  | 'RULE_DISABLED'
  | 'INVALID_THEME';

export type EngineResult =
  | { ok: true; state: MatchState; idempotent?: boolean }
  | { ok: false; code: EngineErrorCode; message: string };

export interface PlayerRatings {
  bullet: number;
  blitz: number;
  rapid: number;
  correspondence: number;
}

export interface FamilyMemberStats {
  uid: string;
  displayName: string;
  preferredThemeId: ThemeId;
  ratings: PlayerRatings;
  wins: number;
  losses: number;
  draws: number;
  gamesPlayed: number;
  currentWinStreak: number;
  bestWinStreak: number;
  updatedAtMs: number;
}

export interface MatchSummary {
  id: string;
  endedAtMs: number;
  mode: MatchMode;
  label: string;
  whiteName: string;
  blackName: string;
  whiteTheme: ThemeId;
  blackTheme: ThemeId;
  result: MatchResult;
  termination: MatchTermination | null;
  ply: number;
  rated: boolean;
  pgn: string;
}
