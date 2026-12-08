/**
 * The merge thread's rulings and the queue's automatic send-back (al_3 track B), as pure helpers:
 * - the verdicts `merge.resolve` takes for a conflict, and the rulings `merge.rule` takes for everything else;
 * - what is the user's to decide (the definition the thread and the chat both rule by);
 * - the same-failure fingerprint a send-back carries (the tries counter compares them);
 * - the text of a send-back request: what failed, where its log is, the thread's diagnosis. Built from the run and
 *   the cause it is about only, so a request never repeats an earlier conflict's or review's text.
 * No fs, no queue state: queue.ts calls these.
 */
import { thingsThatLook } from "./publish-scan";
import { join } from "node:path";
import type { MergeEntry, MergeRun, ReviewFinding, SentBackFor } from "../../shared/merge-queue";
import { reviewPrint } from "./review-record";

/** merge.resolve's verdicts on a conflict. "behaviour-differs" (the old word) reads as "needs-user". */
export const RESOLVE_VERDICTS = ["no-behaviour-change", "chat-fixes", "needs-user"] as const;
export type ResolveVerdict = (typeof RESOLVE_VERDICTS)[number];
export function resolveVerdict(v: unknown): ResolveVerdict | null {
  if (v === "behaviour-differs") return "needs-user";
  return (RESOLVE_VERDICTS as readonly unknown[]).includes(v) ? (v as ResolveVerdict) : null;
}

/**
 * merge.rule's rulings (the thread's, on anything but a conflict's resolution):
 * - `chat-fixes`: the branch's chat fixes it; `text` is the diagnosis, sent with the request.
 * - `try-again`: put it back in line (a failure that wasn't the branch's, or after a machine pause); after a chat's
 *   "Can't", `text` is the other approach, sent to the chat as a new request (once).
 * - `check-again`: after a chat's "Can't" that nothing on the branch needs fixing (a flaky test, a failure the target
 *   has too), the thread agrees: back in line as it is, at the newest commit the Land covers; `text` is why. The run
 *   counts one try, and failing the same way again stops it.
 * - `needs-user`: the user decides; `text` is the question, `choices` its options.
 * - `checked` / `beyond`: a fix (by its request id) changes only what was asked / changes more (`text` says what).
 */
export const RULINGS = ["chat-fixes", "try-again", "check-again", "needs-user", "checked", "beyond"] as const;
export type Ruling = (typeof RULINGS)[number];
export const isRuling = (v: unknown): v is Ruling => (RULINGS as readonly unknown[]).includes(v);

/** How long a failure blamed on the branch waits for the thread's diagnosis before it goes back without one. */
export const RULING_WAIT_MS = 5 * 60_000;
/** At most this many choices on a decision, each at most CHOICE_MAX characters. */
export const CHOICES_MAX = 4;
export const CHOICE_MAX = 200;
/** A question, a diagnosis, an approach: at most this long. */
export const RULING_TEXT_MAX = 2000;

/** What is the user's to decide, and what is not (al_3 q3), in the words the thread and the chat both rule by. */
export const NEEDS_USER_RULE = [
  "The user's: anything a person sees or does differently (wording a person sees in the product (UI copy, messages, docs they read), layout, controls, defaults, notifications, noticeable timing, data kept or deleted, permissions and safety), a change of meaning to a promise the user agreed, and anything the branch's task never decided.",
  "Not the user's: regenerated files, recorded test outputs, lockfiles, list order with no visible effect, compile fixes, internal logs, code comments, identifiers and internal names, test names: no person using the product sees them, so two sides rewording the same comment or name is no behaviour change (keep the branch's) or the chat's to fix.",
].join(" ");

/** Choices as given: trimmed, empties dropped, at most CHOICES_MAX of at most CHOICE_MAX characters. */
export function cleanChoices(choices: unknown): string[] {
  if (!Array.isArray(choices)) return [];
  return choices
    .filter((c): c is string => typeof c === "string")
    .map((c) => c.trim().slice(0, CHOICE_MAX))
    .filter(Boolean)
    .slice(0, CHOICES_MAX);
}

/** The failing tests of a run's failed steps that are the branch's (or unblamed), "file › name". */
export function branchFailures(run: MergeRun): { step: string; label: string; detail?: string; log: string; tests: string[]; messages: string[] }[] {
  return run.steps
    .filter((s) => s.result === "failed" && s.kind !== "rerun-master" && s.kind !== "rerun-tip")
    .map((s) => {
      const f = (s.failures ?? []).filter((x) => x.blame === "branch" || !x.blame);
      return {
        step: s.id,
        label: s.label,
        ...(s.detail ? { detail: s.detail } : {}),
        log: s.log,
        tests: f.map((x) => [x.file, x.name].filter(Boolean).join(" › ")).filter(Boolean),
        messages: f.map((x) => x.message?.split("\n")[0]?.slice(0, 240) ?? "").filter(Boolean),
      };
    });
}

