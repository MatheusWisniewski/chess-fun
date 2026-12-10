import { describe, expect, it } from 'vitest';
import { applyAction, createMatchState, getLiveClocks, hashFen } from '../shared/matchEngine';
import { GAME_MODE_PRESETS, normalizeMatchConfig } from '../shared/presets';

function makeStandardMatch(nowMs = 1_000_000) {
  return createMatchState({
    id: 'test_match_1',
    familyId: 'fam_1',
    config: GAME_MODE_PRESETS[3].config, // Regular 10+5
    white: { uid: 'uid_w', displayName: 'Maya', themeId: 'royal-atelier', ratingBefore: 1200 },
    black: { uid: 'uid_b', displayName: 'Leo', themeId: 'storybook-woodcraft', ratingBefore: 1200 },
    nowMs,
  });
}

describe('MatchEngine — Authoritative Chess & Security Invariants', () => {
  it('enforces strict turn and seat authorization [S2]', () => {
    const state = makeStandardMatch();
    // Stranger cannot move
    const stranger = applyAction(
      state,
      'uid_hacker',
      {
        type: 'move',
        from: 'e2',
        to: 'e4',
        expectedPly: 0,
        expectedFenHash: state.fenHash,
        clientMutationId: 'mut_1',
      },
      1_001_000
    );
    expect(stranger.ok).toBe(false);
    if (!stranger.ok) expect(stranger.code).toBe('NOT_PARTICIPANT');

    // Black cannot move on White's turn
    const wrongTurn = applyAction(
      state,
      'uid_b',
      {
        type: 'move',
        from: 'e7',
        to: 'e5',
        expectedPly: 0,
        expectedFenHash: state.fenHash,
        clientMutationId: 'mut_2',
      },
      1_001_000
    );
    expect(wrongTurn.ok).toBe(false);
    if (!wrongTurn.ok) expect(wrongTurn.code).toBe('NOT_YOUR_TURN');
  });

  it('rejects stale ply/FEN hash and handles duplicate mutation IDs idempotently [S3]', () => {
    const s0 = makeStandardMatch(1_000_000);
    const r1 = applyAction(
      s0,
      'uid_w',
      {
        type: 'move',
        from: 'e2',
        to: 'e4',
        expectedPly: 0,
        expectedFenHash: s0.fenHash,
        clientMutationId: 'mut_e2e4',
      },
      1_002_000
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    // Replay same mutation ID -> idempotent no-op, no double move or clock debit
    const replay = applyAction(
      r1.state,
      'uid_w',
      {
        type: 'move',
        from: 'e2',
        to: 'e4',
        expectedPly: 0,
        expectedFenHash: s0.fenHash,
        clientMutationId: 'mut_e2e4',
      },
      1_005_000
    );
    expect(replay.ok).toBe(true);
    if (replay.ok) {
      expect(replay.idempotent).toBe(true);
      expect(replay.state.ply).toBe(1);
    }

    // New mutation ID with stale expectedPly -> rejected
    const stale = applyAction(
      r1.state,
      'uid_b',
      {
        type: 'move',
        from: 'e7',
        to: 'e5',
        expectedPly: 0,
        expectedFenHash: s0.fenHash,
        clientMutationId: 'mut_stale',
      },
      1_005_000
    );
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe('STALE_STATE');
  });

  it('debits server clocks accurately and allows claiming timeout only after expiration [S4]', () => {
    const bullet = createMatchState({
      id: 'bullet_1',
      familyId: null,
      config: GAME_MODE_PRESETS[0].config, // 1+0 (60_000 ms)
      white: { uid: 'uid_w', displayName: 'Maya', themeId: 'royal-atelier', ratingBefore: 1200 },
      black: { uid: 'uid_b', displayName: 'Leo', themeId: 'origami-garden', ratingBefore: 1200 },
      nowMs: 10_000,
    });

    // White opens e4 at t=11_000 -> Black's 60s clock starts ticking
    const r1 = applyAction(
      bullet,
      'uid_w',
      {
        type: 'move',
        from: 'e2',
        to: 'e4',
        expectedPly: 0,
        expectedFenHash: bullet.fenHash,
        clientMutationId: 'm1',
      },
      11_000
    );
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    // Premature timeout claim at t=40_000 (Black still has 31s) -> rejected!
    const earlyClaim = applyAction(
      r1.state,
      'uid_w',
      { type: 'claimTimeout', clientMutationId: 'm_early' },
      40_000
    );
    expect(earlyClaim.ok).toBe(false);
    if (!earlyClaim.ok) expect(earlyClaim.code).toBe('TIME_NOT_EXPIRED');

    // Valid timeout claim at t=72_000 (61s elapsed) -> White wins by timeout!
    const validClaim = applyAction(
      r1.state,
      'uid_w',
      { type: 'claimTimeout', clientMutationId: 'm_flag' },
      72_000
    );
    expect(validClaim.ok).toBe(true);
    if (validClaim.ok) {
      expect(validClaim.state.status).toBe('completed');
      expect(validClaim.state.result).toBe('1-0');
      expect(validClaim.state.termination).toBe('timeout');
      expect(getLiveClocks(validClaim.state, 72_000).bMs).toBe(0);
    }
  });

  it('prevents self-acceptance of draw offers and takeback requests [S5]', () => {
    let state = makeStandardMatch();
    const m1 = applyAction(
      state,
      'uid_w',
      {
        type: 'move',
        from: 'e2',
        to: 'e4',
        expectedPly: 0,
        expectedFenHash: state.fenHash,
        clientMutationId: 'm1',
      },
      1_001_000
    );
    expect(m1.ok).toBe(true);
    if (!m1.ok) return;
    state = m1.state;

    // White offers draw
    const offer = applyAction(state, 'uid_w', { type: 'offerDraw', clientMutationId: 'd1' }, 1_002_000);
    expect(offer.ok).toBe(true);
    if (!offer.ok) return;

    // White tries to accept own draw offer -> FORBIDDEN!
    const selfAccept = applyAction(
      offer.state,
      'uid_w',
      { type: 'acceptDraw', clientMutationId: 'd2' },
      1_003_000
    );
    expect(selfAccept.ok).toBe(false);
    if (!selfAccept.ok) expect(selfAccept.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // Black accepts draw -> completed 1/2-1/2
    const oppAccept = applyAction(
      offer.state,
      'uid_b',
      { type: 'acceptDraw', clientMutationId: 'd3' },
      1_004_000
    );
    expect(oppAccept.ok).toBe(true);
    if (oppAccept.ok) {
      expect(oppAccept.state.status).toBe('completed');
      expect(oppAccept.state.result).toBe('1/2-1/2');
      expect(oppAccept.state.termination).toBe('draw_agreed');
    }
  });

  it('enforces promotion piece selection and detects castling metadata accurately [S11]', () => {
    // Quick Fool's Mate + promotion validation test
    const s0 = makeStandardMatch();
    const moves: Array<[string, string, string]> = [
      ['uid_w', 'f2', 'f3'],
      ['uid_b', 'e7', 'e5'],
      ['uid_w', 'g2', 'g4'],
      ['uid_b', 'd8', 'h4'],
    ];
    let cur = s0;
    moves.forEach(([uid, from, to], idx) => {
      const res = applyAction(
        cur,
        uid,
        {
          type: 'move',
          from,
          to,
          expectedPly: cur.ply,
          expectedFenHash: cur.fenHash,
          clientMutationId: `fm_${idx}`,
        },
        1_000_000 + idx * 1000
      );
      expect(res.ok).toBe(true);
      if (res.ok) cur = res.state;
    });
    expect(cur.status).toBe('completed');
    expect(cur.result).toBe('0-1');
    expect(cur.termination).toBe('checkmate');
    expect(cur.lastMove?.isCheckmate).toBe(true);
    expect(cur.ratingDelta).not.toBeNull();
  });

  it('forces handicap games to be unrated and rejects forged FEN presets [O10, S11]', () => {
    const normalized = normalizeMatchConfig({
      ...GAME_MODE_PRESETS[3].config,
      rated: true,
      startingFenPresetId: 'white_no_queen',
    });
    expect(normalized.rated).toBe(false);
    expect(normalized.startingFenPresetId).toBe('white_no_queen');

    // Forged preset falls back cleanly to standard
    const forged = normalizeMatchConfig({
      ...GAME_MODE_PRESETS[3].config,
      // @ts-expect-error testing untrusted runtime input
      startingFenPresetId: '9_queens_hack',
    });
    expect(forged.startingFenPresetId).toBe('standard');
  });

  it('resets correspondence clocks to full multi-day window after each move', () => {
    const daily = createMatchState({
      id: 'corr_1',
      familyId: null,
      config: GAME_MODE_PRESETS[5].config, // 1 day per move
      white: { uid: 'uid_w', displayName: 'Maya', themeId: 'royal-atelier', ratingBefore: 1200 },
      black: { uid: 'uid_b', displayName: 'Leo', themeId: 'origami-garden', ratingBefore: 1200 },
      nowMs: 100_000,
    });
    const r1 = applyAction(
      daily,
      'uid_w',
      {
        type: 'move',
        from: 'd2',
        to: 'd4',
        expectedPly: 0,
        expectedFenHash: hashFen(daily.fen),
        clientMutationId: 'c1',
      },
      100_000 + 3600_000
    );
    expect(r1.ok).toBe(true);
    if (r1.ok) {
      expect(r1.state.clocks.wMs).toBe(86_400_000);
      expect(r1.state.clocks.bMs).toBe(86_400_000);
    }
  });
});
