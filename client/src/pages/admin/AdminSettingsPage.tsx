import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../../api/client';
import { IconCheck, IconShield, IconWarning } from '../../components/icons';
import { useEcho } from '../../state/EchoContext';
import { useToast } from '../../state/ToastContext';
import type { Settings } from '../../types';

export function AdminSettingsPage() {
  const { refresh } = useEcho();
  const { notify } = useToast();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [cooldown, setCooldown] = useState('300');
  const [blockedText, setBlockedText] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api.admin
      .settings()
      .then((response) => {
        if (!alive) return;
        setSettings(response.settings);
        setCooldown(String(response.settings.cooldownSeconds));
        setBlockedText(response.settings.blockedWords.join(', '));
      })
      .catch((caught) => {
        if (alive) setError(caught instanceof ApiError ? caught.message : 'Could not load settings.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const onSubmit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setError(null);
    const cooldownValue = Number(cooldown);
    if (!Number.isInteger(cooldownValue) || cooldownValue < 0 || cooldownValue > 86400) {
      setError('Cooldown must be a whole number between 0 and 86400 seconds.');
      return;
    }
    const words = blockedText
      .split(/[\s,]+/)
      .map((word) => word.trim().toUpperCase())
      .filter(Boolean);
    if (words.length > 200) {
      setError('At most 200 blocked words are allowed.');
      return;
    }
    if (words.some((word) => !/^[A-Z]{1,32}$/.test(word))) {
      setError('Blocked words must be ASCII letters only (1–32 letters each).');
      return;
    }

    setBusy(true);
    try {
      const response = await api.admin.updateSettings({
        cooldownSeconds: cooldownValue,
        blockedWords: words,
      });
      setSettings(response.settings);
      setBlockedText(response.settings.blockedWords.join(', '));
      notify('CONFIG COMMITTED // cooldown and filter updated', 'success');
      await refresh().catch(() => {});
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not save settings.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="admin-page">
        <p className="hud-label">LOADING CONFIGURATION…</p>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <header className="admin-head">
        <div>
          <p className="page-head__eyebrow">ROOT CONTROL // CONFIGURATION</p>
          <h1 className="admin-head__title">ECHO CONFIG</h1>
        </div>
        <span className="mono-chip">RUNTIME SETTINGS</span>
      </header>

      <div className="admin-grid">
        <section className="admin-panel">
          <div className="admin-panel__head">
            <h2>EDIT COOLDOWN</h2>
            {settings && <span className="mono-chip">{settings.cooldownSeconds}s ACTIVE</span>}
          </div>
          <form className="form" onSubmit={onSubmit}>
            <label className="field">
              <span className="field__label">SECONDS BETWEEN ACCEPTED MEMBER EDITS</span>
              <input
                className="input"
                type="number"
                min={0}
                max={86400}
                step={1}
                value={cooldown}
                onChange={(event) => setCooldown(event.target.value)}
              />
              <span className="field__hint">
                0 disables the cooldown. The default is 300 seconds. Changes apply immediately to
                every client.
              </span>
            </label>

            <label className="field">
              <span className="field__label">BLOCKED WORDS // COMMA OR SPACE SEPARATED</span>
              <textarea
                className="input textarea textarea--code"
                value={blockedText}
                onChange={(event) => setBlockedText(event.target.value)}
                rows={6}
                spellCheck={false}
                placeholder="FUCK, SHIT, BITCH"
              />
              <span className="field__hint">
                Case-insensitive exact-word filter for member edits. Admins bypass the filter but
                every bypass is audited.
              </span>
            </label>

            {error && <p className="form__error" role="alert">{error}</p>}

            <button className="btn btn--primary" type="submit" disabled={busy}>
              {busy ? 'COMMITTING…' : 'COMMIT CONFIG'}
            </button>
            <p className="form__hint">
              <IconShield /> Configuration changes are written to the audit log.
            </p>
          </form>
        </section>

        <section className="admin-panel">
          <div className="admin-panel__head">
            <h2>ACTIVE CONFIGURATION</h2>
          </div>
          {settings ? (
            <dl className="config-list">
              <div>
                <dt>COOLDOWN</dt>
                <dd>{settings.cooldownSeconds} seconds</dd>
              </div>
              <div>
                <dt>BLOCKED WORDS</dt>
                <dd>{settings.blockedWords.length}</dd>
              </div>
              <div>
                <dt>WORD FILTER</dt>
                <dd>{settings.blockedWords.length > 0 ? 'ARMED' : 'EMPTY'}</dd>
              </div>
              <div>
                <dt>APPLIES TO</dt>
                <dd>MEMBER EDITS</dd>
              </div>
            </dl>
          ) : (
            <p>{error ?? 'Settings unavailable.'}</p>
          )}
          {settings && settings.blockedWords.length > 0 && (
            <div className="blocked-preview">
              {settings.blockedWords.map((word) => (
                <span className="mono-chip" key={word}>{word}</span>
              ))}
            </div>
          )}
          <p className="form__hint">
            <IconWarning /> Cooldown is enforced inside the same transaction as the edit, so
            changing it cannot race an in-flight mutation.
          </p>
        </section>
      </div>

      <section className="admin-panel">
        <div className="admin-panel__head">
          <h2>WHAT THIS DOES NOT CHANGE</h2>
        </div>
        <ul className="rule-list">
          <li><IconCheck /> Already-recorded revisions remain immutable and public.</li>
          <li><IconCheck /> Admin direct edits and reverts remain cooldown-free and audited.</li>
          <li><IconCheck /> Archived seasons are never reopened or altered.</li>
          <li><IconCheck /> The word filter never rewrites content silently; it rejects the edit.</li>
        </ul>
      </section>
    </div>
  );
}
