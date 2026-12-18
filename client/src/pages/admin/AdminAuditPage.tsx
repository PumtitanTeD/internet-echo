import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '../../api/client';
import { IconLog } from '../../components/icons';
import type { AuditEntry } from '../../types';
import { formatDateTime, humanizeAction } from '../../utils/format';

export function AdminAuditPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [nextBeforeId, setNextBeforeId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.admin.audit(null, 50);
      setEntries(response.entries);
      setNextBeforeId(response.nextBeforeId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load the audit log.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMore = async (): Promise<void> => {
    if (!nextBeforeId) return;
    setLoadingMore(true);
    try {
      const response = await api.admin.audit(nextBeforeId, 50);
      setEntries((current) => [...current, ...response.entries]);
      setNextBeforeId(response.nextBeforeId);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load older events.');
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="page-head__eyebrow">ROOT CONTROL // IMMUTABLE TRAIL</p>
          <h1 className="admin-head__title">AUDIT LOG</h1>
        </div>
        <span className="mono-chip">APPEND-ONLY</span>
      </header>

      <p className="admin-lede">
        <IconLog /> Every privileged action is recorded with actor, target, timestamp, and
        structured details. There is no API to edit or delete these entries.
      </p>

      {loading && <p className="hud-label">READING AUDIT CHAIN…</p>}
      {error && <div className="error-panel" role="alert"><p>{error}</p></div>}

      {!loading && !error && entries.length === 0 && (
        <div className="empty-state">
          <p className="hud-label">NO EVENTS</p>
          <p>No privileged actions have been recorded yet.</p>
        </div>
      )}

      <ol className="audit-list">
        {entries.map((entry) => (
          <li className="audit-entry" key={entry.id}>
            <div className="audit-entry__marker" aria-hidden="true" />
            <div className="audit-entry__body">
              <header className="audit-entry__head">
                <span className="mono-dim">#{String(entry.id).padStart(4, '0')}</span>
                <span className="audit-entry__action">{humanizeAction(entry.action)}</span>
                <span className="audit-entry__actor">@{entry.actor ?? 'system'}</span>
                <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
              </header>
              <p className="audit-entry__target">
                {entry.targetType ?? 'system'}
                {entry.targetId ? ` :: ${entry.targetId}` : ''}
              </p>
              <details className="audit-entry__details">
                <summary>INSPECT DETAILS</summary>
                <pre>{JSON.stringify(entry.details, null, 2)}</pre>
              </details>
            </div>
          </li>
        ))}
      </ol>

      <div className="timeline__footer">
        {nextBeforeId ? (
          <button
            className="btn btn--ghost"
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
          >
            {loadingMore ? 'LOADING…' : 'LOAD OLDER EVENTS'}
          </button>
        ) : (
          entries.length > 0 && <p className="hud-label">END OF AUDIT CHAIN</p>
        )}
      </div>
    </div>
  );
}
