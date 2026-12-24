/**
 * Extensions' own actions (§app.commands/extension-commands): the optional `commands` key of an
 * extensions.json entry, read by the command line itself from the file, and by the server for what
 * GET /api/extensions says each extension offers (shared/extension-offers.ts): one rule for both.
 * Pure and import-free but for types (the command line loads it through Node's type stripping:
 * erasable syntax only).
 *
 * Every id is `ext.<extension id>.<name>`, so an extension can never name, replace or shadow a core
 * entry (core ids never start with `ext.`; shared/commands-catalog.test.ts). Running one is a POST to
 * the extension's own backend through Sova's existing proxy, which strips Sova's token.
 */
import type { CommandEntry, CommandParam, ParamType } from "./commands-catalog.ts";

/** The server's own id rule (server/extensions.ts EXTENSION_ID_RE); the server still decides
    whether an entry is installed: an id it dropped answers 404 through the proxy. */
const EXT_ID_RE = /^[A-Za-z0-9._-]+$/;
export const EXT_COMMAND_NAME_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const PARAM_NAME_RE = /^[a-z][a-z0-9-]{0,31}$/;
/** The command line's own options: a param may not take one of these names. */
const RESERVED_PARAMS = new Set(["url", "json", "session", "events", "help"]);
export const LABEL_MAX = 48;
export const SUMMARY_MAX = 200;
/** Declared commands past this many are never read. */
export const COMMANDS_MAX = 32;
const PARAMS_MAX = 16;

const TYPES: Record<string, ParamType> = { string: "string", number: "number", integer: "integer", boolean: "boolean", array: "list", object: "json" };

export interface ExtCommandEntry extends CommandEntry {
  /** The extension's id, as installed. */
  extension: string;
}

const plain = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Why a declared command is left out, or null when it is valid: the one rule, in words for its author. */
export function extCommandProblem(raw: unknown): string | null {
  if (!isObject(raw)) return "it must be an object";
  if (typeof raw.name !== "string" || !EXT_COMMAND_NAME_RE.test(raw.name)) return "its name must be 1 to 48 lower-case letters, digits and dashes, starting with a letter or digit";
  if (!plain(raw.label, LABEL_MAX)) return `its label must be one line of at most ${LABEL_MAX} characters`;
  if (raw.summary !== undefined && !plain(raw.summary, SUMMARY_MAX)) return `its summary must be one line of at most ${SUMMARY_MAX} characters`;
  if (raw.params === undefined) return null;
  if (!isObject(raw.params)) return "its params must be an object, a definition for each name";
  const entries = Object.entries(raw.params);
  if (entries.length > PARAMS_MAX) return `it may have at most ${PARAMS_MAX} parameters`;
  for (const [i, [name, d]] of entries.entries()) {
    if (RESERVED_PARAMS.has(name)) return `its parameter can't be named ${name}: ${[...RESERVED_PARAMS].join(", ").replace(/, (\w+)$/, " and $1")} are the command line's own`;
    if (!PARAM_NAME_RE.test(name)) return `its parameter ${i + 1} must be named with 1 to 32 lower-case letters, digits and dashes, starting with a letter`;
    if (!isObject(d) || typeof d.type !== "string" || !TYPES[d.type]) return `its parameter ${name} needs a type: ${Object.keys(TYPES).join(", ")}`;
    if (d.description !== undefined && !plain(d.description, SUMMARY_MAX)) return `its parameter ${name}'s description must be one line of at most ${SUMMARY_MAX} characters`;
    if (d.required !== undefined && typeof d.required !== "boolean") return `its parameter ${name}'s required must be true or false`;
  }
  return null;
}

/** The commands extCommandsFrom leaves out among those it reads, by their place in the list, and why. */
export function extCommandsLeftOut(commands: unknown): { at: number; why: string }[] {
  if (!Array.isArray(commands)) return [];
  const names = new Set<string>();
  return commands.slice(0, COMMANDS_MAX).flatMap((c: unknown, at) => {
    const why = extCommandProblem(c) ?? (names.has((c as { name: string }).name) ? "an earlier one has its name" : null);
    if (why === null) names.add((c as { name: string }).name);
    return why === null ? [] : [{ at, why }];
  });
}

