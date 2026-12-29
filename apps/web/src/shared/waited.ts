/** A duration in minutes and hours: "5 min", "1 h 20 min". `null` under a minute. */
function duration(since: string, now: number): string | null {
  // The device's clock may be behind the server's.
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (minutes < 1) return null;
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

/** How long something has waited: "just now", "5 min ago", "1 h 20 min ago". */
export function waitedFor(since: string, now: number): string {
  const waited = duration(since, now);
  return waited ? `${waited} ago` : "just now";
}

/** How long a tab has been open: "just opened", "open for 5 h". */
export function openFor(since: string, now: number): string {
  const open = duration(since, now);
  return open ? `open for ${open}` : "just opened";
}
