import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api/client';
import { useToast } from '../state/ToastContext';
import type { EditResponse, Revision } from '../types';
import { Modal } from './Modal';
import { IconRotate } from './icons';

interface RevertDialogProps {
  revision: Revision;
  currentVersion: number;
  onClose: () => void;
  onReverted: (result: EditResponse) => void;
}

export function RevertDialog({
  revision,
  currentVersion,
  onClose,
  onReverted,
}: RevertDialogProps) {
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (reason.trim().length < 3) {
      setError('A reason of at least 3 characters is required.');
      return;
    }
    setBusy(true);
    try {
      const result = await api.admin.revert({
        targetVersion: revision.version,
        baseVersion: currentVersion,
        reason: reason.trim(),
      });
      notify(`REVERT COMMITTED // new version v${String(result.echo.version).padStart(4, '0')}`, 'success');
      onReverted(result);
      onClose();
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.code === 'VERSION_CONFLICT') {
          setError('The sentence moved while this dialog was open. Close and try again.');
        } else {
          setError(caught.message);
        }
      } else {
        setError('Revert failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`REVERT TO v${String(revision.version).padStart(4, '0')}`}
      subtitle="AUDITED ADMIN ACTION"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            CANCEL
          </button>
          <button type="submit" form="revert-form" className="btn btn--primary" disabled={busy}>
            {busy ? 'COMMITTING…' : 'COMMIT REVERT'}
          </button>
        </>
      }
    >
      <div className="report-target">
        <p className="hud-label">TARGET CONTENT</p>
        <p className="report-target__sentence">{revision.newWords.join(' ')}</p>
        <p className="report-target__meta">
          This creates a new revision at the current sentence version. No history is deleted.
        </p>
      </div>
      <form id="revert-form" className="form" onSubmit={onSubmit}>
        <label className="field">
          <span className="field__label">AUDIT REASON // REQUIRED</span>
          <textarea
            className="input textarea"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            maxLength={300}
            placeholder="Why is this version being restored?"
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
          <IconRotate /> The revert is written to the public timeline and the audit log.
        </p>
      </form>
    </Modal>
  );
}
