import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError } from '../api/client';
import { useToast } from '../state/ToastContext';
import type {
  CooldownInfo,
  EchoState,
  EditOperation,
  EditResponse,
  PublicUser,
  SeasonSummary,
} from '../types';
import { IconClose, IconShield, IconWarning } from './icons';

export interface EditorTarget {
  id: number;
  mode: EditOperation;
  index: number;
}

interface TerminalEditorProps {
  target: EditorTarget;
  season: SeasonSummary;
  echo: EchoState;
  user: PublicUser;
  cooldownRemaining: number;
  onClose: () => void;
  onApplied: (result: EditResponse) => void;
}

const OP_LABEL: Record<EditOperation, string> = {
  replace: 'REPLACE',
  insert: 'INSERT',
  delete: 'DELETE',
};

interface ConflictState {
  version: number;
  words: string[];
}

export function TerminalEditor({
  target,
  season,
  echo,
  user,
  cooldownRemaining,
  onClose,
  onApplied,
}: TerminalEditorProps) {
  const navigate = useNavigate();
  const { notify } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<EditOperation>(target.mode);
  const [word, setWord] = useState(
    target.mode === 'replace' ? (echo.words[target.index] ?? '') : '',
  );
  const [wordIndex, setWordIndex] = useState(
    Math.min(Math.max(target.index, 0), Math.max(0, echo.words.length - 1)),
  );
  const [anchor, setAnchor] = useState(
    Math.min(Math.max(target.mode === 'insert' ? target.index : 0, 0), Math.max(0, echo.words.length - 1)),
  );
  const [side, setSide] = useState<'before' | 'after'>(() => {
    if (target.mode !== 'insert') return 'before';
    if (target.index <= 0) return 'before';
    if (target.index >= echo.words.length) return 'after';
    return 'before';
  });
  const [reason, setReason] = useState('');
  const [baseVersion, setBaseVersion] = useState(echo.version);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const isAdmin = user.role === 'admin';
  const suspended = user.status === 'suspended' || user.status === 'banned';
  const cooldownLocked = !isAdmin && cooldownRemaining > 0;
  const locked = busy || suspended || cooldownLocked;
  const wordCount = echo.words.length;

  const safeWordIndex = Math.min(wordIndex, Math.max(0, wordCount - 1));
  const safeAnchor = Math.min(anchor, Math.max(0, wordCount - 1));
  const insertIndex = side === 'before' ? safeAnchor : Math.min(safeAnchor + 1, wordCount);
  const normalizedWord = word.trim().toUpperCase();
  const validWord = /^[A-Za-z]+$/.test(normalizedWord) && normalizedWord.length <= 32;

  useEffect(() => {
    if (mode !== 'delete') {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [mode]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !busy) onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  useEffect(() => {
    if (mode === 'replace') {
      setWord(echo.words[safeWordIndex] ?? '');
    }
    // Seed the input when switching modes or target index; remote echo updates
    // must never overwrite the draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, safeWordIndex]);

  const preview = useMemo(() => {
    const next = [...echo.words];
    if (mode === 'replace') {
      if (!validWord || next.length === 0) return echo.words;
      next[safeWordIndex] = normalizedWord;
      return next;
    }
    if (mode === 'insert') {
      if (!validWord) return echo.words;
      next.splice(insertIndex, 0, normalizedWord);
      return next;
    }
    if (next.length <= 1) return echo.words;
    next.splice(safeWordIndex, 1);
    return next;
  }, [echo.words, insertIndex, mode, normalizedWord, safeWordIndex, validWord]);

  const validate = (): string | null => {
    if (suspended) return 'Your editing privileges are suspended or banned.';
    if (mode === 'insert' && wordCount >= 50) return 'The sentence already has 50 words.';
    if (mode === 'delete' && wordCount <= 1) return 'The sentence must keep at least one word.';
    if (mode !== 'delete') {
      if (!normalizedWord) return 'Enter a word to commit.';
      if (!/^[A-Za-z]+$/.test(normalizedWord)) return 'Use ASCII letters A-Z only.';
      if (normalizedWord.length > 32) return 'Words are limited to 32 letters.';
      if (mode === 'replace' && normalizedWord === echo.words[safeWordIndex]) {
        return 'That word is already in that position.';
      }
    }
    if (isAdmin && reason.trim().length < 3) {
      return 'Admin actions require a reason of at least 3 characters.';
    }
    if (!isAdmin && cooldownRemaining > 0) {
      return `Cooldown active — ${cooldownRemaining}s remaining.`;
    }
    return null;
  };

  const execute = async (versionOverride?: number): Promise<void> => {
    if (busy) return;
    setError(null);
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setBusy(true);
    const payload = {
      baseVersion: versionOverride ?? baseVersion,
      op: mode,
      index: mode === 'insert' ? insertIndex : safeWordIndex,
      ...(mode === 'delete' ? {} : { word: normalizedWord }),
    };
    try {
      const result = isAdmin
        ? await api.admin.edit({ ...payload, reason: reason.trim() })
        : await api.edit(payload);
      onApplied(result);
      notify(`WORD COMMITTED // v${String(result.echo.version).padStart(4, '0')}`, 'success');
      onClose();
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.code === 'VERSION_CONFLICT') {
          const current = caught.details?.current as { version: number; words: string[] } | undefined;
          if (current) {
            setConflict({ version: current.version, words: current.words });
            setError('SIGNAL COLLISION // the sentence changed while you drafted.');
            return;
          }
        }
        if (caught.code === 'COOLDOWN_ACTIVE') {
          setError(`COOLDOWN ACTIVE // ${caught.details?.retryAfterSeconds ?? '?'}s remaining.`);
          return;
        }
        if (caught.code === 'UNAUTHENTICATED') {
          notify('SESSION EXPIRED // log in again', 'error');
          navigate('/login');
          return;
        }
        if (caught.code === 'ACCOUNT_SUSPENDED' || caught.code === 'ACCOUNT_BANNED') {
          setError(caught.message);
          return;
        }
        setError(caught.message);
        return;
      }
      setError('Unexpected transmission error. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (event: FormEvent): void => {
    event.preventDefault();
    void execute();
  };

  const syncDraft = (): void => {
    if (!conflict) return;
    setBaseVersion(conflict.version);
    setSyncNotice(`BASE SYNCED TO v${String(conflict.version).padStart(4, '0')} // review the draft`);
    setConflict(null);
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        className="editor-backdrop"
        aria-label="Close editor"
        onClick={onClose}
      />
      <form
        className="terminal-editor"
        onSubmit={onSubmit}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
            event.preventDefault();
            if (!locked) void execute();
          }
        }}
        role="dialog"
        aria-label="Terminal word editor"
        data-mode={mode}
      >
        <header className="terminal-editor__head">
          <div className="terminal-editor__dots" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="terminal-editor__title">
            <span>ECHO_EDITOR</span>
            <small>v1.0 // SEASON {String(season.id).padStart(3, '0')}</small>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close editor">
            <IconClose />
          </button>
        </header>

        <div className="terminal-editor__body">
          <p className="terminal-prompt" aria-hidden="true">
            <span className="terminal-prompt__user">echo@160</span>
            <span className="terminal-prompt__path">:~$</span> edit --word
            <span className="terminal-caret" />
          </p>

          {isAdmin && (
            <p className="override-badge">
              <IconShield /> ADMIN OVERRIDE // AUDITED
            </p>
          )}
          {suspended && (
            <p className="form__error" role="alert">
              <IconWarning /> {user.status === 'banned' ? 'ACCOUNT BANNED' : 'EDITING SUSPENDED'}
            </p>
          )}

          <div className="editor-tabs" role="tablist" aria-label="Edit operation">
            {(['replace', 'insert', 'delete'] as EditOperation[]).map((operation) => {
              const disabled =
                (operation === 'insert' && wordCount >= 50) ||
                (operation === 'delete' && wordCount <= 1);
              return (
                <button
                  key={operation}
                  type="button"
                  role="tab"
                  aria-selected={mode === operation}
                  className={`editor-tab ${mode === operation ? 'is-active' : ''}`}
                  onClick={() => setMode(operation)}
                  disabled={disabled}
                  title={
                    disabled
                      ? operation === 'insert'
                        ? 'The sentence is at 50 words'
                        : 'The sentence needs at least one word'
                      : OP_LABEL[operation]
                  }
                >
                  {OP_LABEL[operation]}
                </button>
              );
            })}
          </div>

          {mode === 'insert' ? (
            <div className="editor-row">
              <label className="field">
                <span className="field__label">ANCHOR WORD</span>
                <select
                  className="input"
                  value={safeAnchor}
                  onChange={(event) => setAnchor(Number(event.target.value))}
                >
                  {echo.words.map((current, index) => (
                    <option key={`${current}-${index}`} value={index}>
                      {String(index + 1).padStart(2, '0')} · {current}
                    </option>
                  ))}
                </select>
              </label>
              <div className="field">
                <span className="field__label">INSERT</span>
                <div className="segmented" role="group" aria-label="Insert before or after anchor">
                  <button
                    type="button"
                    aria-pressed={side === 'before'}
                    className={side === 'before' ? 'is-active' : ''}
                    onClick={() => setSide('before')}
                  >
                    BEFORE
                  </button>
                  <button
                    type="button"
                    aria-pressed={side === 'after'}
                    className={side === 'after' ? 'is-active' : ''}
                    onClick={() => setSide('after')}
                  >
                    AFTER
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <label className="field">
              <span className="field__label">
                TARGET WORD // INDEX {String(safeWordIndex + 1).padStart(2, '0')}
              </span>
              <select
                className="input"
                value={safeWordIndex}
                onChange={(event) => setWordIndex(Number(event.target.value))}
              >
                {echo.words.map((current, index) => (
                  <option key={`${current}-${index}`} value={index}>
                    {String(index + 1).padStart(2, '0')} · {current}
                  </option>
                ))}
              </select>
            </label>
          )}

          {mode !== 'delete' && (
            <label className="field">
              <span className="field__label">
                {mode === 'replace' ? 'NEW WORD' : 'WORD TO INSERT'}
              </span>
              <div className="word-input">
                <span className="word-input__prompt" aria-hidden="true">
                  &gt;
                </span>
                <input
                  ref={inputRef}
                  className="input"
                  value={word}
                  onChange={(event) => setWord(event.target.value)}
                  maxLength={32}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="LETTERS_A-Z_ONLY"
                  aria-label={mode === 'replace' ? 'Replacement word' : 'Word to insert'}
                />
              </div>
            </label>
          )}

          {mode === 'delete' && (
            <div className="delete-target">
              <p className="hud-label">WORD PENDING DELETION</p>
              <p className="delete-target__word">{echo.words[safeWordIndex] ?? '—'}</p>
              <p className="delete-target__warning">
                This removes the word and appends an immutable revision. It cannot be undone,
                only re-edited.
              </p>
            </div>
          )}

          {isAdmin && (
            <label className="field">
              <span className="field__label">AUDIT REASON // REQUIRED</span>
              <input
                className="input"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                maxLength={200}
                placeholder="Why is an admin editing directly?"
              />
            </label>
          )}

          <div className="editor-preview" aria-live="polite">
            <span className="hud-label">PREVIEW // {mode.toUpperCase()}</span>
            <p className="editor-preview__sentence">
              {preview.map((current, index) => (
                <span
                  key={`${index}-${current}`}
                  className={index === (mode === 'insert' ? insertIndex : safeWordIndex) ? 'is-target' : ''}
                >
                  {current}{' '}
                </span>
              ))}
            </p>
          </div>

          {cooldownLocked && (
            <p className="editor-lock">
              COOLDOWN LOCKED // {cooldownRemaining}s remaining. Your draft is preserved.
            </p>
          )}

          {syncNotice && (
            <p className="editor-notice" role="status">
              {syncNotice}
            </p>
          )}

          {error && (
            <p className="form__error" role="alert">
              {error}
            </p>
          )}

          {conflict && (
            <div className="conflict" role="alert">
              <p className="hud-label">LIVE SENTENCE // v{String(conflict.version).padStart(4, '0')}</p>
              <p className="conflict__sentence">{conflict.words.join(' ')}</p>
              <p className="conflict__draft">YOUR DRAFT: {preview.join(' ')}</p>
              <div className="conflict__actions">
                <button className="btn btn--primary btn--sm" type="button" onClick={syncDraft}>
                  SYNC TO v{String(conflict.version).padStart(4, '0')}
                </button>
                <button className="btn btn--ghost btn--sm" type="button" onClick={onClose}>
                  DISCARD DRAFT
                </button>
              </div>
            </div>
          )}
        </div>

        <footer className="terminal-editor__foot">
          <span className="terminal-editor__version">
            v{String(baseVersion).padStart(4, '0')} → v{String(baseVersion + 1).padStart(4, '0')}
          </span>
          <div className="terminal-editor__buttons">
            <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
              CANCEL
            </button>
            <button
              type="submit"
              className="btn btn--primary btn--sm"
              disabled={locked}
              title={cooldownLocked ? 'Cooldown active' : 'Commit this edit'}
            >
              {busy ? 'TRANSMITTING…' : 'EXECUTE'}
            </button>
          </div>
        </footer>
      </form>
    </>
  );
}
