import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { ReportDialog } from '../components/ReportDialog';
import { RevisionTimeline } from '../components/RevisionTimeline';
import { IconArrowRight, IconLock } from '../components/icons';
import { useAuth } from '../state/AuthContext';
import type { Revision, SeasonDetailResponse } from '../types';
import { formatDateTime, pad } from '../utils/format';

const PAGE_SIZE = 30;

export function SeasonDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const seasonId = Number(id);
  const [detail, setDetail] = useState<SeasonDetailResponse | null>(null);
  const [revisions, setRevisions] = useState<Revision[]>([]);
  const [nextBeforeVersion, setNextBeforeVersion] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportRevision, setReportRevision] = useState<Revision | null>(null);

  useEffect(() => {
    let alive = true;
    if (!Number.isInteger(seasonId) || seasonId <= 0) {
      setError('Invalid season id.');
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      api.season(seasonId),
      api.history({ seasonId, limit: PAGE_SIZE }),
    ])
      .then(([seasonDetail, seasonHistory]) => {
        if (!alive) return;
        setDetail(seasonDetail);
        setRevisions(seasonHistory.revisions);
        setNextBeforeVersion(seasonHistory.nextBeforeVersion);
      })
      .catch((caught) => {
        if (alive) setError(caught instanceof ApiError ? caught.message : 'Could not load the season.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [seasonId]);

  const loadMore = async (): Promise<void> => {
    if (!nextBeforeVersion) return;
    setLoadingMore(true);
    try {
      const page = await api.history({
        seasonId,
        beforeVersion: nextBeforeVersion,
        limit: PAGE_SIZE,
      });
      setRevisions((current) => [...current, ...page.revisions]);
      setNextBeforeVersion(page.nextBeforeVersion);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load older revisions.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section className="page page--season">
      <div className="breadcrumb">
        <Link to="/archive">ARCHIVE</Link>
        <span aria-hidden="true">/</span>
        <span>SEASON {Number.isFinite(seasonId) ? pad(seasonId, 3) : '???'}</span>
      </div>

      {loading && (
        <div className="stack" aria-busy="true">
          <div className="skeleton-card">
            <div className="skeleton-line skeleton-line--short" />
            <div className="skeleton-line skeleton-line--wide" />
            <div className="skeleton-line" />
          </div>
        </div>
      )}

      {error && (
        <div className="error-panel" role="alert">
          <p className="hud-label">ARCHIVE READ ERROR</p>
          <p>{error}</p>
          <Link className="btn btn--ghost btn--sm" to="/archive">
            BACK TO ARCHIVE
          </Link>
        </div>
      )}

      {!loading && !error && detail && (
        <>
          <header className="page-head">
            <div className="page-head__main">
              <p className="page-head__eyebrow">ARCHIVE RECORD // SEASON {pad(detail.season.id, 3)}</p>
              <h1 className="page-head__title">
                {detail.season.status === 'active' ? 'ACTIVE SEASON' : 'FINAL TRANSMISSION'}
              </h1>
              <p className="page-head__copy">
                {detail.season.status === 'active'
                  ? 'This season is still live. Edits continue at the echo.'
                  : 'This season is closed. Its final sentence and complete revision record are frozen.'}
              </p>
            </div>
            <div className="page-head__actions">
              <span className={`season-state season-state--${detail.season.status}`}>
                {detail.season.status.toUpperCase()}
              </span>
              {detail.season.status === 'active' && (
                <Link className="btn btn--ghost btn--sm" to="/">
                  LIVE ECHO <IconArrowRight />
                </Link>
              )}
            </div>
          </header>

          <div className="season-sentence">
            <p className="hud-label">FINAL SENTENCE // V{pad(detail.season.version, 4)}</p>
            <p className="season-sentence__text">{detail.season.sentence}</p>
            {detail.season.status === 'closed' && (
              <p className="season-sentence__lock">
                <IconLock /> READ-ONLY ARCHIVE
              </p>
            )}
          </div>

          <dl className="meta-grid">
            <div className="meta-grid__item">
              <dt>OPENED</dt>
              <dd>{formatDateTime(detail.season.startsAt)}</dd>
            </div>
            <div className="meta-grid__item">
              <dt>ENDED</dt>
              <dd>{formatDateTime(detail.season.endsAt)}</dd>
            </div>
            <div className="meta-grid__item">
              <dt>CLOSED AT</dt>
              <dd>{formatDateTime(detail.season.closedAt)}</dd>
            </div>
            <div className="meta-grid__item">
              <dt>DURATION</dt>
              <dd>{Math.round(detail.season.durationSeconds / 60)} MIN</dd>
            </div>
            <div className="meta-grid__item">
              <dt>OPENED BY</dt>
              <dd>@{detail.season.createdBy ?? 'system'}</dd>
            </div>
            <div className="meta-grid__item">
              <dt>REVISIONS</dt>
              <dd>{detail.revisionCount}</dd>
            </div>
          </dl>

          <h2 className="section-title">
            <span>REVISION HISTORY</span>
            <span className="section-title__line" />
          </h2>
          <RevisionTimeline
            revisions={revisions}
            currentUser={user}
            activeSeasonId={detail.season.status === 'active' ? detail.season.id : null}
            currentVersion={detail.season.version}
            onReport={user ? setReportRevision : undefined}
          />
          <div className="timeline__footer">
            {nextBeforeVersion ? (
              <button
                className="btn btn--ghost"
                type="button"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? 'LOADING…' : 'LOAD OLDER REVISIONS'}
              </button>
            ) : (
              <p className="hud-label">END OF RECORD // V0000 REACHED</p>
            )}
          </div>
        </>
      )}

      {reportRevision && (
        <ReportDialog revision={reportRevision} onClose={() => setReportRevision(null)} />
      )}
    </section>
  );
}
