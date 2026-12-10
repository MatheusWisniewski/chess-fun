import React from 'react';
import { THEME_CATALOG, THEME_IDS } from '../../shared/presets';
import type { PlayerSeat, Side, ThemeId } from '../../shared/types';
import { getPieceAssetPaths } from '../utils/pieceAssets';

interface PlayerStripProps {
  seat: PlayerSeat | null;
  side: Side;
  isActiveTurn: boolean;
  clockMs: number;
  isTimed: boolean;
  isCorrespondence: boolean;
  isTicking: boolean;
  canChangeTheme: boolean;
  capturedSymbols: string[];
  materialAdvantage: number;
  onChangeTheme: (themeId: ThemeId) => void;
}

export function formatClock(ms: number, isCorrespondence: boolean): string {
  const safe = Math.max(0, ms);
  if (isCorrespondence) {
    const totalHours = Math.floor(safe / 3_600_000);
    const days = Math.floor(totalHours / 24);
    const hours = totalHours % 24;
    if (days >= 1) return `${days}d ${hours}h`;
    const mins = Math.floor((safe % 3_600_000) / 60_000);
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  if (safe < 20_000) {
    const secs = Math.floor(safe / 1000);
    const tenths = Math.floor((safe % 1000) / 100);
    return `0:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  const totalSec = Math.ceil(safe / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export const PlayerStrip: React.FC<PlayerStripProps> = ({
  seat,
  side,
  isActiveTurn,
  clockMs,
  isTimed,
  isCorrespondence,
  isTicking,
  canChangeTheme,
  capturedSymbols,
  materialAdvantage,
  onChangeTheme,
}) => {
  const themeId: ThemeId = seat?.themeId ?? (side === 'w' ? 'royal-atelier' : 'storybook-woodcraft');
  const swatchImg = getPieceAssetPaths(themeId, side, 'k').sprite2d;
  const isLow = isTimed && !isCorrespondence && clockMs > 0 && clockMs < 20_000;

  return (
    <div className={`player-strip ${isActiveTurn ? 'is-active-turn' : ''}`}>
      <div className="player-identity">
        <div className={`player-swatch side-${side}`}>
          <img src={swatchImg} alt={`${side === 'w' ? 'White' : 'Black'} King emblem`} />
        </div>
        <div className="player-meta">
          <div className="player-name-row">
            <span className="player-name">
              {seat ? seat.displayName : 'Waiting for family member…'}
            </span>
            {seat && <span className="player-rating">{seat.ratingBefore}</span>}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <select
              aria-label={`${side === 'w' ? 'White' : 'Black'} piece theme`}
              className="player-theme-select"
              value={themeId}
              disabled={!canChangeTheme || !seat}
              onChange={(e) => onChangeTheme(e.target.value as ThemeId)}
            >
              {THEME_IDS.map((id) => (
                <option key={id} value={id}>
                  {THEME_CATALOG[id].name}
                </option>
              ))}
            </select>
            <div className="player-captured-row">
              {capturedSymbols.map((sym, idx) => (
                <span key={idx} className="captured-chip">
                  {sym}
                </span>
              ))}
              {materialAdvantage > 0 && (
                <span className="material-advantage">+{materialAdvantage}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div
        className={[
          'clock-display',
          isTicking ? 'is-ticking' : '',
          isLow ? 'is-low' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-label={`${side === 'w' ? 'White' : 'Black'} clock`}
      >
        {isTimed ? formatClock(clockMs, isCorrespondence) : '∞'}
      </div>
    </div>
  );
};
