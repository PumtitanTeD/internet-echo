import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { SeasonClock } from '../../components/SeasonClock';
import { IconArrowRight, IconReport, IconShield, IconUsers, IconWave } from '../../components/icons';
import { useEcho } from '../../state/EchoContext';
import type { AdminOverview, AuditEntry, Report, Settings } from '../../types';
import { formatDateTime, humanizeAction, pad } from '../../utils/format';

export function AdminOverviewPage() {
  const { season, echo } = useEcho();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [reports, setReports] = useState<Report[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api.admin.overview(),
      api.admin.reports('open'),
      api.admin.audit(null, 8),
    ])
      .then(([overviewResponse, reportsResponse, auditResponse]) => {
        if (!alive) return;
        setOverview(overviewResponse.overview);
        setSettings(overviewResponse.settings);
        setReports(reportsResponse.reports);
        setAudit(auditResponse.entries);
      })
      .catch((caught) => {
        if (alive) setError(caught instanceof ApiError ? caught.message : 'Could not load admin overview.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="admin-page" aria-busy="true">
        <p className="hud-label">DECRYPTING ADMIN STATE…</p>
        <div className="stat-grid">
          {[0, 1, 2, 3].map((key) => (
            <div className="skeleton-card" key={key}>
              <div className="skeleton-line skeleton-line--short" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="admin-page">
        <div className="error-panel" role="alert">
          <p className="hud-label">ADMIN UPLINK ERROR</p>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="page-head__eyebrow">ROOT CONTROL // OVERVIEW</p>
          <h1 className="admin-head__title">SYSTEM STATUS</h1>
        </div>
        <span className="status status--online"><span className="status__dot" /> OPERATIONAL</span>
      </header>

      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-card__icon"><IconUsers /></span>
          <span className="stat-card__label">MEMBERS</span>
          <span className="stat-card__value">{overview?.members ?? 0}</span>
          <span className="stat-card__sub">
            {overview?.admins ?? 0} admin{(overview?.admins ?? 0) === 1 ? '' : 's'}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon"><IconWave /></span>
          <span className="stat-card__label">REVISIONS</span>
          <span className="stat-card__value">{overview?.revisions ?? 0}</span>
          <span className="stat-card__sub">all seasons</span>
        </div>
        <div className="stat-card stat-card--warn">
          <span className="stat-card__icon"><IconReport /></span>
          <span className="stat-card__label">OPEN REPORTS</span>
          <span className="stat-card__value">{overview?.openReports ?? 0}</span>
          <Link to="/admin/reports" className="stat-card__link">REVIEW QUEUE <IconArrowRight /></Link>
        </div>
        <div className="stat-card">
          <span className="stat-card__icon"><IconShield /></span>
          <span className="stat-card__label">RESTRICTED</span>
          <span className="stat-card__value">{(overview?.suspended ?? 0) + (overview?.banned ?? 0)}</span>
          <span className="stat-card__sub">
            {overview?.suspended ?? 0} suspended · {overview?.banned ?? 0} banned
          </span>
        </div>
      </div>

      <div className="admin-grid">
        <section className="admin-panel">
          <div className="admin-panel__head">
            <h2>ACTIVE SEASON</h2>
            <Link to="/admin/seasons" className="admin-panel__link">MANAGE</Link>
          </div>
          {season ? (
            <div className="admin-season">
              <div className="admin-season__top">
                <span className="season-badge">SEASON {pad(season.id, 3)}</span>
                <span className="season-state season-state--active">ACTIVE</span>
                <SeasonClock endsAt={season.endsAt} />
              </div>
              <p className="admin-season__sentence">{season.sentence}</p>
              <div className="admin-season__meta">
                <span>V{pad(echo?.version ?? season.version, 4)}</span>
                <span>{echo?.words.length ?? season.wordCount}/50 WORDS</span>
                <span>COOLDOWN {settings?.cooldownSeconds ?? '—'}s</span>
              </div>
              <Link className="btn btn--ghost btn--sm" to="/">
                VIEW LIVE ECHO <IconArrowRight />
              </Link>
            </div>
          ) : (
            <div className="empty-state empty-state--inline">
              <p className="hud-label">NO ACTIVE SEASON</p>
              <p>The echo is silent until an admin defines the next starting sentence.</p>
              <Link className="btn btn--primary btn--sm" to="/admin/seasons">
                OPEN A SEASON <IconArrowRight />
              </Link>
            </div>
          )}
        </section>

        <section className="admin-panel">
          <div className="admin-panel__head">
            <h2>REPORT QUEUE</h2>
            <Link to="/admin/reports" className="admin-panel__link">ALL REPORTS</Link>
          </div>
          {reports.length === 0 ? (
            <div className="empty-state empty-state--inline">
              <p className="hud-label">QUEUE CLEAR</p>
              <p>No open reports. The sentence is calm.</p>
            </div>
          ) : (
            <ul className="admin-mini-list">
              {reports.slice(0, 4).map((report) => (
                <li key={report.id}>
                  <span className="op-badge op-badge--admin_edit">V{pad(report.version, 4)}</span>
                  <div>
                    <p>{report.reason}</p>
                    <small>@{report.reporter} · {formatDateTime(report.createdAt)}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="admin-panel">
        <div className="admin-panel__head">
          <h2>RECENT AUDIT EVENTS</h2>
          <Link to="/admin/audit" className="admin-panel__link">FULL LOG</Link>
        </div>
        {audit.length === 0 ? (
          <div className="empty-state empty-state--inline">
            <p className="hud-label">NO EVENTS</p>
            <p>Privileged actions will appear here.</p>
          </div>
        ) : (
          <ul className="audit-mini">
            {audit.map((entry) => (
              <li key={entry.id}>
                <span className="mono-chip">{String(entry.id).padStart(4, '0')}</span>
                <span className="audit-mini__action">{humanizeAction(entry.action)}</span>
                <span className="audit-mini__actor">@{entry.actor ?? 'system'}</span>
                <time>{formatDateTime(entry.createdAt)}</time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
