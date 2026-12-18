import { useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import { Modal } from './Modal';
import { IconKey } from './icons';

export function PasswordGate() {
  const { user, changePassword } = useAuth();
  const { notify } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!user?.mustChangePassword) return null;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await changePassword(currentPassword, newPassword);
      notify('ADMIN KEY ROTATED // access granted', 'success');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Password change failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="MANDATORY KEY ROTATION"
      subtitle="SEEDED ADMIN CREDENTIAL"
      onClose={() => undefined}
      dismissible={false}
      className="modal--terminal"
      footer={
        <button className="btn btn--primary" type="submit" form="password-gate-form" disabled={busy}>
          {busy ? 'ROTATING KEY…' : 'ROTATE KEY'}
        </button>
      }
    >
      <p className="terminal-copy">
        This admin account was seeded from the local environment. Replace the bootstrap password
        before using privileged tools. The new key is hashed server-side and cannot be recovered.
      </p>
      <form id="password-gate-form" className="form" onSubmit={onSubmit}>
        <label className="field">
          <span className="field__label">CURRENT KEY</span>
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            required
          />
        </label>
        <label className="field">
          <span className="field__label">NEW KEY</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            minLength={8}
            required
          />
        </label>
        <label className="field">
          <span className="field__label">CONFIRM NEW KEY</span>
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            minLength={8}
            required
          />
        </label>
        {error && (
          <p className="form__error" role="alert">
            {error}
          </p>
        )}
        <p className="form__hint">
          <IconKey /> Keys are stored only as scrypt hashes. This dialog cannot be dismissed.
        </p>
      </form>
    </Modal>
  );
}
