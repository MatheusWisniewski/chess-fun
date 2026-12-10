import type { MatchConfig, RatingCategory, StartingFenPresetId, ThemeId } from './types';

export const MAX_PLIES = 500;
export const DEFAULT_RATING = 1200;

export const THEME_IDS: readonly ThemeId[] = [
  'royal-atelier',
  'storybook-woodcraft',
  'origami-garden',
] as const;

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  tagline: string;
  craftStyle: string;
  accentHex: string;
}

export const THEME_CATALOG: Record<ThemeId, ThemeMeta> = {
  'royal-atelier': {
    id: 'royal-atelier',
    name: 'Royal Atelier',
    tagline: 'Sculpted alabaster & obsidian with champagne filigree',
    craftStyle: 'Tournament Marble & Gilt',
    accentHex: '#c6933c',
  },
  'storybook-woodcraft': {
    id: 'storybook-woodcraft',
    name: 'Storybook Woodcraft',
    tagline: 'Hand-carved folk figurines with cozy fairytale charm',
    craftStyle: 'Carved Birch & Walnut',
    accentHex: '#b46a3c',
  },
  'origami-garden': {
    id: 'origami-garden',
    name: 'Origami Garden',
    tagline: 'Crisp folded washi paper with delicate botanical motifs',
    craftStyle: 'Japanese Washi Papercraft',
    accentHex: '#4f7c62',
  },
};

export interface StartingFenPreset {
  id: StartingFenPresetId;
  label: string;
  description: string;
  fen: string;
  isHandicap: boolean;
}

/**
 * Strict allowlist of valid starting FENs (guards against forged custom FENs like 9 queens [S11]).
 */
export const STARTING_FEN_PRESETS: Record<StartingFenPresetId, StartingFenPreset> = {
  standard: {
    id: 'standard',
    label: 'Standard Chess',
    description: 'Classic equal starting position',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    isHandicap: false,
  },
  white_no_queen: {
    id: 'white_no_queen',
    label: 'Queen Odds (White −Q)',
    description: 'Experienced White plays without their Queen',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNB1KBNR w KQkq - 0 1',
    isHandicap: true,
  },
  black_no_queen: {
    id: 'black_no_queen',
    label: 'Queen Odds (Black −Q)',
    description: 'Experienced Black plays without their Queen',
    fen: 'rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    isHandicap: true,
  },
  white_no_rook: {
    id: 'white_no_rook',
    label: 'Rook Odds (White −a1 Rook)',
    description: 'White starts without the queenside Rook',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/1NBQKBNR w Kkq - 0 1',
    isHandicap: true,
  },
  black_no_rook: {
    id: 'black_no_rook',
    label: 'Rook Odds (Black −a8 Rook)',
    description: 'Black starts without the queenside Rook',
    fen: '1nbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQk - 0 1',
    isHandicap: true,
  },
  white_no_knight: {
    id: 'white_no_knight',
    label: 'Knight Odds (White −b1 Knight)',
    description: 'White starts without the queenside Knight',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/R1BQKBNR w KQkq - 0 1',
    isHandicap: true,
  },
  black_no_knight: {
    id: 'black_no_knight',
    label: 'Knight Odds (Black −b8 Knight)',
    description: 'Black starts without the queenside Knight',
    fen: 'r1bqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    isHandicap: true,
  },
  white_no_f2_pawn: {
    id: 'white_no_f2_pawn',
    label: 'Pawn Odds (White −f2 Pawn)',
    description: 'Classic café odds without the f2 pawn',
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPP1PP/RNBQKBNR w KQkq - 0 1',
    isHandicap: true,
  },
};

export interface GameModePreset {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  config: MatchConfig;
}

const MIN = 60_000;
const DAY = 86_400_000;

