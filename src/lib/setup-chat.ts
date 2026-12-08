// A project's Setup chat as the pages draw it: the one standing chat per project that investigates it, asks what it
// can't find, draws the merge, release and deploy plan, proves the proposed checks with a dry run on its own branch, and proposes
// the whole pipeline there for you to land. The words each surface says, and whether Land is offered. Pure.
import type { SetupChatView, SetupOpening, SetupProposal, SetupProposalFile, SetupStatus, SetupTrial, SetupTrialCheck } from "../../shared/setup-chat";
import type { NeedsTone } from "./needs-you-row";

export type { SetupChatView, SetupOpening, SetupProposal, SetupProposalFile, SetupStatus, SetupTrial, SetupTrialCheck };

/** A setup proposal's line on a project whose merge queue is switched off. */
export const OFF_SETUP_LAND_LINE = "Turn the merge queue on to land its setup.";

/** The surfaces that offer the Setup chat. */
export type SetupSurface = "merge-queue" | "releases" | "deploy" | "settings";

/** The button: Set Up with a Chat until the part is set up, then Change Setup (both open the same chat). */
export const setupButtonLabel = (setUp: boolean): string => (setUp ? "Change Setup" : "Set Up with a Chat");

/**
 * What a surface says while its part isn't set up: what the part does, then what setting up changes, in plain
 * sentences; `target` is the branch everything lands on.
 */
export function notSetUpWords(surface: SetupSurface, target: string): { title: string; body: string } {
  switch (surface) {
    case "merge-queue":
    case "settings":
      return {
        title: "No merge queue settings are set up for this project",
        body:
          `Until they are, its chats merge branches into ${target} themselves when you ask. ` +
          `Every branch you approve is merged onto ${target} in a separate copy and checked there; ${target} then moves to exactly that commit. ` +
          "Once it is set up, branches land here only through the queue.",
      };
    case "releases":
      return {
        title: "Releases aren't set up for this project",
        body:
          `A release tags ${target} with a version, writes its notes and runs each step you agree on; until releases are set up, nothing here starts one. ` +
          "The Setup chat reads the project, asks how it releases, then proposes a release playbook and a release section of .sova/project.json on a branch to land, with the merge queue and deploys.",
      };
    case "deploy":
      return {
        title: "Main declares no deploy yet.",
        body: "A deploy ships a commit to a place you name, verifies it there, and can roll it back. The Setup chat asks how each target ships and proposes it on a branch; it runs nothing.",
      };
  }
}

/** The chat's state in a few words, for the line beside its button (null: nothing worth a line). */
export function chatLine(c: SetupChatView | null | undefined): { word: string; tone: "accent" | "warn" | "neutral"; live?: true } | null {
  if (!c) return null;
  if (c.state === "waiting") return { word: c.questions ? `${c.questions} ${c.questions === 1 ? "question" : "questions"} for you` : "Waiting on you", tone: "warn" };
  if (c.state === "working") return { word: "Working", tone: "accent", live: true };
  if (c.state === "proposed") return { word: "Proposed", tone: "warn" };
  return null;
}

/** A check's dry-run result, as its chip says it. */
export function trialChip(c: SetupTrialCheck): { word: string; tone: "success" | "error" | "accent" | "neutral"; live?: true } {
  if (c.state === "passed") return { word: "Passed", tone: "success" };
  if (c.state === "failed") return { word: "Failed", tone: "error" };
  if (c.state === "running") return { word: "Running", tone: "accent", live: true };
  if (c.state === "not-run") return { word: "Not run (unchanged)", tone: "neutral" };
  if (c.state === "skipped") return { word: "Skipped", tone: "neutral" };
  return { word: "Waiting", tone: "neutral" };
}

/** A duration in the dry run's words: "48s", "3m 12s". */
export function durationWords(ms: number | undefined): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m}m ${s % 60}s` : `${m}m`;
}

/** The dry run in one line: "Dry run of {sha}: passed", failed, running, stopped or couldn't run; null before the
    first one. */
export function trialLine(p: Pick<SetupProposal, "trial">): string | null {
  const t = p.trial;
  if (!t) return null;
  const sha = t.commit.slice(0, 7);
  if (t.state === "running") return `Dry run of ${sha}: running`;
  if (t.state === "passed") return `Dry run of ${sha}: passed`;
  if (t.state === "failed") return `Dry run of ${sha}: failed`;
  // Stopped (by you, its chat or a restart), or the machine's: no result for the branch either way.
  const why = t.why ? `, ${t.why.replace(/[.]\s*$/, "")}` : "";
  return t.state === "void" ? `Dry run of ${sha}: stopped${why}` : `Dry run of ${sha}: couldn't run${why}`;
}

/** The dry run shown ran on an older commit than the branch's head (the host sends the head's own, so this is a guard). */
export const trialStale = (p: Pick<SetupProposal, "trial" | "commit">): boolean => !!p.trial && p.trial.commit !== p.commit;

/**
 * What the proposal's main button is now, and the line beside it (§app.project-setup/land-gate). A setup branch lands
 * (a served project) or is merged (one the queue doesn't serve) only once a dry run of its exact head passed: the
 * queue checks a branch with the target's checks, not the branch's own. On a served project Land runs that dry run
 * first, then lands by itself; on one the queue doesn't serve yet, Run Dry Run stands in Merge Branch's place. A dry
 * run of the head that failed, stopped or couldn't run offers Run Dry Run Again (`again`). The host's own word
 * (`land`) has the last say on Land and Merge Branch.
 */
