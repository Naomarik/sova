// What a caller takes off a read point's answer (rule R3, server/settings-proof/read-point-*.test.ts): each call of a
// reader in a module's text, and the part of its answer the call site uses. A read-point test maps each use to the
// settings it reads, so a module declared for one setting of a store that starts reading another is caught. Test-side
// only.

/** What one call site takes: a property (`f().size`), an id (`f()["x.y"]`), destructured names, or the whole answer. */
export type Use = { whole: true } | { field: string };

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** The index just past the bracket that closes the one at `at`, skipping strings. */
function closeOf(text: string, at: number): number {
  const stack: string[] = [];
  for (let i = at; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
      continue;
    }
    if (OPEN[c]) stack.push(OPEN[c]!);
    else if (c === stack.at(-1)) {
      stack.pop();
      if (stack.length === 0) return i + 1;
    }
  }
  return text.length;
}

/**
 * Every use of `name`'s answer in `text`: each call `name(…)` (not a definition, not a method of another object),
 * then what follows it: `.field` / `?.field`, `["field"]`, or a destructuring `const { a, b: c } = [await] name(…)`.
 * Anything else (kept in a variable, handed on, returned, spread) is the whole answer: every setting it holds.
 */
export function usesOf(text: string, name: string): Use[] {
  const out: Use[] = [];
  for (const m of text.matchAll(new RegExp(`(^|[^\\w.$])${name}\\s*\\(`, "g"))) {
    const start = m.index! + m[1]!.length;
    const before = text.slice(Math.max(0, start - 300), start);
    if (/\bfunction\s*$/.test(before)) continue;
    const end = closeOf(text, start + m[0]!.length - m[1]!.length - 1);
    const after = text.slice(end);
    const prop = /^\s*\??\.\s*([A-Za-z_$][\w$]*)/.exec(after);
    const index = /^\s*\??\.?\[\s*["'`]([^"'`]+)["'`]\s*\]/.exec(after);
    const destructure = /\{([^{}]*)\}\s*=\s*(?:await\s+)?$/.exec(before);
    if (prop) out.push({ field: prop[1]! });
    else if (index) out.push({ field: index[1]! });
    else if (destructure)
      for (const n of destructure[1]!.split(",").map((s) => s.trim().split(/\s*:\s*/)[0]!).filter(Boolean)) out.push(n.startsWith("...") ? { whole: true } : { field: n });
    else out.push({ whole: true });
  }
  return out;
}

/**
 * The settings a module reads through the readers it takes from the owner (`taken`: the names its imports take, "*"
 * for the whole module): for each reader, `settingsOf(use)` maps one use of its answer to the setting ids it reads. A
 * reader taken but never called under its own name (renamed on import, handed on as a value, the whole module taken)
 * is read whole.
 */
export function readsThrough<Id extends string>(text: string, readers: Record<string, (use: Use) => readonly Id[]>, taken: readonly string[]): Id[] {
  const out = new Set<Id>();
  for (const [name, settingsOf] of Object.entries(readers)) {
    if (!taken.includes(name) && !taken.includes("*")) continue;
    const uses = usesOf(text, name);
    for (const use of uses.length > 0 && !taken.includes("*") ? uses : [{ whole: true } as const]) for (const id of settingsOf(use)) out.add(id);
  }
  return [...out].sort();
}
