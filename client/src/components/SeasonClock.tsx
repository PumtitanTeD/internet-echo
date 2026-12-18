import { useEffect, useState } from 'react';

function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) return `${days}D ${String(hours).padStart(2, '0')}H ${String(minutes).padStart(2, '0')}M`;
  if (hours > 0) return `${String(hours).padStart(2, '0')}H ${String(minutes).padStart(2, '0')}M ${String(seconds).padStart(2, '0')}S`;
  return `${String(minutes).padStart(2, '0')}M ${String(seconds).padStart(2, '0')}S`;
}

export function SeasonClock({ endsAt, prefix = 'ENDS IN' }: { endsAt: string; prefix?: string }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const diff = Date.parse(endsAt) - now;
  return (
    <span className={`season-clock ${diff <= 0 ? 'season-clock--ended' : ''}`}>
      <span className="season-clock__prefix">{diff <= 0 ? 'WINDOW CLOSED' : prefix}</span>{' '}
      {diff > 0 ? formatRemaining(diff) : '00M 00S'}
    </span>
  );
}