export function landState(p: SetupProposal): { action: "land" | "merge" | "trial" | "wait"; can: boolean; why?: string; again?: true } {
  const merge = p.served ? "land" : "merge";
  // Its queue is switched off: no dry run runs and nothing merges through the setup card until it is on again.
  if (p.off) return { action: "merge", can: false, why: OFF_SETUP_LAND_LINE };
  const sha = p.commit.slice(0, 7);
  if (p.problem) return { action: merge, can: false, why: `The setup on its branch doesn't read: ${p.problem.replace(/[.]\s*$/, "")}.` };
  const t = p.trial && p.trial.commit === p.commit ? p.trial : null;
  if (t?.state === "running") return { action: "wait", can: false, why: `Dry run of ${sha}: running` };
  if (!t && p.served) return p.land.can ? { action: "land", can: true, why: `A dry run of ${sha} runs first. Once it passes, it lands by itself.` } : { action: "land", can: false, why: p.land.why ?? "Not ready to land." };
  if (!t) return { action: "trial", can: true, why: `Run a dry run of ${sha} first: it merges only once its new checks pass.` };
  if (t.state !== "passed") return { action: "trial", can: true, again: true, why: t.state === "failed" ? `The dry run of ${sha} failed: run it again once it's fixed.` : `The dry run of ${sha} ${t.state === "void" ? "was stopped" : "couldn't run"}: run it again.` };
  if (!p.land.can) return { action: merge, can: false, why: p.land.why ?? "Not ready to land." };
  return { action: merge, can: true };
}

/** A queue entry that stands where the button was: one sent back to its chat doesn't, and the button returns. */
export const standsInQueue = <T extends { state: string }>(e: T | undefined): T | undefined => (e && e.state !== "needs-fix" && e.state !== "drafts-changed" ? e : undefined);

/**
 * A Needs you row's chip on a Setup proposal: landState's reading, so the chip can't say Ready while the button says
 * anything but Land or Merge Branch. No proposal: it is still being read, or couldn't be, and neither is Ready.
 */
export function setupRowChip(p: SetupProposal | null | undefined, queued: boolean): { word: string; tone: NeedsTone } {
  if (!p) return { word: "Proposed", tone: undefined };
  if (queued) return { word: "Queued", tone: undefined };
  if (p.off) return { word: "Queue off", tone: undefined };
  const st = landState(p);
  if (st.action === "wait") return { word: "Running", tone: "accent" };
  if (st.action === "trial") return !trialStale(p) && p.trial?.state === "failed" ? { word: "Failed", tone: "error" } : { word: "Your turn", tone: "warn" };
  // Served, no dry run of the head yet: Land runs one first, so it is Ready where Land is on offer.
  return st.can ? { word: "Ready", tone: "success" } : { word: "Blocked", tone: "warn" };
}

/**
 * What Land or Merge Branch brings in, as the card lists it: every file the branch changes against its target, the
 * setup's own first (the host marks them by the land gate's rule), then the rest, which the card flags: they land too.
 */
export function changedFiles(files: readonly SetupProposalFile[]): { setup: string[]; other: string[]; count: number } {
  return { setup: files.filter((f) => f.setup).map((f) => f.path), other: files.filter((f) => !f.setup).map((f) => f.path), count: files.length };
}

/** The heading's count: "Changes 3 files". */
export const changesHead = (n: number): string => `Changes ${n} ${n === 1 ? "file" : "files"}`;

// ---- the empty Setup chat's opening (§app.project-setup/opening) ----------------------------------------------

/** Under the opening line: what Sova told the chat, folded (Show) or open (Hide). */
export const setupToldLabel = (open: boolean): string => `${open ? "Hide" : "Show"} What the Chat Was Told`;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A list of names, the first 4 and a count of the rest. */
const someOf = (names: readonly string[]): string => (names.length > 4 ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more` : names.join(", "));

/** The current setup in 3 lines, one per part, from Sova's own count of the target's setup (§design.copy-deck/project-setup, The opening). Pure. */
export function openingLines(o: SetupOpening): string[] {
  const m = o.merge;
  const review = m?.review ? ", with a review" : "";
  const merge = !m ? "The merge queue isn't set up." : m.checks.length ? `Branches land on ${m.target} after ${plural(m.checks.length, "check")} (${someOf(m.checks)})${review}.` : `Branches land on ${m.target} once they merge cleanly, with no checks${review}.`;
  const r = o.release;
  const release = !r ? "Releases aren't set up." : `Releases: ${[r.scheme, r.steps ? plural(r.steps, "step") : ""].filter(Boolean).join(", ") || "set up"}.`;
  const deploy = !o.deploy ? "Deploy isn't set up." : o.deploy.targets.length ? `Deploy: ${plural(o.deploy.targets.length, "target")} (${someOf(o.deploy.targets)}).` : "Deploy: no targets yet.";
  return [merge, release, deploy];
}

/** The landing health line: the queue's own count (history summary), or that nothing is counted yet. Null when the queue doesn't serve the project. */
export const openingHealth = (o: SetupOpening): string | null => (o.health?.line ? o.health.line : o.merge ? "Last 30 days: nothing landed." : null);

/** The opening's choices: each puts its sentence in the message box, to edit before sending; nothing is sent. */
export const setupChoices = (project: string): readonly { label: string; text: string }[] => [
  { label: "Review How Landing Is Going", text: "Review how landing has gone over the last 30 days: what slowed branches down and what setup could fix." },
  { label: "Change the Merge Checks", text: "I want to change the merge checks: " },
  { label: "Change Releases or Deploy", text: `I want to change how ${project} releases or deploys: ` },
  { label: "Draw the Current Setup", text: "Draw the current setup." },
];
