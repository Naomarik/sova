import type { FormBinding, PartSpec } from "../../shared/settings-kit";
import { check } from "../../shared/form-rules";
import type { WorkerChoice } from "../../shared/protocol";
import { teamNumber } from "../../shared/subagent-profile-checks";
import { INSTRUCTIONS_RULE, ROLE_RULE, TEAM_NUMBERS, TEAM_RULES, type TeamNumberField } from "../../shared/subagent-limits";
import type { SubagentProfile, TeamsSetting } from "../../shared/subagent-profiles";
import { CAPABILITY_LABEL, GRANTABLE, LIMIT_KEYS, LIMIT_LABEL, OFF_KEY, PROFILE_MINOR_MODES, REMOVABLE, type Grantable, type Removable, type ThinkingLevel } from "../../shared/profiles";
import { PROFILE_LABEL_RULE } from "../../shared/profile-limits";
import { withAlignment } from "./subagent-editor";
import { helpersOf, LIMIT_RULES, plainStarts, type DraftRow, type Helpers, type ProfilesDraft, type Starts } from "./profiles-settings";
import { profilesModelsNow } from "./profiles-state";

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

export const MINOR_LABEL: Record<(typeof PROFILE_MINOR_MODES)[number], string> = { align: "Align", spec: "Spec", vis: "Visuals" };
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
  return { default: defaultKey && defaultKey !== "" ? defaultKey : OFF_KEY, rows: clone(y.rows), library: clone(h.library) };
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
/** A row's starts, creating the plain starts when the row has none yet (a library-only profile's first edit of them). */
function withStarts(row: DraftRow, fn: (s: Starts) => void): void {
  if (!row.starts) row.starts = plainStarts();
  fn(row.starts);
}

/** The effort levels a chat model ref takes, from the model list when known (else pi's ladder). */
export function chatLevelsFor(ref: string | null): readonly string[] {
  if (!ref) return [];
  const models = profilesModelsNow(null);
  const found = models?.find((m) => m.ref === ref);
  return found ? found.thinkingLevels : ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
}

/** A reason the effort box needs a value: the profile's This chat rows each need a model and an effort. */
export function chatEffortIssue(row: DraftRow | undefined): string | null {
  if (!row) return null;
  return row.model && row.thinking === "" ? `${row.name}'s This chat rows each need a model and an effort.` : null;
}

const specs = new Map<string, PartSpec<any, unknown>>();
function spec<P>(id: typeof Y | typeof H, key: string, make: () => PartSpec<any, P>): PartSpec<any, P> {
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
    label: "This chat model",
    kind: "choice",
    choices: anyChoice<unknown>(),
    read: (whole) => rowsOf(whole).find((r) => r.key === key)?.model ?? null,
    toValue: (whole, ref) =>
      updateRow(whole, key, (r) => {
        const next = ref === null || ref === undefined || ref === "" ? null : String(ref);
        const hadModel = r.model;
        r.model = next;
        if (!next) {
          r.thinking = null;
          return;
        }
        if (hadModel !== next) {
          const levels = chatLevelsFor(next);
          const t = r.thinking as string | null | undefined;
          if (t && levels.includes(t)) return;
          r.thinking = t !== null && t !== undefined ? "" : null;
        }
      }),
  }));

export const chatEffortPart = (key: string) =>
  spec(Y, `chat-effort:${key}`, () => ({
    key: `chat-effort:${key}`,
    label: "This chat effort",
    kind: "choice",
    choices: anyChoice<unknown>(),
    read: (whole) => {
      const row = rowsOf(whole).find((r) => r.key === key);
      return row?.thinking === null || row?.thinking === undefined ? "default" : row.thinking;
    },
    toValue: (whole, v) =>
      updateRow(whole, key, (r) => {
        if (v === "" ) r.thinking = "";
        else if (v === "default" || v === null || v === undefined) r.thinking = null;
        else r.thinking = String(v) as ThinkingLevel;
      }),
  }));

export const modePart = (key: string) =>
  spec(Y, `mode:${key}`, () => ({
    key: `mode:${key}`,
    label: "Mode",
    kind: "choice",
    choices: ["", "normal", "delegate"] as unknown[],
    read: (whole) => rowsOf(whole).find((r) => r.key === key)?.starts?.mode ?? "",
    toValue: (whole, v) =>
      updateRow(whole, key, (r) =>
        withStarts(r, (s) => {
          if (v === "normal" || v === "delegate") s.mode = v;
          else delete s.mode;
        }),
      ),
  }));

