import React, { useState } from 'react';
import {
  GAME_MODE_PRESETS,
  STARTING_FEN_PRESETS,
  THEME_CATALOG,
  THEME_IDS,
  normalizeMatchConfig,
} from '../../shared/presets';
import type { MatchConfig, StartingFenPresetId, ThemeId } from '../../shared/types';
import type { CreateMatchInput } from '../engine/matchPort';

interface NewMatchModalProps {
  isOpen: boolean;
  adapterMode: 'local' | 'firebase';
  defaultWhiteName: string;
  defaultBlackName: string;
  defaultWhiteTheme: ThemeId;
  defaultBlackTheme: ThemeId;
  onClose: () => void;
  onCreate: (input: CreateMatchInput) => Promise<void>;
}

export const NewMatchModal: React.FC<NewMatchModalProps> = ({
  isOpen,
  adapterMode,
  defaultWhiteName,
  defaultBlackName,
  defaultWhiteTheme,
  defaultBlackTheme,
  onClose,
  onCreate,
}) => {
  const [selectedPresetId, setSelectedPresetId] = useState<string>('rapid-10-5');
  const [config, setConfig] = useState<MatchConfig>(GAME_MODE_PRESETS[3].config);
  const [whiteName, setWhiteName] = useState(defaultWhiteName);
  const [blackName, setBlackName] = useState(defaultBlackName);
  const [whiteTheme, setWhiteTheme] = useState<ThemeId>(defaultWhiteTheme);
  const [blackTheme, setBlackTheme] = useState<ThemeId>(defaultBlackTheme);
  const [showTweaker, setShowTweaker] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const isCorrespondence = config.correspondenceDaysPerMove !== null;
  const isUntimed = config.initialMs === 0 && !isCorrespondence;
  const baseMinutes = Math.round(config.initialMs / 60_000);
  const incSeconds = Math.round(config.incrementMs / 1000);

  const selectPreset = (presetId: string) => {
    const found = GAME_MODE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(presetId);
    setConfig({ ...found.config });
  };

  const handleTimeKindChange = (kind: 'timed' | 'correspondence' | 'untimed') => {
    setSelectedPresetId('custom');
    if (kind === 'untimed') {
      setConfig((prev) => ({
        ...prev,
        mode: 'casual',
        label: 'Custom Untimed',
        initialMs: 0,
        incrementMs: 0,
        correspondenceDaysPerMove: null,
        rated: false,
      }));
    } else if (kind === 'correspondence') {
      setConfig((prev) => ({
        ...prev,
        mode: 'correspondence',
        label: 'Custom Multi-Day (2d/move)',
        initialMs: 2 * 86_400_000,
        incrementMs: 0,
        correspondenceDaysPerMove: 2,
      }));
    } else {
      setConfig((prev) => ({
        ...prev,
        mode: 'custom',
        label: 'Custom 8+4',
        initialMs: 8 * 60_000,
        incrementMs: 4_000,
        correspondenceDaysPerMove: null,
      }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const normalized = normalizeMatchConfig(config);
      await onCreate({
        config: normalized,
        whiteName: whiteName.trim() || 'White',
        blackName: blackName.trim() || 'Black',
        whiteTheme,
        blackTheme,
        spectatable: true,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start match.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="new-match-title">
      <div className="modal-dialog">
        <div className="modal-header">
          <div>
            <h2 id="new-match-title" className="modal-title">
              Start a Family Match
            </h2>
            <p className="modal-subtitle">
              {adapterMode === 'firebase'
                ? 'Online Match · Server-validated rules & cryptographic family invite link'
                : 'Couch Mode · Pass-and-play right here with local family scoreboard'}
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Game Mode Presets */}
          <div>
            <div className="panel-header" style={{ marginBottom: 8 }}>
              <strong style={{ fontSize: '0.86rem' }}>1. Choose Pace &amp; Mode</strong>
              <button
                type="button"
                id="btn-toggle-rule-tweaker"
                className="btn btn-sm btn-warm"
                onClick={() => setShowTweaker((v) => !v)}
              >
                {showTweaker ? 'Hide Rule Tweaker' : 'Tweak Rules'}
              </button>
            </div>
            <div className="preset-grid">
              {GAME_MODE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-tile ${selectedPresetId === preset.id ? 'is-selected' : ''}`}
                  onClick={() => selectPreset(preset.id)}
                >
                  <div className="preset-tile-top">
                    <span className="preset-name">{preset.name}</span>
                    <span className="mode-badge">{preset.badge}</span>
                  </div>
                  <span className="preset-desc">{preset.subtitle}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Custom Rule Tweaker */}
          {showTweaker && (
            <div className="panel-card" style={{ background: 'var(--surface-bg)' }}>
              <div className="panel-header">
                <strong style={{ fontSize: '0.9rem' }}>Custom Rule Tweaker</strong>
                <div className="segmented">
                  <button
                    type="button"
                    className={`segmented-btn ${!isCorrespondence && !isUntimed ? 'is-active' : ''}`}
                    onClick={() => handleTimeKindChange('timed')}
                  >
                    Live Clock
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${isCorrespondence ? 'is-active' : ''}`}
                    onClick={() => handleTimeKindChange('correspondence')}
                  >
                    Multi-Day
                  </button>
                  <button
                    type="button"
                    className={`segmented-btn ${isUntimed ? 'is-active' : ''}`}
                    onClick={() => handleTimeKindChange('untimed')}
                  >
                    Untimed
                  </button>
                </div>
              </div>

              {!isCorrespondence && !isUntimed && (
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="custom-base-min">Base Time (minutes)</label>
                    <input
                      id="custom-base-min"
                      type="number"
                      min={1}
                      max={180}
                      value={baseMinutes || 1}
                      onChange={(e) => {
                        const mins = Math.max(1, Math.min(180, Number(e.target.value) || 1));
                        setSelectedPresetId('custom');
                        setConfig((prev) => ({
                          ...prev,
                          mode: mins <= 2 ? 'bullet' : mins <= 5 ? 'blitz' : 'rapid',
                          label: `Custom ${mins}+${incSeconds}`,
                          initialMs: mins * 60_000,
                        }));
                      }}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="custom-inc-sec">Increment per Move (seconds)</label>
                    <input
                      id="custom-inc-sec"
                      type="number"
                      min={0}
                      max={120}
                      value={incSeconds}
                      onChange={(e) => {
                        const inc = Math.max(0, Math.min(120, Number(e.target.value) || 0));
                        setSelectedPresetId('custom');
                        setConfig((prev) => ({
                          ...prev,
                          label: `Custom ${baseMinutes}+${inc}`,
                          incrementMs: inc * 1000,
                        }));
                      }}
                    />
                  </div>
                </div>
              )}

              {isCorrespondence && (
                <div className="field">
                  <label htmlFor="custom-corr-days">Days Allowed Per Move (1–14 days)</label>
                  <input
                    id="custom-corr-days"
                    type="number"
                    min={1}
                    max={14}
                    value={config.correspondenceDaysPerMove ?? 2}
                    onChange={(e) => {
                      const days = Math.max(1, Math.min(14, Number(e.target.value) || 1));
                      setSelectedPresetId('custom');
                      setConfig((prev) => ({
                        ...prev,
                        mode: 'correspondence',
                        label: `Multi-Day (${days}d/move)`,
                        correspondenceDaysPerMove: days,
                        initialMs: days * 86_400_000,
                        incrementMs: 0,
                      }));
                    }}
                  />
                </div>
              )}

              <div className="field">
                <label htmlFor="custom-handicap">Starting Position / Family Handicap Odds</label>
                <select
                  id="custom-handicap"
                  value={config.startingFenPresetId}
                  onChange={(e) => {
                    const presetId = e.target.value as StartingFenPresetId;
                    const isHandicap = STARTING_FEN_PRESETS[presetId].isHandicap;
                    setSelectedPresetId('custom');
                    setConfig((prev) => ({
                      ...prev,
                      startingFenPresetId: presetId,
                      rated: isHandicap ? false : prev.rated,
                    }));
                  }}
                >
                  {Object.values(STARTING_FEN_PRESETS).map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.label} — {preset.description}
                    </option>
                  ))}
                </select>
              </div>

              <div className="toggle-list">
                <label className="toggle-item">
                  <input
                    type="checkbox"
                    checked={config.allowTakebacks}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, allowTakebacks: e.target.checked }))
                    }
                  />
                  Allow Takebacks
                </label>
                <label className="toggle-item">
                  <input
                    type="checkbox"
                    checked={config.allowDrawOffers}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, allowDrawOffers: e.target.checked }))
                    }
                  />
                  Allow Draw Offers
                </label>
                <label className="toggle-item">
                  <input
                    type="checkbox"
                    checked={config.showLegalHints}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, showLegalHints: e.target.checked }))
                    }
                  />
                  Highlight Legal Squares
                </label>
                <label className="toggle-item">
                  <input
                    type="checkbox"
                    checked={config.rated}
                    disabled={
                      isUntimed ||
                      STARTING_FEN_PRESETS[config.startingFenPresetId].isHandicap
                    }
                    onChange={(e) => setConfig((prev) => ({ ...prev, rated: e.target.checked }))}
                  />
                  Rated Family Match
                </label>
              </div>
            </div>
          )}

          {/* Players & Themes */}
          <div>
            <strong style={{ display: 'block', fontSize: '0.86rem', marginBottom: 8 }}>
              2. Players &amp; Piece Themes
            </strong>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="white-player-name">White Player Name</label>
                <input
                  id="white-player-name"
                  type="text"
                  maxLength={24}
                  value={whiteName}
                  onChange={(e) => setWhiteName(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="white-theme-select">White Piece Theme</label>
                <select
                  id="white-theme-select"
                  value={whiteTheme}
                  onChange={(e) => setWhiteTheme(e.target.value as ThemeId)}
                >
                  {THEME_IDS.map((id) => (
                    <option key={id} value={id}>
                      {THEME_CATALOG[id].name}
                    </option>
                  ))}
                </select>
              </div>

              {adapterMode === 'local' && (
                <>
                  <div className="field">
                    <label htmlFor="black-player-name">Black Player Name</label>
                    <input
                      id="black-player-name"
                      type="text"
                      maxLength={24}
                      value={blackName}
                      onChange={(e) => setBlackName(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="black-theme-select">Black Piece Theme</label>
                    <select
                      id="black-theme-select"
                      value={blackTheme}
                      onChange={(e) => setBlackTheme(e.target.value as ThemeId)}
                    >
                      {THEME_IDS.map((id) => (
                        <option key={id} value={id}>
                          {THEME_CATALOG[id].name}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
            </div>
          </div>

          {error && (
            <div className="status-banner" style={{ borderColor: 'var(--accent-danger)', color: 'var(--accent-danger)' }}>
              {error}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" id="btn-confirm-start-match" className="btn btn-primary" disabled={submitting}>
              {submitting
                ? 'Creating…'
                : adapterMode === 'firebase'
                ? 'Create Match & Get Invite Link'
                : 'Start Family Match'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
