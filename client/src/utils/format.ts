export function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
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

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString([], { year: 'numeric', month: 'short', day: '2-digit' });
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function truncateWords(words: string[], max = 12): string {
  if (words.length <= max) return words.join(' ');
  return `${words.slice(0, max).join(' ')} …`;
}

export function humanizeAction(action: string): string {
  return action
    .split(/[._]/)
    .map((part) => part.toUpperCase())
    .join(' / ');
}

export function statusLabel(status: string): string {
  return status.toUpperCase();
}
