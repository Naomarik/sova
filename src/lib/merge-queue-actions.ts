// Settings → Merge Queue's interaction actions (loaded on the first action): the queue switch's confirmed turn-off,
// the landing and scan saves and overrides, the setup chat's start, the model clears, the own-confirm save's confirm
// and the waiting save's cancel. Split from the live factory's reads so the panel's first chunk stays small.
import type { ScanLevel } from "../../shared/merge-queue-settings";
import type { SetupOpened } from "../../shared/setup-chat";
import type { SaveOutcome, Transport } from "../../shared/settings-kit";
import { mqRoute } from "./merge-queue-form";
import { mqPath } from "./merge-queue-route";
import { HOW_SHORT } from "./merge-queue-requests";
import { scanClearedWords, scanSavedWords } from "./merge-queue-scan";
import { switchedWords, type SwitchResult } from "./queue-switch";
import { projectSessionHref } from "./projects-route";
import * as S from "./merge-queue-state";
import { setConfirmBusy, setSwitchBusy, setSwitchOutcome, setSwitchRefused, setSetupRunning, setSetupOpened, setSetupError, setSaveError, setPendingBusy, setPendingError } from "./merge-queue-state-lazy";
import type { MergeQueueForms } from "./merge-queue-screen";
import { withCachedPreRead } from "./settings-forms/merge-queue";

export interface SwitchCtx {
  id: string;
  transport: Transport;
  notify(): void;
  reload(): Promise<void>;
  busy: boolean;
}

export async function confirmSwitchOff(c: SwitchCtx): Promise<void> {
  if (!c.id || c.busy) return;
  setSwitchBusy(true);
  setSwitchRefused(null);
  const a = await mqRoute<SwitchResult>(c.transport, mqPath(c.id, "switch"), { method: "POST", body: { on: false, confirm: true } });
  setSwitchBusy(false);
  if (!a.ok) {
    S.setAsking(null);
    setSwitchRefused(a.message);
    return;
  }
  S.setAsking(null);
  setSwitchOutcome(switchedWords(a.body));
  c.notify();
  await c.reload();
}

interface Flow {
  path: string;
  field: "merge-queue.land-here" | "merge-queue.scan-here";
  projectField: "merge-queue.land" | "merge-queue.scan";
  picked(): string | null;
  setPicked(v: null): void;
  setError(v: string | null): void;
  setStatus(v: string | null): void;
}
const flows: Record<"land" | "scan", Flow> = {
  land: { path: "land-how", field: "merge-queue.land-here", projectField: "merge-queue.land", picked: S.landPickedNow, setPicked: S.setLandPicked, setError: S.setLandError, setStatus: S.setLandStatus },
  scan: { path: "scan", field: "merge-queue.scan-here", projectField: "merge-queue.scan", picked: S.scanPickedNow, setPicked: S.setScanPicked, setError: S.setScanError, setStatus: S.setScanStatus },
};

export async function saveComputer(which: "land" | "scan", forms: MergeQueueForms): Promise<void> {
  const f = flows[which];
  const value = f.picked();
  if (!value) return;
  f.setError(null);
  f.setStatus(null);
  withCachedPreRead(() => forms.computerForm.field(f.field).pick(value as never));
  const out = await forms.computerForm.save();
  if (out.status === "saved" || (out.status === "skipped" && out.why === "clean")) {
    f.setStatus(which === "land" ? `${HOW_SHORT[value as never]} on this computer, from the next Land.` : scanSavedWords(value as ScanLevel, { where: "computer" }));
    f.setPicked(null);
  } else if (out.status === "refused" || out.status === "failed") f.setError(out.message);
}

export async function saveProject(which: "land" | "scan", forms: MergeQueueForms): Promise<void> {
  const f = flows[which];
  const value = f.picked();
  if (!value) return;
  f.setError(null);
  f.setStatus(null);
  forms.projectForm.field(f.projectField).pick(value as never);
  f.setPicked(null);
  forms.held.begin();
}

