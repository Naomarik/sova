import type { SubagentProfile } from "../../shared/subagent-profiles";
import type { DelegateBackendId, WorkerChoice } from "../../shared/protocol";
import { DEFAULT_LIMITS, KEEPS_OWN_MODEL, LIMIT_KEYS, LIMIT_LABEL, type ProfileLimits, OFF_KEY, type JoinedProfile, type Profile, type ProfileStarts, type ThinkingLevel } from "../../shared/profiles";
import { check, type FieldCheck, type WholeRule } from "../../shared/form-rules";
import { builtinGroup } from "./profile-switch";
import { TEAM_NUMBERS, TEAM_RULES, type TeamNumberField } from "../../shared/subagent-limits";
import { PROFILE_LABEL_RULE, PROFILE_NAME_OFF, PROFILE_NAME_TAKEN, PROFILE_READ_RULE } from "../../shared/profile-limits";
import { profilesFields } from "./subagent-profiles-draft";
import { claudeModelName } from "./format";
import { fireworksModelName } from "../../shared/fireworks";

/**
 * Settings → Profiles' rules, apart from its markup (§app.settings-dialog/profiles,
 * §app.settings-dialog/profile-editor): the draft of your own profiles (both halves, joined by
 * link), the list's groups, Set All To, the footprint of an edited profile, "Also used by", and what
 * Save waits for. Pure: the store and the screen import it; the tests drive it.
 */

/** A profile's Models part beyond the chat's own model: a library profile less its id and name. */
export type Helpers = Omit<SubagentProfile, "id" | "name">;
/** A profile's When a Chat Starts part: the session profile less its name, model, effort and link. */
export type Starts = ProfileStarts;
export { OFF_KEY };

/** One of yours as the draft holds it. */
export interface DraftRow {
  /** The joined key once saved ("user:<id>", "library:<id>"); "new:<n>" until Save Changes. */
  key: string;
  name: string;
  /** null: no session half yet (a library profile no session profile links). */
  starts: Starts | null;
  /** The chat's own model ref and effort; null = keeps the chat's own (an effort: the model's default).
      "" = no effort chosen yet (Set All To blanked one the new model doesn't take): Save waits. */
  model: string | null;
  thinking: ThinkingLevel | "" | null;
  /** The helper half it links, a key of `library`; null = no helpers (this computer's default's). */
  lib: string | null;
}

/** The Profiles form's draft: your profiles, the library halves they link, and this computer's default. */
export interface ProfilesDraft {
  /** A joined key, or OFF_KEY. */
  default: string;
  rows: DraftRow[];
  /** Library halves by id ("new:<n>" for one not saved yet). */
  library: Record<string, Helpers>;
}

/** The joined row as the listing sends it. */
export type JoinedRowWire = JoinedProfile;

export const isNewKey = (key: string): boolean => key.startsWith("new:");
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** JSON with every object's keys sorted, so two drafts saying the same thing compare equal whatever order a field was set in. */
export function canonical(v: unknown): string {
  return JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]])) : x,
  );
}

export const helpersOf = (p: SubagentProfile): Helpers => {
  const { id: _id, name: _name, ...rest } = clone(p);
  return rest;
};
export const startsOf = (p: Profile): Starts => {
  const s: Starts = { icon: p.icon, description: p.description, remove: [...p.remove], grant: [...p.grant], singleton: p.singleton, limits: { ...p.limits }, overseerMayStart: p.overseerMayStart };
  if (p.mode === "normal" || p.mode === "delegate") s.mode = p.mode;
  if (p.minorModes !== undefined) s.minorModes = [...p.minorModes];
  if (p.firstMessage !== undefined) s.firstMessage = p.firstMessage;
  return s;
};
/** A new profile's When a Chat Starts: nothing removed or granted, the session defaults. */
export const plainStarts = (): Starts => ({ icon: "grid", description: "", remove: [], grant: [], singleton: false, limits: { ...DEFAULT_LIMITS }, overseerMayStart: false });

