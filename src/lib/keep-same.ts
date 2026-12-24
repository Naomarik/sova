/** `now`, with every part of it that says what the same part of `was` said being that very part, and `was` itself when all
    of it does. So an answer read again that changed nothing is, to a signal, no change. JSON values only; lists by place. */
export function keepSame<T>(was: unknown, now: T): T {
  if (Object.is(was, now)) return now;
  if (Array.isArray(now)) {
    if (!Array.isArray(was)) return now;
    const kept = now.map((x, i) => (i < was.length ? keepSame(was[i], x) : x));
    return (was.length === kept.length && kept.every((x, i) => Object.is(x, was[i])) ? was : kept) as T;
  }
  if (!now || typeof now !== "object" || !was || typeof was !== "object" || Array.isArray(was)) return now;
  const before = was as Record<string, unknown>;
  const kept = Object.fromEntries(Object.entries(now).map(([k, x]) => [k, Object.hasOwn(before, k) ? keepSame(before[k], x) : x]));
  const keys = Object.keys(kept);
  return (Object.keys(before).length === keys.length && keys.every((k) => Object.hasOwn(before, k) && Object.is(kept[k], before[k])) ? was : kept) as T;
}
