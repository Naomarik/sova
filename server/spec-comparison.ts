/// <reference path="./projects/spec-core.d.ts" />
// One declaration + its own record. No checkout-wide index; refresh and capture read only
// this pair, in each side's own layout. A missing baseline is not an empty baseline.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assemble, canonRecord, claimFileOf, claimsRootOf, dirKindsOf, layoutOf, recordFileOf, recordsIn, ROOT_FILE, type SpecRecord, withOpenIds } from "../pi-config/extensions/spec/core/layout.mjs";
import { storedDraftJson } from "./spec-drafts-state";
import { declarationSpans } from "../pi-config/extensions/spec/core/sova-spec.mjs";

export type PromiseChange = "added" | "removed" | "rewritten" | "details" | "reverted" | "unknown";
export interface PromiseComparison {
  revision: string;
  title: string;
  files: string[];
  before?: string;
  after?: string;
  change: PromiseChange;
  status: "pending" | "conflict" | "current" | "unavailable";
  pin?: string;
  /** The differences its record lists now. Absent: none. */
  lists?: string[];
}
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
export const validPromise = (id: string) => /^§[a-z][a-z-]*(?:\.[a-z][a-z-]*)?\/[a-z][a-z-]*$/.test(id);

// All components after the caller's allowed root, including the draft and claims folders,
// are untrusted project data. Never follow a symlink or try to read a device or FIFO.
export function specFile(root: string, rel: string): string | undefined {
  let path = root;
  const parts = [".sova", "spec", ...rel.split("/")];
  for (const [i, part] of parts.entries()) {
    if (!part || part === "." || part === ".." || part.includes("\\")) throw Error("Invalid spec path");
    path = join(path, part);
    const s = lstatSync(path, { throwIfNoEntry: false });
    if (!s) return undefined;
    if (i === parts.length - 1 ? !s.isFile() || s.size > 8 * 1024 * 1024 : !s.isDirectory()) throw Error("Unreadable spec file");
  }
  return readFileSync(path, "utf8");
}

export function passages(body: string): Map<string, string> {
  const lines = body.includes("\r") ? body.split(/\r?\n/) : body.split("\n");
  const out = new Map<string, string>();
  for (const { id, lines: [start, end] } of declarationSpans(body)) {
    if (out.has(id)) throw Error("Ambiguous declaration");
    out.set(id, lines.slice(start - 1, end).join("\n") + "\n");
  }
  return out;
}

/** What one reading of a spec has read and parsed so far, for a caller that compares many promises at once: files of
 * hundreds of KB hold them, and each would be parsed again for every promise. Never kept past that one reading. */
export type SpecMemo = Map<string, { value: unknown } | { error: unknown }>;
function once<T>(memo: SpecMemo | undefined, make: () => T, ...key: unknown[]): T {
  if (!memo) return make();
  const at = JSON.stringify(key);
  let had = memo.get(at);
  if (!had) {
    try { had = { value: make() }; } catch (error) { had = { error }; }
    memo.set(at, had);
  }
  if ("error" in had) throw had.error;
  return had.value as T;
}
/** By its content: a draft's base and the project's spec mostly hold the same file. */
function cutOnce(body: string, memo?: SpecMemo): Map<string, string> {
  if (!memo) return passages(body);
  const cuts = once(memo, () => new Map<string, Map<string, string>>(), "passages");
  let cut = cuts.get(body);
  if (!cut) cuts.set(body, cut = passages(body));
  return cut;
}

interface Side { text?: string; record?: string; /** The record without its open differences: two sides' lists always merge. */ rest?: string; files: string[]; lists?: string[] }
function side(root: string, prefix: string, id: string, hashes?: Record<string, unknown>, memo?: SpecMemo): Side {
  const read = (rel: string) => once(memo, () => {
    const body = specFile(root, prefix + rel);
    if (hashes && (body === undefined ? undefined : sha(body)) !== hashes[rel]) throw Error("Baseline lost");
    return body;
  }, "file", root, prefix, rel, !!hashes);
  const raw = read(ROOT_FILE);
  if (raw === undefined) {
    if (prefix && !hashes) throw Error("Draft unavailable");
    return { files: [] };
  }
  const manifest = JSON.parse(raw);
  if (!object(manifest)) throw Error("Invalid manifest");
  const claims = claimsRootOf(manifest);
  if (!claims) throw Error("No claims folder");
  const kinds = dirKindsOf(manifest);
  const md = claimFileOf(id, kinds);
  const body = read(`${claims}/${md}`);
  // By its content: a draft's base and the project's spec mostly hold the same file.
  const text = cutOnce(body ?? "", memo).get(id);
  let records;
  if (layoutOf(manifest) === 1) {
    records = recordsIn(manifest);
    // A bare record map is valid beside prose, not as a format 1 manifest.
    if (records === manifest) throw Error("Invalid records");
  } else {
    const rel = recordFileOf(id, kinds);
    const rawRecords = read(`${claims}/${rel}`);
    // Compare even incomplete edits; only an unreadable record map prevents comparison.
    records = once(memo, () => {
      const pair = assemble(manifest, new Map(rawRecords === undefined ? [] : [[rel, rawRecords]]), new Set(body === undefined ? [] : [md]));
      if (!pair.manifest || pair.problems.some(p => p.code === "records-unreadable")) throw Error("Invalid records");
      return pair.records;
    }, "records", root, prefix, rel);
  }
  const record: SpecRecord | undefined = recordsIn(records)[id];
  if (record !== undefined && !object(record)) throw Error("Invalid record");
  const files = Array.isArray(record?.code) ? record.code.filter((s): s is string => typeof s === "string") : [];
  const lists = Array.isArray(record?.openFindings) ? record.openFindings.filter((s): s is string => typeof s === "string") : [];
  return { text, record: canonRecord(record) ?? undefined, rest: canonRecord(record && withOpenIds(record, [])) ?? undefined, files, ...(lists.length ? { lists } : {}) };
}

