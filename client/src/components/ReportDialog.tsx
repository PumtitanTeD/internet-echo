import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { useToast } from '../state/ToastContext';
import type { Revision } from '../types';
import { Modal } from './Modal';
import { IconFlag } from './icons';

interface ReportDialogProps {
  revision: Revision;
  onClose: () => void;
  onSubmitted?: () => void;
}

export function ReportDialog({ revision, onClose, onSubmitted }: ReportDialogProps) {
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (reason.trim().length < 5) {
      setError('Describe the issue in at least 5 characters.');
      return;
    }
    setBusy(true);
    try {
      await api.reports.create(revision.id, reason.trim());
      notify(`REPORT FILED // revision v${String(revision.version).padStart(4, '0')}`, 'success');
      onSubmitted?.();
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not file the report.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`REPORT REVISION V${String(revision.version).padStart(4, '0')}`}
      subtitle="MODERATION CHANNEL"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            CANCEL
          </button>
          <button
            type="submit"
            form="report-form"
            className="btn btn--danger"
            disabled={busy}
          >
            {busy ? 'FILING…' : 'FILE REPORT'}
          </button>
        </>
      }
    >
      <div className="report-target">
        <p className="hud-label">REVISION CONTENT</p>
        <p className="report-target__sentence">{revision.newWords.join(' ')}</p>
        <p className="report-target__meta">
          @{revision.actor ?? 'system'} · {new Date(revision.createdAt).toLocaleString()}
        </p>
      </div>
      <form id="report-form" className="form" onSubmit={onSubmit}>
        <label className="field">
          <span className="field__label">REASON // 5–500 CHARACTERS</span>
          <textarea
            className="input textarea"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={4}
            maxLength={500}
            placeholder="What is wrong with this revision?"
            autoFocus
            required
          />
        </label>
        {error && (
          <p className="form__error" role="alert">
            {error}
          </p>
        )}
        <p className="form__hint">
          <IconFlag /> Reports go to the admin queue. The revision stays public until reviewed.
        </p>
      </form>
    </Modal>
  );
}
