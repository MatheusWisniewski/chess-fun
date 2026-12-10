import React, { useState } from 'react';
import { THEME_CATALOG } from '../../shared/presets';
import type { FamilyMemberStats, MatchSummary, RatingCategory } from '../../shared/types';

interface FamilyLeaderboardModalProps {
  isOpen: boolean;
  adapterMode: 'local' | 'firebase';
  members: FamilyMemberStats[];
  history: MatchSummary[];
  onClose: () => void;
  onCopyPgn: (pgn: string) => void;
}

export const FamilyLeaderboardModal: React.FC<FamilyLeaderboardModalProps> = ({
  isOpen,
  adapterMode,
  members,
  history,
  onClose,
  onCopyPgn,
}) => {
  const [tab, setTab] = useState<'scores' | 'history'>('scores');
  const [category, setCategory] = useState<RatingCategory>('rapid');

  if (!isOpen) return null;

  const sorted = [...members].sort(
    (a, b) => (b.ratings[category] ?? 1200) - (a.ratings[category] ?? 1200)
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="leaderboard-title">
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <h2 id="leaderboard-title" className="modal-title">
              Family Scoreboard &amp; Match History
            </h2>
            <p className="modal-subtitle">
              {adapterMode === 'firebase'
                ? 'Authoritative Firebase ratings · Casual & handicap matches never distort ratings'
                : 'Local Couch Mode scoreboard · Play games on this device to build family streaks'}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${tab === 'scores' ? 'is-active' : ''}`}
              onClick={() => setTab('scores')}
            >
              Player Scores ({members.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${tab === 'history' ? 'is-active' : ''}`}
              onClick={() => setTab('history')}
            >
              Recent Matches ({history.length})
            </button>
          </div>

          {tab === 'scores' && (
            <div className="segmented">
              {(['bullet', 'blitz', 'rapid', 'correspondence'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`segmented-btn ${category === cat ? 'is-active' : ''}`}
                  onClick={() => setCategory(cat)}
                >
                  {cat === 'rapid' ? 'Regular' : cat === 'correspondence' ? 'Multi-Day' : cat[0].toUpperCase() + cat.slice(1)}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === 'scores' ? (
          sorted.length === 0 ? (
            <div className="status-banner">
              No finished family matches recorded yet. Finish your first game to appear on the scoreboard!
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="leaderboard-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    <th>Rating</th>
                    <th>W / D / L</th>
                    <th>Best Streak</th>
                    <th>Favorite Theme</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((member, idx) => (
                    <tr key={member.uid}>
                      <td className="mono-num">{idx + 1}</td>
                      <td>
                        <strong>{member.displayName}</strong>
                      </td>
                      <td className="mono-num">
                        <strong>{member.ratings[category]}</strong>
                      </td>
                      <td className="mono-num">
                        {member.wins} / {member.draws} / {member.losses}
                      </td>
                      <td className="mono-num">
                        {member.bestWinStreak > 0 ? `🔥 ${member.bestWinStreak}` : '—'}
                      </td>
                      <td>{THEME_CATALOG[member.preferredThemeId]?.name ?? member.preferredThemeId}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : history.length === 0 ? (
          <div className="status-banner">No completed games yet.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {history.map((item) => (
              <div key={item.id} className="status-banner" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div>
                  <strong>
                    {item.whiteName} vs. {item.blackName}
                  </strong>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {item.label} · Result <strong>{item.result}</strong> ({item.termination ?? 'ended'}) · {Math.ceil(item.ply / 2)} moves
                    {item.rated ? ' · Rated' : ' · Casual'}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onCopyPgn(item.pgn)}
                >
                  Copy PGN
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
