import type { PieceType } from '../../shared/types';

export type PieceVerb = 'move' | 'capture' | 'promote' | 'castle' | 'die';

export type BurstEffectKind =
  | 'dust'
  | 'shockwave'
  | 'slash'
  | 'shards'
  | 'starburst'
  | 'crown'
  | 'embers'
  | 'castle-spark';

export interface PieceActionSpec {
  id: string;
  label: string;
  durationMs: number;
  easing: string;
  /** Peak vertical arc height in px (amplified gracefully in 2.5D mode). */
  arcHeightPx: number;
  /** Peak rotation/tilt in degrees during flight or impact. */
  tiltDeg: number;
  /** Scale punch at peak or landing. */
  peakScale: number;
  /** Visual particle/burst effect spawned at destination or victim square. */
  fx: BurstEffectKind | null;
  /** Brief subtle board recoil shake for heavy impacts. */
  boardShakePx?: number;
  /** Custom keyframes generator for non-translational verbs (promote, die) or signature accents. */
  buildKeyframes: (dx: number, dy: number, is25d: boolean) => Keyframe[];
}

export type PieceChoreographyRegistry = Record<PieceType, Record<PieceVerb, PieceActionSpec>>;

function hopKeyframes(
  dx: number,
  dy: number,
  arc: number,
  tilt: number,
  peakScale: number,
  is25d: boolean
): Keyframe[] {
  const zBoost = is25d ? 1.35 : 0.7;
  const h = arc * zBoost;
  const dir = dx >= 0 ? 1 : -1;
  return [
    { transform: `translate3d(${dx}px, ${dy}px, 0px) scale(1, 1) rotate(0deg)`, offset: 0 },
    {
      transform: `translate3d(${dx * 0.85}px, ${dy * 0.85}px, 0px) scale(1.06, 0.9) rotate(${-dir * tilt * 0.35}deg)`,
      offset: 0.16,
    },
    {
      transform: `translate3d(${dx * 0.45}px, ${dy * 0.45 - h}px, ${Math.round(h * 0.6)}px) scale(${peakScale}, ${peakScale}) rotate(${dir * tilt}deg)`,
      offset: 0.55,
    },
    {
      transform: `translate3d(0px, 2px, 0px) scale(1.08, 0.91) rotate(0deg)`,
      offset: 0.88,
    },
    { transform: `translate3d(0px, 0px, 0px) scale(1, 1) rotate(0deg)`, offset: 1 },
  ];
}

function heavySlideKeyframes(
  dx: number,
  dy: number,
  tilt: number,
  isCapture: boolean,
  is25d: boolean
): Keyframe[] {
  const dir = dx >= 0 ? 1 : -1;
  const lift = is25d ? 8 : 3;
  return [
    { transform: `translate3d(${dx}px, ${dy}px, 0px) scale(1, 1)`, offset: 0 },
    {
      transform: `translate3d(${dx * 0.92}px, ${dy * 0.92}px, 0px) scale(1.06, 0.93) skewX(${dir * -tilt}deg)`,
      offset: 0.18,
    },
    {
      transform: `translate3d(${dx * 0.12}px, ${dy * 0.12 - lift}px, ${lift}px) scale(${isCapture ? 1.12 : 1.04}, 0.96) skewX(${dir * tilt}deg)`,
      offset: 0.78,
    },
    {
      transform: `translate3d(0px, ${isCapture ? 4 : 1}px, 0px) scale(${isCapture ? 1.14 : 1.05}, 0.89)`,
      offset: 0.9,
    },
    { transform: `translate3d(0px, 0px, 0px) scale(1, 1) skewX(0deg)`, offset: 1 },
  ];
}

