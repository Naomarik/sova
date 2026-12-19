// Settings → Merge Queue's pure form helpers: the project-file settings' editable projection, the changes a save
// sends, the checks composite's parts, the source tags derived from the declarations, and the refusal parsing the
// merge queue's routes need (they answer {error: {code, message}}). No DOM, no Solid.
import { check, type WholeRule } from "../../shared/form-rules";
import { MERGE_LAND_HOWS, HOOK_TIMEOUT_MAX } from "../../shared/project-contract";
import type { LandHow } from "../../shared/merge-queue";
import type { MergeQueueSettings, MergeSettingsChange, ModelChoice, ScanLevel, ScanSetting } from "../../shared/merge-queue-settings";
import type { PartSpec, Transport, Values } from "../../shared/settings-kit";
import { PLACES, STORES, type Place } from "../../shared/settings/stores";
import { isAction, isFact, isSetting, type Decl } from "../../shared/settings/declare";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { scanOf } from "./merge-queue-scan";

export type { ProjectIds } from "./merge-queue-diff";
import type { ProjectIds } from "./merge-queue-diff";
export type ComputerIds = "merge-queue.land-here" | "merge-queue.scan-here" | "merge-queue.review-model" | "merge-queue.thread-model";
export const COMPUTER_IDS: readonly ComputerIds[] = ["merge-queue.land-here", "merge-queue.scan-here", "merge-queue.review-model", "merge-queue.thread-model"];

/** The longest a check may run, in whole minutes (the server's HOOK_TIMEOUT_MAX). */
export const CHECK_MAX_MIN = Math.round(HOOK_TIMEOUT_MAX / 60);

/** Whether the project has an origin to push to: the view's heads answer it. */
export const hasOriginOf = (view: { heads?: { hasOrigin?: boolean; pushed?: unknown } } | null | undefined): boolean =>
  view?.heads?.hasOrigin ?? !!view?.heads?.pushed;

/** Whether the queue pushes after each landing: the file's switch, or, absent, whether there is an origin. */
export const pushesAfter = (settings: MergeQueueSettings, hasOrigin: boolean): boolean => settings.landing.push ?? hasOrigin;

/** A queue push setting's stored value as the switch shows it (a missing value follows the origin). */
export const pushValueOf = (settings: MergeQueueSettings, hasOrigin: boolean): boolean => pushesAfter(settings, hasOrigin);

/** The project's checks as the editor edits them: one row per declared check, or "none"/null as the queue reads it. */
export interface CheckRow {
  id: string;
  label: string;
  timeoutSec: number;
  rerun: boolean;
  optional: boolean;
}
export type ChecksValue = CheckRow[] | "none" | null;

export function checksValueOf(s: MergeQueueSettings): ChecksValue {
  if (s.checks.mode === "declared") {
    return s.checks.list.map((c) => ({ id: c.id, label: c.label, timeoutSec: c.timeoutSec, rerun: c.rerun, optional: c.optional }));
  }
  if (s.checks.mode === "none") return "none";
  return null;
}

/** The Checks caption: the counts for declared checks, otherwise today's words for the two fallbacks. */
export function checksCaptionOf(v: ChecksValue): string {
  if (!Array.isArray(v)) return v === "none" ? "No checks" : "The test command";
  if (v.length === 0) return "No checks";
  const picked = v.filter((c) => c.optional).length;
  const always = v.length - picked;
  if (!picked) return `${always === 1 ? "Runs" : "All run"} every time`;
  return `${always} always, ${picked} when the merge thread picks ${picked === 1 ? "it" : "them"}`;
}

type ChecksWhole = unknown[] | "none" | null;
const rowsOf = (whole: ChecksWhole | undefined): CheckRow[] => (Array.isArray(whole) ? (whole as CheckRow[]) : []);

/** A check's time-limit rule: whole minutes, 1 to the longest a check may run (30). */
export const minutesRuleFor = (checkLabel: string): WholeRule => ({ kind: "whole", label: `${checkLabel}: the time limit in minutes`, min: 1, max: CHECK_MAX_MIN });

