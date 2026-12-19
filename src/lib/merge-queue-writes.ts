// Settings → Merge Queue's form writes (loaded on the first save): only the changed project-file values through the
// settings save route with its own confirm, each this-computer override or model pick to its own route, and the queue
// switch's write with its 409 needs-confirm. Split from the forms' reads so the panel's first chunk stays small.
import type { MergeSettingsSaveResult } from "../../shared/merge-queue-settings";
import type { FormRead, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import { computerValuesOf, hasOriginOf, mqRoute, projectValuesOf, type ComputerIds } from "./merge-queue-form";
import { mqPath } from "./merge-queue-route";
import { projectChangesOf, type ProjectIds } from "./merge-queue-diff";
import { saveResultWords } from "./merge-queue-settings";
import { switchedWords, switchRefusal, type SwitchResult } from "./queue-switch";
import { mergeQueueLiveState, setAsking, setLastSave, setModelError } from "./merge-queue-state";
import { setSaveError, setSwitchOutcome, setSwitchRefused } from "./merge-queue-state-lazy";
import { endReadSharing, lastViewOf, queueChanged, readQueueView, scopeOf } from "./settings-forms/merge-queue";

/** What a landed project-file save said, and how it applies: saved with its commit, waiting, or a request/branch. */
function noteSaved(t: Transport, result: MergeSettingsSaveResult, next: Values<ProjectIds>): void {
  const v = lastViewOf(t);
  const s = v?.settings;
  const how = s?.how?.effective ?? "local";
  setLastSave(saveResultWords(result, { target: v?.target ?? s?.landing.target ?? "", pushes: !!next["merge-queue.push"] && hasOriginOf(v), gitlab: how === "gitlab-mr" }));
}

/** The project-file form's write: only the changed values, through the settings save route with its own confirm. */
export async function writeProject(t: Transport, next: Values<ProjectIds>, fresh: FormRead<ProjectIds>): Promise<WriteAnswer<ProjectIds>> {
  endReadSharing(t);
  const changes = projectChangesOf(next, fresh.values);
  if (!changes) return { ok: true, read: { values: fresh.values } };
  setSaveError(null);
  const a = await mqRoute<MergeSettingsSaveResult>(t, mqPath(scopeOf(t).id, "settings"), { method: "POST", body: { changes, confirm: true } });
  if (!a.ok) {
    setSaveError(a.message);
    return { ok: false, outcome: a.outcome, message: a.message, partial: false, ...(a.status ? { status: a.status } : {}) };
  }
  noteSaved(t, a.body, next);
  setSaveError(null);
  queueChanged();
  try {
    const v = await readQueueView(t);
    return { ok: true, read: { values: v.settings ? projectValuesOf(v.settings, hasOriginOf(v)) : next }, notes: [] };
  } catch {
    return { ok: true, read: { values: next }, notes: [] };
  }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The this-computer form's write: each changed override or model pick to its own route. */
export async function writeComputer(t: Transport, next: Values<ComputerIds>, fresh: FormRead<ComputerIds>): Promise<WriteAnswer<ComputerIds>> {
  endReadSharing(t);
  const id = scopeOf(t).id;
  if (!same(next["merge-queue.review-model"], fresh.values["merge-queue.review-model"]) || !same(next["merge-queue.thread-model"], fresh.values["merge-queue.thread-model"])) setModelError(null);
  const steps: { id: ComputerIds; path: string; method: "PUT" | "DELETE"; body?: unknown }[] = [];
  const add = (key: ComputerIds, path: string, method: "PUT" | "DELETE", body?: unknown) => {
    if (!same(next[key], fresh.values[key])) steps.push({ id: key, path: mqPath(id, path), method, ...(body === undefined ? {} : { body }) });
  };
  add("merge-queue.land-here", next["merge-queue.land-here"] === null ? "land-how/override" : "land-how", next["merge-queue.land-here"] === null ? "DELETE" : "PUT", next["merge-queue.land-here"] === null ? undefined : { how: next["merge-queue.land-here"], where: "computer" });
  add("merge-queue.scan-here", next["merge-queue.scan-here"] === null ? "scan/override" : "scan", next["merge-queue.scan-here"] === null ? "DELETE" : "PUT", next["merge-queue.scan-here"] === null ? undefined : { level: next["merge-queue.scan-here"], where: "computer" });
  add("merge-queue.review-model", "models", "PUT", { review: next["merge-queue.review-model"] });
  add("merge-queue.thread-model", "models", "PUT", { thread: next["merge-queue.thread-model"] });
  if (!steps.length) return { ok: true, read: { values: fresh.values } };
  let landed = false;
  for (const step of steps) {
    const a = await mqRoute<unknown>(t, step.path, { method: step.method, ...(step.body === undefined ? {} : { body: step.body }) });
    if (!a.ok) return { ok: false, outcome: a.outcome, message: a.message, partial: landed, setting: step.id, ...(a.status ? { status: a.status } : {}) };
    landed = true;
  }
  queueChanged();
  try {
    const v = await readQueueView(t);
    return { ok: true, read: { values: v.settings ? computerValuesOf(v.settings) : next }, notes: [] };
  } catch {
    return { ok: true, read: { values: next }, notes: [] };
  }
}

/** The queue switch's write (POST …/switch {on}): 409 needs-confirm opens the screen's own confirm, the switch stays. */
export async function writeSwitch(t: Transport, next: Values<"merge-queue.on">, fresh: FormRead<"merge-queue.on">): Promise<WriteAnswer<"merge-queue.on">> {
  endReadSharing(t);
  const path = mqPath(scopeOf(t).id, "switch");
  let res: Response;
  try {
    res = await t(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: next["merge-queue.on"] }) });
  } catch (err) {
    const message = !(err instanceof TypeError) && err instanceof Error && err.message ? err.message : "The Sova server isn't reachable.";
    setSwitchRefused(message);
    return { ok: false, outcome: "failed", message, partial: false };
  }
  let body: unknown = undefined;
  try {
    body = await res.json();
  } catch {
    // no JSON body: said by status below
  }
  if (!res.ok) {
    const e = (body as { error?: unknown } | undefined)?.error as { code?: string; message?: string } | string | undefined;
    const parsed = switchRefusal({ body });
    if (res.status === 409 && parsed.kind === "confirm") {
      setAsking(parsed.inLine);
      setSwitchRefused(null);
      return { ok: true, read: { values: fresh.values } };
    }
    const message = typeof e === "object" && typeof e?.message === "string" ? e.message : typeof e === "string" ? e : res.status === 409 ? "The merge queue is busy right now." : "The merge queue couldn't be switched.";
    setSwitchRefused(message);
    return { ok: false, outcome: res.status >= 400 && res.status < 500 ? "refused" : "failed", message, partial: false, status: res.status };
  }
  const result = body as SwitchResult | undefined;
  if (result && typeof result.on === "boolean") {
    setSwitchOutcome(switchedWords(result));
    setAsking(null);
    setSwitchRefused(null);
    queueChanged();
  }
  try {
    return { ok: true, read: { values: { "merge-queue.on": !(await readQueueView(t)).off } }, notes: [] };
  } catch {
    return { ok: true, read: { values: next }, notes: [] };
  }
}