export const GAME_MODE_PRESETS: GameModePreset[] = [
  {
    id: 'bullet-1-0',
    name: 'Bullet 1+0',
    subtitle: '1 min · Fast reflexes & rapid animations',
    badge: 'Bullet',
    config: {
      mode: 'bullet',
      label: 'Bullet 1+0',
      initialMs: 1 * MIN,
      incrementMs: 0,
      correspondenceDaysPerMove: null,
      allowTakebacks: false,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'bullet-2-1',
    name: 'Bullet 2+1',
    subtitle: '2 min + 1s increment per move',
    badge: 'Bullet',
    config: {
      mode: 'bullet',
      label: 'Bullet 2+1',
      initialMs: 2 * MIN,
      incrementMs: 1_000,
      correspondenceDaysPerMove: null,
      allowTakebacks: false,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'blitz-5-3',
    name: 'Blitz 5+3',
    subtitle: '5 min + 3s increment · Punchy evening match',
    badge: 'Blitz',
    config: {
      mode: 'blitz',
      label: 'Blitz 5+3',
      initialMs: 5 * MIN,
      incrementMs: 3_000,
      correspondenceDaysPerMove: null,
      allowTakebacks: true,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'rapid-10-5',
    name: 'Regular 10+5',
    subtitle: '10 min + 5s increment · Classic family match',
    badge: 'Regular',
    config: {
      mode: 'rapid',
      label: 'Regular 10+5',
      initialMs: 10 * MIN,
      incrementMs: 5_000,
      correspondenceDaysPerMove: null,
      allowTakebacks: true,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'rapid-15-10',
    name: 'Regular 15+10',
    subtitle: '15 min + 10s increment · Thoughtful pace',
    badge: 'Regular',
    config: {
      mode: 'rapid',
      label: 'Regular 15+10',
      initialMs: 15 * MIN,
      incrementMs: 10_000,
      correspondenceDaysPerMove: null,
      allowTakebacks: true,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'daily-1d',
    name: 'Daily · 1 Day/Move',
    subtitle: 'Play over multiple days across timezones',
    badge: 'Multi-Day',
    config: {
      mode: 'correspondence',
      label: 'Daily (1d/move)',
      initialMs: 1 * DAY,
      incrementMs: 0,
      correspondenceDaysPerMove: 1,
      allowTakebacks: true,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'daily-3d',
    name: 'Weekend · 3 Days/Move',
    subtitle: 'Relaxed multi-day family correspondence',
    badge: 'Multi-Day',
    config: {
      mode: 'correspondence',
      label: 'Correspondence (3d/move)',
      initialMs: 3 * DAY,
      incrementMs: 0,
      correspondenceDaysPerMove: 3,
      allowTakebacks: true,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: true,
      startingFenPresetId: 'standard',
    },
  },
  {
    id: 'casual-untimed',
    name: 'Kitchen Table (Untimed)',
    subtitle: 'No clock · Takebacks on · Just for fun',
    badge: 'Casual',
    config: {
      mode: 'casual',
      label: 'Kitchen Table',
      initialMs: 0,
      incrementMs: 0,
      correspondenceDaysPerMove: null,
      allowTakebacks: true,
      allowDrawOffers: true,
      showLegalHints: true,
      rated: false,
      startingFenPresetId: 'standard',
    },
  },
];

export function isValidThemeId(val: unknown): val is ThemeId {
  return typeof val === 'string' && (THEME_IDS as readonly string[]).includes(val);
}

export function isValidStartingFenPreset(val: unknown): val is StartingFenPresetId {
  return typeof val === 'string' && val in STARTING_FEN_PRESETS;
}

/**
 * Classifies any MatchConfig into a leaderboard rating category (or null if unrated/casual).
 */
export function getRatingCategory(config: MatchConfig): RatingCategory | null {
  if (!config.rated || config.mode === 'casual') return null;
  if (config.startingFenPresetId !== 'standard') return null;
  if (config.correspondenceDaysPerMove && config.correspondenceDaysPerMove > 0) {
    return 'correspondence';
  }
  if (config.initialMs <= 0) return null;
  // Standard FIDE/Lichess estimated duration: base + 40 * increment
  const estMs = config.initialMs + 40 * config.incrementMs;
  if (estMs < 3 * MIN) return 'bullet';
  if (estMs < 8 * MIN) return 'blitz';
  return 'rapid';
}

/**
 * Sanitize and enforce invariants on custom or preset MatchConfig.
 * Prevents tampered config values (e.g., negative clocks, rated handicap games).
 */
export function normalizeMatchConfig(raw: MatchConfig): MatchConfig {
  const presetId: StartingFenPresetId = isValidStartingFenPreset(raw.startingFenPresetId)
    ? raw.startingFenPresetId
    : 'standard';

  const isHandicap = STARTING_FEN_PRESETS[presetId].isHandicap;
  const corrDays =
    raw.correspondenceDaysPerMove != null
      ? Math.max(1, Math.min(14, Math.round(raw.correspondenceDaysPerMove)))
      : null;

  let initialMs = Math.max(0, Math.min(14 * DAY, Math.round(raw.initialMs)));
  let incrementMs = Math.max(0, Math.min(5 * MIN, Math.round(raw.incrementMs)));

  if (corrDays !== null) {
    initialMs = corrDays * DAY;
    incrementMs = 0;
  }

  const untimed = initialMs === 0 && corrDays === null;
  const rated = Boolean(raw.rated) && !isHandicap && !untimed && raw.mode !== 'casual';

  const safeLabel = (raw.label || 'Custom Match')
    .replace(/[^\w\s+·()-]/g, '')
    .trim()
    .slice(0, 36) || 'Custom Match';

  return {
    mode: raw.mode,
    label: safeLabel,
    initialMs,
    incrementMs,
    correspondenceDaysPerMove: corrDays,
    allowTakebacks: Boolean(raw.allowTakebacks),
    allowDrawOffers: Boolean(raw.allowDrawOffers),
    showLegalHints: Boolean(raw.showLegalHints),
    rated,
    startingFenPresetId: presetId,
  };
}
