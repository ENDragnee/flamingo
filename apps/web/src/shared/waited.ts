/** How long something has waited: "just now", "5 min ago", "1 h 20 min ago". */
export function waitedFor(since: string, now: number): string {
  // The device's clock may be behind the server's.
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""} ago`;
}