export async function clearOverride(which: "land" | "scan", c: { id: string; transport: Transport; notify(): void; reload(): Promise<void>; busy: boolean }): Promise<void> {
  if (!c.id || c.busy) return;
  const f = flows[which];
  f.setError(null);
  f.setStatus(null);
  const a = await mqRoute<unknown>(c.transport, mqPath(c.id, `${f.path}/override`), { method: "DELETE" });
  if (!a.ok) {
    f.setError(a.message);
    return;
  }
  f.setStatus(
    which === "land"
      ? `Cleared this computer's choice. The project's ${HOW_SHORT[S.viewNow()?.settings?.how?.project ?? "local"]} applies from the next Land.`
      : scanClearedWords({ project: S.viewNow()?.settings?.landing.scan.project }),
  );
  c.notify();
  await c.reload();
}

export async function runSetup(
  tr: Transport,
  c: { id: string; announce(text: string): void; leaveSettings(): void; navigate(hash: string): void },
): Promise<SaveOutcome> {
  if (!c.id) return { status: "skipped", why: "clean" };
  setSetupRunning(true);
  setSetupError(null);
  setSetupOpened(null);
  try {
    const a = await mqRoute<SetupOpened>(tr, `/api/projects/${encodeURIComponent(c.id)}/setup`, { method: "POST", body: { from: "settings" } });
    if (!a.ok) {
      setSetupError(a.message);
      c.announce(a.message);
      return { status: a.outcome, message: a.message, partial: false, ...(a.status ? { http: a.status } : {}) };
    }
    const word = a.body.reopened ? "Opened the setup chat." : "Started the setup chat.";
    setSetupOpened(word);
    c.announce(word);
    c.leaveSettings();
    c.navigate(projectSessionHref(c.id, a.body.path));
    return { status: "saved", notes: [] };
  } finally {
    setSetupRunning(false);
  }
}

export async function useNewChatModel(which: "review" | "thread", forms: MergeQueueForms, announce: (text: string) => void): Promise<void> {
  S.setModelError(null);
  withCachedPreRead(() => forms.computerForm.field(which === "review" ? "merge-queue.review-model" : "merge-queue.thread-model").pick(null));
  const out = await forms.computerForm.save();
  if (out.status === "refused" || out.status === "failed") S.setModelError({ which, message: out.message });
  else if (out.status === "saved" || out.status === "skipped") {
    S.setModelChoosing(null);
    announce(which === "review" ? "The review uses the new-chat model again. Applies from the next review." : "The merge thread uses the new-chat model again. Applies from the next fresh merge thread.");
  }
}

export async function confirmProjectSave(forms: MergeQueueForms, notify: () => void): Promise<void> {
  if (S.pendingBusyNow() || S.confirmBusyNow()) return;
  setConfirmBusy(true);
  try {
    let pending: ReturnType<typeof forms.held.confirm>;
    withCachedPreRead(() => {
      pending = forms.held.confirm();
    });
    const out = await pending!;
    if (out.status === "saved") {
      setSaveError(null);
      notify();
    } else if ((out.status === "refused" || out.status === "failed") && out.message) {
      setSaveError(out.message);
    }
  } finally {
    setConfirmBusy(false);
  }
}

export async function cancelPendingSave(c: { id: string; transport: Transport; notify(): void; reload(): Promise<void>; pendingBusy: boolean }): Promise<void> {
  if (!c.id || c.pendingBusy) return;
  setPendingBusy(true);
  setPendingError(null);
  const a = await mqRoute<{ cancelled?: boolean }>(c.transport, mqPath(c.id, "settings/pending"), { method: "DELETE" });
  setPendingBusy(false);
  if (!a.ok) {
    setPendingError(a.message);
    return;
  }
  await c.reload();
  S.setLastSave({ text: "Cancelled the waiting save. Nothing changed." });
  c.notify();
}

export interface SwitchProjectCtx {
  currentId: string | null;
  dirty: boolean;
  openProject(p: import("./merge-queue-screen").MqProjectRow): Promise<void>;
  discardDraft(): void;
}

export async function pickProject(next: string, c: SwitchProjectCtx): Promise<void> {
  if (next === c.currentId) return;
  if (c.dirty && c.currentId) {
    S.setAskSwitch(next);
    return;
  }
  const proj = (S.projectsNow() ?? []).find((p) => p.id === next);
  if (proj) await c.openProject(proj);
}

export async function discardAndSwitch(c: SwitchProjectCtx & { next: string | null }): Promise<void> {
  S.setAskSwitch(null);
  c.discardDraft();
  if (!c.next) return;
  const proj = (S.projectsNow() ?? []).find((p) => p.id === c.next);
  if (proj) await c.openProject(proj);
}