/** The three parts of one declared check row: its minutes, its reruns switch and its when-it-runs choice. */
export function checkParts(row: CheckRow): {
  minutes: PartSpec<ChecksWhole, number>;
  rerun: PartSpec<ChecksWhole, boolean>;
  when: PartSpec<ChecksWhole, string>;
} {
  const at = (whole: ChecksWhole | undefined): CheckRow | undefined => rowsOf(whole).find((c) => c.id === row.id);
  const withRow = (whole: ChecksWhole | undefined, patch: Partial<CheckRow>): unknown[] => rowsOf(whole).map((c) => (c.id === row.id ? { ...c, ...patch } : c));
  return {
    minutes: {
      key: `check-${row.id}-minutes`,
      label: `${row.label}: the time limit in minutes`,
      kind: "number",
      rule: minutesRuleFor(row.label),
      read: (whole) => {
        const c = at(whole);
        return c ? Math.round(c.timeoutSec / 60) : 0;
      },
      toValue: (whole, part) => withRow(whole, { timeoutSec: Math.round(part * 60) }),
    },
    rerun: {
      key: `check-${row.id}-rerun`,
      label: "Reruns failed files",
      kind: "switch",
      read: (whole) => at(whole)?.rerun === true,
      toValue: (whole, part) => withRow(whole, { rerun: part }),
    },
    when: {
      key: `check-${row.id}-when`,
      label: `${row.label}: when each check runs`,
      kind: "choice",
      choices: ["always", "picked"] as const,
      read: (whole) => (at(whole)?.optional ? "picked" : "always"),
      toValue: (whole, part) => withRow(whole, { optional: part === "picked" }),
    },
  };
}

/** The project form's values as the form reads them (its editable projection). */
export function projectValuesOf(s: MergeQueueSettings, hasOrigin: boolean): Values<ProjectIds> {
  return {
    "merge-queue.land": s.how?.project ?? "local",
    "merge-queue.squash": s.squash === true,
    "merge-queue.push": pushesAfter(s, hasOrigin),
    "merge-queue.delete-branches": s.deleteBranches === true,
    "merge-queue.scan": s.landing.scan.project ?? "names-and-secrets",
    "merge-queue.checks": checksValueOf(s) as unknown[] | "none" | null,
    "merge-queue.reuse": s.reuse !== false,
    "merge-queue.review": s.review.on === true,
  };
}

const asChoice = <T extends string>(v: unknown, choices: readonly T[], fallback: T): T => (choices.includes(v as T) ? (v as T) : fallback);

/** The this-computer form's values as the form reads them. */
export function computerValuesOf(s: MergeQueueSettings): Values<ComputerIds> {
  return {
    "merge-queue.land-here": s.how?.computer ?? null,
    "merge-queue.scan-here": s.landing.scan.computer ?? null,
    "merge-queue.review-model": normalizeModelChoice(s.review.model.picked),
    "merge-queue.thread-model": normalizeModelChoice(s.thread.model.picked),
  };
}

/** A model choice as the declaration holds it: `{model, thinking?}` or null (Same as new chats). */
export function normalizeModelChoice(m: ModelChoice | null | undefined): { model: string; thinking?: string } | null {
  if (!m || typeof m.model !== "string" || !m.model) return null;
  return { model: m.model, ...(typeof m.thinking === "string" && m.thinking ? { thinking: m.thinking } : {}) };
}

/** Whether two values of the project form say the same (the `checks` array compared whole). */
export function sameProjectValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The source tag word a setting's row shows, derived from its declared store (never typed on the page). */
export function sourceTagOf(id: string): string | null {
  const d = (MERGE_QUEUE as Record<string, Decl | undefined>)[id];
  if (!d) return null;
  return sourceTagOfDecl(d);
}

/** A declaration's source tag: its store's place word; a probe fact is Sova's. */
export function sourceTagOfDecl(d: Decl): string | null {
  if (isFact(d) && d.source === "probe") return "Set by Sova";
  const store = isSetting(d) ? d.store : isAction(d) ? d.store : d.source === "probe" ? undefined : d.source;
  if (!store) return null;
  const place: Place | undefined = STORES[store]?.place;
  if (!place) return null;
  return place === "project-file" ? "Project file" : PLACES[place];
}

