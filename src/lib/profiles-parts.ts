import type { FormBinding, PartSpec } from "../../shared/settings-kit";
import type { DelegateBackendId, DelegateOptions, WorkerChoice } from "../../shared/protocol";
import type { TeamsSetting } from "../../shared/subagent-profiles";
import type { TeamDefaults } from "../../shared/team-defaults";
import { OFF_KEY, type ThinkingLevel } from "../../shared/profiles";
import { PROFILE_LABEL_RULE } from "../../shared/profile-limits";
import { CLAUDE_PROVIDER, type DraftRow, type Helpers, type ProfilesDraft } from "./profiles-settings";
import { modelEfforts } from "./delegate-form";
import { profilesListingNow, profilesOptionsNow } from "./profiles-state";

/**
 * Settings → Profiles' composite parts (shared/settings-kit/field.ts PartSpec): the one field binding each kit row or
 * view binds against `profiles.yours` (the profiles' session halves), `profiles.helpers` (the helper library) and
 * `profiles.default` (the chosen default, a plain field). Every part's key answers the same binding for the same spec
 * object (createForm refuses one key bound twice with two specs), so the builders here memoise it.
 *
 * The slices the two composites hold:
 * - profiles.yours: `{ rows: DraftRow[] }`
 * - profiles.helpers: `{ library: Record<libId, Helpers> }`
 * and the form merges them with `profiles.default` at save time (`mergedDraft`).
 */
export type YoursSlice = { rows: DraftRow[] };
export type HelpersSlice = { library: Record<string, Helpers> };

export const Y = "profiles.yours" as const;
export const H = "profiles.helpers" as const;

export const SHARES_WORKERS = "Workers would get every tool back, so removing anything removes them too.";
export const DELEGATE_ROUTES = [
  ["planning", "Planning"],
  ["investigation", "Investigation"],
  ["routine", "Routine"],
  ["complex", "Complex"],
] as const;
export type DelegateRouteKey = (typeof DELEGATE_ROUTES)[number][0];
export const USES_CHATS_OWN = "Uses the chat's own model";
export const MEMBERS_LINE = "Members run on the Delegate model for their kind of work.";
export const EMPTY_HELPERS = "No helpers of its own: a chat on it takes them from this computer's default.";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A part whose picked value is a whole structure the picker supplies (rows, a library entry, a team set): any value is accepted. */
const anyChoice = <P,>(): readonly P[] =>
  ({
    some: () => true,
    filter: () => [],
    map: () => [],
    find: () => undefined,
    [Symbol.iterator]: function* () {},
    length: 0,
  }) as unknown as readonly P[];

export function asYours(whole: unknown): YoursSlice {
  if (whole && typeof whole === "object" && !Array.isArray(whole) && Array.isArray((whole as YoursSlice).rows)) return whole as YoursSlice;
  return { rows: [] };
}
export function asHelpers(whole: unknown): HelpersSlice {
  if (whole && typeof whole === "object" && !Array.isArray(whole) && (whole as HelpersSlice).library && typeof (whole as HelpersSlice).library === "object") return whole as HelpersSlice;
  return { library: {} };
}

/** The screen's one draft: rows from profiles.yours, library from profiles.helpers, default from profiles.default. */
export function mergedDraft(yours: unknown, helpers: unknown, defaultKey: string | null | undefined): ProfilesDraft {
  const y = asYours(yours);
  const h = asHelpers(helpers);
  const l = profilesListingNow();
  let def = defaultKey && defaultKey !== "" ? defaultKey : (l?.defaultProfile?.key ?? OFF_KEY);
  // The form field holds the stored default profile's id (or an unsaved new profile's key); the draft carries its
  // joined key for the list's chips, the default refusal and the save's target.
  if (def !== OFF_KEY) {
    const wire = (l?.joined ?? []).find((w) => w.id === def || w.key === def);
    if (wire) def = wire.key;
  }
  return { default: def, rows: clone(y.rows), library: clone(h.library) };
}

/** The stored default as the form's text field holds it: the chosen profile's id, null when nothing is stored. */
export function defaultFieldOf(d: ProfilesDraft, listing: { defaultProfile?: { key: string; id: string; chosen: boolean }; joined?: readonly { key: string; id: string }[] } | null): string | null {
  const p = listing?.defaultProfile;
  if (p?.chosen && p.key === d.default) return p.id;
  if (p && !p.chosen && p.key === d.default) return null;
  if (d.default === OFF_KEY) return null;
  const row = (listing?.joined ?? []).find((w) => w.key === d.default);
  return row ? row.id : d.default;
}

