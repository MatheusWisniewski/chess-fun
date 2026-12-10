import type { MatchResult } from './types';

const K_FACTOR = 28;
const MIN_RATING = 400;
const MAX_RATING = 3200;

export function calculateEloDelta(
  whiteRating: number,
  blackRating: number,
  result: MatchResult
): { w: number; b: number } {
  if (result === '*') return { w: 0, b: 0 };

  const expectedWhite = 1 / (1 + Math.pow(10, (blackRating - whiteRating) / 400));
  const expectedBlack = 1 - expectedWhite;

  const actualWhite = result === '1-0' ? 1 : result === '1/2-1/2' ? 0.5 : 0;
  const actualBlack = 1 - actualWhite;

  const wDelta = Math.round(K_FACTOR * (actualWhite - expectedWhite));
  const bDelta = Math.round(K_FACTOR * (actualBlack - expectedBlack));

  return { w: wDelta, b: bDelta };
}

export function clampRating(rating: number): number {
  return Math.max(MIN_RATING, Math.min(MAX_RATING, Math.round(rating)));
}