/** Where a fact's value comes from, for its row's chip: Set by Sova for a probe, the store's place word otherwise. */
export function factSourceTag(d: Decl): string {
  if (isFact(d) && d.source === "probe") return "Set by Sova";
  if (isFact(d) && d.source !== "probe") return PLACES[STORES[d.source]?.place ?? "project-file"];
  return sourceTagOfDecl(d) ?? "Set by Sova";
}

/** A landing or scan choice's project value when the declared store holds one, else its default. */
export const projectLandOf = (s: MergeQueueSettings): LandHow => asChoice(s.how?.project, MERGE_LAND_HOWS, "local");
export const projectScanOf = (s: MergeQueueSettings): ScanLevel => {
  const scan = scanOf({ landing: { scan: s.landing.scan } }) as ScanSetting;
  return scan.project ?? "names-and-secrets";
};

/** A route answer from the merge queue's REST routes: {error: {code, message}} or {error: string}, in Sova's words. */
export async function mqRoute<T>(t: Transport, path: string, init?: { method: "PUT" | "POST" | "PATCH" | "DELETE"; body?: unknown }): Promise<RouteAnswer<T>> {
  let res: Response;
  try {
    res = await t(
      path,
      init ? { method: init.method, headers: { "Content-Type": "application/json" }, ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }) } : undefined,
    );
  } catch (err) {
    const said = !(err instanceof TypeError) && err instanceof Error && err.message ? err.message : "The Sova server isn't reachable.";
    return { ok: false, outcome: "failed", message: said };
  }
  if (res.ok) {
    let body: unknown = undefined;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }
    return { ok: true, body: (body ?? {}) as T };
  }
  let msg: string | null = null;
  try {
    const body = (await res.json()) as { error?: unknown; message?: unknown };
    const e = body?.error;
    if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") msg = (e as { message: string }).message;
    else if (typeof e === "string" && e.trim()) msg = e;
    else if (typeof body?.message === "string" && body.message.trim()) msg = body.message;
  } catch {
    // not JSON: Sova's own status sentence below
  }
  const status = res.status;
  if (!msg) msg = status === 409 ? "The merge queue is busy right now." : status === 404 ? "The project isn't on the Projects list." : status === 403 ? "Only your own page can change this." : status >= 500 ? "The Sova server couldn't save it." : "The merge queue refused it.";
  return { ok: false, outcome: status >= 400 && status < 500 ? "refused" : "failed", message: msg, status };
}

export type RouteAnswer<T> = { ok: true; body: T } | { ok: false; outcome: "refused" | "failed"; message: string; status?: number };

/** A refused or failed answer as one sentence. */
export function refusalOf(err: unknown): string {
  const body = (err as { body?: unknown } | null)?.body as { error?: unknown } | undefined;
  const e = body?.error;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message;
  if (typeof e === "string") return e;
  if (err instanceof Error && err.message && !(err instanceof TypeError)) return err.message;
  return "The Sova server isn't reachable.";
}

/** The route to one project's merge queue settings. */
export const mqPath = (projectId: string, tail: string): string => `/api/merge-queue/projects/${encodeURIComponent(projectId)}/${tail}`;

/** The checks rows of a checks value, and what the Show n More/Fewer button does for them. */
export const CHECKS_SHOWN = 4;
export const shownChecks = (v: ChecksValue, showAll: boolean): readonly CheckRow[] => (Array.isArray(v) ? (showAll ? v : v.slice(0, CHECKS_SHOWN)) : []);
export const moreChecksLabel = (v: ChecksValue, showAll: boolean): string | null => {
  if (!Array.isArray(v) || v.length <= CHECKS_SHOWN) return null;
  return showAll ? "Show Fewer" : `Show ${v.length - CHECKS_SHOWN} More`;
};

// Type-only use of `check` keeps the rule helper imported where a part reads it (no runtime dead import).
export const checkMinutes = (checkLabel: string, raw: string) => check(minutesRuleFor(checkLabel), raw);

/** The turn-off confirm's Escape: cancels it and keeps Settings open (never the default that closes the dialog). */
export function confirmKeyDown(
  e: { key: string; defaultPrevented?: boolean; preventDefault(): void; stopPropagation(): void },
  cancel: () => void,
): void {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  e.preventDefault();
  e.stopPropagation();
  cancel();
}