/**
 * The same-failure fingerprint (al_3 q2): two runs fail "the same way" when these match. A failed check: the cause, the
 * failing steps and their failing tests or files; a conflict: the conflicting files; a review: its findings; drafts:
 * the docs step's detail. Order never matters.
 */
export function fingerprintOf(f: { cause: SentBackFor | "review"; run?: MergeRun; files?: string[]; review?: string; findings?: readonly ReviewFinding[]; why?: string; tails?: Record<string, string> }): string {
  const sorted = (xs: string[]) => [...new Set(xs)].sort().join(",");
  switch (f.cause) {
    case "conflict":
      return `conflict:${sorted(f.files ?? [])}`;
    case "review":
      // Every finding, whole (a text-only one from before findings were kept: its words).
      return f.findings?.length ? `review:${reviewPrint(f.findings)}` : `review:${normalise(f.review ?? "")}`;
    case "checks":
    case "drafts": {
      // A step with no parsed tests (a typecheck, a build, the docs step) is told apart by what it says: its detail and
      // first messages, with the file paths they name kept whole (normalise drops digits, so paths are taken first).
      // `tails`: the last lines of each such step's log, when the caller read them.
      const said = (s: ReturnType<typeof branchFailures>[number]) => [s.detail ?? "", ...s.messages, f.tails?.[s.step] ?? ""].join(" ");
      const parts = f.run ? branchFailures(f.run).map((s) => `${s.step}[${s.tests.length ? sorted(s.tests) : `${sorted(pathsIn(said(s)))}|${normalise(said(s))}`}]`) : [];
      return `${f.cause}:${parts.length ? sorted(parts) : normalise(f.why ?? "")}`;
    }
    default:
      return `${f.cause}:${normalise(f.why ?? "")}`;
  }
}

/** The file paths a line names ("src/a.ts", "server/x.test.ts:12" → "server/x.test.ts"). */
function pathsIn(t: string): string[] {
  return [...t.matchAll(/[\w.@-]+(?:\/[\w.@-]+)*\.[a-z]{1,5}\b/gi)].map((m) => m[0]);
}

