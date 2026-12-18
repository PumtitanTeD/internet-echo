import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import { Modal } from '../../components/Modal';
import { IconCheck, IconFlag, IconReport, IconX } from '../../components/icons';
import { useToast } from '../../state/ToastContext';
import type { Report } from '../../types';
import { formatDateTime, pad } from '../../utils/format';

const FILTERS = [
  { id: 'open', label: 'OPEN' },
  { id: 'resolved', label: 'RESOLVED' },
  { id: 'dismissed', label: 'DISMISSED' },
  { id: 'all', label: 'ALL' },
] as const;

type Filter = (typeof FILTERS)[number]['id'];
type Outcome = 'resolved' | 'dismissed';

function ReportActionDialog({
  report,
  outcome,
  onClose,
  onDone,
}: {
  report: Report;
  outcome: Outcome;
  onClose: () => void;
  onDone: (updated: Report) => void;
}) {
  const { notify } = useToast();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response =
        outcome === 'resolved'
          ? await api.admin.resolveReport(report.id, note.trim())
          : await api.admin.dismissReport(report.id, note.trim());
      notify(
        outcome === 'resolved' ? 'REPORT RESOLVED' : 'REPORT DISMISSED',
        'success',
      );
      onDone(response.report as Report);
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not update the report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`${outcome === 'resolved' ? 'RESOLVE' : 'DISMISS'} REPORT #${report.id}`}
      subtitle="MODERATION DECISION"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>CANCEL</button>
          <button type="submit" form="report-action-form" className="btn btn--primary" disabled={busy}>
            {busy ? 'SAVING…' : outcome === 'resolved' ? 'MARK RESOLVED' : 'DISMISS REPORT'}
          </button>
        </>
      }
    >
      <div className="report-target">
        <p className="hud-label">REPORTED REVISION // V{pad(report.version, 4)}</p>
        <p className="report-target__sentence">{report.revisionSentence}</p>
        <p className="report-target__meta">
          Reported by @{report.reporter} · {formatDateTime(report.createdAt)}
        </p>
        <p className="report-target__reason">“{report.reason}”</p>
      </div>
      <form id="report-action-form" className="form" onSubmit={submit}>
        <label className="field">
          <span className="field__label">RESOLUTION NOTE // OPTIONAL</span>
          <textarea
            className="input textarea"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={500}
            rows={3}
            placeholder="What was decided?"
            autoFocus
          />
        </label>
        {error && <p className="form__error" role="alert">{error}</p>}
        <p className="form__hint">
          Resolving does not itself change the sentence. Use revert or a direct edit separately.
        </p>
      </form>
    </Modal>
  );
}

export function AdminReportsPage() {
  const [filter, setFilter] = useState<Filter>('open');
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ report: Report; outcome: Outcome } | null>(null);

  const load = useCallback(async (status: Filter) => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.admin.reports(status);
      setReports(response.reports);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load reports.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  const updated = (report: Report): void => {
    setReports((current) =>
      filter === 'all'
        ? current.map((entry) => (entry.id === report.id ? report : entry))
        : current.filter((entry) => entry.id !== report.id),
    );
  };

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="page-head__eyebrow">ROOT CONTROL // MODERATION</p>
          <h1 className="admin-head__title">REPORT QUEUE</h1>
        </div>
        <span className="mono-chip">{reports.length} RECORDS</span>
      </header>

      <div className="filter-tabs" role="tablist" aria-label="Report status filter">
        {FILTERS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={filter === entry.id}
            className={`filter-tab ${filter === entry.id ? 'is-active' : ''}`}
            onClick={() => setFilter(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {loading && <p className="hud-label">LOADING REPORTS…</p>}
      {error && <div className="error-panel" role="alert"><p>{error}</p></div>}

      {!loading && !error && reports.length === 0 && (
        <div className="empty-state">
          <IconReport />
          <p className="hud-label">QUEUE CLEAR</p>
          <p>No reports match this filter.</p>
        </div>
      )}

      <div className="report-list">
        {reports.map((report) => (
          <article className={`report-card report-card--${report.status}`} key={report.id}>
            <header className="report-card__head">
              <span className="mono-chip">#{String(report.id).padStart(4, '0')}</span>
              <span className={`status-badge status-badge--${report.status}`}>
                {report.status.toUpperCase()}
              </span>
              <span className="report-card__version">REVISION V{pad(report.version, 4)}</span>
              <time>{formatDateTime(report.createdAt)}</time>
            </header>
            <p className="report-card__sentence">{report.revisionSentence}</p>
            <p className="report-card__reason">
              <IconFlag /> “{report.reason}”
            </p>
            <footer className="report-card__foot">
              <span>REPORTED BY @{report.reporter} · AUTHOR @{report.revisionActor}</span>
              {report.status === 'open' ? (
                <div className="row-actions">
                  <button
                    className="btn btn--primary btn--xs"
                    type="button"
                    onClick={() => setDialog({ report, outcome: 'resolved' })}
                  >
                    <IconCheck /> RESOLVE
                  </button>
                  <button
                    className="btn btn--ghost btn--xs"
                    type="button"
                    onClick={() => setDialog({ report, outcome: 'dismissed' })}
                  >
                    <IconX /> DISMISS
                  </button>
                </div>
              ) : (
                <span className="report-card__resolution">
                  {report.resolvedBy ? `BY @${report.resolvedBy}` : ''}
                  {report.resolutionNote ? ` · ${report.resolutionNote}` : ''}
                </span>
              )}
            </footer>
          </article>
        ))}
      </div>

      {dialog && (
        <ReportActionDialog
          report={dialog.report}
          outcome={dialog.outcome}
          onClose={() => setDialog(null)}
          onDone={updated}
        />
      )}
    </div>
  );
}
