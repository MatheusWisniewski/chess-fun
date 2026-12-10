import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import type { User } from 'firebase/auth';
import QRCode from 'qrcode';
import { exportMatchPgn, getLiveClocks } from '../shared/matchEngine';
import { GAME_MODE_PRESETS } from '../shared/presets';
import type {
  FamilyMemberStats,
  MatchState,
  MatchSummary,
  PieceType,
  Side,
  ThemeId,
} from '../shared/types';
import { soundEngine } from './audio/soundEngine';
import { AuthModal } from './components/AuthModal';
import { ChessBoard } from './components/ChessBoard';
import { FamilyLeaderboardModal } from './components/FamilyLeaderboardModal';
import { NewMatchModal } from './components/NewMatchModal';
import { PlayerStrip } from './components/PlayerStrip';
import { ThemeGalleryModal } from './components/ThemeGalleryModal';
import {
  completePasswordlessSignInIfPresent,
  isFirebaseConfigured,
  subscribeAuth,
} from './engine/firebaseClient';
import { FirebaseMatchAdapter } from './engine/firebaseMatchAdapter';
import { LocalMatchAdapter } from './engine/localMatchAdapter';
import type { CreateMatchInput, MatchPort } from './engine/matchPort';

const PIECE_VALUES: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const PIECE_GLYPHS: Record<Side, Record<PieceType, string>> = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
};

function makeMutationId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function computeCapturedAndAdvantage(fen: string): {
  capturedByWhite: string[];
  capturedByBlack: string[];
  whiteAdv: number;
  blackAdv: number;
} {
  const initialCounts: Record<PieceType, number> = { q: 1, r: 2, b: 2, n: 2, p: 8, k: 1 };
  const liveW: Record<PieceType, number> = { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 };
  const liveB: Record<PieceType, number> = { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 };

  const chess = new Chess(fen);
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.color === 'w') liveW[cell.type as PieceType] += 1;
      else liveB[cell.type as PieceType] += 1;
    }
  }

  const capturedByWhite: string[] = [];
  const capturedByBlack: string[] = [];
  let matW = 0;
  let matB = 0;

  for (const p of ['q', 'r', 'b', 'n', 'p'] as const) {
    matW += liveW[p] * PIECE_VALUES[p];
    matB += liveB[p] * PIECE_VALUES[p];
    const missingB = Math.max(0, initialCounts[p] - liveB[p]);
    const missingW = Math.max(0, initialCounts[p] - liveW[p]);
    for (let i = 0; i < missingB; i++) capturedByWhite.push(PIECE_GLYPHS.b[p]);
    for (let i = 0; i < missingW; i++) capturedByBlack.push(PIECE_GLYPHS.w[p]);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdv: Math.max(0, matW - matB),
    blackAdv: Math.max(0, matB - matW),
  };
}

