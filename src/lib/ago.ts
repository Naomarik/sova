/** "just now", "5 minutes ago", "2 hours ago", "3 days ago". */
export function agoWords(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return "just now";
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"} ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return unit(m, "minute");
  const h = Math.floor(m / 60);
  if (h < 24) return unit(h, "hour");
  return unit(Math.floor(h / 24), "day");
}

/** How long a model the check added carries its New mark (the server's NEW_FOR_MS). */
export const NEW_FOR_MS = 7 * 24 * 60 * 60 * 1000;