function glideKeyframes(
  dx: number,
  dy: number,
  arc: number,
  tilt: number,
  peakScale: number,
  is25d: boolean
): Keyframe[] {
  const dir = dx >= 0 ? 1 : -1;
  const h = arc * (is25d ? 1.25 : 0.75);
  return [
    { transform: `translate3d(${dx}px, ${dy}px, 0px) scale(1) rotate(0deg)`, filter: 'brightness(1)', offset: 0 },
    {
      transform: `translate3d(${dx * 0.5}px, ${dy * 0.5 - h}px, ${Math.round(h * 0.5)}px) scale(${peakScale}) rotate(${dir * tilt}deg)`,
      filter: 'brightness(1.16)',
      offset: 0.52,
    },
    {
      transform: `translate3d(0px, 0px, 0px) scale(1.03, 0.97) rotate(0deg)`,
      filter: 'brightness(1.04)',
      offset: 0.88,
    },
    { transform: `translate3d(0px, 0px, 0px) scale(1) rotate(0deg)`, filter: 'brightness(1)', offset: 1 },
  ];
}

function promoteArrivalKeyframes(spinDeg: number, liftPx: number, is25d: boolean): Keyframe[] {
  const h = liftPx * (is25d ? 1.3 : 0.85);
  return [
    {
      transform: `translate3d(0px, 0px, 0px) scale(0.45) rotate(${-spinDeg}deg)`,
      filter: 'brightness(2.1) drop-shadow(0 0 18px rgba(245, 200, 82, 0.95))',
      opacity: 0.3,
      offset: 0,
    },
    {
      transform: `translate3d(0px, ${-h}px, ${Math.round(h * 0.6)}px) scale(1.24) rotate(${spinDeg * 0.4}deg)`,
      filter: 'brightness(1.55) drop-shadow(0 0 22px rgba(245, 200, 82, 0.9))',
      opacity: 1,
      offset: 0.55,
    },
    {
      transform: `translate3d(0px, 3px, 0px) scale(1.09, 0.91) rotate(0deg)`,
      filter: 'brightness(1.12)',
      opacity: 1,
      offset: 0.86,
    },
    {
      transform: `translate3d(0px, 0px, 0px) scale(1) rotate(0deg)`,
      filter: 'brightness(1)',
      opacity: 1,
      offset: 1,
    },
  ];
}

/**
 * Declarative 6-piece × 5-verb choreography registry [P3, S9].
 * Every piece type has distinct motion physics and flair across Move, Capture, Promote, Castle, and Die.
 */