/** Words only, lower case, digits and hex ids dropped: two reviews of the same findings, or two whys, compare equal. */
function normalise(t: string): string {
  return t
    .toLowerCase()
    .replace(/\b[0-9a-f]{7,40}\b/g, "")
    .replace(/[0-9]+/g, "")
    .replace(/[^a-z]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

/** One send-back, as the queue knows it at that moment. */
export interface SendBackFacts {
  cause: SentBackFor | "review";
  /** One line: why it went back. */
  why: string;
  /** The run it came from (absent: before a run, e.g. what still blocks a finished branch). */
  run?: MergeRun;
  /** The run's log folder (merge.logs reads the same). */
  logDir?: string;
  /** conflict: the files as they conflict on the newest target, from this run only. */
  files?: string[];
  /** review: the reviewer's whole report, as written (review-record.ts reportText). */
  review?: string;
  /** The merge thread's diagnosis, when it gave one (on a review: its note). */
  diagnosis?: string;
  /** This try and the tries the standing approval has. */
  attempt?: { try: number; of: number };
}

/**
 * The request a send-back puts on the branch's chat queue: what failed, where its log is, the merge thread's
 * diagnosis, and what to answer. Never more than this send-back is about.
 */
/**
 * One request, one answer (§app.merge-queue/conflicts): a request that asks the chat to merge the target in also asks
 * it to make its spec drafts fit the target as merged, in the same fix, so drafts that no longer fit after the merge
 * never come back as a second round. Empty for a branch with no drafts pinned or landing without its specs.
 */
export function mergeDraftsLine(e: { target: string; approval?: { drafts?: unknown; withoutSpecs?: boolean } }): string {
  if (!e.approval?.drafts || e.approval.withoutSpecs) return "";
  return `In the same fix, make its spec drafts fit ${e.target}'s spec as merged (that needs no commit; on a clash, refresh the draft and rewrite what it marks): one Fixed answer, the commit with drafts: true, covers both.`;
}

export function sendBackText(e: Pick<MergeEntry, "branch" | "target" | "commit"> & { approval?: { drafts?: unknown; withoutSpecs?: boolean } }, f: SendBackFacts): string {
  const lines: string[] = [];
  // try 0: the conflict already there at the Land, which counts no try (queue.ts countTry): no try is named.
  const tryWords = f.attempt && f.attempt.try > 0 ? ` (try ${f.attempt.try} of ${f.attempt.of})` : "";
  switch (f.cause) {
    case "conflict": {
      const files = f.files ?? [];
      lines.push(`${e.branch} conflicts with ${e.target}${files.length ? ` in ${files.join(", ")}` : ""}, as ${e.target} is now${tryWords}.`);
      lines.push(`Merge ${e.target} into ${e.branch}, resolve the conflicts and commit.`);
      if (mergeDraftsLine(e)) lines.push(mergeDraftsLine(e));
      break;
    }
    case "review":
      // The reviewer's own words, every finding as written; the thread's note after them, never in their place.
      lines.push(`The merge queue's review found problems in ${e.branch} at ${e.commit.slice(0, 7)}${tryWords}:`);
      if (f.review?.trim()) lines.push(f.review.trim());
      if (f.diagnosis?.trim()) lines.push(`Merge thread: ${f.diagnosis.trim()}`);
      lines.push("Address each finding and commit.");
      break;
    case "names": {
      // Where and what kind, never the matched text (§app.merge-queue/names-step): the chat finds it there.
      const hits = f.run?.steps.find((s) => s.kind === "scan")?.scan?.hits ?? [];
      lines.push(`${e.branch} didn't land${tryWords}: the scan before pushing found ${thingsThatLook(hits.length)} like private names or secrets, and the user sent it back to remove them.`);
      for (const h of hits.slice(0, 12)) lines.push(`- ${h.where} · ${h.what}`);
      if (hits.length > 12) lines.push(`- … and ${hits.length - 12} more (the run's "Private names and secrets" step lists them all)`);
      lines.push(`Remove each from the branch, its files and its commit messages alike: one in an earlier commit stays in the history until that commit is rewritten (squash or reword the branch's commits onto ${e.target}). Never write the matched text in your answer.`);
      break;
    }
    case "drafts":
      lines.push(`${e.branch}'s spec drafts don't fit at landing${tryWords}: ${f.why}.`);
      lines.push("Make them fit in your drafts (that needs no commit); a new or changed promise isn't a fit: answer Needs you for it.");
      break;
    default: {
      lines.push(`${e.branch} didn't land${tryWords}: ${f.why}.`);
      for (const s of f.run ? branchFailures(f.run).slice(0, 4) : []) {
        lines.push(`- ${s.label}${s.detail ? `: ${s.detail}` : ""}${s.tests.length ? ` (${s.tests.slice(0, 3).join("; ")})` : ""}${f.logDir ? ` · log ${join(f.logDir, s.log)}` : ""}`);
        for (const m of s.messages.slice(0, 3)) lines.push(`  ${m}`);
      }
      if (f.cause === "checks") lines.push(`It passes on ${e.target} alone in the same copy, so it is this branch's to fix. Fix it and commit.`);
    }
  }
  if (f.diagnosis?.trim() && f.cause !== "review") lines.push(`The merge thread's diagnosis: ${f.diagnosis.trim()}`);
  // Short, since a batch's own line (MERGE_QUEUE_ANSWER_LINE) says it in full; a request reaching the chat any other way
  // (a chat that takes no notes) still names the verb.
  lines.push('Change only what this asks, then answer this request by its id with merge.respond: "fixed", "needs-you" (the question, its choices) or "cant". The user\'s Land stands: your checked fix goes back in line by itself.');
  return lines.join("\n");
}

/**
 * The one notification a decision sends (§app.notifications/merge-queue): "The merge queue needs you · {branch}", the
 * question, a tap opening the branch's chat at its card (or the project's Merge Queue tab when no chat shows it). Its tag
 * is per entry, so a newer decision of the same entry replaces the older one on the device.
 */
export function decisionPush(e: Pick<MergeEntry, "id" | "branch" | "session" | "decision">, project: string | null, opts: { onTab?: boolean } = {}): { title: string; body: string; hash: string; tag: string } {
  const q = e.decision?.question ?? "a decision waits for you";
  const tab = project ? `#/projects/${encodeURIComponent(project)}/merge-queue` : "#/projects";
  return {
    title: `The merge queue needs you · ${e.branch}`,
    body: q.split("\n")[0]!.slice(0, 280),
    hash: e.session && !opts.onTab ? `#/sid/${encodeURIComponent(e.session)}` : tab,
    tag: `sova:merge-decision:${e.id}`,
  };
}
