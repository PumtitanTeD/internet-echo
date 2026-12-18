import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { ReportDialog } from '../components/ReportDialog';
import { RevertDialog } from '../components/RevertDialog';
import { RevisionTimeline } from '../components/RevisionTimeline';
import { IconArrowRight, IconFlag } from '../components/icons';
import { useAuth } from '../state/AuthContext';
import { useEcho } from '../state/EchoContext';
import type { HistoryResponse, Revision } from '../types';
import { formatDateTime, pad } from '../utils/format';

export function HistoryPage() {
  const { user } = useAuth();
  const { applyEditResult } = useEcho();
  const [data, setData] = useState<HistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportRevision, setReportRevision] = useState<Revision | null>(null);
  const [revertRevision, setRevertRevision] = useState<Revision | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.history({ limit: 25 });
      setData(response);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load the timeline.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async (): Promise<void> => {
    if (!data?.nextBeforeVersion) return;
    setLoadingMore(true);
    try {
      const response = await api.history({
        beforeVersion: data.nextBeforeVersion,
        limit: 25,
      });
      setData({
        ...response,
        revisions: [...data.revisions, ...response.revisions],
      });
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load older revisions.');
    } finally {
      setLoadingMore(false);
    }
  };

  const season = data?.season ?? null;
  const activeSeasonId = season?.status === 'active' ? season.id : null;

  return (
    <section className="page page--history">
      <header className="page-head">
        <div className="page-head__main">
          <p className="page-head__eyebrow">
            PUBLIC RECORD // {season ? `SEASON ${pad(season.id, 3)}` : 'NO SEASON'}
          </p>
          <h1 className="page-head__title">REVISION TIMELINE</h1>
          <p className="page-head__copy">
            Every accepted mutation, forever. Versions are ordered newest first and cannot be
            rewritten or deleted.
          </p>
        </div>
        <div className="page-head__actions">
          {season && (
            <span className={`season-state season-state--${season.status}`}>
              {season.status.toUpperCase()}
            </span>
          )}
          <Link className="btn btn--ghost btn--sm" to="/archive">
            ARCHIVE <IconArrowRight />
          </Link>
        </div>
      </header>

      {season && (
        <div className="history-meta">
          <span className="mono-chip">V{pad(season.version, 4)}</span>
          <span className="mono-chip">{season.wordCount}/50 W</span>
          <span className="history-meta__item">
            OPENED {formatDateTime(season.startsAt)} by @{season.createdBy ?? 'system'}
          </span>
          {season.status === 'active' && (
            <Link className="history-meta__live" to="/">
              <span className="season-badge__pulse" /> LIVE SENTENCE
            </Link>
          )}
        </div>
      )}

      {loading && (
        <div className="stack" aria-busy="true">
          {[0, 1, 2].map((key) => (
            <div className="skeleton-card" key={key}>
              <div className="skeleton-line skeleton-line--short" />
              <div className="skeleton-line" />
              <div className="skeleton-line skeleton-line--wide" />
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="error-panel" role="alert">
          <p className="hud-label">UPLINK ERROR</p>
          <p>{error}</p>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => void load()}>
            RETRY
          </button>
        </div>
      )}

      {!loading && !error && !season && (
        <div className="empty-state">
          <p className="hud-label">NO SEASONS YET</p>
          <p>The archive is empty. An admin must open the first season.</p>
          <Link className="btn btn--ghost btn--sm" to="/">
            RETURN TO THE ECHO
          </Link>
        </div>
      )}

      {!loading && !error && data && season && (
        <>
          <RevisionTimeline
            revisions={data.revisions}
            currentUser={user}
            activeSeasonId={activeSeasonId}
            currentVersion={season.version}
            onReport={user ? setReportRevision : undefined}
            onRevert={user?.role === 'admin' ? setRevertRevision : undefined}
          />
          <div className="timeline__footer">
            {data.nextBeforeVersion ? (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => void loadMore()}
                disabled={loadingMore}
              >
                {loadingMore ? 'LOADING…' : 'LOAD OLDER REVISIONS'}
              </button>
            ) : (
              <p className="hud-label">END OF RECORD // V0000 REACHED</p>
            )}
            <p className="timeline__legend">
              <IconFlag /> Click report on any revision to notify moderation.
            </p>
          </div>
        </>
      )}

      {reportRevision && (
        <ReportDialog
          revision={reportRevision}
          onClose={() => setReportRevision(null)}
        />
      )}

      {revertRevision && data?.season && (
        <RevertDialog
          revision={revertRevision}
          currentVersion={data.season.version}
          onClose={() => setRevertRevision(null)}
          onReverted={(result) => {
            applyEditResult(result);
            setRevertRevision(null);
            void load();
          }}
        />
      )}
    </section>
  );
}
