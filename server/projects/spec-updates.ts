import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SPEC, ROOT_FILE, claimsRootOf, gitBlobs, readSpecFs, readSpecGit, recordsIn, type SpecRead, type SpecRecord } from "../../pi-config/extensions/spec/core/layout.mjs";
import { declarationSpans } from "../../pi-config/extensions/spec/core/sova-spec.mjs";
import type { SpecDistinctLandings, SpecInterval, SpecLanding, SpecMetric, SpecPending, SpecSessionLanding, SpecSessionLandings } from "../../shared/spec-view";
import { MergeHistory } from "../merge-queue/history";
import { projectKey } from "../merge-queue/store";
import { unofficialDrafts } from "../spec-drafts-state";
import { stateRoot } from "../state-root";
import { execGit } from "../worktrees";
import { bucketRows, updates } from "./spec-metrics";

interface Landing { at: string; day: string; from?: string; revision?: string; session?: string }
interface Words { title: string; text: string; code: string[] }
type Snapshot = Map<string, Words>;
const revision = (v: unknown) => typeof v === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v) ? v : undefined;

/** The additive distinct figure: one landed change per landing, however many promises it touched. */
const DISTINCT: Pick<SpecDistinctLandings, "definition" | "denominatorLabel"> = {
  definition: "Landed changes that changed the wording of at least one promise whose mapped code they touched, counted once per landing. A landing whose wording couldn't be read is unknown.",
  denominatorLabel: "landed changes in this period that touched a promise's mapped code",
};

// Only the queue's immutable history. Opening a queue would also reconcile it and write state.
// A session filter is exact: only the entry's own optional session id, never an owner, branch or parent.
function historyOf(root: string, interval?: SpecInterval, session?: string): Landing[] | undefined {
  const history = new MergeHistory(join(stateRoot(), "merge-queue", projectKey(root)));
  const months = history.months();
  if (!months.length) return undefined;
  const landings = new Map<string, Landing>();
  for (const month of months) {
    if (interval && (month < interval.since.slice(0, 7) || month > interval.until.slice(0, 7))) continue;
    for (const row of history.readMonth(month, true)) {
      if (row.state !== "landed") continue;
      const linked = typeof row.entry?.session === "string" ? row.entry.session : undefined;
      if (session !== undefined && linked !== session) continue;
      const landed = row.entry?.landed;
      const at = Date.parse(landed?.at ?? row.finalAt);
      // A read never turns a damaged row into "no link": refuse the read instead.
      if (!Number.isFinite(at)) throw new Error("The landing history has no readable time.");
      const day = new Date(at).toISOString().slice(0, 10);
      if (interval && (day < interval.since || day >= interval.until)) continue;
      landings.set(row.id, {
        at: new Date(at).toISOString(), day,
        ...(linked !== undefined && { session: linked }),
        from: revision(landed?.from), revision: revision(landed?.sha),
      });
    }
  }
  return [...landings.values()].sort((a, b) => a.at.localeCompare(b.at));
}

type Mapping = { file: string; revision: string; at: string };

/** The first landed record naming both this promise and this file. An agreement is not a
 * mapping date. Read the first tree through the layout reader, then only changed record files
 * between successive landings. A layout change starts a fresh read. No state survives the read. */
