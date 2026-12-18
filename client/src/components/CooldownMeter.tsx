import type { CSSProperties } from 'react';
import { IconClock, IconLock, IconShield } from './icons';

interface CooldownMeterProps {
  remaining: number;
  seconds: number;
  canEdit: boolean;
  suspended?: boolean;
  isAdmin?: boolean;
}

function format(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CooldownMeter({
  remaining,
  seconds,
  canEdit,
  suspended = false,
  isAdmin = false,
}: CooldownMeterProps) {
  if (!canEdit) {
    return (
      <div className="cooldown cooldown--observer">
        <span className="cooldown__icon">
          <IconLock />
        </span>
        <div>
          <p className="hud-label">ACCESS</p>
          <p className="cooldown__text">{suspended ? 'EDITING SUSPENDED' : 'OBSERVER MODE'}</p>
        </div>
      </div>
    );
  }

  if (isAdmin) {
    return (
      <div className="cooldown cooldown--admin">
        <span className="cooldown__icon">
          <IconShield />
        </span>
        <div>
          <p className="hud-label">ADMIN OVERRIDE</p>
          <p className="cooldown__text">COOLDOWN BYPASSED</p>
          <p className="cooldown__sub">MEMBER WINDOW {seconds}s</p>
        </div>
      </div>
    );
  }

  const ratio = seconds > 0 ? Math.min(1, remaining / seconds) : 0;
  const degrees = ratio * 360;
  const style = {
    '--cooldown-angle': `${degrees}deg`,
  } as CSSProperties;

  return (
    <div className={`cooldown ${remaining > 0 ? 'cooldown--locked' : 'cooldown--ready'}`}>
      <div className="cooldown__ring" style={style} aria-hidden="true">
        <span className="cooldown__ring-inner">
          {remaining > 0 ? <IconClock /> : <span className="cooldown__ready">OK</span>}
        </span>
      </div>
      <div>
        <p className="hud-label">{remaining > 0 ? 'EDIT COOLDOWN' : 'CHANNEL OPEN'}</p>
        <p className="cooldown__text" aria-live="polite">
          {remaining > 0 ? `LOCKED ${format(remaining)}` : 'ONE WORD AT A TIME'}
        </p>
        <p className="cooldown__sub">SERVER WINDOW {seconds}s</p>
      </div>
    </div>
  );
}
