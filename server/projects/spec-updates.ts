import { lstatSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_SPEC, ROOT_FILE, claimsRootOf, gitBlobs, readSpecFs, readSpecGit, recordsIn, type SpecRead, type SpecRecord } from "../../pi-config/extensions/spec/core/layout.mjs";
import { declarationSpans } from "../../pi-config/extensions/spec/core/sova-spec.mjs";
import type { SpecInterval, SpecLanding, SpecMetric, SpecPending } from "../../shared/spec-view";
import { MergeHistory } from "../merge-queue/history";
import { projectKey } from "../merge-queue/store";
import { unofficialDrafts } from "../spec-drafts-state";
import { stateRoot } from "../state-root";
import { execGit } from "../worktrees";
import { bucketRows, updates } from "./spec-metrics";

interface Landing { at: string; day: string; from?: string; revision?: string }
interface Words { title: string; text: string; code: string[] }
type Snapshot = Map<string, Words>;
const revision = (v: unknown) => typeof v === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v) ? v : undefined;

// Only the queue's immutable history. Opening a queue would also reconcile it and write state.
function historyOf(root: string, interval?: SpecInterval): Landing[] | undefined {
  const history = new MergeHistory(join(stateRoot(), "merge-queue", projectKey(root)));
  const months = history.months();
  if (!months.length) return undefined;
  const landings = new Map<string, Landing>();
  for (const month of months) {
    if (interval && (month < interval.since.slice(0, 7) || month > interval.until.slice(0, 7))) continue;
    for (const row of history.readMonth(month, true)) {
      if (row.state !== "landed") continue;
      const landed = row.entry?.landed;
      const at = Date.parse(landed?.at ?? row.finalAt);
      if (!Number.isFinite(at)) return undefined;
      const day = new Date(at).toISOString().slice(0, 10);
      if (interval && (day < interval.since || day >= interval.until)) continue;
      landings.set(row.id, { at: new Date(at).toISOString(), day, from: revision(landed?.from), revision: revision(landed?.sha) });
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

async function readChanges(root: string, landings: Landing[]): Promise<SpecLanding[]> {
  const rows: SpecLanding[] = [];
  const prefixResult = await execGit(["rev-parse", "--show-prefix"], { cwd: root });
  const prefix = prefixResult.stdout.replace(/\/?\n$/, "");
  // Adjacent landings share a revision. Keep only the last image, only during this request.
  let last: { revision: string; words: Snapshot } | undefined;
  const at = (ref: string) => last?.revision === ref ? last.words : snapshot(readSpecGit(root, ref, { prefix, withProse: true }));
  for (const landing of landings) {
    const { day, from, revision } = landing;
    const add = (promise: string | null, promiseTitle: string, state: SpecLanding["state"], why?: string) => {
      rows.push({ id: `l${rows.length + 1}`, day, revision, promise, promiseTitle, state, why });
    };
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
      for (const id of touched) {
        const a = before?.get(id), b = after?.get(id);
        const title = b?.title || a?.title || "";
        if (!a?.text || !b?.text) add(id, title, "unknown", "The promise's wording wasn't available on both sides of this landing.");
        else add(id, title, a.text === b.text ? "neutral" : "updated");
      }
    } catch {
      add(null, "", "unknown", "The landing's history couldn't be read.");
    }
  }
  return rows;
}

export async function readRuleUpdates(root: string, interval: SpecInterval, local: boolean): Promise<SpecMetric> {
  if (!local) return { ...updates, read: "not-read", why: "Open the project on its own host to read landing history and pending wording." };
  const pending = drafts(root);
  let landings: Landing[] | undefined;
  try { landings = historyOf(root, interval); } catch {
    return { ...updates, ...pending, read: "not-read", why: "The project's landing history couldn't be read in full." };
  }
  if (!landings) return { ...updates, ...pending, read: "not-read", why: "The project's landing history isn't available on this host." };
  const rows = await readChanges(root, landings);
  const buckets = bucketRows(rows, { updated: "Wording updated", neutral: "Neutral", unknown: "Unknown" }, (r) => r.state);
  return { ...updates, ...pending, read: "ok", denominator: rows.length, buckets, landings: rows, groups: [], sessions: [] };
}