export const rowsOf = (whole: unknown): DraftRow[] => asYours(whole).rows;
export const libraryOf = (whole: unknown): Record<string, Helpers> => asHelpers(whole).library;

export function updateRows(whole: unknown, fn: (rows: DraftRow[]) => DraftRow[]): YoursSlice {
  return { rows: fn(clone(asYours(whole).rows)) };
}
export function updateRow(whole: unknown, key: string, fn: (row: DraftRow) => void): YoursSlice {
  return updateRows(whole, (rows) => {
    const row = rows.find((r) => r.key === key);
    if (row) fn(row);
    return rows;
  });
}
export function updateLibrary(whole: unknown, lib: string, fn: (h: Helpers) => void): HelpersSlice {
  const library = clone(asHelpers(whole).library);
  const h = library[lib];
  if (h) fn(h);
  return { library };
}
/** A reason the effort box needs a value: the profile's This chat rows each need a model and an effort. */
export function chatEffortIssue(row: DraftRow | undefined): string | null {
  if (!row) return null;
  return row.model && row.thinking === "" ? `${row.name}'s This chat rows each need a model and an effort.` : null;
}

const specs = new Map<string, PartSpec<any, unknown>>();
export function spec<P>(id: typeof Y | typeof H, key: string, make: () => PartSpec<any, P>): PartSpec<any, P> {
  const full = `${id}#${key}`;
  let s = specs.get(full);
  if (!s) {
    s = make() as unknown as PartSpec<any, unknown>;
    specs.set(full, s);
  }
  return s as PartSpec<any, P>;
}

// ---- profiles.yours: the profile list and each profile's session half --------------------------------------------

export const rowsPart = () =>
  spec(Y, "rows", () => ({
    key: "rows",
    label: "Profiles",
    kind: "choice",
    choices: anyChoice<DraftRow[]>(),
    read: (whole) => asYours(whole).rows,
    toValue: (_whole, rows) => ({ rows: rows as DraftRow[] }),
  }));

export const namePart = (key: string) =>
  spec(Y, `name:${key}`, () => ({
    key: `name:${key}`,
    label: "Profile name",
    kind: "text",
    rule: PROFILE_LABEL_RULE,
    read: (whole) => rowsOf(whole).find((r) => r.key === key)?.name ?? "",
    toValue: (whole, name) => updateRow(whole, key, (r) => void (r.name = String(name))),
  }));

export const chatModelPart = (key: string) =>
  spec(Y, `chat-model:${key}`, () => ({
    key: `chat-model:${key}`,
    label: "This chat",
    kind: "model",
    choices: anyChoice<unknown>(),
    read: (whole) => {
      const r = rowsOf(whole).find((x) => x.key === key);
      return { model: r?.model ?? null, thinking: r?.thinking === undefined ? null : r.thinking };
    },
    toValue: (whole, v) => {
      const pick = (v ?? null) as { model?: string | null; thinking?: string | null } | string | null;
      const model = pick === null ? null : typeof pick === "string" ? pick || null : (pick.model ?? null);
      const thinking = typeof pick === "object" && pick !== null ? (pick.thinking === undefined ? null : pick.thinking) : null;
      return updateRow(whole, key, (r) => {
        r.model = model;
        r.thinking = model === null ? null : (thinking as ThinkingLevel | "" | null);
      });
    },
  }));

/** profiles.yours' parts a render bound for `key` (the profile open): its editables, for the form's part binding. */
export const yoursPartKeys = {
  rows: "rows",
} as const;

// ---- profiles.helpers: the helper library ------------------------------------------------------------------------

export const libraryPart = () =>
  spec(H, "library", () => ({
    key: "library",
    label: "Helpers",
    kind: "choice",
    choices: anyChoice<Record<string, Helpers>>(),
    read: (whole) => asHelpers(whole).library,
    toValue: (_whole, library) => ({ library: library as Record<string, Helpers> }),
  }));

export const teamsPart = (lib: string) =>
  spec(H, `teams:${lib}`, () => ({
    key: `teams:${lib}`,
    label: "Team models",
    kind: "choice",
    choices: anyChoice<TeamsSetting | null>(),
    read: (whole) => libraryOf(whole)[lib]?.teams ?? null,
    toValue: (whole, teams) => updateLibrary(whole, lib, (h) => void (h.teams = teams as TeamsSetting | null)),
  }));

