import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { IconArrowRight, IconTerminal } from '../components/icons';
import { useAuth } from '../state/AuthContext';
import { useEcho } from '../state/EchoContext';
import { useToast } from '../state/ToastContext';

export function RegisterPage() {
  const { user, register } = useAuth();
  const { refresh } = useEcho();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username.trim())) {
      setError('Username must be 3–24 characters: letters, digits, or underscore.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const created = await register(username.trim(), password);
      await refresh().catch(() => {});
      notify(`IDENTITY CREATED // welcome, @${created.username}`, 'success');
      navigate('/', { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-layout auth-layout--register">
        <div className="auth-aside">
          <p className="hud-label">NEW IDENTITY</p>
          <h1 className="auth-aside__title">
            JOIN
            <br />
            THE ECHO.
          </h1>
          <p className="auth-aside__copy">
            Members may replace, insert, or delete exactly one word per edit. New identities
            start with no privileges beyond editing and reporting.
          </p>
          <ul className="auth-specs">
            <li><span>01</span> public username, local password</li>
            <li><span>02</span> no email, no recovery</li>
            <li><span>03</span> every edit is attributed forever</li>
            <li><span>04</span> admins are appointed, never self-made</li>
          </ul>
        </div>

        <div className="auth-terminal">
          <div className="auth-terminal__bar">
            <span className="terminal-editor__dots" aria-hidden="true">
              <span /><span /><span />
            </span>
            <span>IDENTITY_FACTORY // NEW</span>
            <IconTerminal />
          </div>

          {user ? (
            <div className="auth-terminal__body">
              <p className="hud-label">ONE IDENTITY PER SESSION</p>
              <p className="auth-terminal__text">
                This session is already <strong>@{user.username}</strong>. Log out to create a
                different member.
              </p>
              <Link className="btn btn--primary" to="/">
                RETURN TO ECHO <IconArrowRight />
              </Link>
            </div>
          ) : (
            <form className="auth-terminal__body" onSubmit={onSubmit}>
              <p className="terminal-prompt" aria-hidden="true">
                <span className="terminal-prompt__user">echo@160</span>
                <span className="terminal-prompt__path">:~$</span> auth --register
                <span className="terminal-caret" />
              </p>

              <label className="field">
                <span className="field__label">USERNAME // 3–24</span>
                <input
                  className="input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  minLength={3}
                  maxLength={24}
                  required
                  autoFocus
                  placeholder="new_handle"
                />
              </label>

              <label className="field">
                <span className="field__label">PASSWORD // MIN 8</span>
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  placeholder="••••••••"
                />
              </label>

              <label className="field">
                <span className="field__label">CONFIRM PASSWORD</span>
                <input
                  className="input"
                  type="password"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  maxLength={128}
                  required
                  placeholder="••••••••"
                />
              </label>

              {error && (
                <p className="form__error" role="alert">
                  {error}
                </p>
              )}

              <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
                {busy ? 'FORGING IDENTITY…' : 'CREATE IDENTITY'}
              </button>

              <p className="auth-switch">
                Already have one? <Link to="/login">Jack in</Link>
              </p>
              <p className="auth-note">
                No email or recovery is collected. If the password is lost, the account is lost.
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