/** One declared command → an entry, or null when it isn't valid (it is left out alone). */
export function extCommand(extId: string, raw: unknown): ExtCommandEntry | null {
  if (extCommandProblem(raw) !== null) return null;
  const r = raw as { name: string; label: string; summary?: string; params?: Record<string, { type: string; description?: string; required?: boolean }> };
  const params: Record<string, CommandParam> = {};
  for (const [name, d] of Object.entries(r.params ?? {})) params[name] = { type: TYPES[d.type]!, description: d.description ?? "", in: "body", ...(d.required === true ? { required: true } : {}) };
  return {
    id: `ext.${extId}.${r.name}`,
    extension: extId,
    label: r.label.trim(),
    summary: r.summary?.trim() ?? "",
    effect: "changes",
    params,
    route: { method: "POST", path: `/ext/${extId}/api/commands/${r.name}` },
    sessionKey: null,
    sessionFile: "never",
    meshNeed: "full",
  };
}

/** A command's `description` for a model (ext-contract-v1.18): at most this many characters. */
export const DESCRIPTION_MAX = 1000;

/** What a command declares for the Overseer (ext-contract-v1.18, §app.overseer/extension-commands). */
export interface ExtOverseerKeys {
  /** `overseer: true`: the Overseer may run it while its extension is running (nothing to switch on). */
  overseer?: true;
  /** Text for a model, 1–DESCRIPTION_MAX characters; line breaks allowed, no other control character. */
  description?: string;
  /** `job: true`: running it starts a job the extension reports on (202 {job: {id}}). */
  job?: true;
  /** The keys left out for a bad value (each alone; the command always stays). */
  dropped: string[];
}

/** One declared command's v1.18 keys, each read on its own: a bad value leaves out only that key.
    Absent keys are absent; nothing here can drop the command (extCommand decides that). */
export function extOverseerKeys(raw: unknown): ExtOverseerKeys {
  const out: ExtOverseerKeys = { dropped: [] };
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (r.overseer !== undefined) {
    if (r.overseer === true) out.overseer = true;
    else if (r.overseer !== false) out.dropped.push("overseer");
  }
  if (r.job !== undefined) {
    if (r.job === true) out.job = true;
    else if (r.job !== false) out.dropped.push("job");
  }
  if (r.description !== undefined) {
    const d = r.description;
    if (typeof d === "string" && d.trim().length > 0 && d.length <= DESCRIPTION_MAX && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(d)) out.description = d.trim();
    else out.dropped.push("description");
  }
  return out;
}

/** Every valid extension command in an extensions.json document, in manifest order. An entry
    with a bad id, a second entry with a taken id, a bad command and a second command with a taken
    name are each left out alone. Anything that isn't `{version: 1, extensions: [...]}` is none. */
export function extCommandsOf(doc: unknown): ExtCommandEntry[] {
  const d = doc as { version?: unknown; extensions?: unknown } | null;
  if (!d || typeof d !== "object" || d.version !== 1 || !Array.isArray(d.extensions)) return [];
  const out: ExtCommandEntry[] = [];
  const ids = new Set<string>();
  for (const raw of d.extensions) {
    const e = raw as { id?: unknown; commands?: unknown } | null;
    if (!e || typeof e !== "object" || typeof e.id !== "string" || !EXT_ID_RE.test(e.id) || e.id === "." || e.id === "..") continue;
    if (ids.has(e.id)) continue;
    ids.add(e.id);
    out.push(...extCommandsFrom(e.id, e.commands));
  }
  return out;
}

/** One entry's `commands` value → its valid commands, in order: the first COMMANDS_MAX read, a bad
    one and a second one with a taken name left out alone. Anything but an array is none. */
export function extCommandsFrom(extId: string, commands: unknown): ExtCommandEntry[] {
  if (!Array.isArray(commands)) return [];
  const out: ExtCommandEntry[] = [];
  const names = new Set<string>();
  for (const c of commands.slice(0, COMMANDS_MAX)) {
    const entry = extCommand(extId, c);
    if (!entry) continue;
    const name = entry.id.slice(`ext.${extId}.`.length);
    if (names.has(name)) continue;
    names.add(name);
    out.push(entry);
  }
  return out;
}