export const addonPart = (key: string, m: (typeof PROFILE_MINOR_MODES)[number]) =>
  spec(Y, `addon-${m}:${key}`, () => ({
    key: `addon-${m}:${key}`,
    label: MINOR_LABEL[m],
    kind: "switch",
    read: (whole) => (rowsOf(whole).find((r) => r.key === key)?.starts?.minorModes ?? []).includes(m),
    toValue: (whole, on) =>
      updateRow(whole, key, (r) =>
        withStarts(r, (s) => {
          const set = new Set(s.minorModes ?? []);
          if (on) set.add(m);
          else set.delete(m);
          s.minorModes = PROFILE_MINOR_MODES.filter((x) => set.has(x));
        }),
      ),
  }));

export const takesWorkers = (remove: readonly string[]): boolean => remove.some((r) => r !== "workers" && r !== "mcp");

export const toolPart = (key: string, cap: Removable) =>
  spec(Y, `tool-${cap}:${key}`, () => ({
    key: `tool-${cap}:${key}`,
    label: CAPABILITY_LABEL[cap],
    kind: "switch",
    read: (whole) => !(rowsOf(whole).find((r) => r.key === key)?.starts?.remove ?? []).includes(cap),
    toValue: (whole, kept) =>
      updateRow(whole, key, (r) =>
        withStarts(r, (s) => {
          const set = new Set(s.remove);
          if (kept) set.delete(cap);
          else set.add(cap);
          if (takesWorkers([...set])) set.add("workers");
          s.remove = REMOVABLE.filter((c) => set.has(c));
        }),
      ),
  }));

export const grantPart = (key: string, g: Grantable) =>
  spec(Y, `grant-${g}:${key}`, () => ({
    key: `grant-${g}:${key}`,
    label: CAPABILITY_LABEL[g],
    kind: "switch",
    read: (whole) => (rowsOf(whole).find((r) => r.key === key)?.starts?.grant ?? []).includes(g),
    toValue: (whole, on) =>
      updateRow(whole, key, (r) =>
        withStarts(r, (s) => {
          const set = new Set(s.grant);
          if (on) {
            set.add(g);
            if (g !== "sessions.read") set.add("sessions.read");
          } else {
            set.delete(g);
            if (g === "sessions.read") {
              set.delete("sessions.message");
              set.delete("sessions.all");
            }
          }
          s.grant = GRANTABLE.filter((c) => set.has(c));
        }),
      ),
  }));

const profileNames = new Map<string, string>();
/** The latest name drawn for a profile key (the limit boxes' rule names the profile, "<name>'s Hops"). */
export function noteProfileName(key: string, name: string): void {
  profileNames.set(key, name);
}

export const limitPart = (key: string, k: (typeof LIMIT_KEYS)[number]) =>
  spec(Y, `limit-${k}:${key}`, () => ({
    key: `limit-${k}:${key}`,
    label: LIMIT_LABEL[k],
    kind: "number",
    rule: {
      kind: "custom",
      label: LIMIT_LABEL[k],
      issue(text: string): string | null {
        const label = `${profileNames.get(key) || "This profile"}'s ${LIMIT_LABEL[k]}`;
        const r = check({ kind: "whole", label, min: LIMIT_RULES[k].min, max: LIMIT_RULES[k].max }, text);
        return r.ok ? null : r.message;
      },
    },
    read: (whole) => (rowsOf(whole).find((r) => r.key === key)?.starts?.limits as Record<string, number> | undefined)?.[k] ?? null,
    toValue: (whole, n) =>
      updateRow(whole, key, (r) =>
        withStarts(r, (s) => {
          (s.limits as unknown as Record<string, unknown>)[k] = typeof n === "number" ? n : n;
        }),
      ),
  }));

export const singletonPart = (key: string) =>
  spec(Y, `singleton:${key}`, () => ({
    key: `singleton:${key}`,
    label: "One at a time",
    kind: "switch",
    read: (whole) => rowsOf(whole).find((r) => r.key === key)?.starts?.singleton ?? false,
    toValue: (whole, on) => updateRow(whole, key, (r) => withStarts(r, (s) => void (s.singleton = on))),
  }));

export const firstMessagePart = (key: string) =>
  spec(Y, `first-message:${key}`, () => ({
    key: `first-message:${key}`,
    label: "First message",
    kind: "text",
    read: (whole) => rowsOf(whole).find((r) => r.key === key)?.starts?.firstMessage ?? "",
    toValue: (whole, text) =>
      updateRow(whole, key, (r) =>
        withStarts(r, (s) => {
          if (text) s.firstMessage = String(text);
          else delete s.firstMessage;
        }),
      ),
  }));