export const PIECE_CHOREOGRAPHY: PieceChoreographyRegistry = {
  p: {
    move: {
      id: 'pawn-move',
      label: 'Plucky Hop',
      durationMs: 320,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 18,
      tiltDeg: 9,
      peakScale: 1.07,
      fx: 'dust',
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 18, 9, 1.07, is25d),
    },
    capture: {
      id: 'pawn-capture',
      label: 'Diagonal Pounce',
      durationMs: 390,
      easing: 'cubic-bezier(0.18, 0.95, 0.32, 1.1)',
      arcHeightPx: 26,
      tiltDeg: 18,
      peakScale: 1.15,
      fx: 'slash',
      boardShakePx: 2,
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 26, 18, 1.15, is25d),
    },
    promote: {
      id: 'pawn-promote',
      label: 'Hero Ascension',
      durationMs: 650,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 38,
      tiltDeg: 360,
      peakScale: 1.24,
      fx: 'crown',
      buildKeyframes: (_dx, _dy, is25d) => promoteArrivalKeyframes(28, 38, is25d),
    },
    castle: {
      id: 'pawn-castle',
      label: 'Escort March',
      durationMs: 340,
      easing: 'ease-out',
      arcHeightPx: 12,
      tiltDeg: 6,
      peakScale: 1.04,
      fx: 'castle-spark',
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 12, 6, 1.04, is25d),
    },
    die: {
      id: 'pawn-die',
      label: 'Dizzy Tumble',
      durationMs: 440,
      easing: 'cubic-bezier(0.4, 0, 0.85, 0.45)',
      arcHeightPx: 16,
      tiltDeg: 68,
      peakScale: 0.72,
      fx: 'dust',
      buildKeyframes: (_dx, _dy, is25d) => [
        { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 1, offset: 0 },
        {
          transform: `translate3d(4px, ${is25d ? -18 : -10}px, 12px) rotate(-22deg) scale(1.06)`,
          opacity: 0.95,
          offset: 0.28,
        },
        {
          transform: `translate3d(-12px, 10px, 0) rotate(78deg) scale(0.62)`,
          opacity: 0,
          offset: 1,
        },
      ],
    },
  },

  n: {
    move: {
      id: 'knight-move',
      label: 'Vaulting Stallion Leap',
      durationMs: 470,
      easing: 'cubic-bezier(0.25, 0.92, 0.35, 1)',
      arcHeightPx: 48,
      tiltDeg: 22,
      peakScale: 1.18,
      fx: 'dust',
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 48, 22, 1.18, is25d),
    },
    capture: {
      id: 'knight-capture',
      label: 'Soaring Hoof Plunge',
      durationMs: 520,
      easing: 'cubic-bezier(0.2, 0.95, 0.3, 1.08)',
      arcHeightPx: 58,
      tiltDeg: 28,
      peakScale: 1.24,
      fx: 'shockwave',
      boardShakePx: 4,
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 58, 28, 1.24, is25d),
    },
    promote: {
      id: 'knight-promote',
      label: 'Stallion Summon',
      durationMs: 620,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 46,
      tiltDeg: 24,
      peakScale: 1.22,
      fx: 'starburst',
      buildKeyframes: (_dx, _dy, is25d) => promoteArrivalKeyframes(24, 46, is25d),
    },
    castle: {
      id: 'knight-castle',
      label: 'Cavalry Prance',
      durationMs: 420,
      easing: 'ease-out',
      arcHeightPx: 30,
      tiltDeg: 14,
      peakScale: 1.12,
      fx: 'castle-spark',
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 30, 14, 1.12, is25d),
    },
    die: {
      id: 'knight-die',
      label: 'Rearing Recoil',
      durationMs: 500,
      easing: 'cubic-bezier(0.35, 0, 0.75, 0.5)',
      arcHeightPx: 28,
      tiltDeg: 95,
      peakScale: 0.7,
      fx: 'dust',
      buildKeyframes: (_dx, _dy, is25d) => [
        { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 1, offset: 0 },
        {
          transform: `translate3d(-6px, ${is25d ? -26 : -14}px, 16px) rotate(-32deg) scale(1.12)`,
          opacity: 0.92,
          offset: 0.32,
        },
        {
          transform: 'translate3d(18px, 14px, 0) rotate(96deg) scale(0.54)',
          opacity: 0,
          offset: 1,
        },
      ],
    },
  },

  b: {
    move: {
      id: 'bishop-move',
      label: 'Silk Diagonal Glide',
      durationMs: 380,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 14,
      tiltDeg: 11,
      peakScale: 1.07,
      fx: null,
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 14, 11, 1.07, is25d),
    },
    capture: {
      id: 'bishop-capture',
      label: 'Ceremonial Diagonal Slash',
      durationMs: 440,
      easing: 'cubic-bezier(0.18, 0.95, 0.28, 1)',
      arcHeightPx: 22,
      tiltDeg: 19,
      peakScale: 1.16,
      fx: 'slash',
      boardShakePx: 3,
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 22, 19, 1.16, is25d),
    },
    promote: {
      id: 'bishop-promote',
      label: 'Halo Invocation',
      durationMs: 600,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 34,
      tiltDeg: 18,
      peakScale: 1.2,
      fx: 'starburst',
      buildKeyframes: (_dx, _dy, is25d) => promoteArrivalKeyframes(18, 34, is25d),
    },
    castle: {
      id: 'bishop-castle',
      label: 'Processional Sweep',
      durationMs: 380,
      easing: 'ease-out',
      arcHeightPx: 12,
      tiltDeg: 10,
      peakScale: 1.05,
      fx: 'castle-spark',
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 12, 10, 1.05, is25d),
    },
    die: {
      id: 'bishop-die',
      label: 'Incense Swirl Dissolve',
      durationMs: 490,
      easing: 'cubic-bezier(0.3, 0, 0.7, 1)',
      arcHeightPx: 26,
      tiltDeg: 140,
      peakScale: 0.45,
      fx: 'embers',
      buildKeyframes: (_dx, _dy, is25d) => [
        { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', filter: 'brightness(1)', opacity: 1, offset: 0 },
        {
          transform: `translate3d(0, ${is25d ? -22 : -12}px, 18px) rotate(55deg) scale(0.92)`,
          filter: 'brightness(1.6)',
          opacity: 0.85,
          offset: 0.42,
        },
        {
          transform: `translate3d(0, ${is25d ? -42 : -24}px, 28px) rotate(145deg) scale(0.35)`,
          filter: 'brightness(2)',
          opacity: 0,
          offset: 1,
        },
      ],
    },
  },

  r: {
    move: {
      id: 'rook-move',
      label: 'Fortress Heavy Slide',
      durationMs: 400,
      easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)',
      arcHeightPx: 8,
      tiltDeg: 6,
      peakScale: 1.05,
      fx: 'dust',
      buildKeyframes: (dx, dy, is25d) => heavySlideKeyframes(dx, dy, 6, false, is25d),
    },
    capture: {
      id: 'rook-capture',
      label: 'Battering-Ram Slam',
      durationMs: 460,
      easing: 'cubic-bezier(0.15, 0.95, 0.22, 1)',
      arcHeightPx: 10,
      tiltDeg: 11,
      peakScale: 1.15,
      fx: 'shockwave',
      boardShakePx: 5,
      buildKeyframes: (dx, dy, is25d) => heavySlideKeyframes(dx, dy, 11, true, is25d),
    },
    promote: {
      id: 'rook-promote',
      label: 'Citadel Drop Slam',
      durationMs: 600,
      easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
      arcHeightPx: 44,
      tiltDeg: 8,
      peakScale: 1.2,
      fx: 'shockwave',
      boardShakePx: 4,
      buildKeyframes: (_dx, _dy, is25d) => promoteArrivalKeyframes(6, 44, is25d),
    },
    castle: {
      id: 'rook-castle',
      label: 'Bastion Vault-Slide',
      durationMs: 530,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 32,
      tiltDeg: 12,
      peakScale: 1.12,
      fx: 'castle-spark',
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 32, 12, 1.12, is25d),
    },
    die: {
      id: 'rook-die',
      label: 'Stone Tower Crumble',
      durationMs: 520,
      easing: 'cubic-bezier(0.45, 0, 0.85, 0.35)',
      arcHeightPx: 6,
      tiltDeg: 82,
      peakScale: 0.72,
      fx: 'shards',
      boardShakePx: 3,
      buildKeyframes: () => [
        { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1, 1)', opacity: 1, offset: 0 },
        { transform: 'translate3d(-4px, 0, 0) rotate(-6deg) scale(1.06, 0.94)', opacity: 0.95, offset: 0.16 },
        { transform: 'translate3d(4px, 2px, 0) rotate(8deg) scale(1.08, 0.88)', opacity: 0.9, offset: 0.32 },
        { transform: 'translate3d(10px, 16px, 0) rotate(78deg) scale(0.9, 0.45)', opacity: 0, offset: 1 },
      ],
    },
  },

  q: {
    move: {
      id: 'queen-move',
      label: 'Sovereign Float-Sweep',
      durationMs: 420,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 24,
      tiltDeg: 10,
      peakScale: 1.11,
      fx: 'embers',
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 24, 10, 1.11, is25d),
    },
    capture: {
      id: 'queen-capture',
      label: 'Imperial Starburst Strike',
      durationMs: 480,
      easing: 'cubic-bezier(0.18, 0.96, 0.28, 1)',
      arcHeightPx: 32,
      tiltDeg: 16,
      peakScale: 1.22,
      fx: 'starburst',
      boardShakePx: 4,
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 32, 16, 1.22, is25d),
    },
    promote: {
      id: 'queen-promote',
      label: 'Grand Coronation',
      durationMs: 680,
      easing: 'cubic-bezier(0.2, 1, 0.32, 1)',
      arcHeightPx: 48,
      tiltDeg: 22,
      peakScale: 1.28,
      fx: 'crown',
      boardShakePx: 2,
      buildKeyframes: (_dx, _dy, is25d) => promoteArrivalKeyframes(22, 48, is25d),
    },
    castle: {
      id: 'queen-castle',
      label: 'Royal Escort Sweep',
      durationMs: 420,
      easing: 'ease-out',
      arcHeightPx: 20,
      tiltDeg: 8,
      peakScale: 1.08,
      fx: 'castle-spark',
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 20, 8, 1.08, is25d),
    },
    die: {
      id: 'queen-die',
      label: 'Gilded Ember Farewell',
      durationMs: 560,
      easing: 'cubic-bezier(0.25, 0, 0.65, 1)',
      arcHeightPx: 34,
      tiltDeg: 120,
      peakScale: 0.4,
      fx: 'embers',
      buildKeyframes: (_dx, _dy, is25d) => [
        {
          transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)',
          filter: 'brightness(1)',
          opacity: 1,
          offset: 0,
        },
        {
          transform: `translate3d(0, ${is25d ? -26 : -14}px, 20px) rotate(-25deg) scale(1.14)`,
          filter: 'brightness(1.75) drop-shadow(0 0 16px rgba(240, 192, 92, 0.9))',
          opacity: 0.92,
          offset: 0.36,
        },
        {
          transform: `translate3d(0, ${is25d ? -48 : -26}px, 32px) rotate(115deg) scale(0.32)`,
          filter: 'brightness(2.2)',
          opacity: 0,
          offset: 1,
        },
      ],
    },
  },

  k: {
    move: {
      id: 'king-move',
      label: 'Stately Royal Step',
      durationMs: 410,
      easing: 'cubic-bezier(0.25, 0.95, 0.35, 1)',
      arcHeightPx: 14,
      tiltDeg: 5,
      peakScale: 1.06,
      fx: null,
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 14, 5, 1.06, is25d),
    },
    capture: {
      id: 'king-capture',
      label: 'Sovereign Scepter Strike',
      durationMs: 470,
      easing: 'cubic-bezier(0.2, 0.95, 0.3, 1.04)',
      arcHeightPx: 22,
      tiltDeg: 13,
      peakScale: 1.18,
      fx: 'crown',
      boardShakePx: 4,
      buildKeyframes: (dx, dy, is25d) => hopKeyframes(dx, dy, 22, 13, 1.18, is25d),
    },
    promote: {
      id: 'king-promote',
      label: 'Royal Blessing',
      durationMs: 540,
      easing: 'ease-out',
      arcHeightPx: 24,
      tiltDeg: 10,
      peakScale: 1.16,
      fx: 'crown',
      buildKeyframes: (_dx, _dy, is25d) => promoteArrivalKeyframes(10, 24, is25d),
    },
    castle: {
      id: 'king-castle',
      label: 'Regal Sanctuary March',
      durationMs: 500,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      arcHeightPx: 16,
      tiltDeg: 7,
      peakScale: 1.08,
      fx: 'castle-spark',
      buildKeyframes: (dx, dy, is25d) => glideKeyframes(dx, dy, 16, 7, 1.08, is25d),
    },
    die: {
      id: 'king-die',
      label: 'Checkmate Royal Bow',
      durationMs: 760,
      easing: 'cubic-bezier(0.32, 0, 0.68, 1)',
      arcHeightPx: 10,
      tiltDeg: 88,
      peakScale: 0.92,
      fx: 'crown',
      boardShakePx: 5,
      buildKeyframes: () => [
        { transform: 'translate3d(0, 0, 0) rotate(0deg) scale(1)', opacity: 1, offset: 0 },
        { transform: 'translate3d(-3px, -4px, 6px) rotate(-8deg) scale(1.05)', opacity: 1, offset: 0.25 },
        { transform: 'translate3d(8px, 6px, 0) rotate(68deg) scale(0.95)', opacity: 0.9, offset: 0.72 },
        { transform: 'translate3d(14px, 12px, 0) rotate(88deg) scale(0.88)', opacity: 0.2, offset: 1 },
      ],
    },
  },
};

/**
 * Scales animation durations automatically (0.4x) under Bullet/time-pressure (<30s left)
 * and collapses to near-instant when `prefers-reduced-motion` is enabled [P3, O11].
 */
export function resolveAnimationDuration(
  baseMs: number,
  remainingClockMs: number | null,
  reducedMotion: boolean
): number {
  if (reducedMotion) return Math.min(80, Math.round(baseMs * 0.2));
  if (remainingClockMs !== null && remainingClockMs > 0 && remainingClockMs < 30_000) {
    return Math.max(120, Math.round(baseMs * 0.4));
  }
  return baseMs;
}