export const App: React.FC = () => {
  const localAdapter = useMemo(() => new LocalMatchAdapter(), []);
  const firebaseAdapter = useMemo(() => new FirebaseMatchAdapter(), []);

  const [adapterMode, setAdapterMode] = useState<'local' | 'firebase'>('local');
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{
    token: string;
    shortCode?: string;
    qrDataUrl?: string;
  } | null>(null);

  const [viewMode, setViewMode] = useState<'2d' | '25d'>('25d');
  const [uiTheme, setUiTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('hearth_crown_ui_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [orientation, setOrientation] = useState<Side>('w');
  const [showPieceBadges, setShowPieceBadges] = useState(false);
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [reducedMotion, setReducedMotion] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [newMatchOpen, setNewMatchOpen] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);
  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const [leaderboard, setLeaderboard] = useState<FamilyMemberStats[]>([]);
  const [history, setHistory] = useState<MatchSummary[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const timeoutClaimedForMatchRef = useRef<string | null>(null);
  const activeAdapter: MatchPort = adapterMode === 'firebase' ? firebaseAdapter : localAdapter;

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3000);
  }, []);

  // Apply light/dark UI theme attribute to document
  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', uiTheme);
    try {
      window.localStorage.setItem('hearth_crown_ui_theme', uiTheme);
    } catch {
      // ignore
    }
  }, [uiTheme]);

  // Honor OS prefers-reduced-motion automatically [O2, O11]
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setReducedMotion(mq.matches);
      if (mq.matches) setViewMode('2d');
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Subscribe to Firebase Auth if configured
  useEffect(() => {
    if (!isFirebaseConfigured()) return;
    void completePasswordlessSignInIfPresent();
    return subscribeAuth((u) => {
      setFirebaseUser(u);
      if (u && window.location.pathname.startsWith('/j/')) {
        setAdapterMode('firebase');
        setAuthOpen(true);
      }
    });
  }, []);

  // Bootstrap an immediate playable Couch Mode match on initial load
  useEffect(() => {
    let active = true;
    void localAdapter
      .createMatch({
        config: GAME_MODE_PRESETS[3].config, // Regular 10+5
        whiteName: 'Maya',
        blackName: 'Leo',
        whiteTheme: 'royal-atelier',
        blackTheme: 'storybook-woodcraft',
      })
      .then((res) => {
        if (active) setMatch(res.match);
      });
    return () => {
      active = false;
    };
  }, [localAdapter]);

  // Subscribe to live match updates from active adapter
  const matchId = match?.id;
  useEffect(() => {
    if (!matchId) return;
    return activeAdapter.subscribeMatch(matchId, (updated) => {
      setMatch(updated);
      if (updated.status === 'active') {
        setInviteInfo(null);
      }
    });
  }, [activeAdapter, matchId]);

  // Live 100ms clock ticker + automatic server-verified timeout claim
  useEffect(() => {
    if (!match || match.status !== 'active' || match.config.initialMs <= 0) return;
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNowMs(t);
      const live = getLiveClocks(match, t);
      const activeLeft = match.turn === 'w' ? live.wMs : live.bMs;
      if (
        match.clocks.turnStartedAtMs !== null &&
        activeLeft <= 0 &&
        timeoutClaimedForMatchRef.current !== `${match.id}_${match.ply}`
      ) {
        timeoutClaimedForMatchRef.current = `${match.id}_${match.ply}`;
        const claimantUid =
          adapterMode === 'firebase' && firebaseUser
            ? firebaseUser.uid
            : match.turn === 'w'
            ? match.players.b?.uid ?? match.players.w.uid
            : match.players.w.uid;
        void activeAdapter
          .submitAction(match.id, claimantUid, {
            type: 'claimTimeout',
            clientMutationId: makeMutationId(),
          })
          .then((next) => setMatch(next))
          .catch(() => {
            // Opponent or server already finalized
          });
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [match, activeAdapter, adapterMode, firebaseUser]);

  // Determine which side(s) this client can operate
  const controllableSides: Side[] = useMemo(() => {
    if (!match) return [];
    if (adapterMode === 'local') return ['w', 'b'];
    if (!firebaseUser) return [];
    const sides: Side[] = [];
    if (match.players.w.uid === firebaseUser.uid) sides.push('w');
    if (match.players.b?.uid === firebaseUser.uid) sides.push('b');
    return sides;
  }, [match, adapterMode, firebaseUser]);

  const getActorUidForSide = (side: Side): string | null => {
    if (!match) return null;
    if (adapterMode === 'firebase') return firebaseUser?.uid ?? null;
    return side === 'w' ? match.players.w.uid : match.players.b?.uid ?? null;
  };

  const refreshScores = useCallback(async () => {
    try {
      const [lb, hist] = await Promise.all([
        activeAdapter.getLeaderboard(),
        activeAdapter.getHistory(),
      ]);
      setLeaderboard(lb);
      setHistory(hist);
    } catch {
      // ignore if offline
    }
  }, [activeAdapter]);

  const handleCreateMatch = async (input: CreateMatchInput) => {
    const res = await activeAdapter.createMatch(input);
    setMatch(res.match);
    setOrientation('w');
    if (res.inviteToken) {
      const url = `${window.location.origin}/j/${res.inviteToken}`;
      const qrDataUrl = await QRCode.toDataURL(url, { width: 160, margin: 1 });
      setInviteInfo({ token: res.inviteToken, shortCode: res.shortCode, qrDataUrl });
      showToast('Online match created! Share the invite link or QR code.');
    } else {
      setInviteInfo(null);
      showToast(`Started ${res.match.config.label}`);
    }
  };

  const handleJoinInvite = async (token: string, displayName: string, themeId: ThemeId) => {
    const joined = await firebaseAdapter.joinMatch(token, displayName, themeId);
    setAdapterMode('firebase');
    setMatch(joined);
    setOrientation('b');
    showToast('Joined family match as Black!');
  };

  const handleMoveAttempt = async (
    from: string,
    to: string,
    promotion?: Exclude<PieceType, 'p' | 'k'>
  ) => {
    if (!match) return;
    const actorUid = getActorUidForSide(match.turn);
    if (!actorUid) return;
    try {
      const updated = await activeAdapter.submitAction(match.id, actorUid, {
        type: 'move',
        from,
        to,
        promotion,
        expectedPly: match.ply,
        expectedFenHash: match.fenHash,
        clientMutationId: makeMutationId(),
      });
      setMatch(updated);
      if (updated.status === 'completed') {
        void refreshScores();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Move rejected.');
    }
  };

  const handleThemeChange = async (side: Side, themeId: ThemeId) => {
    if (!match) return;
    const actorUid = getActorUidForSide(side);
    if (!actorUid) return;
    try {
      const updated = await activeAdapter.submitAction(match.id, actorUid, {
        type: 'setTheme',
        themeId,
        clientMutationId: makeMutationId(),
      });
      setMatch(updated);
      showToast(`${side === 'w' ? 'White' : 'Black'} pieces switched theme!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not switch theme.');
    }
  };

  const handleMatchControl = async (
    actionType:
      | 'resign'
      | 'abort'
      | 'offerDraw'
      | 'acceptDraw'
      | 'declineDraw'
      | 'requestTakeback'
      | 'approveTakeback'
      | 'declineTakeback',
    explicitSide?: Side
  ) => {
    if (!match) return;
    // In Couch Mode, determine acting side cleanly (for accept/decline, always use opponent of offerer!)
    let targetSide: Side = explicitSide ?? match.turn;
    if (
      adapterMode === 'local' &&
      match.pendingRequest &&
      (actionType === 'acceptDraw' ||
        actionType === 'declineDraw' ||
        actionType === 'approveTakeback' ||
        actionType === 'declineTakeback')
    ) {
      targetSide = match.pendingRequest.offeredBy === 'w' ? 'b' : 'w';
    }
    const actorUid = getActorUidForSide(targetSide);
    if (!actorUid) return;
    try {
      const updated = await activeAdapter.submitAction(match.id, actorUid, {
        type: actionType,
        clientMutationId: makeMutationId(),
      });
      setMatch(updated);
      if (updated.status === 'completed') {
        soundEngine.play(updated.result === '1/2-1/2' ? 'draw' : 'win');
        void refreshScores();
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleRematch = async () => {
    if (!match) return;
    try {
      const next = await activeAdapter.rematch(match.id);
      setMatch(next);
      setOrientation((o) => (o === 'w' ? 'b' : 'w'));
      showToast('Rematch started with swapped colors!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not start rematch.');
    }
  };

  const handleCopyPgn = async (pgnText: string) => {
    try {
      await navigator.clipboard.writeText(pgnText);
      showToast('Copied PGN to clipboard!');
    } catch {
      showToast('Could not access clipboard.');
    }
  };

  const liveClocks = match ? getLiveClocks(match, nowMs) : { wMs: 0, bMs: 0 };
  const captured = useMemo(
    () => (match ? computeCapturedAndAdvantage(match.fen) : null),
    [match]
  );

  const topSide: Side = orientation === 'w' ? 'b' : 'w';
  const bottomSide: Side = orientation;

  const isTimed = Boolean(match && match.config.initialMs > 0);
  const isCorrespondence = Boolean(match && match.config.correspondenceDaysPerMove !== null);
  const activeRemainingMs =
    match && isTimed && !isCorrespondence
      ? match.turn === 'w'
        ? liveClocks.wMs
        : liveClocks.bMs
      : null;

  const movePairs = useMemo(() => {
    if (!match) return [];
    const pairs: { num: number; w: string; b?: string }[] = [];
    for (let i = 0; i < match.sanMoves.length; i += 2) {
      pairs.push({
        num: Math.floor(i / 2) + 1,
        w: match.sanMoves[i],
        b: match.sanMoves[i + 1],
      });
    }
    return pairs;
  }, [match]);

  const canRespondToPending = useMemo(() => {
    if (!match?.pendingRequest) return false;
    if (adapterMode === 'local') return true;
    const neededSide: Side = match.pendingRequest.offeredBy === 'w' ? 'b' : 'w';
    return controllableSides.includes(neededSide);
  }, [match, adapterMode, controllableSides]);

  return (
    <div className="app-shell">
      {/* Top Navigation */}
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-crest" aria-hidden="true">
            ♚
          </div>
          <div>
            <h1 className="brand-title">Hearth &amp; Crown</h1>
            <p className="brand-sub">Family Chess · 2D &amp; Layered 2.5D</p>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Primary actions">
          {/* Live 2D ↔ 2.5D Animated Switcher */}
          <div className="segmented" role="group" aria-label="Board perspective">
            <button
              type="button"
              id="btn-view-2d"
              className={`segmented-btn ${viewMode === '2d' ? 'is-active' : ''}`}
              onClick={() => {
                setViewMode('2d');
                soundEngine.play('tilt');
              }}
            >
              2D Flat
            </button>
            <button
              type="button"
              id="btn-view-25d"
              className={`segmented-btn ${viewMode === '25d' ? 'is-active' : ''}`}
              onClick={() => {
                setViewMode('25d');
                soundEngine.play('tilt');
              }}
            >
              2.5D / 3D
            </button>
          </div>

          <button
            type="button"
            id="btn-ui-theme"
            className="btn btn-sm"
            onClick={() => setUiTheme((t) => (t === 'light' ? 'dark' : 'light'))}
            aria-label="Toggle light and dark theme"
          >
            {uiTheme === 'light' ? '☾ Dark' : '☀ Light'}
          </button>

          <button
            type="button"
            id="btn-open-themes"
            className="btn btn-sm btn-warm"
            onClick={() => setThemesOpen(true)}
          >
            Themes &amp; Animations
          </button>

          <button
            type="button"
            id="btn-open-scores"
            className="btn btn-sm"
            onClick={() => {
              void refreshScores();
              setLeaderboardOpen(true);
            }}
          >
            Scores
          </button>

          <button
            type="button"
            id="btn-open-new-match"
            className="btn btn-sm btn-primary"
            onClick={() => setNewMatchOpen(true)}
          >
            + New Match
          </button>

          <button
            type="button"
            id="btn-open-account"
            className="btn btn-sm btn-pill"
            onClick={() => setAuthOpen(true)}
          >
            {adapterMode === 'firebase' && firebaseUser
              ? `● ${firebaseUser.displayName || 'Online'}`
              : 'Couch Mode'}
          </button>
        </nav>
      </header>

      {/* Main Arena */}
      <main className="arena-main">
        {match && (
          <>
            <section className="board-column" aria-label="Chess match board">
              <PlayerStrip
                seat={topSide === 'w' ? match.players.w : match.players.b}
                side={topSide}
                isActiveTurn={match.status === 'active' && match.turn === topSide}
                clockMs={topSide === 'w' ? liveClocks.wMs : liveClocks.bMs}
                isTimed={isTimed}
                isCorrespondence={isCorrespondence}
                isTicking={
                  match.status === 'active' &&
                  match.turn === topSide &&
                  match.clocks.turnStartedAtMs !== null
                }
                canChangeTheme={controllableSides.includes(topSide)}
                capturedSymbols={
                  topSide === 'w'
                    ? captured?.capturedByWhite ?? []
                    : captured?.capturedByBlack ?? []
                }
                materialAdvantage={
                  topSide === 'w' ? captured?.whiteAdv ?? 0 : captured?.blackAdv ?? 0
                }
                onChangeTheme={(themeId) => handleThemeChange(topSide, themeId)}
              />

              <ChessBoard
                match={match}
                viewMode={viewMode}
                orientation={orientation}
                controllableSides={controllableSides}
                showPieceBadges={showPieceBadges}
                reducedMotion={reducedMotion}
                activeRemainingMs={activeRemainingMs}
                onMoveAttempt={handleMoveAttempt}
              />

              <PlayerStrip
                seat={bottomSide === 'w' ? match.players.w : match.players.b}
                side={bottomSide}
                isActiveTurn={match.status === 'active' && match.turn === bottomSide}
                clockMs={bottomSide === 'w' ? liveClocks.wMs : liveClocks.bMs}
                isTimed={isTimed}
                isCorrespondence={isCorrespondence}
                isTicking={
                  match.status === 'active' &&
                  match.turn === bottomSide &&
                  match.clocks.turnStartedAtMs !== null
                }
                canChangeTheme={controllableSides.includes(bottomSide)}
                capturedSymbols={
                  bottomSide === 'w'
                    ? captured?.capturedByWhite ?? []
                    : captured?.capturedByBlack ?? []
                }
                materialAdvantage={
                  bottomSide === 'w' ? captured?.whiteAdv ?? 0 : captured?.blackAdv ?? 0
                }
                onChangeTheme={(themeId) => handleThemeChange(bottomSide, themeId)}
              />
            </section>

            {/* Right Control Sidebar */}
            <aside className="sidebar-column" aria-label="Match controls and history">
              <div className="panel-card">
                <div className="panel-header">
                  <h2 className="panel-title">{match.config.label}</h2>
                  <span className="mode-badge">
                    {match.config.rated ? 'Rated' : 'Casual'}
                  </span>
                </div>

                {/* Live Turn / Status Summary */}
                {match.status === 'active' && (
                  <div className="status-banner">
                    <strong>
                      {match.turn === 'w'
                        ? `${match.players.w.displayName}'s Turn (White)`
                        : `${match.players.b?.displayName ?? 'Black'}'s Turn (Black)`}
                    </strong>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {match.lastMove
                        ? `Last move: ${match.lastMove.san}${match.lastMove.isCheck ? ' · Check!' : ''}`
                        : 'Tap or drag a White piece to open the match.'}
                    </span>
                  </div>
                )}

                {/* Waiting for Family Opponent (Online Invite + QR) */}
                {match.status === 'waiting' && inviteInfo && (
                  <div className="invite-box">
                    {inviteInfo.qrDataUrl && (
                      <img
                        className="invite-qr"
                        src={inviteInfo.qrDataUrl}
                        alt="Scan QR code to join family match"
                      />
                    )}
                    <div style={{ flex: 1, minWidth: 160, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <strong>Invite a Family Member</strong>
                      {inviteInfo.shortCode && (
                        <div>
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', display: 'block' }}>
                            Living-room code (15m TTL)
                          </span>
                          <span className="invite-code-pill">{inviteInfo.shortCode}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={async () => {
                          await navigator.clipboard.writeText(
                            `${window.location.origin}/j/${inviteInfo.token}`
                          );
                          showToast('Copied secure invite link!');
                        }}
                      >
                        Copy 128-bit Invite Link
                      </button>
                    </div>
                  </div>
                )}

                {/* Pending Draw / Takeback Request */}
                {match.pendingRequest && match.status === 'active' && (
                  <div className="status-banner" style={{ borderColor: 'var(--accent-warm)' }}>
                    <strong>
                      {match.pendingRequest.offeredBy === 'w'
                        ? match.players.w.displayName
                        : match.players.b?.displayName}{' '}
                      {match.pendingRequest.type === 'draw'
                        ? 'offered a draw.'
                        : 'requested a takeback.'}
                    </strong>
                    {canRespondToPending ? (
                      <div className="status-banner-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() =>
                            handleMatchControl(
                              match.pendingRequest?.type === 'draw'
                                ? 'acceptDraw'
                                : 'approveTakeback'
                            )
                          }
                        >
                          Accept
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            handleMatchControl(
                              match.pendingRequest?.type === 'draw'
                                ? 'declineDraw'
                                : 'declineTakeback'
                            )
                          }
                        >
                          Decline
                        </button>
                      </div>
                    ) : (
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Waiting for opponent to respond…
                      </span>
                    )}
                  </div>
                )}

                {/* Match Completed / Aborted Banner + One-Tap Rematch */}
                {(match.status === 'completed' || match.status === 'aborted') && (
                  <div className="status-banner is-victory">
                    <strong>
                      {match.result === '1-0'
                        ? `${match.players.w.displayName} wins! (1–0)`
                        : match.result === '0-1'
                        ? `${match.players.b?.displayName ?? 'Black'} wins! (0–1)`
                        : match.result === '1/2-1/2'
                        ? 'Match Drawn (½–½)'
                        : 'Match Aborted'}
                    </strong>
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      Ended by {match.termination?.replace('_', ' ') ?? 'completion'}
                      {match.ratingDelta
                        ? ` · Elo: W ${match.ratingDelta.w >= 0 ? '+' : ''}${match.ratingDelta.w}, B ${match.ratingDelta.b >= 0 ? '+' : ''}${match.ratingDelta.b}`
                        : ''}
                    </span>
                    <div className="status-banner-actions">
                      <button
                        type="button"
                        id="btn-rematch"
                        className="btn btn-primary btn-sm"
                        onClick={handleRematch}
                      >
                        Rematch (Swap Colors)
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleCopyPgn(exportMatchPgn(match))}
                      >
                        Copy PGN
                      </button>
                    </div>
                  </div>
                )}

                {/* Move History */}
                <div className="move-log" aria-label="Move list">
                  {movePairs.length === 0 ? (
                    <div className="move-empty">Moves will appear here as you play.</div>
                  ) : (
                    movePairs.map((row) => (
                      <div key={row.num} className="move-row">
                        <span className="move-num">{row.num}.</span>
                        <span>{row.w}</span>
                        <span>{row.b ?? ''}</span>
                      </div>
                    ))
                  )}
                </div>

                {/* Match Action Controls */}
                <div className="match-action-grid">
                  <button
                    type="button"
                    id="btn-flip-board"
                    className="btn btn-sm"
                    onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                  >
                    ⇅ Flip Board
                  </button>
                  <button
                    type="button"
                    id="btn-takeback"
                    className="btn btn-sm"
                    disabled={
                      match.status !== 'active' ||
                      !match.config.allowTakebacks ||
                      match.ply < 1
                    }
                    onClick={() => handleMatchControl('requestTakeback')}
                  >
                    ↶ Takeback
                  </button>
                  <button
                    type="button"
                    id="btn-offer-draw"
                    className="btn btn-sm"
                    disabled={match.status !== 'active' || !match.config.allowDrawOffers}
                    onClick={() => handleMatchControl('offerDraw')}
                  >
                    ½ Offer Draw
                  </button>
                  {match.ply < 2 ? (
                    <button
                      type="button"
                      id="btn-abort"
                      className="btn btn-sm btn-danger"
                      disabled={match.status !== 'active' && match.status !== 'waiting'}
                      onClick={() => handleMatchControl('abort')}
                    >
                      Abort Match
                    </button>
                  ) : (
                    <button
                      type="button"
                      id="btn-resign"
                      className="btn btn-sm btn-danger"
                      disabled={match.status !== 'active'}
                      onClick={() => handleMatchControl('resign')}
                    >
                      ⚑ Resign
                    </button>
                  )}
                </div>

                {/* Quick Audio & Accessibility Toggles */}
                <div className="quick-toggles">
                  <button
                    type="button"
                    id="btn-mute-toggle"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      const next = !muted;
                      setMuted(next);
                      soundEngine.setMuted(next);
                    }}
                  >
                    {muted ? '🔇 Sound Off' : '🔊 Sound On'}
                  </button>
                  <button
                    type="button"
                    id="btn-badges-toggle"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowPieceBadges((v) => !v)}
                  >
                    {showPieceBadges ? '✓ Piece Letters' : 'Piece Letters'}
                  </button>
                </div>
              </div>

              {/* Compact Family Security & Zero-LLM Note */}
              <div className="panel-card" style={{ gap: 8 }}>
                <strong style={{ fontSize: '0.86rem' }}>Fair-Play Family Guard</strong>
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Online matches validate every move, clock tick, and rating transaction inside
                  Firebase Cloud Functions with read-only Firestore rules. Zero AI or LLM bots
                  live in this board — just your family.
                </p>
              </div>
            </aside>
          </>
        )}
      </main>

      {/* Modals */}
      <NewMatchModal
        isOpen={newMatchOpen}
        adapterMode={adapterMode}
        defaultWhiteName={match?.players.w.displayName ?? 'Maya'}
        defaultBlackName={match?.players.b?.displayName ?? 'Leo'}
        defaultWhiteTheme={match?.players.w.themeId ?? 'royal-atelier'}
        defaultBlackTheme={match?.players.b?.themeId ?? 'storybook-woodcraft'}
        onClose={() => setNewMatchOpen(false)}
        onCreate={handleCreateMatch}
      />

      <ThemeGalleryModal
        isOpen={themesOpen}
        whiteTheme={match?.players.w.themeId ?? 'royal-atelier'}
        blackTheme={match?.players.b?.themeId ?? 'storybook-woodcraft'}
        viewMode={viewMode}
        onAssignTheme={handleThemeChange}
        onClose={() => setThemesOpen(false)}
      />

      <FamilyLeaderboardModal
        isOpen={leaderboardOpen}
        adapterMode={adapterMode}
        members={leaderboard}
        history={history}
        onClose={() => setLeaderboardOpen(false)}
        onCopyPgn={handleCopyPgn}
      />

      <AuthModal
        isOpen={authOpen}
        user={firebaseUser}
        adapterMode={adapterMode}
        preferredTheme={match?.players.w.themeId ?? 'royal-atelier'}
        onSelectMode={(next) => {
          setAdapterMode(next);
          if (next === 'local') {
            showToast('Switched to Couch Mode (local pass-and-play).');
          }
        }}
        onJoinInvite={handleJoinInvite}
        onClose={() => setAuthOpen(false)}
      />

      {toast && (
        <div className="toast-pill" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
};
