import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { IconArrowRight, IconLock, IconTerminal } from '../components/icons';
import { useAuth } from '../state/AuthContext';
import { useEcho } from '../state/EchoContext';
import { useToast } from '../state/ToastContext';
import { usePrefs } from '../state/PrefsContext';

export function LoginPage() {
  const { user, login } = useAuth();
  const { refresh } = useEcho();
  const { notify } = useToast();
  const { theme } = usePrefs();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const loggedIn = await login(username.trim(), password);
      await refresh().catch(() => {});
      notify(`ACCESS GRANTED // @${loggedIn.username}`, 'success');
      navigate(from || (loggedIn.role === 'admin' ? '/admin' : '/'), { replace: true });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-layout">
        <div className="auth-aside">
          <p className="hud-label">IDENTITY REQUIRED</p>
          <h1 className="auth-aside__title">
            JACK
            <br />
            IN.
          </h1>
          <p className="auth-aside__copy">
            The echo accepts one word at a time from registered members. Guests can read
            everything. Identities are local to this node.
          </p>
          <ul className="auth-specs">
            <li><span>01</span> username + password only</li>
            <li><span>02</span> scrypt-hashed credentials</li>
            <li><span>03</span> 300s edit cooldown default</li>
            <li><span>04</span> every action is public history</li>
          </ul>
          <p className="auth-aside__node">
            <span className={`status__dot status__dot--online`} /> NODE ONLINE // {theme.toUpperCase()} MODE
          </p>
        </div>

        <div className="auth-terminal">
          <div className="auth-terminal__bar">
            <span className="terminal-editor__dots" aria-hidden="true">
              <span /><span /><span />
            </span>
            <span>AUTH_TERMINAL // SESSION</span>
            <IconLock />
          </div>

          {user ? (
            <div className="auth-terminal__body">
              <p className="hud-label">SESSION ALREADY ACTIVE</p>
              <p className="auth-terminal__text">
                You are authenticated as <strong>@{user.username}</strong>.
              </p>
              <Link className="btn btn--primary" to={user.role === 'admin' ? '/admin' : '/'}>
                CONTINUE <IconArrowRight />
              </Link>
            </div>
          ) : (
            <form className="auth-terminal__body" onSubmit={onSubmit}>
              <p className="terminal-prompt" aria-hidden="true">
                <span className="terminal-prompt__user">echo@160</span>
                <span className="terminal-prompt__path">:~$</span> auth --login
                <span className="terminal-caret" />
              </p>

              <label className="field">
                <span className="field__label">USERNAME</span>
                <input
                  className="input"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  autoFocus
                  placeholder="your_handle"
                />
              </label>

              <label className="field">
                <span className="field__label">PASSWORD</span>
                <input
                  className="input"
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  autoComplete="current-password"
                  required
                  placeholder="••••••••"
                />
              </label>

              {error && (
                <p className="form__error" role="alert">
                  <IconTerminal /> {error}
                </p>
              )}

              <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
                {busy ? 'AUTHENTICATING…' : 'ESTABLISH SESSION'}
              </button>

              <p className="auth-switch">
                No identity yet?{' '}
                <Link to="/register">Create one</Link>
              </p>
              <p className="auth-note">
                The seeded admin key is defined in your local <code>.env</code>. Five failed
                attempts trigger a temporary lockout.
              </p>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
