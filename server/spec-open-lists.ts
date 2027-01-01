// The one writer of `openFindings`, the differences still open on a promise's record in a draft
// (§tools.spec-agreed/open-findings). What each list should hold is the caller's answer, asked inside the drafts lock on
// what the draft holds then; a draft the user approved for landing is left as it is while that approval stands.
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dirKindsOf, claimsRootOf, openIdsOf, readSpecFs, recordFileOf, recordFileText, ROOT_FILE, serialize, type Records, withOpenIds } from "../pi-config/extensions/spec/core/layout.mjs";
import type { FindingId } from "../shared/spec-ledger";
import { approvalStands } from "./nothing-left";
import { withDraftsLock } from "./spec-drafts-state";
import { execGit, linkedCheckoutOf } from "./worktrees";

/** § id → its list; only the records that have one. */
export type OpenLists = Record<string, FindingId[]>;
/** What a draft began from and holds now. `records`: every § id it has a record of now. */
export interface ReadLists { base: OpenLists; now: OpenLists; records: ReadonlySet<string> }

const draftsOf = (root: string) => join(root, ".sova/spec/drafts");
const listsOf = (records: Records): OpenLists => Object.fromEntries(Object.entries(records).flatMap(([id, r]) => (openIdsOf(r).length ? [[id, [...openIdsOf(r)].sort()]] : [])));

function readSide(root: string, draft: string, side: "base" | "spec") {
  const got = readSpecFs(join(draftsOf(root), draft), side);
  if (got.state === "error") return { why: got.message };
  if (got.state === "absent") return side === "base" ? { records: {} as Records } : { why: "its spec is gone" };
  if (got.problems.length || !got.manifest) return { why: got.problems[0]?.message ?? "its records can't be read" };
  return { records: got.records, layout: got.layout, manifest: got.manifest };
}
export function readOpenLists(root: string, draft: string): ReadLists | { why: string } {
  try {
    const base = readSide(root, draft, "base"), now = readSide(root, draft, "spec");
    if ("why" in now) return { why: now.why! };
    if ("why" in base) return { why: base.why! };
    return { base: listsOf(base.records), now: listsOf(now.records), records: new Set(Object.keys(now.records)) };
  } catch (e) { return { why: e instanceof Error ? e.message : String(e) }; }
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Asks, each time it is called, which branch here the user's approval for landing stands on: its drafts stay as they are. */
export async function approvedAt(root: string): Promise<() => string | undefined> {
  const said = async (args: string[]) => {
    const r = await execGit(args, { cwd: root }).catch(() => undefined);
    return r?.code === 0 ? r.stdout.trim() : "";
  };
  const branch = await said(["symbolic-ref", "--short", "-q", "HEAD"]), top = (await said(["rev-parse", "--show-toplevel"])) || root, main = linkedCheckoutOf(top) ?? top;
  return () => (branch && approvalStands(main, branch) ? branch : undefined);
}

/**
 * Makes each record's list what `want` says, writing only the record files that change. A failure part way leaves some
 * lists written; the next call makes the rest right, since it asks again from what is there.
 */
export async function writeOpenLists(root: string, draft: string, want: (r: ReadLists) => OpenLists): Promise<{ added: OpenLists; removed: OpenLists } | { refused: string }> {
  const dir = draftsOf(root), approved = await approvedAt(root);
  const write = (): { added: OpenLists; removed: OpenLists } | { refused: string } => {
    const branch = approved();
    if (branch) return { refused: `${branch} is approved for landing, so its drafts stay as they are. What is settled now comes off with the follow-up work after it lands.` };
    if (existsSync(join(dir, ".txn")) || existsSync(join(dir, ".land"))) return { refused: "A step on this project's drafts was cut off half way. Run the draft tool's recover, then call again." };
    const lists = readOpenLists(root, draft), side = readSide(root, draft, "spec");
    if ("why" in lists) return { refused: `The draft ${draft} can't be read: ${lists.why}.` };
    if ("why" in side || !side.manifest) return { refused: `The draft ${draft} can't be read.` };
    const wanted = want(lists), added: OpenLists = {}, removed: OpenLists = {}, records = { ...side.records };
    for (const id of new Set([...Object.keys(lists.now), ...Object.keys(wanted)])) {
      const was = lists.now[id] ?? [], next = [...new Set(wanted[id] ?? [])].sort();
      if (same(was, next)) continue;
      const record = records[id];
      if (!record) return { refused: `The draft ${draft} has no record of ${id}, so its open differences have nowhere to be.` };
      records[id] = withOpenIds(record, next);
      const [plus, minus] = [next.filter((x) => !was.includes(x)), was.filter((x) => !next.includes(x))];
      if (plus.length) added[id] = plus;
      if (minus.length) removed[id] = minus;
    }
    const moved = [...new Set([...Object.keys(added), ...Object.keys(removed)])];
    if (!moved.length) return { added, removed };
    const kinds = dirKindsOf(side.manifest), claims = claimsRootOf(side.manifest) ?? "claims", files = new Map<string, string>();
    if (side.layout === 1) files.set(ROOT_FILE, serialize(1, { ...side.manifest, claims: records }).get(ROOT_FILE)!);
    else for (const id of moved) {
      const rel = recordFileOf(id, kinds);
      files.set(`${claims}/${rel}`, recordFileText(Object.fromEntries(Object.entries(records).filter(([x]) => recordFileOf(x, kinds) === rel))));
    }
    for (const [rel, text] of files) {
      const file = join(dir, draft, "spec", rel), next = `${file}.${process.pid}.tmp`;
      if (readFileSync(file, "utf8") === text) continue;
      try { writeFileSync(next, text, { flag: "wx" }); renameSync(next, file); } catch (e) { rmSync(next, { force: true }); throw e; }
    }
    return { added, removed };
  };
  try {
    const got = await withDraftsLock(dir, write);
    return got.busy ? { refused: "Another step is writing the project's drafts. Call again in a moment." } : got.value;
  } catch (e) { return { refused: `The lists of the draft ${draft} couldn't be written: ${e instanceof Error ? e.message : String(e)}.` }; }
}
