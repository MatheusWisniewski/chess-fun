import React, { useRef, useState } from 'react';
import { THEME_CATALOG, THEME_IDS } from '../../shared/presets';
import type { PieceType, Side, ThemeId } from '../../shared/types';
import {
  PIECE_CHOREOGRAPHY,
  type BurstEffectKind,
  type PieceVerb,
} from '../animation/pieceChoreography';
import { soundEngine } from '../audio/soundEngine';
import { getPieceAssetPaths, PIECE_LABELS } from '../utils/pieceAssets';

interface ThemeGalleryModalProps {
  isOpen: boolean;
  whiteTheme: ThemeId;
  blackTheme: ThemeId;
  viewMode: '2d' | '25d';
  onAssignTheme: (side: Side, themeId: ThemeId) => void;
  onClose: () => void;
}

const PIECES: PieceType[] = ['k', 'q', 'r', 'b', 'n', 'p'];
const VERBS: { verb: PieceVerb; label: string }[] = [
  { verb: 'move', label: 'Move' },
  { verb: 'capture', label: 'Capture' },
  { verb: 'promote', label: 'Promote' },
  { verb: 'castle', label: 'Castle' },
  { verb: 'die', label: 'Die' },
];

export const ThemeGalleryModal: React.FC<ThemeGalleryModalProps> = ({
  isOpen,
  whiteTheme,
  blackTheme,
  viewMode,
  onAssignTheme,
  onClose,
}) => {
  const [previewSide, setPreviewSide] = useState<Side>('w');
  const [previewView, setPreviewView] = useState<'2d' | '25d'>(viewMode);
  const [studioTheme, setStudioTheme] = useState<ThemeId>(whiteTheme);
  const [studioPiece, setStudioPiece] = useState<PieceType>('n');
  const [activeVerbLabel, setActiveVerbLabel] = useState<string>('Select an action below to preview');
  const [stageFx, setStageFx] = useState<BurstEffectKind | null>(null);

  const stagePieceRef = useRef<HTMLDivElement | null>(null);

  if (!isOpen) return null;

  const triggerPreview = (verb: PieceVerb) => {
    const el = stagePieceRef.current;
    if (!el || typeof el.animate !== 'function') return;
    const spec = PIECE_CHOREOGRAPHY[studioPiece][verb];
    setActiveVerbLabel(`${PIECE_LABELS[studioPiece]} · ${spec.label} (${spec.durationMs}ms)`);
    const dx = verb === 'move' || verb === 'capture' || verb === 'castle' ? -96 : 0;
    const dy = verb === 'move' || verb === 'capture' ? 28 : 0;
    el.getAnimations().forEach((a) => a.cancel());
    el.animate(spec.buildKeyframes(dx, dy, previewView === '25d'), {
      duration: spec.durationMs,
      easing: spec.easing,
      fill: 'none',
    });

    if (spec.fx) {
      setStageFx(null);
      window.requestAnimationFrame(() => setStageFx(spec.fx));
      window.setTimeout(() => setStageFx(null), 650);
    }

    const soundMap: Record<PieceVerb, 'move' | 'capture' | 'promote' | 'castle' | 'draw'> = {
      move: 'move',
      capture: 'capture',
      promote: 'promote',
      castle: 'castle',
      die: 'capture',
    };
    soundEngine.play(soundMap[verb], studioPiece);
  };

  const studioAssets = getPieceAssetPaths(studioTheme, previewSide, studioPiece);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="theme-gallery-title">
      <div className="modal-dialog" style={{ maxWidth: 820 }}>
        <div className="modal-header">
          <div>
            <h2 id="theme-gallery-title" className="modal-title">
              Piece Atelier &amp; Animation Studio
            </h2>
            <p className="modal-subtitle">
              Each player chooses their own handcrafted theme — White &amp; Black contrast stays crystal clear in both 2D and layered 2.5D.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        {/* Preview Controls */}
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${previewSide === 'w' ? 'is-active' : ''}`}
              onClick={() => setPreviewSide('w')}
            >
              White Pieces
            </button>
            <button
              type="button"
              className={`segmented-btn ${previewSide === 'b' ? 'is-active' : ''}`}
              onClick={() => setPreviewSide('b')}
            >
              Black Pieces
            </button>
          </div>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${previewView === '2d' ? 'is-active' : ''}`}
              onClick={() => setPreviewView('2d')}
            >
              2D Medallions
            </button>
            <button
              type="button"
              className={`segmented-btn ${previewView === '25d' ? 'is-active' : ''}`}
              onClick={() => setPreviewView('25d')}
            >
              2.5D Layered Figurines
            </button>
          </div>
        </div>

        {/* 3 Nano Banana 3 Themes */}
        <div className="theme-cards-grid">
          {THEME_IDS.map((themeId) => {
            const meta = THEME_CATALOG[themeId];
            return (
              <div
                key={themeId}
                className={`theme-showcase-card ${studioTheme === themeId ? 'is-active' : ''}`}
              >
                <div>
                  <strong style={{ fontSize: '0.96rem' }}>{meta.name}</strong>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {meta.tagline}
                  </div>
                </div>
                <div className="theme-preview-strip">
                  {PIECES.map((p) => {
                    const paths = getPieceAssetPaths(themeId, previewSide, p);
                    return (
                      <img
                        key={p}
                        src={previewView === '25d' ? paths.layers25d.body : paths.sprite2d}
                        alt={`${meta.name} ${PIECE_LABELS[p]}`}
                      />
                    );
                  })}
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${whiteTheme === themeId ? 'btn-primary' : ''}`}
                    onClick={() => {
                      onAssignTheme('w', themeId);
                      setStudioTheme(themeId);
                    }}
                  >
                    {whiteTheme === themeId ? '✓ White' : 'Use for White'}
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm ${blackTheme === themeId ? 'btn-primary' : ''}`}
                    onClick={() => {
                      onAssignTheme('b', themeId);
                      setStudioTheme(themeId);
                    }}
                  >
                    {blackTheme === themeId ? '✓ Black' : 'Use for Black'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive Per-Piece 6x5 Animation Showcase */}
        <div className="anim-studio">
          <div className="panel-header">
            <div>
              <strong style={{ fontSize: '0.94rem' }}>Per-Piece Animation Showcase (6 Pieces × 5 Actions)</strong>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                {activeVerbLabel}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {PIECES.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`btn btn-sm ${studioPiece === p ? 'btn-primary' : ''}`}
                  onClick={() => setStudioPiece(p)}
                >
                  {PIECE_LABELS[p]}
                </button>
              ))}
            </div>
          </div>

          <div className="anim-stage-box">
            <div ref={stagePieceRef} className="anim-stage-piece">
              {previewView === '25d' ? (
                <>
                  <img className="piece-layer piece-layer-base" src={studioAssets.layers25d.base} alt="" />
                  <img className="piece-layer piece-layer-body" src={studioAssets.layers25d.body} alt="" />
                  <img className="piece-layer piece-layer-crest" src={studioAssets.layers25d.crest} alt="" />
                </>
              ) : (
                <img src={studioAssets.sprite2d} alt={PIECE_LABELS[studioPiece]} />
              )}
              {stageFx && <span className={`fx-burst fx-${stageFx}`} aria-hidden="true" />}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {VERBS.map(({ verb, label }) => (
              <button
                key={verb}
                type="button"
                id={`btn-preview-${verb}`}
                className="btn btn-warm btn-sm"
                onClick={() => triggerPreview(verb)}
              >
                ▶ {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
