import { NavLink, Outlet, Link } from 'react-router-dom';
import {
  IconCalendar,
  IconGear,
  IconLog,
  IconReport,
  IconShield,
  IconTerminal,
  IconUsers,
} from '../../components/icons';
import { useAuth } from '../../state/AuthContext';

const TABS = [
  { to: '/admin', label: 'OVERVIEW', icon: IconShield, end: true },
  { to: '/admin/users', label: 'USERS', icon: IconUsers },
  { to: '/admin/reports', label: 'REPORTS', icon: IconReport },
  { to: '/admin/seasons', label: 'SEASONS', icon: IconCalendar },
  { to: '/admin/audit', label: 'AUDIT LOG', icon: IconLog },
  { to: '/admin/settings', label: 'CONFIG', icon: IconGear },
];

export function AdminLayout() {
  const { user } = useAuth();
  return (
    <section className="admin-shell">
      <aside className="admin-sidebar">
        <div className="admin-sidebar__brand">
          <p className="hud-label">PRIVILEGED CONSOLE</p>
          <p className="admin-sidebar__title">ADMIN</p>
          <p className="admin-sidebar__operator">
            <span className="status__dot status__dot--online" /> @{user?.username}
          </p>
        </div>

        <nav className="admin-nav" aria-label="Admin sections">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <NavLink
                key={tab.to}
                to={tab.to}
                end={tab.end}
                className={({ isActive }) => `admin-nav__link ${isActive ? 'is-active' : ''}`}
              >
                <Icon />
                <span>{tab.label}</span>
                <span className="admin-nav__chevron" aria-hidden="true">›</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="admin-sidebar__foot">
          <p className="admin-sidebar__warning">
            Every action is written to the immutable audit log.
          </p>
          <Link className="btn btn--ghost btn--sm" to="/">
            <IconTerminal /> BACK TO ECHO
          </Link>
        </div>
      </aside>

      <div className="admin-content">
        <Outlet />
      </div>
    </section>
  );
}