/** The draft of what's saved: every one of yours, and each library half once (`builtins`: the shipped profiles too). */
function draftRows(rows: readonly JoinedRowWire[], defaultKey: string, builtins: boolean): ProfilesDraft {
  const out: ProfilesDraft = { default: defaultKey, rows: [], library: {} };
  for (const r of rows) {
    if (r.kind === "off") continue;
    if (r.group === "builtin") {
      if (!builtins || r.key === OFF_KEY) continue;
    } else if (r.group !== "yours") continue;
    const lib = r.library ? (r.libraryId ?? r.library.id) : null;
    if (r.library && lib && !out.library[lib]) out.library[lib] = helpersOf(r.library);
    out.rows.push({
      key: r.key,
      name: r.name,
      starts: r.session ? startsOf(r.session) : null,
      model: r.session?.model ?? null,
      thinking: r.session?.thinking ?? null,
      lib,
    });
  }
  return out;
}
export const draftOf = (rows: readonly JoinedRowWire[], defaultKey: string): ProfilesDraft => draftRows(rows, defaultKey, false);
/**
 * The draft the Profiles editor works over: every one of yours, then each built-in profile Sova ships (its session and
 * helper halves as read), each library half once. A built-in's first change is an edit of its draft row; saving it
 * makes a copy of yours in its place (a profile of yours with the built-in's name replaces it).
 */
export const editableDraftOf = (rows: readonly JoinedRowWire[], defaultKey: string): ProfilesDraft => draftRows(rows, defaultKey, true);

/** "Also used by {name}" for the profiles sharing `row`'s library half (§design.copy-deck/profiles), or null. */
export function alsoUsedBy(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `Also used by ${names[0]}`;
  if (names.length === 2) return `Also used by ${names[0]} and ${names[1]}`;
  return `Also used by ${names[0]} and ${names.length - 1} others`;
}

/** The other profiles linking `row`'s library half: yours in the draft, then the project's that link it. */
export function sharersOf(d: ProfilesDraft, key: string, others: readonly JoinedRowWire[] = []): string[] {
  const row = d.rows.find((r) => r.key === key);
  if (!row?.lib) return [];
  const mine = d.rows.filter((r) => r.key !== key && r.lib === row.lib).map((r) => r.name);
  const theirs = others.filter((r) => r.group === "project" && r.libraryId === row.lib).map((r) => r.name);
  return [...mine, ...theirs];
}

/** The helper roles that hold a model, in the editor's order. */
function helperChoices(h: Helpers): WorkerChoice[] {
  const out: WorkerChoice[] = [];
  for (const k of ["planning", "investigation", "routine", "complex"] as const) if (h.delegate[k]) out.push(h.delegate[k].primary);
  if (h.teams) out.push(h.teams.coordinator.primary as WorkerChoice, h.teams.monitor.primary as WorkerChoice);
  if (h.specWriter) out.push(h.specWriter.primary);
  if (h.reviewer) out.push(h.reviewer.primary);
  return out;
}

/** A model's shortest readable form: a Claude model by its catalog name, a Fireworks model by its own, else its id without the provider. */
const footprintModel = (model: string): string => claudeModelName(model) ?? fireworksModelName(model) ?? (model.includes("/") ? model.slice(model.lastIndexOf("/") + 1) : model);
/** A model ref's shortest name: a Claude model by its catalog name, else its id without the provider. */
const short = (ref: string): string => footprintModel(ref.startsWith(`${CLAUDE_PROVIDER}/`) ? ref.slice(CLAUDE_PROVIDER.length + 1) : ref);

/** The footprint of a draft row (§chat.profiles/joined): its distinct models, the chat's own first, at most 3 then "+N". */
export function footprintOfDraft(row: DraftRow, helpers: Helpers | undefined): string {
  const names: string[] = [];
  const add = (m: string | null | undefined) => {
    if (!m) return;
    const n = short(m);
    if (!names.includes(n)) names.push(n);
  };
  add(row.model);
  if (helpers) for (const c of helperChoices(helpers)) add(c.model);
  if (names.length === 0) return KEEPS_OWN_MODEL;
  return names.length > 3 ? `${names.slice(0, 3).join(" + ")} +${names.length - 3}` : names.join(" + ");
}

