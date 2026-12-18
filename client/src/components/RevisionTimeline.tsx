import type { PublicUser, Revision, RevisionOperation } from '../types';
import { IconFlag, IconRotate } from './icons';

interface RevisionTimelineProps {
  revisions: Revision[];
  currentUser: PublicUser | null;
  activeSeasonId: number | null;
  currentVersion?: number | null;
  onReport?: (revision: Revision) => void;
  onRevert?: (revision: Revision) => void;
}

const OPERATION_LABEL: Record<RevisionOperation, string> = {
  create: 'CREATE',
  replace: 'REPLACE',
  insert: 'INSERT',
  delete: 'DELETE',
  revert: 'REVERT',
  admin_edit: 'ADMIN',
};

function detailFor(revision: Revision): string {
  switch (revision.operation) {
    case 'create':
      return `Season opened with ${revision.newWords.length} word${revision.newWords.length === 1 ? '' : 's'}`;
    case 'replace':
      return `${revision.oldWord ?? '—'} → ${revision.newWord ?? '—'}`;
    case 'insert':
      return `+ ${revision.newWord ?? '—'} at slot ${(revision.position ?? 0) + 1}`;
    case 'delete':
      return `− ${revision.oldWord ?? '—'} at slot ${(revision.position ?? 0) + 1}`;
    case 'revert':
      return revision.note ?? 'Restored an earlier version';
    case 'admin_edit': {
      const slot = (revision.position ?? 0) + 1;
      if (!revision.oldWord && revision.newWord) return `+ ${revision.newWord} at slot ${slot} (admin)`;
      if (revision.oldWord && !revision.newWord) return `− ${revision.oldWord} at slot ${slot} (admin)`;
      return `${revision.oldWord ?? '—'} → ${revision.newWord ?? '—'} (admin)`;
    }
    default:
      return '';
  }
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function RevisionTimeline({
  revisions,
  currentUser,
  activeSeasonId,
  currentVersion = null,
  onReport,
  onRevert,
}: RevisionTimelineProps) {
  if (revisions.length === 0) {
    return (
      <div className="empty-state">
        <p className="hud-label">NO REVISIONS</p>
        <p>This season has not received its first transmission yet.</p>
      </div>
    );
  }

  return (
    <ol className="timeline">
      {revisions.map((revision) => {
        const canReport =
          Boolean(currentUser) &&
          Boolean(onReport) &&
          revision.operation !== 'create' &&
          revision.actor !== currentUser?.username;
        const canRevert =
          currentUser?.role === 'admin' &&
          Boolean(onRevert) &&
          activeSeasonId === revision.seasonId &&
          revision.operation !== 'create' &&
          revision.version !== currentVersion;
        return (
          <li className="timeline__item" key={revision.id}>
            <span className="timeline__node" aria-hidden="true" />
            <div className="timeline__card">
              <header className="timeline__head">
                <span className="timeline__version">
                  V{String(revision.version).padStart(4, '0')}
                </span>
                <span className={`op-badge op-badge--${revision.operation}`}>
                  {OPERATION_LABEL[revision.operation]}
                </span>
                <span className="timeline__actor">@{revision.actor ?? 'system'}</span>
                <time className="timeline__time" dateTime={revision.createdAt}>
                  {formatTime(revision.createdAt)}
                </time>
              </header>
              <p className="timeline__detail">{detailFor(revision)}</p>
              {revision.note && revision.operation !== 'revert' && (
                <p className="timeline__note">“{revision.note}”</p>
              )}
              <p className="timeline__sentence">{revision.newWords.join(' ')}</p>
              {(canReport || canRevert) && (
                <div className="timeline__actions">
                  {canReport && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--xs"
                      onClick={() => onReport?.(revision)}
                    >
                      <IconFlag /> REPORT
                    </button>
                  )}
                  {canRevert && (
                    <button
                      type="button"
                      className="btn btn--ghost btn--xs"
                      onClick={() => onRevert?.(revision)}
                    >
                      <IconRotate /> REVERT TO THIS
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
