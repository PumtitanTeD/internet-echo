import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../state/AuthContext';
import { useEcho } from '../state/EchoContext';
import { usePrefs } from '../state/PrefsContext';
import { useToast } from '../state/ToastContext';
import { PasswordGate } from './PasswordGate';
import {
  IconClose,
  IconGear,
  IconLogout,
  IconMenu,
  IconMoon,
  IconSun,
  IconTerminal,
} from './icons';

const NAV = [
  { to: '/', label: 'ECHO', end: true },
  { to: '/history', label: 'HISTORY' },
  { to: '/archive', label: 'ARCHIVE' },
];

export function AppLayout() {
  const { user, logout } = useAuth();
  const { refresh, connection, season, echo } = useEcho();
  const { theme, toggleTheme } = usePrefs();
  const { notify } = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMenuOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!userMenuOpen) return;
    const handler = (event: MouseEvent): void => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [userMenuOpen]);

  const onLogout = async (): Promise<void> => {
    await logout();
    notify('SESSION TERMINATED // you are now observing', 'info');
    await refresh().catch(() => {});
    navigate('/');
  };

  const navItems = [...NAV];
  if (user?.role === 'admin') navItems.push({ to: '/admin', label: 'ADMIN' });

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>

      <header className="hud">
        <div className="hud__inner">
          <Link to="/" className="brand" aria-label="Internet Echo home">
            <span className="brand__mark" aria-hidden="true">
              IE
            </span>
            <span className="brand__text">
              INTERNET_ECHO <em>//160</em>
            </span>
          </Link>

          <nav className={`nav ${menuOpen ? 'nav--open' : ''}`} aria-label="Primary">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav__link ${isActive ? 'is-active' : ''}`}
              >
                <span className="nav__bracket" aria-hidden="true">
                  [
                </span>
                {item.label}
                <span className="nav__bracket" aria-hidden="true">
                  ]
                </span>
              </NavLink>
            ))}
          </nav>

          <div className="hud__actions">
            <span
              className={`status status--${connection}`}
              title={`WebSocket ${connection}`}
              aria-live="polite"
            >
              <span className="status__dot" aria-hidden="true" />
              <span className="status__text">{connection === 'online' ? 'LIVE' : connection.toUpperCase()}</span>
            </span>

            <button
              className="icon-btn"
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {theme === 'dark' ? <IconSun /> : <IconMoon />}
            </button>

            <Link className="icon-btn" to="/settings" aria-label="Settings" title="Settings">
              <IconGear />
            </Link>

            {user ? (
              <div className="user-menu" ref={userMenuRef}>
                <button
                  type="button"
                  className="user-menu__trigger"
                  aria-expanded={userMenuOpen}
                  onClick={() => setUserMenuOpen((open) => !open)}
                >
                  <span className={`user-menu__role user-menu__role--${user.role}`}>
                    {user.role === 'admin' ? 'ADM' : 'MBR'}
                  </span>
                  <span className="user-menu__name">@{user.username}</span>
                </button>
                {userMenuOpen && (
                  <div className="user-menu__panel">
                    <p className="user-menu__meta">
                      {user.role.toUpperCase()} // {user.status.toUpperCase()}
                    </p>
                    {user.role === 'admin' && (
                      <Link className="user-menu__item" to="/admin">
                        <IconTerminal /> Admin console
                      </Link>
                    )}
                    <Link className="user-menu__item" to="/settings">
                      <IconGear /> Settings
                    </Link>
                    <button className="user-menu__item" type="button" onClick={() => void onLogout()}>
                      <IconLogout /> Log out
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="auth-links">
                <Link className="btn btn--ghost btn--sm" to="/register">
                  REGISTER
                </Link>
                <Link className="btn btn--primary btn--sm" to="/login">
                  JACK IN
                </Link>
              </div>
            )}

            <button
              className="icon-btn menu-btn"
              type="button"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <IconClose /> : <IconMenu />}
            </button>
          </div>
        </div>
      </header>

      {menuOpen && (
        <button
          className="nav-backdrop"
          type="button"
          aria-label="Close menu"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <main id="main" className="app-main">
        <Outlet />
      </main>

      <footer className="hud-footer">
        <span className="hud-footer__item">
          <span className="hud-footer__key">NODE</span> 127.0.0.1 // LOCAL ONLY
        </span>
        <span className="hud-footer__item hud-footer__item--center">
          {season ? (
            <>
              <span className="hud-footer__key">SEASON</span> {String(season.id).padStart(3, '0')} ·{' '}
              <span className="hud-footer__key">V</span>
              {String(echo?.version ?? season.version).padStart(4, '0')} ·{' '}
              <span className="hud-footer__key">WORDS</span> {echo?.words.length ?? season.wordCount}/50
            </>
          ) : (
            <>
              <span className="hud-footer__key">NO ACTIVE SEASON</span> // AWAITING ADMIN
            </>
          )}
        </span>
        <span className="hud-footer__item hud-footer__item--right">
          <span className="hud-footer__key">LOCAL</span>{' '}
          {clock.toLocaleTimeString([], { hour12: false })} · UTC
          {clock.getTimezoneOffset() === 0 ? '' : `-${String(Math.abs(clock.getTimezoneOffset() / 60)).padStart(2, '0')}`}
        </span>
      </footer>

      <PasswordGate />
    </div>
  );
}
