import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { IconCheck, IconKey, IconLogout, IconMoon, IconSun } from '../components/icons';
import { useAuth } from '../state/AuthContext';
import { useEcho } from '../state/EchoContext';
import { usePrefs, type Motion, type Theme } from '../state/PrefsContext';
import { useToast } from '../state/ToastContext';
import { formatDateTime } from '../utils/format';

const THEMES: Array<{ id: Theme; label: string; copy: string }> = [
  { id: 'dark', label: 'NIGHT SIGNAL', copy: 'Near-black void, neon green phosphor, cyan accents.' },
  { id: 'light', label: 'PAPER TERMINAL', copy: 'White paper, deep green ink, softened grid.' },
];

const MOTIONS: Array<{ id: Motion; label: string; copy: string }> = [
  { id: 'full', label: 'FULL', copy: 'Dense code rain, glitch transitions, typing effects.' },
  { id: 'balanced', label: 'BALANCED', copy: 'Lighter rain and subtler transitions. Default.' },
  { id: 'reduced', label: 'REDUCED', copy: 'Static ambience, no rain, near-instant transitions.' },
  { id: 'off', label: 'OFF', copy: 'No animation anywhere. Maximum calm.' },
];

export function SettingsPage() {
  const { user, changePassword, logout } = useAuth();
  const { refresh } = useEcho();
  const { notify } = useToast();
  const { theme, setTheme, motion, setMotion } = usePrefs();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmitPassword = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirm) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      notify('KEY ROTATED // all other sessions revoked', 'success');
      setCurrentPassword('');
      setNewPassword('');
      setConfirm('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Password change failed.');
    } finally {
      setBusy(false);
    }
  };

  const onLogout = async (): Promise<void> => {
    await logout();
    await refresh().catch(() => {});
    notify('SESSION TERMINATED', 'info');
    navigate('/');
  };

  return (
    <section className="page page--settings">
      <header className="page-head">
        <div className="page-head__main">
          <p className="page-head__eyebrow">LOCAL PREFERENCES // PERSISTED</p>
          <h1 className="page-head__title">SETTINGS</h1>
          <p className="page-head__copy">
            Display and motion preferences are stored in this browser only. No telemetry is
            collected.
          </p>
        </div>
      </header>

      <div className="settings-grid">
        <section className="settings-panel" aria-labelledby="theme-heading">
          <div className="settings-panel__head">
            <h2 id="theme-heading">THEME</h2>
            <span className="mono-chip">{theme.toUpperCase()}</span>
          </div>
          <div className="choice-grid">
            {THEMES.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`choice-card ${theme === option.id ? 'is-active' : ''}`}
                onClick={() => setTheme(option.id)}
                aria-pressed={theme === option.id}
              >
                <span className={`choice-card__swatch choice-card__swatch--${option.id}`}>
                  {option.id === 'dark' ? <IconMoon /> : <IconSun />}
                </span>
                <span className="choice-card__label">{option.label}</span>
                <span className="choice-card__copy">{option.copy}</span>
                {theme === option.id && (
                  <span className="choice-card__check" aria-hidden="true">
                    <IconCheck />
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>

        <section className="settings-panel" aria-labelledby="motion-heading">
          <div className="settings-panel__head">
            <h2 id="motion-heading">MOTION</h2>
            <span className="mono-chip">{motion.toUpperCase()}</span>
          </div>
          <p className="settings-panel__copy">
            The system also respects <code>prefers-reduced-motion</code> on first visit.
          </p>
          <div className="choice-grid choice-grid--four">
            {MOTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={`choice-card choice-card--motion ${motion === option.id ? 'is-active' : ''}`}
                onClick={() => setMotion(option.id)}
                aria-pressed={motion === option.id}
              >
                <span className="choice-card__label">{option.label}</span>
                <span className="choice-card__copy">{option.copy}</span>
                {motion === option.id && (
                  <span className="choice-card__check" aria-hidden="true">
                    <IconCheck />
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>

        <section className="settings-panel settings-panel--account" id="account" aria-labelledby="account-heading">
          <div className="settings-panel__head">
            <h2 id="account-heading">IDENTITY</h2>
            {user && <span className={`season-state season-state--${user.status}`}>{user.status.toUpperCase()}</span>}
          </div>

          {user ? (
            <>
              <dl className="account-grid">
                <div><dt>USERNAME</dt><dd>@{user.username}</dd></div>
                <div><dt>ROLE</dt><dd>{user.role.toUpperCase()}</dd></div>
                <div><dt>CREATED</dt><dd>{formatDateTime(user.createdAt)}</dd></div>
                <div><dt>LAST LOGIN</dt><dd>{formatDateTime(user.lastLoginAt)}</dd></div>
              </dl>

              {user.status === 'suspended' && (
                <p className="notice notice--warn">
                  Editing is suspended{user.suspendedUntil ? ` until ${formatDateTime(user.suspendedUntil)}` : ''}.
                  You can still read the echo and history.
                </p>
              )}

              <h3 className="settings-subtitle">
                <IconKey /> ROTATE PASSWORD
              </h3>
              <form className="form form--inline" onSubmit={onSubmitPassword}>
                <label className="field">
                  <span className="field__label">CURRENT PASSWORD</span>
                  <input
                    className="input"
                    type="password"
                    value={currentPassword}
                    onChange={(event) => setCurrentPassword(event.target.value)}
                    autoComplete="current-password"
                    required
                  />
                </label>
                <div className="form__row">
                  <label className="field">
                    <span className="field__label">NEW PASSWORD</span>
                    <input
                      className="input"
                      type="password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>
                  <label className="field">
                    <span className="field__label">CONFIRM</span>
                    <input
                      className="input"
                      type="password"
                      value={confirm}
                      onChange={(event) => setConfirm(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                  </label>
                </div>
                {error && <p className="form__error" role="alert">{error}</p>}
                <div className="form__actions">
                  <button className="btn btn--primary btn--sm" type="submit" disabled={busy}>
                    {busy ? 'ROTATING…' : 'ROTATE KEY'}
                  </button>
                  <button className="btn btn--ghost btn--sm" type="button" onClick={() => void onLogout()}>
                    <IconLogout /> LOG OUT
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="empty-state empty-state--inline">
              <p className="hud-label">OBSERVER SESSION</p>
              <p>You are reading as a guest. Log in to edit, report, and manage your identity.</p>
              <div className="empty-state__actions">
                <Link className="btn btn--primary btn--sm" to="/login">JACK IN</Link>
                <Link className="btn btn--ghost btn--sm" to="/register">CREATE IDENTITY</Link>
              </div>
            </div>
          )}
        </section>

        <section className="settings-panel" aria-labelledby="node-heading">
          <div className="settings-panel__head">
            <h2 id="node-heading">NODE INFO</h2>
            <span className="status status--online"><span className="status__dot" /> LOCAL</span>
          </div>
          <ul className="node-list">
            <li><span>HOST</span><code>127.0.0.1</code></li>
            <li><span>API / WS</span><code>localhost:8787</code></li>
            <li><span>DATABASE</span><code>./data/internet-echo.db</code></li>
            <li><span>EXTERNAL CALLS</span><code>NONE</code></li>
            <li><span>DEPLOYMENT</span><code>DISABLED</code></li>
          </ul>
          <p className="settings-panel__copy">
            This product is a local experiment. It deliberately has no public network surface.
          </p>
        </section>
      </div>
    </section>
  );
}