export type AlignKey = "eagerness" | "style" | "visuals";

export const ALIGN_CHOICES: Record<AlignKey, readonly string[]> = {
  eagerness: ["host", "eager", "careful"],
  style: ["host", "pm", "simplified", "default"],
  visuals: ["host", "on", "off"],
};

/** An alignment override as its row's choice: "host" while the profile sets none. */
export function alignValueOf(a: Helpers["alignment"], which: AlignKey): string {
  if (which === "eagerness") return a?.eagerness ?? "host";
  if (which === "style") return a?.style ?? "host";
  return a?.visuals === undefined ? "host" : a.visuals ? "on" : "off";
}

export const alignPart = (lib: string, which: AlignKey) =>
  spec(H, `align-${which}:${lib}`, () => ({
    key: `align-${which}:${lib}`,
    label: which === "eagerness" ? "Eagerness" : which === "style" ? "Writing style" : "Visuals",
    kind: "choice",
    choices: [...ALIGN_CHOICES[which]],
    read: (whole) => alignValueOf(libraryOf(whole)[lib]?.alignment, which),
    toValue: (whole, v) =>
      updateLibrary(whole, lib, (h) => {
        const value = String(v);
        const a = { ...(h.alignment ?? {}) } as Record<string, unknown>;
        if (which === "visuals") {
          if (value === "host") delete a.visuals;
          else a.visuals = value === "on";
        } else if (value === "host") delete a[which];
        else a[which] = value;
        if (Object.keys(a).length === 0) delete h.alignment;
        else h.alignment = a as Helpers["alignment"];
      }),
  }));

/** What Choose Models gives both roles: the profile's saved roles, else the legacy team defaults (null while neither is known). */
export const teamsSeedOf = (saved: TeamsSetting | null | undefined, legacy: TeamDefaults | null | undefined): TeamsSetting | null =>
  saved ? clone(saved) : legacy ? (clone({ coordinator: legacy.coordinator, monitor: legacy.monitor, handover: legacy.handover }) as TeamsSetting) : null;

/** The structural edits views make, through the form's own part bindings (never a raw value). */
export const setRows = (form: FormBinding<any>, rows: DraftRow[]): void => void form.part(Y as never, rowsPart() as never).pick(rows as never);
export const setLibrary = (form: FormBinding<any>, library: Record<string, Helpers>): void => void form.part(H as never, libraryPart() as never).pick(library as never);
export const setRowsAndLibrary = (form: FormBinding<any>, rows: DraftRow[], library: Record<string, Helpers>): void => {
  setRows(form, rows);
  setLibrary(form, library);
};

export { anyChoice };

// ---- Set All To (PRF-041): one pick sets every role's model of the open profile --------------------------------

export interface SetAllChoice {
  backend: DelegateBackendId;
  model: string;
  label: string;
  value: string;
}

/** Set All To's models: Claude Code's by name first, then pi's by id (less pi's own copy of Claude Code's models). */
export function setAllChoicesOf(options: DelegateOptions | undefined): SetAllChoice[] {
  return [...(options?.backends ?? [])]
    .sort((a, b) => (a.id === "claude-code" ? -1 : b.id === "claude-code" ? 1 : 0))
    .flatMap((b) =>
      (b.models ?? [])
        .filter((m) => !m.denied && !(b.id === "pi" && m.id.startsWith(`${CLAUDE_PROVIDER}/`)))
        .map((m) => ({ backend: b.id, model: m.id, label: b.id === "claude-code" ? m.name : m.id, value: `${b.id}\t${m.id}` })),
    );
}

/** Set All To's part: choices are the option ids ("", "0", "1", ...); a pick writes every helper role's primary model. */
export const setAllPart = (lib: string, sig: string, choices: readonly string[], picks: Readonly<Record<string, { backend: DelegateBackendId; model: string }>>) =>
  spec(H, `set-all:${lib}:${sig}`, () => ({
    key: `set-all:${lib}:${sig}`,
    label: "Set All To",
    kind: "choice",
    choices: [...choices],
    read: () => "",
    toValue: (whole, v) => {
      const pick = picks[String(v)];
      if (!pick) return whole;
      const efforts = modelEfforts(profilesOptionsNow(), pick.backend, pick.model);
      return updateLibrary(whole, lib, (h) => {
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
      });
    },
  }));