export type ListGroup = "yours" | "project" | "builtin";
export interface ListRow {
  key: string;
  name: string;
  footprint: string;
  group: ListGroup;
  isDefault: boolean;
  needsApproval: boolean;
  hidden: boolean;
  /** Not saved yet (a new profile): Hide waits for Save. */
  unsaved: boolean;
  /** The profile in effect for the chat Settings was opened from: its "This chat" chip. */
  thisChat: boolean;
  /** One of yours in a built-in one's place, saved or still a draft (§chat.subagent-profiles/edited-builtin): listed
      under Built in where the built-in was, with a Yours chip, and Reset to Defaults in Delete's place. */
  editedBuiltin: boolean;
  wire?: JoinedRowWire;
}

/**
 * The list beside the editor: Yours (the draft's, in its order, a new one last), This project, then
 * Built in (the profiles Sova ships for the accounts connected here). A saved row unchanged in the
 * draft keeps the server's footprint. `thisChat`: the key of the profile in effect for the chat
 * (a `library:<id>` key no row has names helpers in effect: the row whose helpers they are, see chatRowKey)
 * Settings was opened from (none: no chip anywhere). An edited built-in one (a row of yours in a built-in one's place,
 * or `copies`' draft copy of one: built-in key → draft key) is listed under Built in, in the built-in one's place,
 * which it hides.
 */
export function listGroups(
  d: ProfilesDraft,
  wire: readonly JoinedRowWire[],
  saved: ProfilesDraft | null,
  chatKey: string | null = null,
  copies: Readonly<Record<string, string>> = {},
): Record<ListGroup, ListRow[]> {
  /** Each draft copy's key → the built-in key it takes the place of. */
  const copyOf = new Map(Object.entries(copies).filter(([, k]) => d.rows.some((r) => r.key === k)).map(([b, k]) => [k, b]));
  const thisChat = chatRowKey(chatKey, wire);
  const byKey = new Map(wire.map((w) => [w.key, w]));
  const savedRow = (key: string) => saved?.rows.find((r) => r.key === key);
  /** A draft row as its saved self said: same row, same library half. */
  const sameRow = (r: (typeof d.rows)[number]) => {
    const s = savedRow(r.key);
    return !!s && canonical(s) === canonical(r) && canonical(r.lib ? saved?.library[r.lib] : null) === canonical(r.lib ? d.library[r.lib] : null);
  };
  // A built-in row still as it was read stays listed from the server; a changed one is yours, in its place under Built in.
  const editedBuiltinIds = new Set<string>();
  const mine: ListRow[] = [];
  for (const r of d.rows) {
    const w = byKey.get(r.key);
    if (w?.group === "builtin") {
      if (sameRow(r)) continue;
      editedBuiltinIds.add(r.key);
    }
    const s = savedRow(r.key);
    const same = !!w && !!s && canonical(s) === canonical(r) && canonical(r.lib ? saved?.library[r.lib] : null) === canonical(r.lib ? d.library[r.lib] : null);
    const editedBuiltin = !!w?.replaces || copyOf.has(r.key) || editedBuiltinIds.has(r.key);
    mine.push({
      key: r.key,
      name: r.name,
      footprint: same ? w!.footprint : footprintOfDraft(r, r.lib ? d.library[r.lib] : undefined),
      group: "yours",
      isDefault: d.default === r.key,
      needsApproval: false,
      hidden: !!w?.hidden,
      unsaved: isNewKey(r.key),
      thisChat: !!thisChat && thisChat === r.key,
      editedBuiltin,
      wire: w,
    });
  }
  const fromWire = (w: JoinedRowWire, group: ListGroup): ListRow => ({
    key: w.key,
    name: w.name,
    footprint: w.footprint,
    group,
    isDefault: d.default === w.key,
    needsApproval: w.approval === "needed",
    hidden: !!w.hidden,
    unsaved: false,
    thisChat: !!thisChat && thisChat === w.key,
    editedBuiltin: false,
    wire: w,
  });
  const project = wire.filter((w) => w.group === "project").map((w) => fromWire(w, "project"));
  const hidden = new Set([...copyOf.values(), ...editedBuiltinIds]);
  // An older server's Off row is never listed: no chat runs on no profile now.
  const shipped = wire.filter((w) => w.group === "builtin" && w.kind !== "off" && w.key !== OFF_KEY && !hidden.has(w.key)).map((w) => fromWire(w, "builtin"));
  const placed = [
    ...shipped.map((row) => ({ id: row.wire!.id, group: "builtin", row })),
    ...mine
      .filter((r) => r.editedBuiltin)
      .map((row) => ({ id: row.wire?.id ?? row.key, group: "builtin", replaces: row.wire?.replaces ?? copyOf.get(row.key) ?? (row.wire?.group === "builtin" ? row.wire.key : undefined), row })),
  ];
  return { yours: mine.filter((r) => !r.editedBuiltin), project, builtin: builtinGroup(placed).map((x) => x.row) };
}

