import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  isFirebaseConfigured,
  sendPasswordlessLink,
  signInAsGuest,
  signInWithGoogle,
  signOutUser,
} from '../engine/firebaseClient';
import { THEME_CATALOG, THEME_IDS } from '../../shared/presets';
import type { ThemeId } from '../../shared/types';

interface AuthModalProps {
  isOpen: boolean;
  user: User | null;
  adapterMode: 'local' | 'firebase';
  preferredTheme: ThemeId;
  onSelectMode: (mode: 'local' | 'firebase') => void;
  onJoinInvite: (token: string, displayName: string, themeId: ThemeId) => Promise<void>;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  user,
  adapterMode,
  preferredTheme,
  onSelectMode,
  onJoinInvite,
  onClose,
}) => {
  const [guestName, setGuestName] = useState('');
  const [email, setEmail] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [joinTheme, setJoinTheme] = useState<ThemeId>(preferredTheme);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!isOpen) return null;

  const configured = isFirebaseConfigured();

  const runAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      await fn();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="auth-modal-title">
      <div className="modal-dialog" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <div>
            <h2 id="auth-modal-title" className="modal-title">
              Family Account &amp; Online Mode
            </h2>
            <p className="modal-subtitle">
              Play side-by-side in zero-config Couch Mode, or connect Firebase for zero-trust online family matches.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="segmented" style={{ alignSelf: 'flex-start' }}>
          <button
            type="button"
            className={`segmented-btn ${adapterMode === 'local' ? 'is-active' : ''}`}
            onClick={() => onSelectMode('local')}
          >
            Couch Mode (Local Device)
          </button>
          <button
            type="button"
            className={`segmented-btn ${adapterMode === 'firebase' ? 'is-active' : ''}`}
            disabled={!configured}
            onClick={() => onSelectMode('firebase')}
          >
            Online Mode (Firebase)
          </button>
        </div>

        {!configured ? (
          <div className="status-banner">
            <strong>Firebase keys are not set yet in <code>.env</code>.</strong>
            <span>
              You can play the full chess experience right now in <strong>Couch Mode</strong> (all 3 Nano Banana 3 themes, live 2D↔2.5D transitions, per-piece animations, rule tweaker, and local scoreboard). To enable online multi-device family matches &amp; cloud leaderboards, follow the 15-minute setup checklist in <code>README.md</code>.
            </span>
          </div>
        ) : user ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="status-banner is-victory">
              <strong>Signed in as {user.displayName || 'Family Player'}</strong>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                {user.isAnonymous ? 'Guest session (upgradable anytime)' : 'Verified Firebase account'} · All online moves are validated server-side.
              </span>
              <div className="status-banner-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => runAction(async () => { await signOutUser(); onSelectMode('local'); })}
                >
                  Sign Out
                </button>
              </div>
            </div>

            <div className="panel-card" style={{ background: 'var(--surface-bg)' }}>
              <strong style={{ fontSize: '0.9rem' }}>Join a Family Match via Invite Token or 6-Char Code</strong>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="invite-code-input">Invite Token or Room Code</label>
                  <input
                    id="invite-code-input"
                    type="text"
                    placeholder="Paste token or 6-char code"
                    value={inviteInput}
                    onChange={(e) => setInviteInput(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="join-theme-select">Your Piece Theme</label>
                  <select
                    id="join-theme-select"
                    value={joinTheme}
                    onChange={(e) => setJoinTheme(e.target.value as ThemeId)}
                  >
                    {THEME_IDS.map((id) => (
                      <option key={id} value={id}>
                        {THEME_CATALOG[id].name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || inviteInput.trim().length < 6}
                onClick={() =>
                  runAction(async () => {
                    await onJoinInvite(
                      inviteInput.trim(),
                      user.displayName || 'Family Challenger',
                      joinTheme
                    );
                    onClose();
                  })
                }
              >
                Join Online Match
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await signInWithGoogle();
                  onSelectMode('firebase');
                })
              }
            >
              Continue with Google
            </button>

            <div className="panel-card" style={{ background: 'var(--surface-bg)' }}>
              <strong style={{ fontSize: '0.88rem' }}>Quick Family Guest (No Password Needed)</strong>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  maxLength={24}
                  placeholder="Your name (e.g., Aunt Clara)"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  style={{ flex: 1, minHeight: 38, padding: '0 10px', borderRadius: 8, border: '1px solid var(--surface-border-strong)', background: 'var(--surface-card)' }}
                />
                <button
                  type="button"
                  className="btn btn-warm"
                  disabled={busy}
                  onClick={() =>
                    runAction(async () => {
                      await signInAsGuest(guestName || 'Family Guest');
                      onSelectMode('firebase');
                    })
                  }
                >
                  Enter as Guest
                </button>
              </div>
            </div>

            <div className="panel-card" style={{ background: 'var(--surface-bg)' }}>
              <strong style={{ fontSize: '0.88rem' }}>Passwordless Email Link</strong>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="email"
                  placeholder="family@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ flex: 1, minHeight: 38, padding: '0 10px', borderRadius: 8, border: '1px solid var(--surface-border-strong)', background: 'var(--surface-card)' }}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !email.includes('@')}
                  onClick={() =>
                    runAction(async () => {
                      await sendPasswordlessLink(email.trim());
                      setStatusMsg('Magic sign-in link sent! Check your inbox.');
                    })
                  }
                >
                  Send Link
                </button>
              </div>
            </div>
          </div>
        )}

        {statusMsg && <div className="status-banner">{statusMsg}</div>}
      </div>
    </div>
  );
};
