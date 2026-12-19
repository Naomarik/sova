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
      for (const part of destructure[1]!.split(",").map((s) => s.trim()).filter(Boolean)) {
        if (part.startsWith("...")) {
          out.push({ whole: true });
          continue;
        }
        // A destructured name: `a`, `a: b`, `a = default`, `"x.y": z`, `"x.y" = default`; quotes stripped, default dropped.
        const key = part.split(/[:=]/)[0]!.trim().replace(/^["'`]|["'`]$/g, "");
        if (key) out.push({ field: key });
      }
    else out.push({ whole: true });
  }
  return out;
}

/**
 * Every local name `text` binds to an imported `name`: its own name and each `as` alias, both when the import takes
 * it twice (`{ x, x as y }`). A text with no import clause naming it (a snippet) binds the name itself.
 */
export function localNamesOf(text: string, name: string): string[] {
  const local: string[] = [];
  let seen = false;
  for (const m of text.matchAll(/\bimport\s+(?:type\s+)?([^'";]*?)\s*from\s*["'][^"']+["']/g)) {
    const braces = /\{([^}]*)\}/.exec(m[1]!);
    if (!braces) continue;
    for (const part of braces[1]!.split(",")) {
      const p = part.trim().replace(/^type\s+/, "");
      if (!p) continue;
      const mm = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(p);
      if (!mm || mm[1] !== name) continue;
      seen = true;
      local.push(mm[2] ?? mm[1]!);
    }
  }
  return seen ? [...new Set(local)] : [name];
}

/** `text` without its import and export clauses, so a name listed there isn't taken for a use handed on. */
function withoutImportExport(text: string): string {
  return text
    .replace(/\bimport\s+(?:type\s+)?[^;]*?\bfrom\s*["'][^"']+["'];?/gs, "")
    .replace(/\bimport\s*["'][^"']+["'];?/g, "")
    .replace(/\bexport\s+(?:type\s+)?\{[^}]*\}(?:\s*from\s*["'][^"']+["'])?;?/gs, "");
}
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The settings a module reads through the readers it takes from the owner (`taken`: the names its imports take, "*"
 * for the whole module): for each reader, every local name the text binds it to (its own name and each `as` alias,
 * localNamesOf) is scanned, and `settingsOf(use)` maps one use of its answer to the setting ids it reads. A local
 * name never called (handed on as a value, or handed on beside its own call), and a reader the text binds no import
 * clause to (a snippet without imports), is read whole; so is the whole module taken (`*`).
 */
export function readsThrough<Id extends string>(text: string, readers: Record<string, (use: Use) => readonly Id[]>, taken: readonly string[]): Id[] {
  const out = new Set<Id>();
  for (const [name, settingsOf] of Object.entries(readers)) {
    if (!taken.includes(name) && !taken.includes("*")) continue;
    if (taken.includes("*")) {
      for (const id of settingsOf({ whole: true })) out.add(id);
      continue;
    }
    const bare = withoutImportExport(text);
    for (const local of localNamesOf(text, name)) {
      const uses = [...usesOf(text, local)];
      const handedOn = new RegExp(`(^|[^\\w.$])${escapeRe(local)}(?!\\s*\\()`).test(bare);
      if (handedOn || uses.length === 0) uses.push({ whole: true });
      for (const use of uses) for (const id of settingsOf(use)) out.add(id);
    }
  }
  return [...out].sort();
}
