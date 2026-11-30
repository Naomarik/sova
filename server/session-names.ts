import { join } from "node:path";
import { stateRoot } from "./state-root";
import { readStore, writeStoreAtomic, type StoreParse } from "./state-file";
import { splitOut, withHome } from "./chat-homes/records";
import type { SessionSummary } from "../shared/protocol";

/**
 * How the Overseer names a session for the user (§app.overseer/session-names), and the aliases the
 * user gives sessions through it. A first-message title rarely names the work, so a name is
 * summary-first: the alias, else a title someone set (the user, the Overseer, Sova's auto-title),
 * else the one-line summary, else the title.
 *
 * Aliases are Sova's own data (`<stateRoot>/session-aliases.json`, keyed by session id), never
 * written into a session file.
 */

export const ALIAS_MAX = 40;
const NAME_MAX = 80;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** The session's name, summary-first. Pure. */
export function sessionName(s: Pick<SessionSummary, "title"> & Partial<Pick<SessionSummary, "titleBy" | "outlineGist" | "outlineNow" | "fixedName">>, alias?: string | null): string {
  // A chat Sova names itself (shared/fixed-names.ts) is called that, whatever alias it was given before.
  if (s.fixedName && s.title.trim()) return cut(oneLine(s.title), NAME_MAX);
  if (alias?.trim()) return oneLine(alias);
  if (s.titleBy && s.title.trim()) return cut(oneLine(s.title), NAME_MAX);
  const summary = oneLine(s.outlineGist ?? s.outlineNow ?? "");
  if (summary) return cut(summary, NAME_MAX);
  return cut(oneLine(s.title), NAME_MAX) || "Untitled session";
}

// ---- the alias store ------------------------------------------------------------------------------

const file = () => join(stateRoot(), "session-aliases.json");

/** An alias the store keeps, or null: one line, 1–40 characters, no control characters. */
export function cleanAlias(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = oneLine(raw);
  if (!t || t.length > ALIAS_MAX || /[\u0000-\u001f\u007f]/.test(t)) return null;
  return t;
}

/** A chat with a home keeps its alias in `<home>/chat/meta.json` (server/chat-homes/records.ts). */
const FIELD = "session-aliases.json#aliases";

/** id → alias. Missing, damaged (kept aside), newer or unreadable: none. Read fresh each call (a small file; the tools are rare). */
export function readAliases(path = file()): Record<string, string> {
  return withHome(readAliasFile(path), "meta", FIELD);
}

const ALIASES_VERSION = 1;

/** `{version: 1, aliases}`: a higher version is a newer Sova's (writes refused), another shape damaged; a bad alias is skipped and counted. */
export function parseAliases(v: unknown): StoreParse<Record<string, string>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, why: "not an object" };
  const r = v as Record<string, unknown>;
  if (typeof r.version === "number" && r.version > ALIASES_VERSION) return { ok: false, newer: true, why: `version ${r.version}; this Sova reads ${ALIASES_VERSION}` };
  if (r.version !== undefined && r.version !== ALIASES_VERSION) return { ok: false, why: "its version is not one this Sova wrote" };
  const aliases = r.aliases ?? {};
  if (!aliases || typeof aliases !== "object" || Array.isArray(aliases)) return { ok: false, why: "aliases is not an object" };
  const out: Record<string, string> = {};
  let dropped = 0;
  for (const [id, a] of Object.entries(aliases as Record<string, unknown>)) {
    const clean = cleanAlias(a);
    if (clean) out[id] = clean;
    else dropped++;
  }
  return { ok: true, value: out, dropped };
}

function readAliasFile(path: string): Record<string, string> {
  const r = readStore(path, parseAliases, { label: "session aliases" });
  return r.state === "ok" ? r.value : {};
}

/** The session id an alias names (case-insensitive, exact), or null. */
export function idOfAlias(alias: string, aliases = readAliases()): string | null {
  const want = oneLine(alias).toLowerCase();
  if (!want) return null;
  for (const [id, a] of Object.entries(aliases)) if (a.toLowerCase() === want) return id;
  return null;
}

/**
 * Set (or with "" clear) a session's alias. Returns the refusal sentence, or null when done. An
 * alias another session holds is refused.
 */
export function setAlias(id: string, raw: string, path = file()): string | null {
  const aliases = readAliases(path);
  if (raw.trim() === "") {
    delete aliases[id];
  } else {
    const clean = cleanAlias(raw);
    if (!clean) return `An alias is one line of 1 to ${ALIAS_MAX} characters.`;
    const holder = idOfAlias(clean, aliases);
    if (holder && holder !== id) return `The alias "${clean}" already names session ${holder}; pick another, or clear that one first.`;
    aliases[id] = clean;
  }
  // A failed save throws (the home's write, or the file refused by server/state-file.ts): nothing was set.
  const { legacy, legacyChanged } = splitOut(aliases, "meta", FIELD, { only: id });
  if (!legacyChanged) return null;
  writeStoreAtomic(path, `${JSON.stringify({ version: ALIASES_VERSION, aliases: legacy })}\n`);
  return null;
}
