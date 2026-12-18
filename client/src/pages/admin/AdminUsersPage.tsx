import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import { Modal } from '../../components/Modal';
import { IconSearch, IconShield, IconUsers } from '../../components/icons';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import type { PublicUser } from '../../types';
import { formatDateTime } from '../../utils/format';

type UserAction = 'suspend' | 'ban' | 'lift' | 'role';

const DURATIONS = [
  { label: '1 HOUR', value: 3600 },
  { label: '6 HOURS', value: 21600 },
  { label: '24 HOURS', value: 86400 },
  { label: '7 DAYS', value: 604800 },
  { label: '30 DAYS', value: 2592000 },
];

interface UserActionDialogProps {
  target: PublicUser;
  action: UserAction;
  onClose: () => void;
  onDone: (updated: PublicUser) => void;
}

function UserActionDialog({ target, action, onClose, onDone }: UserActionDialogProps) {
  const { notify } = useToast();
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState(86400);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const title =
    action === 'ban'
      ? `BAN @${target.username}`
      : action === 'suspend'
        ? `SUSPEND @${target.username}`
        : action === 'lift'
          ? `LIFT RESTRICTION ON @${target.username}`
          : target.role === 'admin'
            ? `DEMOTE @${target.username}`
            : `PROMOTE @${target.username}`;

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (action !== 'role' && reason.trim().length < 3) {
      setError('A reason of at least 3 characters is required.');
      return;
    }
    setBusy(true);
    try {
      let response;
      if (action === 'suspend') {
        response = await api.admin.suspend(target.id, reason.trim(), duration);
      } else if (action === 'ban') {
        response = await api.admin.ban(target.id, reason.trim());
      } else if (action === 'lift') {
        response = await api.admin.lift(target.id, reason.trim());
      } else {
        response = await api.admin.setRole(target.id, target.role === 'admin' ? 'member' : 'admin');
      }
      notify(`${title} // COMPLETE`, 'success');
      onDone(response.user);
      onClose();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={title}
      subtitle="PRIVILEGED ACTION // AUDITED"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            CANCEL
          </button>
          <button
            type="submit"
            form="user-action-form"
            className={`btn ${action === 'ban' ? 'btn--danger' : 'btn--primary'}`}
            disabled={busy}
          >
            {busy ? 'EXECUTING…' : action === 'role' ? 'CONFIRM' : 'EXECUTE'}
          </button>
        </>
      }
    >
      <div className="report-target">
        <p className="hud-label">TARGET IDENTITY</p>
        <p className="report-target__sentence">@{target.username}</p>
        <p className="report-target__meta">
          {target.role.toUpperCase()} · {target.status.toUpperCase()} · joined{' '}
          {formatDateTime(target.createdAt)}
        </p>
      </div>

      <form id="user-action-form" className="form" onSubmit={onSubmit}>
        {action === 'suspend' && (
          <label className="field">
            <span className="field__label">SUSPENSION LENGTH</span>
            <select
              className="input"
              value={duration}
              onChange={(event) => setDuration(Number(event.target.value))}
            >
              {DURATIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {action === 'role' && (
          <p className="terminal-copy">
            {target.role === 'admin'
              ? 'This removes admin privileges. The last admin cannot be demoted.'
              : 'This grants full admin privileges, including the ability to ban members and open seasons.'}
          </p>
        )}

        {action !== 'role' && (
          <label className="field">
            <span className="field__label">REASON // REQUIRED</span>
            <textarea
              className="input textarea"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={400}
              autoFocus
              required
              placeholder="Why is this action being taken?"
            />
          </label>
        )}

        {error && <p className="form__error" role="alert">{error}</p>}
        <p className="form__hint">
          <IconShield /> This action is recorded in moderation history and the audit log.
        </p>
      </form>
    </Modal>
  );
}

export function AdminUsersPage() {
  const { user: me } = useAuth();
  const { notify } = useToast();
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ target: PublicUser; action: UserAction } | null>(null);

  const load = useCallback(async (search: string) => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.admin.users(search);
      setUsers(response.users);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not load users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load('');
  }, [load]);

  const onSearch = (event: FormEvent): void => {
    event.preventDefault();
    void load(query.trim());
  };

  const updateUser = (updated: PublicUser): void => {
    setUsers((current) => current.map((user) => (user.id === updated.id ? updated : user)));
  };

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="page-head__eyebrow">ROOT CONTROL // IDENTITIES</p>
          <h1 className="admin-head__title">USER MANAGEMENT</h1>
        </div>
        <span className="mono-chip">{users.length} RECORDS</span>
      </header>

      <form className="search-bar" onSubmit={onSearch} role="search">
        <IconSearch />
        <input
          className="input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search username…"
          aria-label="Search users"
        />
        <button className="btn btn--ghost btn--sm" type="submit">SEARCH</button>
      </form>

      {loading && <p className="hud-label">LOADING IDENTITIES…</p>}
      {error && <div className="error-panel" role="alert"><p>{error}</p></div>}

      {!loading && !error && (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>USERNAME</th>
                <th>ROLE</th>
                <th>STATUS</th>
                <th>JOINED</th>
                <th>LAST EDIT</th>
                <th className="data-table__actions">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isSelf = user.id === me?.id;
                const isAdminTarget = user.role === 'admin';
                return (
                  <tr key={user.id}>
                    <td className="mono-dim">{String(user.id).padStart(4, '0')}</td>
                    <td>
                      <span className="user-cell">
                        <IconUsers />
                        @{user.username}
                        {isSelf && <span className="tiny-badge">YOU</span>}
                      </span>
                    </td>
                    <td>
                      <span className={`role-badge role-badge--${user.role}`}>{user.role.toUpperCase()}</span>
                    </td>
                    <td>
                      <span className={`status-badge status-badge--${user.status}`}>
                        {user.status.toUpperCase()}
                      </span>
                      {user.status === 'suspended' && user.suspendedUntil && (
                        <small className="table-sub">until {formatDateTime(user.suspendedUntil)}</small>
                      )}
                    </td>
                    <td className="mono-dim">{formatDateTime(user.createdAt)}</td>
                    <td className="mono-dim">{formatDateTime(user.lastEditAt)}</td>
                    <td className="data-table__actions">
                      {isSelf || isAdminTarget ? (
                        <span className="mono-dim">—</span>
                      ) : (
                        <div className="row-actions">
                          <button
                            className="btn btn--ghost btn--xs"
                            type="button"
                            onClick={() => setDialog({ target: user, action: 'role' })}
                          >
                            {user.role === 'admin' ? 'DEMOTE' : 'PROMOTE'}
                          </button>
                          {user.status === 'active' ? (
                            <>
                              <button
                                className="btn btn--ghost btn--xs"
                                type="button"
                                onClick={() => setDialog({ target: user, action: 'suspend' })}
                              >
                                SUSPEND
                              </button>
                              <button
                                className="btn btn--danger btn--xs"
                                type="button"
                                onClick={() => setDialog({ target: user, action: 'ban' })}
                              >
                                BAN
                              </button>
                            </>
                          ) : (
                            <button
                              className="btn btn--primary btn--xs"
                              type="button"
                              onClick={() => setDialog({ target: user, action: 'lift' })}
                            >
                              LIFT
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
              {users.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <div className="empty-state empty-state--inline">
                      <p className="hud-label">NO MATCHES</p>
                      <p>No identity matches that search.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {dialog && (
        <UserActionDialog
          target={dialog.target}
          action={dialog.action}
          onClose={() => setDialog(null)}
          onDone={updateUser}
        />
      )}
    </div>
  );
}
