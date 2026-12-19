import { check } from "../../shared/form-rules";
import { CAPABILITY_LABEL, GRANTABLE, LIMIT_KEYS, LIMIT_LABEL, PROFILE_MINOR_MODES, REMOVABLE, type Grantable, type Removable } from "../../shared/profiles";
import { LIMIT_RULES, plainStarts, type DraftRow, type Starts } from "./profiles-settings";
import { Y, rowsOf, spec, updateRow } from "./profiles-parts";

export const MINOR_LABEL: Record<(typeof PROFILE_MINOR_MODES)[number], string> = { align: "Align", spec: "Spec", vis: "Visuals" };

/** A row's starts, creating the plain starts when the row has none yet (a library-only profile's first edit of them). */
function withStarts(row: DraftRow, fn: (s: Starts) => void): void {
  if (!row.starts) row.starts = plainStarts();
  fn(row.starts);
}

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
