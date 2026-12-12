/** Shared display formatting helpers. */

/** "12m", "3h 5m", "2d" — uptime since `since` (epoch ms). */
export function formatUptime(since: number): string {
  const mins = Math.max(0, Math.floor((Date.now() - since) / 60_000));
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ${mins % 60}m`;
  return `${Math.floor(hours / 24)}d`;
}

/** "42", "1.5k", "2.3M" — row counts. */
export function formatRows(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