export const overseerPart = (key: string) =>
  spec(Y, `overseer:${key}`, () => ({
    key: `overseer:${key}`,
    label: "The Overseer may start it",
    kind: "switch",
    read: (whole) => rowsOf(whole).find((r) => r.key === key)?.starts?.overseerMayStart ?? false,
    toValue: (whole, on) => updateRow(whole, key, (r) => withStarts(r, (s) => void (s.overseerMayStart = on))),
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

const route = (h: Helpers, key: DelegateRouteKey) => h.delegate[key] as { primary: WorkerChoice; fallback: WorkerChoice | null };

export const delegatePrimaryPart = (lib: string, key: DelegateRouteKey) =>
  spec(H, `delegate-${key}-primary:${lib}`, () => ({
    key: `delegate-${key}-primary:${lib}`,
    label: DELEGATE_ROUTES.find(([k]) => k === key)![1],
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => {
      const h = libraryOf(whole)[lib];
      return h ? route(h, key).primary : undefined;
    },
    toValue: (whole, choice) => updateLibrary(whole, lib, (h) => void (route(h, key).primary = choice as any)),
  }));

export const delegateFallbackPart = (lib: string, key: DelegateRouteKey) =>
  spec(H, `delegate-${key}-fallback:${lib}`, () => ({
    key: `delegate-${key}-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => {
      const h = libraryOf(whole)[lib];
      return h ? route(h, key).fallback : null;
    },
    toValue: (whole, choice) => updateLibrary(whole, lib, (h) => void (route(h, key).fallback = (choice as any) ?? null)),
  }));

export const teamPrimaryPart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-primary:${lib}`, () => ({
    key: `team-${role}-primary:${lib}`,
    label: role === "coordinator" ? "Coordinator" : "Monitor",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].primary,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].primary = choice as any;
      }),
  }));

export const teamFallbackPart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-fallback:${lib}`, () => ({
    key: `team-${role}-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].fallback ?? null,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].fallback = (choice as any) ?? null;
      }),
  }));

export const teamRolePart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-role:${lib}`, () => ({
    key: `team-${role}-role:${lib}`,
    label: "Role name",
    kind: "text",
    rule: ROLE_RULE,
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].role ?? "",
    toValue: (whole, text) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].role = String(text);
      }),
  }));

export const teamInstructionsPart = (lib: string, role: "coordinator" | "monitor") =>
  spec(H, `team-${role}-instructions:${lib}`, () => ({
    key: `team-${role}-instructions:${lib}`,
    label: `${role === "coordinator" ? "Coordinator" : "Monitor"} instructions`,
    kind: "text",
    rule: INSTRUCTIONS_RULE,
    read: (whole) => libraryOf(whole)[lib]?.teams?.[role].instructions ?? "",
    toValue: (whole, text) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams[role].instructions = String(text);
      }),
  }));

export const teamNumberPart = (lib: string, field: TeamNumberField) =>
  spec(H, `team-number-${field}:${lib}`, () => ({
    key: `team-number-${field}:${lib}`,
    label: TEAM_RULES[field].label,
    kind: "number",
    rule: TEAM_RULES[field],
    read: (whole) => teamNumber(libraryOf(whole)[lib]?.teams, field) ?? null,
    toValue: (whole, n) =>
      updateLibrary(whole, lib, (h) => {
        if (!h.teams) return;
        const path = TEAM_NUMBERS[field].path;
        let o: Record<string, unknown> = h.teams as unknown as Record<string, unknown>;
        for (const k of path.slice(0, -1)) o = o[k] as Record<string, unknown>;
        if (typeof n === "number") o[path.at(-1)!] = n;
      }),
  }));

export const teamPausePart = (lib: string) =>
  spec(H, `team-pause:${lib}`, () => ({
    key: `team-pause:${lib}`,
    label: "Pause the team near a usage limit",
    kind: "switch",
    read: (whole) => libraryOf(whole)[lib]?.teams?.monitor.usage.enabled ?? false,
    toValue: (whole, on) =>
      updateLibrary(whole, lib, (h) => {
        if (h.teams) h.teams.monitor.usage.enabled = on;
      }),
  }));

export const specOnPart = (lib: string) =>
  spec(H, `spec-on:${lib}`, () => ({
    key: `spec-on:${lib}`,
    label: "Use a spec writer while spec is on",
    kind: "switch",
    read: (whole) => (libraryOf(whole)[lib]?.specWriter ?? null) !== null,
    toValue: (whole, on) =>
      updateLibrary(whole, lib, (h) => {
        h.specWriter = on ? { primary: { backend: "pi", model: "", effort: "" }, fallback: null } : null;
      }),
  }));

export const specPrimaryPart = (lib: string) =>
  spec(H, `spec-primary:${lib}`, () => ({
    key: `spec-primary:${lib}`,
    label: "Spec writer",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.specWriter?.primary,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.specWriter) h.specWriter.primary = choice as any;
      }),
  }));

export const specFallbackPart = (lib: string) =>
  spec(H, `spec-fallback:${lib}`, () => ({
    key: `spec-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.specWriter?.fallback ?? null,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.specWriter) h.specWriter.fallback = (choice as any) ?? null;
      }),
  }));