/** The accounts the built-in profiles run on, by the provider their models spend. */
const BUILTIN_ACCOUNTS: Record<string, string> = { claude: "Claude", "openai-codex": "OpenAI", "ollama-cloud": "Ollama Cloud" };

/** A built-in profile's line in its editor: the account it is for, when its models name one, and that a change makes it yours. */
export function builtInLine(providers: readonly string[]): string {
  const known = [...new Set(providers.map((p) => BUILTIN_ACCOUNTS[p]).filter((n): n is string => !!n))];
  return `${known.length === 1 ? `Built in for your ${known[0]} account.` : "Built in."} Your changes make it yours.`;
}

/** The line of an edited built-in one (`builtin`: its name): it is yours, frozen (§chat.subagent-profiles/edited-builtin). */
export const yoursFromBuiltinLine = (builtin: string): string => `Your version of the built-in ${builtin}. It no longer changes with Sova updates. Reset to Defaults brings back what Sova ships now, models and modes included.`;

/**
 * The row a chat's profile key names: that key when a row has it; else the row that now takes a
 * built-in one's place (`replaces`); else, for helpers in effect
 * (`library:<id>`), the row whose helpers they are — a library-only row, then yours, then a project's
 * or a built-in one (a built-in's copy of yours links the built-in's id). Null when none fits.
 */
export function chatRowKey(key: string | null, wire: readonly Pick<JoinedRowWire, "key" | "kind" | "group" | "libraryId" | "replaces">[]): string | null {
  if (!key) return null;
  if (wire.some((w) => w.key === key)) return key;
  // A built-in one a profile of yours now takes the place of (its first change, saved since this was read).
  const taker = wire.find((w) => w.replaces === key);
  if (taker) return taker.key;
  if (!key.startsWith("library:")) return null;
  const lib = key.slice("library:".length);
  const linking = wire.filter((w) => w.libraryId === lib);
  return (linking.find((w) => w.kind === "library") ?? linking.find((w) => w.group === "yours") ?? linking[0])?.key ?? null;
}

/**
 * A built-in profile's first change in the editor (§app.settings-dialog/profiles): the change goes into a copy of it
 * under Yours, both parts, under the built-in's own name, so once saved it takes the built-in's place (a profile of
 * yours named like a built-in replaces it) and is frozen as yours. Saved with Save Changes, like New Profile. Answers
 * the new draft and the new row's key; `d` unchanged when one of yours already has that name.
 */
export function withMadeYours(d: ProfilesDraft, w: Pick<JoinedRowWire, "name" | "session" | "library">): { draft: ProfilesDraft; key: string | null } {
  if (d.rows.some((r) => r.name.toLowerCase() === w.name.toLowerCase())) return { draft: d, key: null };
  return withNewProfile(
    d,
    {
      model: w.session?.model ?? null,
      thinking: w.session?.thinking ?? null,
      helpers: w.library ? helpersOf(w.library) : null,
      starts: w.session ? startsOf(w.session) : null,
      name: w.name,
    },
    null,
  );
}

/**
 * Where an edit of `key` in the editor goes (§app.settings-dialog/profiles): a row of yours, as it is; a built-in
 * one's first change makes the copy of yours in its place (withMadeYours) and records it in `copies` (built-in key →
 * the copy's draft key), so later changes go to that copy. Pure: answers the draft and copies to keep.
 */