export async function mappedSince(root: string): Promise<Map<string, Mapping[]>> {
  const found = new Map<string, Map<string, Mapping>>();
  const landings = historyOf(root);
  if (!landings?.length) return new Map();
  const base = await execGit(["rev-parse", "--show-prefix"], { cwd: root });
  if (base.code !== 0) return new Map();
  const prefix = base.stdout.replace(/\/?\n$/, "");
  let last: string | undefined;
  let claims = "";
  for (const { revision: rev, at } of landings) {
    if (!rev || Date.parse(at) > Date.now()) continue;
    const remember = (records: Record<string, SpecRecord>) => {
      for (const [id, r] of Object.entries(records)) {
        if ((r?.kind !== "behavior" && r?.kind !== "surface") || !Array.isArray(r.code)) continue;
        const files = found.get(id) ?? new Map<string, Mapping>();
        for (const file of r.code) if (typeof file === "string" && !files.has(file)) files.set(file, { file, revision: rev, at });
        found.set(id, files);
      }
    };
    if (last && claims) {
      const diff = await execGit(["diff", "--relative", "--no-ext-diff", "--no-renames", "--name-only", "-z", last, rev, "--", DEFAULT_SPEC], { cwd: root });
      const changed = diff.stdout.split("\0");
      if (diff.code === 0 && !changed.includes(`${DEFAULT_SPEC}/${ROOT_FILE}`)) {
        const paths = changed.filter((p) => p.startsWith(claims) && p.endsWith(".json"));
        if (paths.some((p) => /[\r\n]/.test(p))) return new Map();
        const blobs = gitBlobs(root, paths.map((p) => `${rev}:${prefix ? prefix + "/" : ""}${p}`));
        if (!(blobs instanceof Map)) return new Map();
        for (const body of blobs.values()) if (body) remember(recordsIn(JSON.parse(body)));
        last = rev;
        continue;
      }
    }
    const spec = readSpecGit(root, rev, { prefix });
    if (spec.state !== "present" || spec.problems.length) { last = undefined; continue; }
    remember(spec.records);
    last = rev;
    claims = `${DEFAULT_SPEC}/${claimsRootOf(spec.manifest)}/`;
  }
  return new Map([...found].map(([id, files]) => [id, [...files.values()]]));
}

// Compare declarations, never whole-file differences: a neighbouring promise in the same file
// can change without changing a word of this one. Only the record's own mapped paths count.
function snapshot(spec: SpecRead): Snapshot | undefined {
  if (spec.state === "absent") return new Map();
  if (spec.state !== "present" || spec.problems.length || !spec.claimBodies) return undefined;
  const promises: Snapshot = new Map();
  for (const body of spec.claimBodies.values()) {
    const lines = body.split(/\r?\n/);
    for (const { id, lines: [start, end] } of declarationSpans(body)) {
      const r = spec.records[id];
      if (!r || (r.kind !== "surface" && r.kind !== "behavior")) continue;
      if (promises.has(id)) return undefined;
      const text = lines.slice(start - 1, end).join("\n");
      const title = text.split("\n", 1)[0]!.split(id)[1]?.replace(/^\s*[—–-]?\s*/, "") ?? "";
      promises.set(id, { title, text, code: Array.isArray(r.code) ? r.code : [] });
    }
  }
  for (const [id, r] of Object.entries(spec.records)) {
    if ((r?.kind === "surface" || r?.kind === "behavior") && !promises.has(id)) {
      promises.set(id, { title: "", text: "", code: Array.isArray(r.code) ? r.code : [] });
    }
  }
  return promises;
}

// No draft name or pending prose leaves this read. An unchanged draft or one already made
// official contributes nothing. Deduplicate two drafts still changing the same promise.
function drafts(root: string): { pending: SpecPending[]; pendingWhy?: string } {
  const pending: SpecPending[] = [];
  const seen = new Set<string>();
  try {
    let path = root;
    for (const part of `${DEFAULT_SPEC}/drafts`.split("/")) {
      path = join(path, part);
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (!stat) return { pending };
      if (!stat.isDirectory()) throw new Error();
    }
    for (const name of unofficialDrafts(root) ?? []) {
      const read = (tree: string) => snapshot(readSpecFs(root, `${DEFAULT_SPEC}/drafts/${name}/${tree}`, { withProse: true }));
      const base = read("base"), proposal = read("spec");
      if (!base || !proposal) throw new Error();
      for (const [promise, words] of proposal) {
        if (!words.text || base.get(promise)?.text === words.text || seen.has(promise)) continue;
        seen.add(promise);
        pending.push({ id: `p${pending.length + 1}`, promise, promiseTitle: words.title });
      }
    }
    return { pending };
  } catch {
    return { pending, pendingWhy: "Some pending wording couldn't be read." };
  }
}

