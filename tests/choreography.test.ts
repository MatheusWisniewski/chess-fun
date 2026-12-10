import { describe, expect, it } from 'vitest';
import type { PieceType } from '../shared/types';
import {
  PIECE_CHOREOGRAPHY,
  resolveAnimationDuration,
  type PieceVerb,
} from '../src/animation/pieceChoreography';

const PIECES: PieceType[] = ['p', 'n', 'b', 'r', 'q', 'k'];
const VERBS: PieceVerb[] = ['move', 'capture', 'promote', 'castle', 'die'];

describe('PieceChoreographyRegistry — 6 Pieces × 5 Verbs', () => {
  it('defines unique choreography entries for all 30 piece-action pairs', () => {
    const ids = new Set<string>();
    const labels = new Set<string>();

    for (const piece of PIECES) {
      for (const verb of VERBS) {
        const spec = PIECE_CHOREOGRAPHY[piece][verb];
        expect(spec).toBeDefined();
        expect(spec.durationMs).toBeGreaterThan(150);
        ids.add(spec.id);
        labels.add(spec.label);

        const kf2d = spec.buildKeyframes(64, -64, false);
        const kf25d = spec.buildKeyframes(64, -64, true);
        expect(kf2d.length).toBeGreaterThanOrEqual(3);
        expect(kf25d.length).toBeGreaterThanOrEqual(3);
      }
    }

    expect(ids.size).toBe(30);
    expect(labels.size).toBe(30);
  });

  it('accelerates animations to 0.4x under Bullet time pressure (<30s) and honors reduced motion', () => {
    expect(resolveAnimationDuration(500, 120_000, false)).toBe(500);
    expect(resolveAnimationDuration(500, 18_000, false)).toBe(200);
    expect(resolveAnimationDuration(500, 120_000, true)).toBeLessThanOrEqual(80);
  });
});