export function editTarget(
  d: ProfilesDraft,
  copies: Readonly<Record<string, string>>,
  wire: readonly JoinedRowWire[],
  key: string,
): { to: string; draft: ProfilesDraft; copies: Record<string, string> } {
  const w = wire.find((x) => x.key === key);
  if (!w || w.group !== "builtin") return { to: key, draft: d, copies: { ...copies } };
  const had = copies[key];
  if (had && d.rows.some((r) => r.key === had)) return { to: had, draft: d, copies: { ...copies } };
  const out = withMadeYours(d, w);
  if (!out.key) return { to: key, draft: d, copies: { ...copies } };
  return { to: out.key, draft: out.draft, copies: { ...copies, [key]: out.key } };
}

/**
 * Reset to Defaults (§app.settings-dialog/profile-editor): an edited built-in one leaves the draft like a deleted one,
 * and its library half with it, but never refused for being the default (the default keeps naming its id, which then
 * finds the built-in one). Saved with Save Changes, as the server's reset.
 */
export function withReset(d: ProfilesDraft, key: string): ProfilesDraft {
  const next = clone(d);
  const row = next.rows.find((r) => r.key === key);
  next.rows = next.rows.filter((r) => r.key !== key);
  if (row?.lib && !next.rows.some((r) => r.lib === row.lib)) delete next.library[row.lib];
  return next;
}

/** The pi provider whose models are Claude Code's (`claude-code-cli/<id>`). */
export const CLAUDE_PROVIDER = "claude-code-cli";
/** A helper's pick as the chat's own model ref: a Claude Code model runs under its provider, a pi model is its ref. */
export const chatRefOf = (backend: DelegateBackendId, model: string): string => (backend === "claude-code" ? `${CLAUDE_PROVIDER}/${model}` : model);
/** The chat's own model ref as a helper's pick. */
export function choiceOfRef(ref: string): { backend: DelegateBackendId; model: string } {
  return ref.startsWith(`${CLAUDE_PROVIDER}/`) ? { backend: "claude-code", model: ref.slice(CLAUDE_PROVIDER.length + 1) } : { backend: "pi", model: ref };
}

/** What Set All To needs to know: the efforts a helper's model takes and the chat's thinking ladder for a ref (null: can't say, keeps it). */
export interface SetAllLookup {
  efforts(backend: DelegateBackendId, model: string): readonly string[] | null;
  levels(ref: string): readonly string[] | null;
}

/**
 * Set All To (§app.settings-dialog/profile-set-all): every model row of `key`'s Models part, This
 * chat included, to `pick`, on the model's own backend; each row keeps its effort where the new
 * model takes it and is left blank otherwise (so Save waits, as one row's model change does). A
 * row that holds no model (a spec writer that is off, the team roles on the default model) stays as it is: it has nothing to change. Fallbacks stay.
 */
export function setAllTo(d: ProfilesDraft, key: string, pick: { backend: DelegateBackendId; model: string }, look: SetAllLookup): ProfilesDraft {
  const next = clone(d);
  const row = next.rows.find((r) => r.key === key);
  if (!row) return d;
  const ref = chatRefOf(pick.backend, pick.model);
  const levels = look.levels(ref);
  row.model = ref;
  // As a helper row's: an effort the new model doesn't take is left blank, and Save waits for one.
  if (row.thinking && levels !== null && !levels.includes(row.thinking)) row.thinking = "";
  if (row.starts === null) row.starts = plainStarts();
  const h = row.lib ? next.library[row.lib] : undefined;
  if (h) {
    const efforts = look.efforts(pick.backend, pick.model);
    const to = (c: { backend: DelegateBackendId; model: string; effort?: string }) => {
      const effort = c.effort ?? "";
      c.backend = pick.backend;
      c.model = pick.model;
      c.effort = efforts === null || efforts.includes(effort) ? effort : "";
    };
    for (const k of Object.keys(h.delegate) as (keyof Helpers["delegate"])[]) to(h.delegate[k].primary);
    if (h.teams) {
      to(h.teams.coordinator.primary as WorkerChoice);
      to(h.teams.monitor.primary as WorkerChoice);
    }
    if (h.specWriter) to(h.specWriter.primary);
    if (h.reviewer) to(h.reviewer.primary);
  }
  return next;
}