/** What one landing did to each promise whose mapped code it touched; no outcomes means its history wasn't read. */
interface LandingOutcome { promise: string; promiseTitle: string; state: "updated" | "neutral" | "unknown"; why?: string }
interface LandingResult { at: string; day: string; revision?: string; session?: string; outcomes?: LandingOutcome[]; why?: string }

function landingState(result: LandingResult): "updated" | "neutral" | "unknown" {
  if (!result.outcomes) return "unknown";
  if (result.outcomes.some((o) => o.state === "updated")) return "updated";
  if (result.outcomes.some((o) => o.state === "unknown")) return "unknown";
  return "neutral";
}

/**
 * Compare each landing's wording at both revisions. A landing that touched no promise's mapped code
 * keeps an empty outcomes list and enters no count; one whose history wasn't read gets one reason.
 */
async function readLandings(root: string, landings: Landing[]): Promise<LandingResult[]> {
  const results: LandingResult[] = [];
  const prefixResult = await execGit(["rev-parse", "--show-prefix"], { cwd: root });
  const prefix = prefixResult.stdout.replace(/\/?\n$/, "");
  // Adjacent landings share a revision. Keep only the last image, only during this request.
  let last: { revision: string; words: Snapshot } | undefined;
  const at = (ref: string) => last?.revision === ref ? last.words : snapshot(readSpecGit(root, ref, { prefix, withProse: true }));
  for (const landing of landings) {
    const { at: when, day, from, revision, session } = landing;
    const base = { at: when, day, ...(revision !== undefined && { revision }), ...(session !== undefined && { session }) };
    try {
      if (!from || !revision || prefixResult.code !== 0) throw new Error();
      const diff = await execGit(["diff", "--relative", "--no-ext-diff", "--no-renames", "--name-only", "-z", from, revision, "--", "."], { cwd: root });
      if (diff.code !== 0) throw new Error();
      const paths = new Set(diff.stdout.split("\0").filter(Boolean));
      const before = at(from);
      const after = [...paths].some((p) => p.startsWith(`${DEFAULT_SPEC}/`)) ? at(revision) : before;
      if (after) last = { revision, words: after };
      if (!before && !after) throw new Error();
      const touched = new Set<string>();
      for (const image of [before, after]) {
        for (const [id, words] of image ?? []) if (words.code.some((p) => paths.has(p))) touched.add(id);
      }
      if ((!before || !after) && !touched.size) throw new Error();
      const outcomes: LandingOutcome[] = [];
      for (const id of touched) {
        const a = before?.get(id), b = after?.get(id);
        const title = b?.title || a?.title || "";
        if (!a?.text || !b?.text) outcomes.push({ promise: id, promiseTitle: title, state: "unknown", why: "The promise's wording wasn't available on both sides of this landing." });
        else outcomes.push({ promise: id, promiseTitle: title, state: a.text === b.text ? "neutral" : "updated" });
      }
      results.push({ ...base, outcomes });
    } catch {
      results.push({ ...base, why: "The landing's history couldn't be read." });
    }
  }
  return results;
}

/** The existing promise–landing table: one row per landing and touched promise; one unknown row for a landing read no further. */
function pairRows(results: LandingResult[]): SpecLanding[] {
  const rows: SpecLanding[] = [];
  for (const result of results) {
    if (result.outcomes === undefined) {
      rows.push({ id: `l${rows.length + 1}`, day: result.day, revision: result.revision, promise: null, promiseTitle: "", state: "unknown", why: result.why });
      continue;
    }
    for (const outcome of result.outcomes) {
      rows.push({ id: `l${rows.length + 1}`, day: result.day, revision: result.revision, promise: outcome.promise, promiseTitle: outcome.promiseTitle, state: outcome.state, why: outcome.why });
    }
  }
  return rows;
}

