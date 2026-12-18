import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { IconArrowRight, IconCalendar, IconWave } from '../components/icons';
import type { SeasonSummary } from '../types';
import { formatDate, pad } from '../utils/format';

export function ArchivePage() {
  const [seasons, setSeasons] = useState<SeasonSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .seasons()
      .then((response) => {
        if (alive) setSeasons(response.seasons);
      })
      .catch((caught) => {
        if (alive) setError(caught instanceof ApiError ? caught.message : 'Could not load the archive.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const active = seasons.find((season) => season.status === 'active');
  const closed = seasons.filter((season) => season.status === 'closed');

  return (
    <section className="page page--archive">
      <header className="page-head">
        <div className="page-head__main">
          <p className="page-head__eyebrow">PERMANENT RECORD // ALL SEASONS</p>
          <h1 className="page-head__title">THE ARCHIVE</h1>
          <p className="page-head__copy">
            Closed seasons keep their final sentence and every revision. The past is read-only.
          </p>
        </div>
        <div className="page-head__actions">
          <span className="mono-chip">{seasons.length} SEASON{seasons.length === 1 ? '' : 'S'}</span>
          <Link className="btn btn--ghost btn--sm" to="/">
            LIVE ECHO <IconArrowRight />
          </Link>
        </div>
      </header>

      {loading && (
        <div className="archive-grid" aria-busy="true">
          {[0, 1, 2].map((key) => (
            <div className="skeleton-card" key={key}>
              <div className="skeleton-line skeleton-line--short" />
              <div className="skeleton-line skeleton-line--wide" />
              <div className="skeleton-line" />
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="error-panel" role="alert">
          <p className="hud-label">ARCHIVE UPLINK ERROR</p>
          <p>{error}</p>
        </div>
      )}

      {!loading && !error && seasons.length === 0 && (
        <div className="empty-state">
          <p className="hud-label">EMPTY ARCHIVE</p>
          <p>No season has been opened yet. The first transmission will be recorded here.</p>
        </div>
      )}

      {active && (
        <div className="archive-active">
          <p className="hud-label">ACTIVE SEASON // NOT YET ARCHIVED</p>
          <Link className="archive-card archive-card--active" to="/">
            <div className="archive-card__head">
              <span className="archive-card__id">SEASON {pad(active.id, 3)}</span>
              <span className="season-state season-state--active">ACTIVE</span>
              <IconArrowRight className="archive-card__arrow" />
            </div>
            <p className="archive-card__sentence">{active.sentence}</p>
            <div className="archive-card__meta">
              <span><IconCalendar /> {formatDate(active.startsAt)}</span>
              <span><IconWave /> {active.wordCount} WORDS</span>
              <span>V{pad(active.version, 4)}</span>
            </div>
            <p className="archive-card__hint">OPEN LIVE ECHO</p>
          </Link>
        </div>
      )}

      {closed.length > 0 && (
        <>
          <h2 className="section-title">
            <span>ARCHIVED SEASONS</span>
            <span className="section-title__line" />
          </h2>
          <div className="archive-grid">
            {closed.map((season) => (
              <Link className="archive-card" to={`/archive/${season.id}`} key={season.id}>
                <div className="archive-card__head">
                  <span className="archive-card__id">SEASON {pad(season.id, 3)}</span>
                  <span className="season-state season-state--closed">CLOSED</span>
                  <IconArrowRight className="archive-card__arrow" />
                </div>
                <p className="archive-card__sentence">{season.sentence}</p>
                <div className="archive-card__meta">
                  <span><IconCalendar /> {formatDate(season.startsAt)}</span>
                  <span><IconWave /> {season.wordCount} WORDS</span>
                  <span>V{pad(season.version, 4)}</span>
                </div>
                <p className="archive-card__hint">READ THE RECORD</p>
              </Link>
            ))}
          </div>
        </>
      )}

      {closed.length === 0 && (
        <div className="empty-state">
          <p className="hud-label">NO ARCHIVED SEASONS YET</p>
          <p>The first season is still live. When it expires, its final sentence and complete history will appear here.</p>
        </div>
      )}
    </section>
  );
}
