/// <reference path="./projects/spec-core.d.ts" />
// One declaration + its own record. No checkout-wide index; refresh and capture read only
// this pair, in each side's own layout. A missing baseline is not an empty baseline.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assemble, canonRecord, claimFileOf, claimsRootOf, dirKindsOf, layoutOf, recordFileOf, recordsIn, ROOT_FILE, type SpecRecord } from "../pi-config/extensions/spec/core/layout.mjs";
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
  const lines = body.split(/\r?\n/);
  const out = new Map<string, string>();
  for (const { id, lines: [start, end] } of declarationSpans(body)) {
    if (out.has(id)) throw Error("Ambiguous declaration");
    out.set(id, lines.slice(start - 1, end).join("\n") + "\n");
  }
  return out;
}

interface Side { text?: string; record?: string; files: string[] }
function side(root: string, prefix: string, id: string, hashes?: Record<string, unknown>): Side {
  const read = (rel: string) => {
    const body = specFile(root, prefix + rel);
    if (hashes && (body === undefined ? undefined : sha(body)) !== hashes[rel]) throw Error("Baseline lost");
    return body;
  };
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
  const text = passages(body ?? "").get(id);
  let records;
  if (layoutOf(manifest) === 1) {
    records = recordsIn(manifest);
    // A bare record map is valid beside prose, not as a format 1 manifest.
    if (records === manifest) throw Error("Invalid records");
  } else {
    const rel = recordFileOf(id, kinds);
    const rawRecords = read(`${claims}/${rel}`);
    // Compare even incomplete edits; only an unreadable record map prevents comparison.
    const pair = assemble(manifest, new Map(rawRecords === undefined ? [] : [[rel, rawRecords]]), new Set(body === undefined ? [] : [md]));
    if (!pair.manifest || pair.problems.some(p => p.code === "records-unreadable")) throw Error("Invalid records");
    records = pair.records;
  }
  const record: SpecRecord | undefined = recordsIn(records)[id];
  if (record !== undefined && !object(record)) throw Error("Invalid record");
  const files = Array.isArray(record?.code) ? record.code.filter((s): s is string => typeof s === "string") : [];
  return { text, record: canonRecord(record) ?? undefined, files };
}

function baseline(root: string, draft: string, id: string): Side | undefined {
  try {
    const d = JSON.parse(specFile(root, `drafts/${draft}/draft.json`) ?? "null");
    if (!object(d?.base?.files) || (!d.base.files[ROOT_FILE] && d.base.specExisted !== false)) return;
    return side(root, `drafts/${draft}/base/`, id, d.base.files);
  } catch { return; }
}

export function compareVersion(root: string, draft: string | undefined, id: string, editedFile?: string): PromiseComparison | undefined {
  if (!validPromise(id) || (draft !== undefined && !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(draft))) return;
  let proposed: Side;
  try { proposed = side(root, draft ? `drafts/${draft}/spec/` : "", id); } catch { return; }
  const base = draft ? baseline(root, draft, id) : proposed;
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
  if (!base) return { title, revision, files, after, change: "unknown", status: "unavailable" };
  const change = before === after ? (base.record === proposed.record ? "reverted" : "details") : !before ? "added" : !after ? "removed" : "rewritten";
  const pin = sha(JSON.stringify([id, before, base.record, revision]));
  let status: PromiseComparison["status"] = "current";
  if (draft && change !== "reverted") {
    try {
      const current = side(root, "", id);
      // Only changed units can clash; a neighbour, or a new record under unchanged
      // wording, doesn't establish a conflict with a wording-only edit.
      for (const key of ["text", "record"] as const) {
        if (base[key] === proposed[key] || current[key] === proposed[key]) continue;
        status = current[key] === base[key] ? "pending" : "conflict";
        if (status === "conflict") break;
      }
    } catch { status = "unavailable"; }
  }
  return { title, revision, files, before, after, change, status, pin };
}

export async function comparePromise(root: string, draft: string | undefined, id: string) {
  return compareVersion(root, draft, id);
}
