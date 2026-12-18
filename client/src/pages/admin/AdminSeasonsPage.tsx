import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../../api/client';
import { SeasonClock } from '../../components/SeasonClock';
import { IconArrowRight, IconCalendar, IconCheck, IconWarning } from '../../components/icons';
import { useEcho } from '../../state/EchoContext';
import { useToast } from '../../state/ToastContext';
import type { SeasonSummary } from '../../types';
import { formatDateTime, pad } from '../../utils/format';

const DURATIONS = [
  { label: '1 HOUR', value: 3600 },
  { label: '6 HOURS', value: 21600 },
  { label: '24 HOURS', value: 86400 },
  { label: '3 DAYS', value: 259200 },
  { label: '7 DAYS', value: 604800 },
  { label: '30 DAYS', value: 2592000 },
];

export function AdminSeasonsPage() {
  const { season: liveSeason, echo, refresh } = useEcho();
  const { notify } = useToast();
  const [seasons, setSeasons] = useState<SeasonSummary[]>([]);
  const [sentence, setSentence] = useState('');
  const [duration, setDuration] = useState(86400);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await api.seasons();
      setSeasons(response.seasons);
    } catch {
      /* the live season panel still works */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const words = sentence.trim() ? sentence.trim().split(/\s+/) : [];
    return { words: words.length, chars: sentence.length };
  }, [sentence]);

  const sentenceValid = useMemo(() => {
    if (stats.words < 1 || stats.words > 50) return false;
    return sentence
      .trim()
      .split(/\s+/)
      .every((word) => /^[A-Za-z]{1,32}$/.test(word));
  }, [sentence, stats.words]);

  const onCreate = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (!sentenceValid) {
      setError('Use 1–50 words, ASCII letters only, separated by single spaces.');
      return;
    }
    setBusy(true);
    try {
      const created = await api.admin.createSeason(sentence.trim(), duration);
      notify(`SEASON ${pad(created.season.id, 3)} OPENED // the echo is live`, 'success');
      setSentence('');
      await refresh().catch(() => {});
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not open the season.');
    } finally {
      setBusy(false);
    }
  };

  const archived = seasons.filter((season) => season.status === 'closed');

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="page-head__eyebrow">ROOT CONTROL // SEASONS</p>
          <h1 className="admin-head__title">SEASON CONTROL</h1>
        </div>
        <span className="mono-chip">{seasons.length} TOTAL</span>
      </header>

      <div className="admin-grid">
        <section className="admin-panel">
          <div className="admin-panel__head">
            <h2>ACTIVE SEASON</h2>
            {liveSeason && <span className="season-state season-state--active">LIVE</span>}
          </div>
          {liveSeason && echo ? (
            <div className="admin-season">
              <div className="admin-season__top">
                <span className="season-badge">SEASON {pad(liveSeason.id, 3)}</span>
                <SeasonClock endsAt={liveSeason.endsAt} />
              </div>
              <p className="admin-season__sentence">{liveSeason.sentence}</p>
              <div className="admin-season__meta">
                <span>V{pad(echo.version, 4)}</span>
                <span>{echo.words.length}/50 WORDS</span>
                <span>OPENED {formatDateTime(liveSeason.startsAt)}</span>
              </div>
              <div className="admin-season__actions">
                <Link className="btn btn--ghost btn--sm" to="/">
                  VIEW LIVE ECHO <IconArrowRight />
                </Link>
                <Link className="btn btn--ghost btn--sm" to="/history">
                  REVISION LOG
                </Link>
              </div>
              <p className="form__hint">
                <IconWarning /> The next season can only be opened after this one expires.
              </p>
            </div>
          ) : (
            <div className="empty-state empty-state--inline">
              <p className="hud-label">THE ECHO IS SILENT</p>
              <p>No season is active. Define the starting sentence and duration to begin.</p>
            </div>
          )}
        </section>

        <section className="admin-panel">
          <div className="admin-panel__head">
            <h2>OPEN A NEW SEASON</h2>
          </div>
          {liveSeason ? (
            <div className="empty-state empty-state--inline">
              <p className="hud-label">SEASON ALREADY ACTIVE</p>
              <p>
                A season is currently live. It closes automatically at its end time; then you can
                open the next one here.
              </p>
            </div>
          ) : (
            <form className="form" onSubmit={onCreate}>
              <label className="field">
                <span className="field__label">STARTING SENTENCE // 1–50 WORDS</span>
                <textarea
                  className="input textarea"
                  value={sentence}
                  onChange={(event) => setSentence(event.target.value)}
                  rows={4}
                  maxLength={1650}
                  placeholder="THE FIRST SENTENCE OF A NEW SEASON"
                  autoFocus
                />
                <span className={`field__count ${sentenceValid ? 'is-valid' : stats.words > 0 ? 'is-invalid' : ''}`}>
                  {stats.words}/50 WORDS · A–Z ONLY
                  {sentenceValid && <IconCheck />}
                </span>
              </label>

              <label className="field">
                <span className="field__label">DURATION // 1 MIN – 30 DAYS</span>
                <select
                  className="input"
                  value={duration}
                  onChange={(event) => setDuration(Number(event.target.value))}
                >
                  {DURATIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
                <span className="field__hint">
                  ENDS APPROX. {new Date(Date.now() + duration * 1000).toLocaleString()}
                </span>
              </label>

              {error && <p className="form__error" role="alert">{error}</p>}

              <button className="btn btn--primary btn--block" type="submit" disabled={busy || !sentenceValid}>
                {busy ? 'OPENING SEASON…' : 'OPEN SEASON'}
              </button>
              <p className="form__hint">
                Revision 0 is created from this sentence and attributed to you. A season closes
                automatically at the end time; it never auto-restarts.
              </p>
            </form>
          )}
        </section>
      </div>

      <section className="admin-panel">
        <div className="admin-panel__head">
          <h2>ARCHIVED SEASONS</h2>
          <span className="mono-chip">{archived.length}</span>
        </div>
        {loading ? (
          <p className="hud-label">LOADING…</p>
        ) : archived.length === 0 ? (
          <div className="empty-state empty-state--inline">
            <p className="hud-label">NO ARCHIVES</p>
            <p>Closed seasons and their histories will appear here.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>SEASON</th>
                  <th>FINAL SENTENCE</th>
                  <th>OPENED</th>
                  <th>CLOSED</th>
                  <th>VERSION</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {archived.map((season) => (
                  <tr key={season.id}>
                    <td><span className="mono-chip">S{pad(season.id, 3)}</span></td>
                    <td className="data-table__sentence">{season.sentence}</td>
                    <td className="mono-dim">{formatDateTime(season.startsAt)}</td>
                    <td className="mono-dim">{formatDateTime(season.closedAt)}</td>
                    <td className="mono-dim">V{pad(season.version, 4)}</td>
                    <td>
                      <Link className="btn btn--ghost btn--xs" to={`/archive/${season.id}`}>
                        VIEW
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="admin-panel">
        <div className="admin-panel__head">
          <h2>SEASON RULES</h2>
        </div>
        <ul className="rule-list">
          <li><IconCalendar /> One active season at a time, enforced by the database.</li>
          <li>Starting sentences are validated server-side: letters only, 1–50 words.</li>
          <li>Expiry is checked on a 10-second ticker and on every state request.</li>
          <li>Closing is automatic and archives the final sentence plus every revision.</li>
          <li>There is no auto-restart; the next season is a deliberate admin act.</li>
        </ul>
      </section>
    </div>
  );
}
