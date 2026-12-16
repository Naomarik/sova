// Host only. Chat processes ask the host rather than keeping a second journal.
import type { WorkerSpec } from "../shared/chat-runtime";
import { parseMinorFlag } from "../pi-config/extensions/mode/minor.ts";
import { activeTrees } from "../pi-config/extensions/worktrees/state.ts";
import { WORKTREES } from "./harness/state-kinds";
import { stateView } from "./harness/state-view";
import { branchOf, readPi } from "./harness/pi/reader";
import { chatModeOf } from "./mode-state";
import type { SpecWork } from "./spec-readiness";
import { specRootFor } from "./spec-coding-tool";
import { targetOfCwd } from "./targets";

// The worker host supplies this identity before the first tool runs (including
// on resume). Never accept an owner supplied in a model's tool arguments.
const supervisors = new Map<string, string>();

async function activate(work: SpecWork, explicit = false) {
  const status = await (await import("./spec-readiness")).activateSpec(work);
  // On open a blocked checkout holds Ready, not the chat or registration of its
  // other roots. Only an explicit mode switch promises tracking has started.
  if (explicit && !status.epoch) throw new Error(status.reason || "Cannot start Spec tracking. Check local state and retry.");
}

/** Called before opening, never from a turn or the status surface. A restored
 * session without an anchor is a late activation, even on a clean checkout. */
export async function openSpecWork(path: string, worker?: WorkerSpec, activating = false) {
  if (worker) {
    if (worker.kind !== "worker" || !worker.cwd || targetOfCwd(worker.cwd)) return;
    const owner = supervisors.get(worker.parent.path) ?? worker.parent.sessionId;
    supervisors.set(path, owner);
    if (!worker.extensions?.some(p => p.endsWith("/mode/spec-worker.ts")) && !parseMinorFlag(worker.flags?.minor)?.minorModes.includes("spec")) return;
    await activate({ root: worker.cwd, sessionId: owner, late: true });
    return;
  }
  const file = await readPi(path);
  const branch = branchOf(file.entries);
  const state = stateView(branch);
  if (!activating && !chatModeOf(state).minorModes.includes("spec")) return;
  const cwd = file.header?.cwd;
  if (!cwd || targetOfCwd(cwd)) return;
  const late = branch.some(h => h.kind === "user");
  const roots = new Set([cwd, ...activeTrees(state.latest(WORKTREES)?.data).map(t => t.path)]);
  for (const root of roots) await activate({ root, sessionId: file.header?.id, late }, activating);
}

export async function askSpecWork(path: string, root?: string, decision = false, writer?: { callId: string; effort?: string }): Promise<string> {
  if (writer || decision) {
    const file = await readPi(path);
    const cwd = file.header?.cwd;
    if (!cwd || targetOfCwd(cwd)) return "";
    const history = branchOf(file.entries);
    if (writer) {
      const { recordWriter } = await import("./spec-writer-provenance");
      if (file.header?.id) recordWriter(cwd, file.header.id, history, writer.callId, writer.effort, supervisors.get(path));
      return "";
    }
    const state = stateView(history);
    const { specStatus } = await import("./spec-readiness");
    const { captureSpecChoices } = await import("./spec-decisions");
    const links: ReturnType<typeof captureSpecChoices> = [];
    for (const folder of new Set([cwd, ...activeTrees(state.latest(WORKTREES)?.data).map(t => t.path)])) {
      const { epoch } = specStatus({ root: folder, sessionId: file.header?.id });
      if (epoch && file.header?.id) links.push(...captureSpecChoices(epoch, file.header.id, history));
    }
    return links.length ? JSON.stringify(links) : "";
  }
  if (root === undefined) {
    await openSpecWork(path, undefined, true);
    return "Spec is tracking this work.";
  }
  const file = await readPi(path);
  const state = stateView(branchOf(file.entries));
  const cwd = file.header?.cwd ?? "";
  const folder = specRootFor({ cwd, state: () => state }, root);
  const result = await (await import("./spec-readiness")).finishSpec({ root: folder, sessionId: file.header?.id, late: true });
  return [`Spec: ${result.state}. This does not approve landing.`, result.reason, ...result.issues].filter(Boolean).join("\n");
}