export const reviewerOnPart = (lib: string) =>
  spec(H, `reviewer-on:${lib}`, () => ({
    key: `reviewer-on:${lib}`,
    label: "Review alignments with a reviewer",
    kind: "switch",
    read: (whole) => !!libraryOf(whole)[lib]?.reviewer,
    toValue: (whole, on) =>
      updateLibrary(whole, lib, (h) => {
        if (on) h.reviewer = { primary: { backend: "pi", model: "", effort: "" }, fallback: null };
        else h.reviewer = null;
      }),
  }));

export const reviewerPrimaryPart = (lib: string) =>
  spec(H, `reviewer-primary:${lib}`, () => ({
    key: `reviewer-primary:${lib}`,
    label: "Reviewer",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.reviewer?.primary,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.reviewer) h.reviewer.primary = choice as any;
      }),
  }));

export const reviewerFallbackPart = (lib: string) =>
  spec(H, `reviewer-fallback:${lib}`, () => ({
    key: `reviewer-fallback:${lib}`,
    label: "Fallback",
    kind: "choice",
    choices: anyChoice<any>(),
    read: (whole) => libraryOf(whole)[lib]?.reviewer?.fallback ?? null,
    toValue: (whole, choice) =>
      updateLibrary(whole, lib, (h) => {
        if (h.reviewer) h.reviewer.fallback = (choice as any) ?? null;
      }),
  }));

export type AlignKey = "eagerness" | "style" | "visuals";

export const ALIGN_CHOICES: Record<AlignKey, readonly string[]> = {
  eagerness: ["host", "eager", "careful"],
  style: ["host", "pm", "simplified", "default"],
  visuals: ["host", "on", "off"],
};

export const alignPart = (lib: string, which: AlignKey) =>
  spec(H, `align-${which}:${lib}`, () => ({
    key: `align-${which}:${lib}`,
    label: which === "eagerness" ? "Eagerness" : which === "style" ? "Writing style" : "Visuals",
    kind: "choice",
    choices: [...ALIGN_CHOICES[which]],
    read: (whole) => {
      const a = libraryOf(whole)[lib]?.alignment;
      if (which === "eagerness") return a?.eagerness ?? "host";
      if (which === "style") return a?.style ?? "host";
      return a?.visuals === undefined ? "host" : a.visuals ? "on" : "off";
    },
    toValue: (whole, v) =>
      updateLibrary(whole, lib, (h) => {
        const value = String(v);
        if (which === "eagerness") {
          const next = withAlignment(withProfile(lib, h), { eagerness: value as never }).alignment;
          if (next) h.alignment = next;
          else delete h.alignment;
        } else if (which === "style") {
          const next = withAlignment(withProfile(lib, h), { style: value as never }).alignment;
          if (next) h.alignment = next;
          else delete h.alignment;
        } else {
          const next = withAlignment(withProfile(lib, h), { visuals: value === "host" ? "host" : value === "on" }).alignment;
          if (next) h.alignment = next;
          else delete h.alignment;
        }
      }),
  }));

const withProfile = (lib: string, h: Helpers): SubagentProfile => ({ ...h, id: lib, name: "" }) as SubagentProfile;

/** The parts a Models editor binds for one library half; kept here so a view and a test bind the same keys. */
export const helperPartKeys = (lib: string) => ({
  delegate: DELEGATE_ROUTES.map(([key]) => ({ key, primary: delegatePrimaryPart(lib, key), fallback: delegateFallbackPart(lib, key) })),
  teams: teamsPart(lib),
});

/** The structural edits views make, through the form's own part bindings (never a raw value). */
export const setRows = (form: FormBinding<any>, rows: DraftRow[]): void => void form.part(Y as never, rowsPart() as never).pick(rows as never);
export const setLibrary = (form: FormBinding<any>, library: Record<string, Helpers>): void => void form.part(H as never, libraryPart() as never).pick(library as never);
export const setRowsAndLibrary = (form: FormBinding<any>, rows: DraftRow[], library: Record<string, Helpers>): void => {
  setRows(form, rows);
  setLibrary(form, library);
};

export const helpersOfProfile = (h: Helpers): Helpers => helpersOf(withProfile("x", h) as SubagentProfile);
export { anyChoice };