/** The additive figure: the same landings counted once each, however many promises a landing touched. */
function distinctOf(results: LandingResult[]): SpecDistinctLandings {
  const counted = results.filter((r) => r.outcomes === undefined || r.outcomes.length > 0);
  const counts = { updated: 0, neutral: 0, unknown: 0 };
  for (const result of counted) counts[landingState(result)]++;
  return { ...DISTINCT, total: counted.length, ...counts };
}

/** One session's landed wording, from the results the queue links to exactly that session. */
function sessionAnswer(session: string, results: LandingResult[]): SpecSessionLandings {
  const mine = results.filter((r) => r.session === session);
  if (!mine.length) return { state: "unknown", why: "No landed change names this session." };
  const counted = mine.filter((r) => r.outcomes === undefined || r.outcomes.length > 0);
  if (!counted.length) {
    return { state: "linked", denominator: 0, counts: { updated: 0, neutral: 0, unknown: 0 }, landings: [], why: "No landed change touched a promise's mapped code." };
  }
  const landings: SpecSessionLanding[] = counted.map((result, index) => {
    const state = landingState(result);
    return {
      id: `s${index + 1}`, at: result.at, revision: result.revision,
      updated: state === "updated" ? true : state === "neutral" ? false : null,
      promises: (result.outcomes ?? []).map((outcome) => ({
        id: outcome.promise, title: outcome.promiseTitle,
        changed: outcome.state === "updated" ? true : outcome.state === "neutral" ? false : null,
        why: outcome.why,
      })),
      why: result.why,
    };
  });
  const counts = { updated: 0, neutral: 0, unknown: 0 };
  for (const result of counted) counts[landingState(result)]++;
  return { state: "linked", denominator: landings.length, counts, landings };
}

const NOT_READ = "Open the project on its own host to read its landing history.";
const UNREADABLE = "The project's landing history couldn't be read in full.";

/** Every requested session's landed wording from one history read and one wording pass. No state survives the read. */
export async function readSessionsLandings(root: string, sessions: readonly string[], local: boolean): Promise<Map<string, SpecSessionLandings>> {
  const wanted = [...new Set(sessions)];
  const answers = new Map<string, SpecSessionLandings>();
  if (!wanted.length) return answers;
  if (!local) {
    for (const session of wanted) answers.set(session, { state: "not-read", why: NOT_READ });
    return answers;
  }
  const wantedSet = new Set(wanted);
  let results: LandingResult[];
  try {
    const landings = historyOf(root);
    results = landings === undefined ? [] : await readLandings(root, landings.filter((l) => l.session !== undefined && wantedSet.has(l.session)));
  } catch {
    for (const session of wanted) answers.set(session, { state: "not-read", why: UNREADABLE });
    return answers;
  }
  for (const session of wanted) answers.set(session, sessionAnswer(session, results));
  return answers;
}

/** One session's landed wording over all available history; exact queue session id only. */
export async function readSessionLandings(root: string, session: string, local: boolean): Promise<SpecSessionLandings> {
  return (await readSessionsLandings(root, [session], local)).get(session) ?? { state: "unknown", why: "No landed change names this session." };
}

export async function readRuleUpdates(root: string, interval: SpecInterval, local: boolean): Promise<SpecMetric> {
  if (!local) return { ...updates, read: "not-read", why: "Open the project on its own host to read landing history and pending wording." };
  const pending = drafts(root);
  let landings: Landing[] | undefined;
  try { landings = historyOf(root, interval); } catch {
    return { ...updates, ...pending, read: "not-read", why: "The project's landing history couldn't be read in full." };
  }
  if (!landings) return { ...updates, ...pending, read: "not-read", why: "The project's landing history isn't available on this host." };
  const results = await readLandings(root, landings);
  const rows = pairRows(results);
  const buckets = bucketRows(rows, { updated: "Wording updated", neutral: "Neutral", unknown: "Unknown" }, (r) => r.state);
  return { ...updates, ...pending, read: "ok", denominator: rows.length, buckets, landings: rows, groups: [], sessions: [], distinctLandings: distinctOf(results) };
}