function baseline(root: string, draft: string, id: string, memo?: SpecMemo): Side | undefined {
  try {
    const d = once(memo, () => JSON.parse(specFile(root, `drafts/${draft}/draft.json`) ?? "null"), "draft", root, draft);
    if (!object(d?.base?.files) || (!d.base.files[ROOT_FILE] && d.base.specExisted !== false)) return;
    return side(root, `drafts/${draft}/base/`, id, d.base.files, memo);
  } catch { return; }
}

/** The draft's record as its own landing wrote it: one with no label is given "accepted", and the receipt says so. That is
 * the landing's doing, so it never sets the two apart. */
function asLanded(root: string, draft: string, id: string, proposed: Side, memo?: SpecMemo): Side {
  if (!proposed.record) return proposed;
  const record = JSON.parse(proposed.record) as SpecRecord;
  if (record.authority !== undefined) return proposed;
  let receipts: unknown;
  try {
    const d = once(memo, () => JSON.parse(specFile(root, `drafts/${draft}/draft.json`) ?? "null"), "draft", root, draft);
    receipts = storedDraftJson(join(root, ".sova/spec/drafts", draft), d)?.promotions;
  } catch { /* one that can't be read says nothing of a landing */ }
  const gave = (p: unknown) => object(p) && object(p.landing) && Array.isArray(p.landing.authority) && p.landing.authority.includes(id);
  if (!Array.isArray(receipts) || !receipts.some(gave)) return proposed;
  const labelled = { ...record, authority: "accepted" };
  return { ...proposed, record: canonRecord(labelled) ?? undefined, rest: canonRecord(withOpenIds(labelled, [])) ?? undefined };
}

export function compareVersion(root: string, draft: string | undefined, id: string, editedFile?: string, memo?: SpecMemo): PromiseComparison | undefined {
  if (!validPromise(id) || (draft !== undefined && !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(draft))) return;
  let proposed: Side;
  try { proposed = side(root, draft ? `drafts/${draft}/spec/` : "", id, undefined, memo); } catch { return; }
  const base = draft ? baseline(root, draft, id, memo) : proposed;
  const before = base?.text, after = proposed.text;
  if (editedFile && draft) {
    // Only the canonical file may speak for the ID. A matching key in a fixture,
    // note, generated report or other promise file isn't an edit to this promise.
    try {
      const prefix = `drafts/${draft}/spec/`;
      const manifest = JSON.parse(specFile(root, prefix + ROOT_FILE) ?? "null");
      const md = claimsRootOf(manifest) + "/" + claimFileOf(id, dirKindsOf(manifest));
      const record = layoutOf(manifest) === 1 ? ROOT_FILE : md.replace(/\.md$/, ".json");
      if (editedFile !== prefix + md && editedFile !== prefix + record) return;
    } catch { return; }
  } else if (!before && !after && !base?.record && !proposed.record) return;
  const title = (after ?? before ?? "").split("\n", 1)[0]!.split(id)[1]?.replace(/^\s*[—–-]?\s*/, "") ?? "";
  const revision = sha(JSON.stringify([id, after, proposed.record]));
  const files = proposed.record ? proposed.files : base?.files ?? [];
  const lists = proposed.lists ? { lists: proposed.lists } : {};
  if (!base) return { title, revision, files, after, change: "unknown", status: "unavailable", ...lists };
  const change = before === after ? (base.record === proposed.record ? "reverted" : "details") : !before ? "added" : !after ? "removed" : "rewritten";
  const pin = versionPin(id, base, proposed);
  let status: PromiseComparison["status"] = "current";
  if (draft && change !== "reverted") {
    try {
      const current = side(root, "", id, undefined, memo);
      const landed = current.record === proposed.record ? proposed : asLanded(root, draft, id, proposed, memo);
      // Only changed units can clash; a neighbour, or a new record under unchanged
      // wording, doesn't establish a conflict with a wording-only edit.
      for (const [key, said] of [["text", "text"], ["record", "rest"]] as const) {
        if (base[key] === proposed[key] || current[key] === landed[key]) continue;
        status = [current[said], landed[said]].includes(base[said]) || current[said] === landed[said] ? "pending" : "conflict";
        if (status === "conflict") break;
      }
    } catch { status = "unavailable"; }
  }
  return { title, revision, files, before, after, change, status, pin, ...lists };
}

/** A promise's version with what it began from, each its words and its whole record, as a landing names it. The open list
 * isn't part of it: other work opens and settles what is on that. */
export const versionPin = (id: string, before: Pick<Side, "text" | "rest">, after: Pick<Side, "text" | "rest">) => sha(JSON.stringify([id, before.text, before.rest, sha(JSON.stringify([id, after.text, after.rest]))]));

/** A promise's words and baseline words alone, without its record: what a landing still proves once its draft is gone. */
export const wordsPin = (id: string, before: string | undefined, after: string | undefined) => sha(JSON.stringify(["words", id, before ?? null, after ?? null]));

/** A promise's words alone, whatever they began from: what a review was of. */
export const wordsOnly = (id: string, text: string | undefined) => sha(JSON.stringify([id, text ?? null]));

export async function comparePromise(root: string, draft: string | undefined, id: string, memo?: SpecMemo) {
  return compareVersion(root, draft, id, undefined, memo);
}
