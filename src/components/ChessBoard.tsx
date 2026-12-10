import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { MatchState, PieceType, Side, ThemeId } from '../../shared/types';
import {
  PIECE_CHOREOGRAPHY,
  resolveAnimationDuration,
  type BurstEffectKind,
  type PieceVerb,
} from '../animation/pieceChoreography';
import { soundEngine } from '../audio/soundEngine';
import { getPieceAssetPaths, PIECE_LABELS } from '../utils/pieceAssets';

interface DyingGhost {
  id: string;
  square: string;
  piece: PieceType;
  side: Side;
  themeId: ThemeId;
  durationMs: number;
}

interface SquareFx {
  id: string;
  square: string;
  kind: BurstEffectKind;
}

interface PendingPromotion {
  from: string;
  to: string;
  side: Side;
}

export interface ChessBoardProps {
  match: MatchState;
  viewMode: '2d' | '25d';
  orientation: Side;
  /** Which side(s) the local user is allowed to control right now (both in Couch Mode; own side in Online Mode). */
  controllableSides: Side[];
  showPieceBadges: boolean;
  reducedMotion: boolean;
  activeRemainingMs: number | null;
  onMoveAttempt: (from: string, to: string, promotion?: Exclude<PieceType, 'p' | 'k'>) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;

function squareToGrid(sq: string, orientation: Side): { col: number; row: number } {
  const fileIdx = sq.charCodeAt(0) - 97; // 0..7
  const rankIdx = 8 - Number(sq[1]); // 0..7 from top when orientation==='w'
  if (orientation === 'w') {
    return { col: fileIdx, row: rankIdx };
  }
  return { col: 7 - fileIdx, row: 7 - rankIdx };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  match,
  viewMode,
  orientation,
  controllableSides,
  showPieceBadges,
  reducedMotion,
  activeRemainingMs,
  onMoveAttempt,
}) => {
  const [selectedSq, setSelectedSq] = useState<string | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [dyingGhosts, setDyingGhosts] = useState<DyingGhost[]>([]);
  const [activeFx, setActiveFx] = useState<SquareFx[]>([]);
  const [boardShaking, setBoardShaking] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const boardGridRef = useRef<HTMLDivElement | null>(null);
  const actorRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const ghostRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const activeWaapiRef = useRef<Animation[]>([]);
  const lastAnimatedPlyRef = useRef<number>(match.ply);
  const lastMatchIdRef = useRef<string>(match.id);
  const dragOriginRef = useRef<{ sq: string; wasSelected: boolean } | null>(null);

  const chess = useMemo(() => new Chess(match.fen), [match.fen]);

  const whiteTheme: ThemeId = match.players.w.themeId;
  const blackTheme: ThemeId = match.players.b?.themeId ?? 'storybook-woodcraft';

  const canControlTurn =
    match.status === 'active' && controllableSides.includes(match.turn);

  // Clear selection when match or ply changes
  useEffect(() => {
    setSelectedSq(null);
    setPendingPromo(null);
  }, [match.id, match.ply]);

  // Flush running piece WAAPI animations cleanly on 2D↔2.5D switch [S9]
  useEffect(() => {
    for (const anim of activeWaapiRef.current) {
      try {
        anim.finish();
      } catch {
        // ignore finished
      }
    }
    activeWaapiRef.current = [];
  }, [viewMode]);

  // Reset ply watermark on new match
  useEffect(() => {
    if (lastMatchIdRef.current !== match.id) {
      lastMatchIdRef.current = match.id;
      lastAnimatedPlyRef.current = match.ply;
      setDyingGhosts([]);
      setActiveFx([]);
    }
  }, [match.id, match.ply]);

  // Compute legal destinations for selected square
  const legalTargets = useMemo(() => {
    const map = new Map<string, { isCapture: boolean; isPromotion: boolean }>();
    if (!selectedSq || !canControlTurn) return map;
    const moves = chess.moves({
      square: selectedSq as Parameters<Chess['moves']>[0]['square'],
      verbose: true,
    });
    for (const m of moves) {
      map.set(m.to, {
        isCapture: Boolean(m.captured),
        isPromotion: m.flags.includes('p'),
      });
    }
    return map;
  }, [chess, selectedSq, canControlTurn]);

  // Find king square if currently in check
  const checkedKingSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    const board = chess.board();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const cell = board[r][c];
        if (cell && cell.type === 'k' && cell.color === turn) {
          return cell.square;
        }
      }
    }
    return null;
  }, [chess]);

  // Trigger authoritative ply-keyed choreography whenever match.ply advances [P3, S9]
  useEffect(() => {
    if (match.ply <= lastAnimatedPlyRef.current || !match.lastMove) {
      lastAnimatedPlyRef.current = match.ply;
      return;
    }
    lastAnimatedPlyRef.current = match.ply;

    const mv = match.lastMove;
    const is25d = viewMode === '25d';
    const gridEl = boardGridRef.current;
    const sqSize = gridEl ? gridEl.clientWidth / 8 : 68;

    const fromGrid = squareToGrid(mv.from, orientation);
    const toGrid = squareToGrid(mv.to, orientation);
    const dx = (fromGrid.col - toGrid.col) * sqSize;
    const dy = (fromGrid.row - toGrid.row) * sqSize;

    const spawnFx = (square: string, kind: BurstEffectKind | null) => {
      if (!kind) return;
      const fxId = `${mv.ply}_${square}_${kind}_${Math.random().toString(36).slice(2, 6)}`;
      setActiveFx((prev) => [...prev, { id: fxId, square, kind }]);
      window.setTimeout(() => {
        setActiveFx((prev) => prev.filter((item) => item.id !== fxId));
      }, 650);
    };

    const runActorAnim = (square: string, piece: PieceType, verb: PieceVerb, deltaX: number, deltaY: number) => {
      const el = actorRefs.current.get(square);
      if (!el || typeof el.animate !== 'function') return;
      const spec = PIECE_CHOREOGRAPHY[piece][verb];
      const duration = resolveAnimationDuration(spec.durationMs, activeRemainingMs, reducedMotion);
      const keyframes = spec.buildKeyframes(deltaX, deltaY, is25d);
      const anim = el.animate(keyframes, { duration, easing: spec.easing, fill: 'none' });
      activeWaapiRef.current.push(anim);
      anim.onfinish = () => {
        activeWaapiRef.current = activeWaapiRef.current.filter((a) => a !== anim);
      };
      spawnFx(square, spec.fx);
      if (spec.boardShakePx && !reducedMotion) {
        setBoardShaking(true);
        window.setTimeout(() => setBoardShaking(false), 260);
      }
    };

    // 1. Castling: animate BOTH King and Rook with their signature castle choreography!
    if (mv.isCastle && mv.rookFrom && mv.rookTo) {
      runActorAnim(mv.to, 'k', 'castle', dx, dy);
      const rFrom = squareToGrid(mv.rookFrom, orientation);
      const rTo = squareToGrid(mv.rookTo, orientation);
      runActorAnim(
        mv.rookTo,
        'r',
        'castle',
        (rFrom.col - rTo.col) * sqSize,
        (rFrom.row - rTo.row) * sqSize
      );
      soundEngine.play('castle', 'k');
    } else if (mv.promotion) {
      // 2. Promotion: play promoted piece's grand arrival choreography + optional victim death!
      runActorAnim(mv.to, mv.promotion, 'promote', dx, dy);
      soundEngine.play('promote', mv.promotion);
    } else if (mv.captured) {
      // 3. Capture: attacker executes signature capture lunge!
      runActorAnim(mv.to, mv.piece, 'capture', dx, dy);
      soundEngine.play('capture', mv.piece);
    } else {
      // 4. Normal move: piece executes its signature locomotion!
      runActorAnim(mv.to, mv.piece, 'move', dx, dy);
      soundEngine.play('move', mv.piece);
    }

    // 5. Captured victim runs its OWN piece-specific dying animation!
    if (mv.captured && mv.capturedSquare) {
      const victimSide: Side = mv.color === 'w' ? 'b' : 'w';
      const victimTheme = victimSide === 'w' ? whiteTheme : blackTheme;
      const dieSpec = PIECE_CHOREOGRAPHY[mv.captured].die;
      const dieDuration = resolveAnimationDuration(dieSpec.durationMs, activeRemainingMs, reducedMotion);
      const ghostId = `die_${mv.ply}_${mv.capturedSquare}`;
      setDyingGhosts((prev) => [
        ...prev,
        {
          id: ghostId,
          square: mv.capturedSquare!,
          piece: mv.captured!,
          side: victimSide,
          themeId: victimTheme,
          durationMs: dieDuration,
        },
      ]);
      spawnFx(mv.capturedSquare, dieSpec.fx);
      window.setTimeout(() => {
        setDyingGhosts((prev) => prev.filter((g) => g.id !== ghostId));
      }, dieDuration + 60);
    }

    // 6. Checkmate: checkmated King performs its royal bow death flourish!
    if (mv.isCheckmate && checkedKingSquare) {
      const kingSpec = PIECE_CHOREOGRAPHY.k.die;
      const dur = resolveAnimationDuration(kingSpec.durationMs, activeRemainingMs, reducedMotion);
      const kingEl = actorRefs.current.get(checkedKingSquare);
      if (kingEl && typeof kingEl.animate === 'function') {
        kingEl.animate(kingSpec.buildKeyframes(0, 0, is25d), {
          duration: dur,
          easing: kingSpec.easing,
          fill: 'forwards',
        });
      }
      spawnFx(checkedKingSquare, kingSpec.fx);
      soundEngine.play('win', 'k');
    } else if (mv.isCheck) {
      soundEngine.play('check');
    }

    // ARIA live announcement [O11]
    const sideWord = mv.color === 'w' ? 'White' : 'Black';
    const suffix = mv.isCheckmate ? ', checkmate!' : mv.isCheck ? ', check.' : '.';
    setLiveAnnouncement(`${sideWord} played ${mv.san}${suffix}`);
  }, [match.ply, match.lastMove, orientation, viewMode, activeRemainingMs, reducedMotion, whiteTheme, blackTheme, checkedKingSquare]);

  // Animate newly mounted dying ghosts with their piece-specific `die` keyframes
  useEffect(() => {
    const is25d = viewMode === '25d';
    for (const ghost of dyingGhosts) {
      const el = ghostRefs.current.get(ghost.id);
      if (!el || el.dataset.animStarted === '1' || typeof el.animate !== 'function') continue;
      el.dataset.animStarted = '1';
      const spec = PIECE_CHOREOGRAPHY[ghost.piece].die;
      el.animate(spec.buildKeyframes(0, 0, is25d), {
        duration: ghost.durationMs,
        easing: spec.easing,
        fill: 'forwards',
      });
    }
  }, [dyingGhosts, viewMode]);

  const tryCommitMove = (from: string, to: string) => {
    const targetInfo = legalTargets.get(to);
    if (!targetInfo) {
      // Allow direct drag-drop even if selectedSq wasn't pre-set
      const moves = chess.moves({
        square: from as Parameters<Chess['moves']>[0]['square'],
        verbose: true,
      });
      const matched = moves.find((m) => m.to === to);
      if (!matched) return false;
      if (matched.flags.includes('p')) {
        setPendingPromo({ from, to, side: match.turn });
        setSelectedSq(null);
        return true;
      }
      onMoveAttempt(from, to);
      setSelectedSq(null);
      return true;
    }

    if (targetInfo.isPromotion) {
      setPendingPromo({ from, to, side: match.turn });
      setSelectedSq(null);
      return true;
    }
    onMoveAttempt(from, to);
    setSelectedSq(null);
    return true;
  };

  const suppressClickRef = useRef(false);

  const activateSquare = (sq: string) => {
    if (!canControlTurn) return;

    if (selectedSq && legalTargets.has(sq)) {
      tryCommitMove(selectedSq, sq);
      return;
    }

    const piece = chess.get(sq as Parameters<Chess['get']>[0]);
    if (piece && piece.color === match.turn) {
      setSelectedSq((prev) => (prev === sq ? null : sq));
    } else {
      setSelectedSq(null);
    }
  };

  const handleSquareClick = (sq: string) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    activateSquare(sq);
  };

  const handlePointerDown = (sq: string, e: React.PointerEvent) => {
    if (!canControlTurn || e.button !== 0) return;
    const piece = chess.get(sq as Parameters<Chess['get']>[0]);
    if (piece && piece.color === match.turn) {
      dragOriginRef.current = { sq, wasSelected: selectedSq === sq };
    } else {
      dragOriginRef.current = null;
    }
  };

  const handlePointerUp = (sq: string) => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (!origin || !canControlTurn) return;
    if (origin.sq !== sq) {
      suppressClickRef.current = true;
      tryCommitMove(origin.sq, sq);
    }
  };

  const displayFiles = orientation === 'w' ? FILES : [...FILES].reverse();
  const displayRanks = orientation === 'w' ? RANKS : [...RANKS].reverse();

  const renderPieceVisual = (piece: PieceType, side: Side, themeId: ThemeId) => {
    const assets = getPieceAssetPaths(themeId, side, piece);
    return (
      <>
        <div className="piece-ground-shadow" aria-hidden="true" />
        {/* 2D Top-Down Medallion */}
        <div className="piece-2d-wrap" aria-hidden="true">
          <div className="piece-2d-ring" />
          <img
            className="piece-2d-img"
            src={assets.sprite2d}
            alt=""
            draggable={false}
          />
        </div>
        {/* 2.5D Multi-Layer Counter-Rotated Figurine */}
        <div className="piece-25d-stand" aria-hidden="true">
          <img
            className="piece-layer piece-layer-base"
            src={assets.layers25d.base}
            alt=""
            draggable={false}
          />
          <img
            className="piece-layer piece-layer-body"
            src={assets.layers25d.body}
            alt=""
            draggable={false}
          />
          <img
            className="piece-layer piece-layer-crest"
            src={assets.layers25d.crest}
            alt=""
            draggable={false}
          />
        </div>
        {showPieceBadges && (
          <span className={`piece-letter-badge side-${side}`} aria-hidden="true">
            {piece.toUpperCase()}
          </span>
        )}
      </>
    );
  };

  return (
    <div
      className={`board-stage ${viewMode === '25d' ? 'view-25d' : 'view-2d'} ${
        boardShaking ? 'board-shake' : ''
      }`}
    >
      <div className="sr-only" role="status" aria-live="polite">
        {liveAnnouncement}
      </div>

      <div className="board-camera">
        <div className="board-frame">
          <div className="coord-ranks" aria-hidden="true">
            {displayRanks.map((r) => (
              <span key={r} className="coord-label">
                {r}
              </span>
            ))}
          </div>
          <div className="coord-files" aria-hidden="true">
            {displayFiles.map((f) => (
              <span key={f} className="coord-label">
                {f}
              </span>
            ))}
          </div>

          <div
            ref={boardGridRef}
            className="board-grid"
            role="grid"
            aria-label="Chess board"
            data-selected-sq={selectedSq ?? ''}
          >
            {/* Layer 1: 64 pure flat square hit-targets (exact geometry in both 2D and 2.5D) */}
            {displayRanks.map((rank) =>
              displayFiles.map((file) => {
                const sq = `${file}${rank}`;
                const fileNum = file.charCodeAt(0) - 97;
                const rankNum = Number(rank);
                const isDark = (fileNum + rankNum) % 2 === 1;
                const cell = chess.get(sq as Parameters<Chess['get']>[0]);
                const isSelected = selectedSq === sq;
                const isLastMove =
                  match.lastMove?.from === sq || match.lastMove?.to === sq;
                const targetInfo = legalTargets.get(sq);
                const isPlayable = Boolean(
                  cell && canControlTurn && cell.color === match.turn
                );
                const isKingCheck = checkedKingSquare === sq;

                const pieceLabel = cell
                  ? `${cell.color === 'w' ? 'White' : 'Black'} ${PIECE_LABELS[cell.type as PieceType]}`
                  : 'empty';

                return (
                  <button
                    key={sq}
                    type="button"
                    id={`sq-${sq}`}
                    data-square={sq}
                    aria-label={`${sq}, ${pieceLabel}${targetInfo ? ', legal move' : ''}`}
                    className={[
                      'board-square',
                      isDark ? 'is-dark' : 'is-light',
                      isLastMove ? 'is-last-move' : '',
                      isSelected ? 'is-selected' : '',
                      isKingCheck ? 'is-king-check' : '',
                      isPlayable ? 'is-playable' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => handleSquareClick(sq)}
                    onPointerDown={(e) => handlePointerDown(sq, e)}
                    onPointerUp={() => handlePointerUp(sq)}
                  >
                    {match.config.showLegalHints && targetInfo && !targetInfo.isCapture && (
                      <span className="legal-dot" aria-hidden="true" />
                    )}
                    {match.config.showLegalHints && targetInfo && targetInfo.isCapture && (
                      <span className="legal-capture-ring" aria-hidden="true" />
                    )}
                  </button>
                );
              })
            )}

            {/* Layer 2: Pointer-transparent 3D piece & animation FX layer */}
            <div className="board-pieces-layer" aria-hidden="true">
              {displayRanks.map((rank, rIdx) =>
                displayFiles.map((file, fIdx) => {
                  const sq = `${file}${rank}`;
                  const cell = chess.get(sq as Parameters<Chess['get']>[0]);
                  const sqGhosts = dyingGhosts.filter((g) => g.square === sq);
                  const sqFx = activeFx.filter((fx) => fx.square === sq);

                  return (
                    <div
                      key={`piece-${sq}`}
                      className="piece-slot"
                      style={{ zIndex: rIdx * 8 + fIdx + 1 }}
                    >
                      {sqGhosts.map((ghost) => (
                        <div
                          key={ghost.id}
                          ref={(el) => {
                            if (el) ghostRefs.current.set(ghost.id, el);
                            else ghostRefs.current.delete(ghost.id);
                          }}
                          className={`piece-actor is-ghost side-${ghost.side}`}
                        >
                          {renderPieceVisual(ghost.piece, ghost.side, ghost.themeId)}
                        </div>
                      ))}

                      {cell && (
                        <div
                          ref={(el) => {
                            if (el) actorRefs.current.set(sq, el);
                            else actorRefs.current.delete(sq);
                          }}
                          className={`piece-actor side-${cell.color}`}
                        >
                          {renderPieceVisual(
                            cell.type as PieceType,
                            cell.color as Side,
                            cell.color === 'w' ? whiteTheme : blackTheme
                          )}
                        </div>
                      )}

                      {sqFx.map((fx) => (
                        <span
                          key={fx.id}
                          className={`fx-burst fx-${fx.kind}`}
                        />
                      ))}
                    </div>
                  );
                })
              )}
            </div>
          </div>
          <div className="board-lip" aria-hidden="true" />
        </div>
      </div>

      {/* Promotion Chooser */}
      {pendingPromo && (
        <div className="promo-overlay" role="dialog" aria-modal="true" aria-label="Promote pawn">
          <div className="promo-card">
            <h3>Promote Your Pawn</h3>
            <p>Choose which piece enters the battle with a coronation flourish.</p>
            <div className="promo-options">
              {(['q', 'r', 'b', 'n'] as const).map((promoPiece) => {
                const theme = pendingPromo.side === 'w' ? whiteTheme : blackTheme;
                const paths = getPieceAssetPaths(theme, pendingPromo.side, promoPiece);
                return (
                  <button
                    key={promoPiece}
                    type="button"
                    className="promo-choice"
                    onClick={() => {
                      onMoveAttempt(pendingPromo.from, pendingPromo.to, promoPiece);
                      setPendingPromo(null);
                    }}
                  >
                    <img
                      src={viewMode === '25d' ? paths.layers25d.body : paths.sprite2d}
                      alt={PIECE_LABELS[promoPiece]}
                    />
                    <span>{PIECE_LABELS[promoPiece]}</span>
                  </button>
                );
              })}
            </div>
            <div style={{ marginTop: 14 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPendingPromo(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
