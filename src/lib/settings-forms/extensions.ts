import type { ExtensionsInstalled } from "../../../shared/extension-loader";
import type { FormRead, FormSpec, ScreenForm, SettingIdsOf, Transport, Values, WriteAnswer } from "../../../shared/settings-kit";
import { EXTENSIONS } from "../../../shared/settings/extensions";
import { knowDeclarations } from "../settings-kit/declarations";
import { readRoute, route, type RouteAnswer } from "../settings-kit/http";

// This screen's declarations, from its own file (never shared/settings/index: a screen's chunk carries only its own).
knowDeclarations(EXTENSIONS);

type Ids = SettingIdsOf<"extensions">;

/** Settings → Extensions' list: this host's installed extensions, the peers' own listed beside them. */
export const EXTENSIONS_LIST = "/api/extensions/installed";

/** One entry of the installed list as the form holds it: its key on the list and whether it is off. */
export interface InstalledEntry {
  id: string;
  off: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The installed entries a composite value holds (anything else reads as none). */
export function installedEntries(whole: unknown): InstalledEntry[] {
  if (!Array.isArray(whole)) return [];
  return whole.flatMap((e) => (isRecord(e) && typeof e.id === "string" ? [{ id: e.id, off: e.off === true }] : []));
}

/** The list's switchable rows (`on` present), off when they are off: what the form's read holds for `extensions.installed`. */
export function installedValueOf(info: ExtensionsInstalled): InstalledEntry[] {
  return info.rows.flatMap((r) => (r.on === undefined ? [] : [{ id: r.key, off: r.on === false }]));
}

/** The rows whose link trust is on: what the form's read holds for `extensions.link-trust`. */
export function trustValueOf(info: ExtensionsInstalled): Record<string, unknown> {
  return Object.fromEntries(info.rows.flatMap((r) => (r.linkTrust === true ? [[r.key, true] as const] : [])));
}

/** Both composites' values from the list answer. */
export const valuesOf = (info: ExtensionsInstalled): Values<Ids> => ({
  "extensions.installed": installedValueOf(info),
  "extensions.link-trust": trustValueOf(info),
});

/** The on/off changes between two installed values: each entry whose `off` differs, as the route wants it. */
export function installedChanges(next: unknown, was: unknown): { id: string; on: boolean }[] {
  const before = new Map(installedEntries(was).map((e) => [e.id, e.off]));
  return installedEntries(next).flatMap((e) => (before.has(e.id) && before.get(e.id) !== e.off ? [{ id: e.id, on: !e.off }] : []));
}

/** The link-trust changes between two values: each extension whose trust differs. */
export function trustChanges(next: unknown, was: unknown): { id: string; on: boolean }[] {
  const a = isRecord(next) ? next : {};
  const b = isRecord(was) ? was : {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((id) => Boolean(a[id]) !== Boolean(b[id])).map((id) => ({ id, on: Boolean(a[id]) }));
}

const extPath = (id: string, tail = ""): string => `/api/extensions/${encodeURIComponent(id)}${tail}`;

async function read(t: Transport): Promise<FormRead<Ids>> {
  return { values: valuesOf(await readRoute<ExtensionsInstalled>(t, EXTENSIONS_LIST)) };
}

/**
 * One immediate write of the screen's two composites: each extension whose switch changed is turned on or off
 * (POST /api/extensions/:id/on|off), each whose link trust changed is set (POST /api/extensions/:id/link-trust
 * { on }), then the list is read again and its answer is the form's new saved state. A refusal stops there, in the
 * server's words, naming the setting it belonged to and whether an earlier press of this write had landed.
 */
async function write(t: Transport, next: Values<Ids>, fresh: FormRead<Ids>): Promise<WriteAnswer<Ids>> {
  const steps: { setting: Ids; run: () => Promise<RouteAnswer<unknown>> }[] = [
    ...installedChanges(next["extensions.installed"], fresh.values["extensions.installed"]).map((c) => ({
      setting: "extensions.installed" as const,
      run: () => route<unknown>(t, extPath(c.id, c.on ? "/on" : "/off"), { method: "POST", body: {} }),
    })),
    ...trustChanges(next["extensions.link-trust"], fresh.values["extensions.link-trust"]).map((c) => ({
      setting: "extensions.link-trust" as const,
      run: () => route<unknown>(t, extPath(c.id, "/link-trust"), { method: "POST", body: { on: c.on } }),
    })),
  ];
  let landed = 0;
  for (const step of steps) {
    const a = await step.run();
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, setting: step.setting, partial: landed > 0, ...(a.status ? { status: a.status } : {}) };
    landed++;
  }
  const info = await readRoute<ExtensionsInstalled>(t, EXTENSIONS_LIST);
  return { ok: true, read: { values: valuesOf(info) } };
}

/** Settings → Extensions' one immediate form: the installed list's switches and the link-trust switches. */
export const EXTENSIONS_FORM: FormSpec<Ids> & { readonly screen: "extensions" } = {
  screen: "extensions",
  label: "Extensions",
  save: "immediate",
  settings: ["extensions.installed", "extensions.link-trust"],
  read,
  write,
};

/** Settings → Extensions' forms (shared/settings-kit/field.ts `ScreenForm`). */
export const FORMS: readonly ScreenForm<"extensions">[] = [EXTENSIONS_FORM];