/** "New profile", then "New profile 2", … — the first one no profile of yours has. */
export function newProfileName(d: ProfilesDraft, base = "New profile"): string {
  const taken = new Set(d.rows.map((r) => r.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
}
let seq = 0;
const newKey = () => `new:${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * New Profile (§app.settings-dialog/profiles): under Yours, named "New profile", with the models of
 * `from` (the profile open in the editor, or the default's when Off is) and plain When a Chat Starts;
 * both halves, linked, saved with Save Changes. `fallbackHelpers` is the library's template, for a
 * source with no helpers. Answers the new draft and the new row's key.
 */
export function withNewProfile(
  d: ProfilesDraft,
  from: { model: string | null; thinking: DraftRow["thinking"]; helpers: Helpers | null; starts?: Starts | null; name?: string } | null,
  fallbackHelpers: Helpers | null,
): { draft: ProfilesDraft; key: string } {
  const next = clone(d);
  const key = newKey();
  const helpers = from?.helpers ?? fallbackHelpers;
  const lib = helpers ? key : null;
  if (lib && helpers) next.library[lib] = { ...clone(helpers), members: null };
  next.rows.push({ key, name: newProfileName(d, from?.name ?? "New profile"), starts: from?.starts ? clone(from.starts) : plainStarts(), model: from?.model ?? null, thinking: from?.thinking ?? null, lib });
  return { draft: next, key };
}

/** Duplicate: "{name} copy", both halves copied (its own library half, never shared with the original). */
export function withDuplicate(d: ProfilesDraft, key: string, fallbackHelpers: Helpers | null): { draft: ProfilesDraft; key: string } {
  const row = d.rows.find((r) => r.key === key);
  if (!row) return { draft: d, key };
  return withNewProfile(d, { model: row.model, thinking: row.thinking, helpers: row.lib ? (d.library[row.lib] ?? null) : null, starts: row.starts, name: `${row.name} copy` }, row.lib ? fallbackHelpers : null);
}

/**
 * Why Delete is refused for `key`, or null: the default is refused, unless it is the default only because the accounts
 * connected here give it (`derivedDefault`: the listing's default key when `fromAccounts`; nobody pressed Make Default,
 * in the file or in this draft). Deleting that one brings the built-in profile back, as the server allows.
 */
export function deleteRefusal(d: ProfilesDraft, key: string, derivedDefault: string | null = null): string | null {
  return d.default === key && key !== derivedDefault ? "Make another profile the default first." : null;
}

/** The listing's default key when it is only derived from the connected accounts, else null. */
export const derivedDefaultOf = (l: { defaultProfile?: { key: string; chosen: boolean; fromAccounts?: true } } | null | undefined): string | null =>
  l?.defaultProfile && !l.defaultProfile.chosen && l.defaultProfile.fromAccounts ? l.defaultProfile.key : null;

/** Delete: refused for the default (deleteRefusal); a library half another profile still links stays. */
export function withDeleted(d: ProfilesDraft, key: string, derivedDefault: string | null = null): ProfilesDraft | string {
  const refused = deleteRefusal(d, key, derivedDefault);
  if (refused) return refused;
  const next = clone(d);
  const row = next.rows.find((r) => r.key === key);
  next.rows = next.rows.filter((r) => r.key !== key);
  if (row?.lib && !next.rows.some((r) => r.lib === row.lib)) delete next.library[row.lib];
  return next;
}

/** Each team number box's typed text as its number, so a draft compares and saves as the file holds it. */
export function typedHelpers(h: Helpers): Helpers {
  const out = clone(h);
  for (const f of Object.keys(TEAM_RULES) as TeamNumberField[]) {
    const path = TEAM_NUMBERS[f].path;
    const parent = path.slice(0, -1).reduce<any>((o, k) => o?.[k], out.teams);
    const r = parent ? check(TEAM_RULES[f], parent[path.at(-1)!]) : null;
    if (r?.ok) parent[path.at(-1)!] = r.value;
  }
  return out;
}
/** The session powers' limit boxes (§chat.profiles/limits): whole numbers from 1 to 10000, the profile parse's rule. */
export const LIMIT_RULES: Record<keyof ProfileLimits, WholeRule> = Object.fromEntries(LIMIT_KEYS.map((k) => [k, { kind: "whole", label: LIMIT_LABEL[k], min: 1, max: 10_000 }])) as Record<keyof ProfileLimits, WholeRule>;
/** Each limit box's typed text as its number. */
function typedStarts(s: Starts | null): Starts | null {
  if (!s) return s;
  const out = clone(s);
  for (const k of LIMIT_KEYS) {
    const r = check(LIMIT_RULES[k], (out.limits as unknown as Record<string, unknown>)[k]);
    if (r.ok) out.limits[k] = r.value as number;
  }
  return out;
}
export const typedDraft = (d: ProfilesDraft): ProfilesDraft => ({
  ...d,
  rows: d.rows.map((r) => ({ ...r, starts: typedStarts(r.starts) })),
  library: Object.fromEntries(Object.entries(d.library).map(([k, h]) => [k, typedHelpers(h)])),
});

/** Why profile `key`'s name can't be saved beyond its length: the rule's own words, or null. */
export function nameIssue(d: ProfilesDraft, key: string): string | null {
  const row = d.rows.find((r) => r.key === key);
  if (!row?.name) return null;
  if (row.name.trim() !== row.name || /[\x00-\x1f]/.test(row.name)) return "Profile name must be one line, with no spaces at either end.";
  if (row.name.toLowerCase() === "off") return PROFILE_NAME_OFF;
  if (d.rows.some((x) => x.key !== key && x.name.toLowerCase() === row.name.toLowerCase())) return PROFILE_NAME_TAKEN;
  return null;
}

/**
 * Every profile's checks in list order: the name (48 characters for a new or renamed one; an older
 * session profile's longer name reads until renamed, §chat.profiles/profile-name), then its library
 * half's rows, team boxes and role names, each said once for a shared half.
 */
export function profilesDraftFields(d: ProfilesDraft, saved: ProfilesDraft | null): (FieldCheck | { message: string | null })[] {
  const seen = new Set<string>();
  return d.rows.flatMap((row) => {
    const before = saved?.rows.find((r) => r.key === row.key);
    const renamed = !before || before.name !== row.name;
    const out: (FieldCheck | { message: string | null })[] = [
      { rule: renamed ? PROFILE_LABEL_RULE : PROFILE_READ_RULE, value: row.name },
      { message: nameIssue(d, row.key) },
    ];
    out.push({ message: row.model && row.thinking === "" ? `${row.name}'s This chat rows each need a model and an effort.` : null });
    if (row.starts?.grant.length) for (const k of LIMIT_KEYS) out.push({ rule: LIMIT_RULES[k], value: (row.starts.limits as unknown as Record<string, unknown>)[k], label: `${row.name}'s ${LIMIT_LABEL[k]}` });
    const h = row.lib ? d.library[row.lib] : undefined;
    if (h && row.lib && !seen.has(row.lib)) {
      seen.add(row.lib);
      // profilesFields' first two are the library's own name checks, which ours replace.
      out.push(...profilesFields({ version: 1, default: "off", profiles: [{ ...h, id: "x", name: row.name || "This profile" }] }).slice(2));
    }
    return out;
  });
}


/** The library writer's notes that are about what this save touched (a note names its slot "{profile}: {slot}"). */
export function notesFor(notes: readonly string[], touched: ReadonlySet<string>): string[] {
  const names = [...touched].filter(Boolean);
  return notes.filter((n) => names.some((name) => n.includes(`${name}: `)));
}

/** Make Default's pick (Kit 120 PartPickButton): the profile's stored id, or an unsaved profile's key. */
export const defaultPickOf = (row: { key: string; wire?: { id?: string } | null }): string => row.wire?.id ?? row.key;

/** Use Default Add-Ons' pick: the rows with the profile's add-ons back to not set. */
export function rowsWithoutAddOns(rows: DraftRow[], key: string): DraftRow[] {
  return rows.map((x) => {
    if (x.key !== key || !x.starts) return x;
    const starts = { ...x.starts };
    delete starts.minorModes;
    return { ...x, starts };
  });
}

/** Use Default Model's pick: the library with the profile's teams back to the chat's own model. */
export function libraryWithoutTeams(library: Record<string, Helpers>, lib: string | null): Record<string, Helpers> {
  if (!lib || !library[lib]) return library;
  return { ...library, [lib]: { ...library[lib]!, teams: null } };
}
