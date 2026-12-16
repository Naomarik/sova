// Next and previous session (Alt+↓/↑, and j/k once bound; commands/keys): the step through the sessions list.
// Pure, so the unit tier covers it.

/**
 * The entry one step from `current` in `order` (`dir` 1: next, -1: previous), or null at either end
 * (no wrap: a held key stops at the last row). With `current` not in the list, next is the first and
 * previous the last. A repeated entry counts at its first place.
 */
export function stepSession(order: readonly string[], current: string | null, dir: 1 | -1): string | null {
  const list = [...new Set(order)];
  if (!list.length) return null;
  const at = current === null ? -1 : list.indexOf(current);
  if (at < 0) return dir === 1 ? list[0]! : list[list.length - 1]!;
  return list[at + dir] ?? null;
}
