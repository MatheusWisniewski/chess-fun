import { isValidThemeId } from '../../shared/presets';
import type { PieceType, Side, ThemeId } from '../../shared/types';

export interface PieceSpritePaths {
  sprite2d: string;
  layers25d: {
    base: string;
    body: string;
    crest: string;
  };
}

/**
 * Strictly constructs static asset paths from enum-validated ThemeId, Side, and PieceType [S7].
 * Never interpolates arbitrary user strings into URLs.
 */
export function getPieceAssetPaths(
  themeId: ThemeId,
  side: Side,
  piece: PieceType
): PieceSpritePaths {
  const safeTheme: ThemeId = isValidThemeId(themeId) ? themeId : 'royal-atelier';
  return {
    sprite2d: `/assets/pieces/${safeTheme}/2d/${side}_${piece}.webp`,
    layers25d: {
      base: `/assets/pieces/${safeTheme}/25d/${side}_${piece}_base.webp`,
      body: `/assets/pieces/${safeTheme}/25d/${side}_${piece}_body.webp`,
      crest: `/assets/pieces/${safeTheme}/25d/${side}_${piece}_crest.webp`,
    },
  };
}

export const PIECE_LABELS: Record<PieceType, string> = {
  k: 'King',
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
};
