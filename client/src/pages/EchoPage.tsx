import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../state/AuthContext';
import { useEcho } from '../state/EchoContext';
import { useToast } from '../state/ToastContext';
import { CooldownMeter } from '../components/CooldownMeter';
import { EchoSentence } from '../components/EchoSentence';
import { SeasonClock } from '../components/SeasonClock';
import { TerminalEditor, type EditorTarget } from '../components/TerminalEditor';
import { IconArrowRight, IconPulse, IconTerminal } from '../components/icons';
import { formatDateTime, pad } from '../utils/format';

export function EchoPage() {
  const { user } = useAuth();
  const {
    season,
    echo,
    loading,
    connection,
    cooldownRemaining,
    cooldownSeconds,
    lastChange,
    applyEditResult,
  } = useEcho();
  const navigate = useNavigate();
  const location = useLocation();
  const [target, setTarget] = useState<EditorTarget | null>(null);

  useEffect(() => {
    if (!season) setTarget(null);
  }, [season]);

  useEffect(() => {
    if (!user) setTarget(null);
  }, [user]);

  const openEditor = (mode: EditorTarget['mode'], index: number): void => {
    if (!season) return;
    if (!user) {
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    setTarget({ id: Date.now(), mode, index });
  };

  const canEdit = Boolean(user && user.status === 'active');
  const isSuspended = user?.status === 'suspended';
  const wordCount = echo?.words.length ?? 0;

  return (
    <section className="echo-stage">
      {season && echo ? (
        <>
          <div className="echo-topline">
            <div className="echo-topline__left">
              <span className="season-badge">
                <span className="season-badge__pulse" aria-hidden="true" />
                SEASON {pad(season.id, 3)}
              </span>
              <span className={`season-state season-state--${season.status}`}>
                {season.status.toUpperCase()}
              </span>
              <SeasonClock endsAt={season.endsAt} />
            </div>
            <div className="echo-topline__right">
              <span className="mono-chip" title="Sentence version">
                V{pad(echo.version, 4)}
              </span>
              <span className="mono-chip" title="Word count">
                {wordCount}/50 W
              </span>
            </div>
          </div>

          <div className="echo-hero">
            <h1 className="sr-only">The live shared sentence</h1>
            <p className="hud-label echo-hero__label">THE SHARED SENTENCE // MUTATE ONE WORD</p>
            <EchoSentence
              words={echo.words}
              version={echo.version}
              interactive={canEdit}
              lastChange={lastChange}
              selectedIndex={target ? target.index : null}
              onEditWord={(index) => openEditor('replace', index)}
              onInsertAt={(index) => openEditor('insert', index)}
            />
            <div className="echo-hero__signal">
              <span className="signal-line" aria-hidden="true" />
              <p>
                <IconPulse /> LAST TRANSMISSION{' '}
                <strong>@{echo.updatedBy ?? 'system'}</strong> ·{' '}
                <time dateTime={echo.updatedAt}>{formatDateTime(echo.updatedAt)}</time>
              </p>
              <span className="signal-line" aria-hidden="true" />
            </div>
          </div>

          <div className="echo-console">
            <CooldownMeter
              remaining={cooldownRemaining}
              seconds={cooldownSeconds}
              canEdit={Boolean(user) && !isSuspended}
              suspended={isSuspended}
              isAdmin={user?.role === 'admin'}
            />

            <div className="echo-console__hint">
              {!user && (
                <>
                  <p className="hud-label">OBSERVER MODE</p>
                  <p>
                    You can read every revision. Jack in to replace, insert, or delete a word.
                  </p>
                  <div className="echo-console__actions">
                    <Link className="btn btn--primary btn--sm" to="/login">
                      JACK IN <IconArrowRight />
                    </Link>
                    <Link className="btn btn--ghost btn--sm" to="/register">
                      CREATE IDENTITY
                    </Link>
                  </div>
                </>
              )}
              {user && isSuspended && (
                <>
                  <p className="hud-label">TRANSMISSION BLOCKED</p>
                  <p>
                    This identity is suspended from editing. Reading and history remain available
                    {user.suspendedUntil ? ` until ${formatDateTime(user.suspendedUntil)}` : ''}.
                  </p>
                </>
              )}
              {user && canEdit && (
                <>
                  <p className="hud-label">TERMINAL READY</p>
                  <p>
                    Click a word to open the editor, or use a <span className="inline-glyph">+</span>{' '}
                    between words to insert. One operation per transmission.
                  </p>
                  <div className="echo-console__actions">
                    <button
                      className="btn btn--ghost btn--sm"
                      type="button"
                      onClick={() => openEditor('insert', Math.max(0, echo.words.length - 1))}
                    >
                      <IconTerminal /> OPEN TERMINAL
                    </button>
                    <span className="echo-console__connection">
                      <span className={`status__dot status__dot--${connection}`} /> {connection}
                    </span>
                  </div>
                </>
              )}
            </div>

            <div className="echo-console__stats">
              <p className="hud-label">SEASON WINDOW</p>
              <SeasonClock endsAt={season.endsAt} prefix="CLOSES IN" />
              <p className="echo-console__stat-line">
                OPENED {formatDateTime(season.startsAt)}
              </p>
              <p className="echo-console__stat-line">
                {wordCount} WORDS // {pad(echo.version, 4)} REVISIONS
              </p>
            </div>
          </div>

          {target && user && (
            <TerminalEditor
              key={target.id}
              target={target}
              season={season}
              echo={echo}
              user={user}
              cooldownRemaining={cooldownRemaining}
              onClose={() => setTarget(null)}
              onApplied={(result) => {
                applyEditResult(result);
                setTarget(null);
              }}
            />
          )}
        </>
      ) : loading ? (
        <div className="echo-stage__loading" aria-busy="true">
          <p className="hud-label">ESTABLISHING UPLINK…</p>
          <div className="skeleton-line skeleton-line--wide" />
          <div className="skeleton-line" />
        </div>
      ) : (
        <div className="silence">
          <p className="silence__scope">NO ACTIVE SEASON // SIGNAL VOID</p>
          <h1 className="silence__title">
            THE ECHO
            <br />
            IS SILENT
          </h1>
          <p className="silence__copy">
            The previous season is archived with its full revision history. Only an admin can
            open the next season.
          </p>
          <div className="silence__actions">
            <Link className="btn btn--primary" to="/archive">
              ENTER ARCHIVE <IconArrowRight />
            </Link>
            {user?.role === 'admin' && (
              <Link className="btn btn--ghost" to="/admin/seasons">
                OPEN SEASON
              </Link>
            )}
            {!user && (
              <Link className="btn btn--ghost" to="/login">
                JACK IN
              </Link>
            )}
          </div>
          <div className="silence__decor" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      )}
    </section>
  );
}
