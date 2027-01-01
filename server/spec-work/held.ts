// What a draft holds now: its changed promises with their records, its agreed list and what sits beside it. Read from its
// files, whoever changed them and however. Reads only; kept while none of those files moved.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { canonical } from "../../pi-config/extensions/worktrees/state.ts";
import { AGREED_FILE, FIRST_WORDING_DIR, parseAgreed, readAgreed, REPORTS_DIR } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { canonBehavior, canonRecord, dirKindsOf, readSpecFs, type SpecRecord, withOpenIds } from "../../pi-config/extensions/spec/core/layout.mjs";
import type { FindingId, SnapshotBeside, SnapshotRow, WorkId } from "../../shared/spec-ledger";
import { type DraftRow, draftRows } from "../spec-draft-rows";
import { compareVersion, type SpecMemo, validPromise, wordsOnly } from "../spec-comparison";
import { isWorkId } from "./store";

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");
export const DRAFT_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]{0,120}$/;
export const draftFolder = (root: string, draft: string) => join(root, ".sova/spec/drafts", draft);

/** What a review of a promise is of: its id, words and record, but for the decisions, tests and open list written on it, and
 * the two labels that say how far it is, which a chat sets after the review. A landing's pin has all of it. */
export function promiseRev(id: string, text: string | undefined, record: SpecRecord | undefined): string {
  const { openFindings: _, authority: _a, evidence: _e, ...rest } = record ?? {};
  return sha(JSON.stringify([id, text ?? null, record ? canonBehavior(rest) : null]));
}
export const promiseFull = (id: string, text: string | undefined, record: SpecRecord | undefined): string => sha(JSON.stringify([id, text ?? null, canonRecord(record && withOpenIds(record, []))]));
export const lineRev = (text: string) => sha(JSON.stringify(["line", text]));

export interface HeldPromise {
  id: string;
  title: string;
  change: DraftRow["change"];
  /** Its words now, "" when the draft removes it, and before. */
  text: string;
  before: string;
  rev: string;
  /** Its words and its whole record, but for the open list. */
  full: string;
  words: string;
  pin?: string;
  wordsPin?: string;
  /** What of it the draft changes, as the draft tool's receipts name it: its words ("t:§id"), its record but for the open list ("r:§id"). */
  changes: string[];
  code: string[];
  requires: string[];
  decisions: string[];
  /** Its record is a behavior or a surface: only those take a decision. */
  decides: boolean;
  /** How many words it has, and how many of them the draft added or took out. */
  size: { words: number; changed: number };
  /** A title and nothing under it, before and now. */
  bare: boolean;
}
export interface HeldLine { id: string; text: string; rev: string }
export interface HeldDraft {
  root: string;
  draft: string;
  work?: WorkId;
  /** draft.json's createdAt. */
  made?: string;
  promises: HeldPromise[];
  /** The agreed lines nothing replaced. */
  lines: HeldLine[];
  list?: { hash: string; text: string };
  /** Why the list can't be read, where there is one. */
  listUnread?: string;
  beside: SnapshotBeside;
  /** Why a part of it can't be read: what is above may lack something. */
  problems: string[];
  /** Every record it has now, by § id: its open list. */
  open: ReadonlyMap<string, readonly FindingId[]>;
  /** The same of what the draft began from, for the records that list any. */
  openBefore: ReadonlyMap<string, readonly FindingId[]>;
  /** How many promises of the whole spec list a file. */
  listers(file: string): number;
  /** The heading a promise's area has: for one that is a heading itself, that. */
  areaOf(id: string): string;
  /** A promise as the draft has it, changed or not. */
  as(id: string, memo?: SpecMemo): { rev: string; requires: string[] };
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
export const openOf = (record: SpecRecord | undefined): FindingId[] => strings(record?.openFindings);
const count = (t: string) => t.split(/\s+/).filter(Boolean).length;
/** By whole lines, however often each stands. */
export function wordsChanged(before: string, after: string): number {
  const left = new Map<string, number>();
  for (const l of before.split("\n")) left.set(l, (left.get(l) ?? 0) + 1);
  let n = 0;
  for (const l of after.split("\n")) { const had = left.get(l) ?? 0; if (had) left.set(l, had - 1); else n += count(l); }
  for (const [l, times] of left) n += times * count(l);
  return n;
}
// What sits beside a draft holds nothing up: what can't be looked at counts as not there.
const statOf = (p: string) => { try { return lstatSync(p, { throwIfNoEntry: false }); } catch { return undefined; } };
const isFolder = (p: string) => !!statOf(p)?.isDirectory();
const sized = (p: string) => { const s = statOf(p); return s?.isFile() ? s.size : 0; };

/** Who and when a draft is, from its draft.json. null: there is no draft here. */
export function draftIdentity(root: string, draft: string): { work?: WorkId; made?: string } | { why: string } | null {
  const file = join(draftFolder(root, draft), "draft.json");
  try {
    const s = lstatSync(file, { throwIfNoEntry: false });
    if (!s) return null;
    if (!s.isFile()) return { why: "its draft.json is not a file" };
    const d = JSON.parse(readFileSync(file, "utf8")) as { work?: unknown; createdAt?: unknown } | null;
    if (!d || typeof d !== "object" || Array.isArray(d)) return { why: "its draft.json can't be read" };
    return { ...(isWorkId(d.work) ? { work: d.work } : {}), ...(typeof d.createdAt === "string" ? { made: d.createdAt } : {}) };
  } catch (e) { return { why: `its draft.json can't be read (${(e as NodeJS.ErrnoException)?.code ?? "error"})` }; }
}

const readings = new Map<string, { stamp: string; held: HeldDraft }>();
const KEPT = 12;
function stampOf(dir: string): { stamp: string; newest: number } {
  const out: string[] = [];
  let newest = 0;
  const walk = (path: string, deep: boolean) => {
    const s = lstatSync(path, { throwIfNoEntry: false });
    if (!s) return;
    newest = Math.max(newest, s.ctimeMs);
    out.push(`${path} ${s.ino} ${s.size} ${s.mtimeMs} ${s.ctimeMs}`);
    if (deep && s.isDirectory()) for (const name of readdirSync(path)) walk(join(path, name), true);
  };
  for (const part of ["draft.json", "base", "spec", AGREED_FILE, REPORTS_DIR]) walk(join(dir, part), true);
  walk(join(dir, FIRST_WORDING_DIR), false);
  return { stamp: out.join("\n"), newest };
}

/** null: no such draft. */
export function holds(root: string, draft: string): HeldDraft | null {
  if (!DRAFT_NAME.test(draft)) return null;
  const dir = draftFolder(root, draft);
  let seen: ReturnType<typeof stampOf> | undefined;
  try { seen = stampOf(dir); } catch { /* read it, and keep nothing */ }
  const had = readings.get(dir);
  readings.delete(dir);
  if (had && had.stamp === seen?.stamp) { readings.set(dir, had); return had.held; }
  const held = read(root, draft, dir);
  // One that moved just now may move again within the same tick of the file system's clock.
  if (held && seen && seen.newest < Date.now() - 2000) {
    readings.set(dir, { stamp: seen.stamp, held });
    if (readings.size > KEPT) readings.delete(readings.keys().next().value!);
  }
  return held;
}

function read(root: string, draft: string, dir: string): HeldDraft | null {
  const who = draftIdentity(root, draft);
  if (!who) return null;
  const { rows, problems } = draftRows(root, draft), broken = problems.map((p) => `${p.file}: ${p.why}`);
  if ("why" in who) broken.push(who.why);
  // What can't be read is said, and the rest is read all the same.
  const tries = <T,>(what: string, read: () => T): T | undefined => { try { return read(); } catch (e) { if (!broken.length) broken.push(`${what}: it can't be read (${(e as NodeJS.ErrnoException)?.code ?? "error"})`); return undefined; } };
  const now = tries("spec", () => readSpecFs(dir, "spec")), base = tries("base", () => readSpecFs(dir, "base"));
  const records = now?.state === "present" ? now.records : {}, before = base?.state === "present" ? base.records : {};
  const kinds = dirKindsOf((now?.state === "present" ? now.manifest : null) ?? undefined);
  const rest = (r: SpecRecord | undefined) => canonRecord(r && withOpenIds(r, []));
  const promises = rows.map((row): HeldPromise => {
    const gone = row.change === "removed", record = gone ? undefined : records[row.id], old = record ?? before[row.id];
    const rev = promiseRev(row.id, gone ? undefined : row.after, record);
    return {
      id: row.id, title: row.title, change: row.change, text: gone ? "" : row.after ?? "", before: row.before ?? "",
      rev, full: promiseFull(row.id, gone ? undefined : row.after, record), words: wordsOnly(row.id, gone ? undefined : row.after),
      ...(row.pin ? { pin: row.pin } : {}), ...(row.words ? { wordsPin: row.words } : {}),
      changes: [...((row.before ?? "") !== (gone ? "" : row.after ?? "") ? [`t:${row.id}`] : []), ...(rest(before[row.id]) !== rest(record) ? [`r:${row.id}`] : [])],
      code: [...new Set(strings(old?.code))].sort(), requires: strings(old?.requires).filter(validPromise),
      decisions: (Array.isArray(record?.decisions) ? record.decisions : []).flatMap((d: { id?: unknown }) => (typeof d?.id === "string" ? [d.id] : [])),
      decides: record?.kind === "behavior" || record?.kind === "surface",
      size: { words: count(gone ? row.before ?? "" : row.after ?? ""), changed: wordsChanged(row.before ?? "", gone ? "" : row.after ?? "") },
      bare: [row.before, row.after].every((t) => !(t ?? "").trim().split("\n").slice(1).join("").trim()),
    };
  });
  let lists: Map<string, number> | undefined;
  const listers = (file: string) => {
    if (!lists) { lists = new Map(); for (const r of Object.values(records)) for (const f of new Set(strings(r?.code))) lists.set(f, (lists.get(f) ?? 0) + 1); }
    return lists.get(file) ?? 0;
  };
  const agreed = readAgreed(dir);
  let reports: string[] = [];
  try { if (isFolder(join(dir, REPORTS_DIR))) reports = readdirSync(join(dir, REPORTS_DIR)).filter((n) => n.endsWith(".md")); } catch { /* counted as none */ }
  return {
    root, draft, ...("why" in who ? {} : who), promises,
    lines: agreed.state === "ok" ? linesOf(agreed.text) : [],
    ...(agreed.state === "ok" && agreed.text.trim() ? { list: { hash: agreed.hash, text: agreed.text } } : {}),
    ...(agreed.state === "unreadable" ? { listUnread: agreed.why } : {}),
    beside: {
      firstWording: isFolder(join(dir, FIRST_WORDING_DIR)), division: sized(join(dir, REPORTS_DIR, "division.md")) > 0,
      reports: reports.filter((n) => n !== "division.md" && n !== "check.md").length, summary: sized(join(dir, REPORTS_DIR, "check.md")) > 0,
    },
    problems: broken,
    open: new Map(Object.entries(records).map(([id, r]) => [id, openOf(r)])),
    openBefore: new Map(Object.entries(before).flatMap(([id, r]) => { const ids = openOf(r); return ids.length ? [[id, ids] as const] : []; })),
    listers,
    areaOf: (id) => areaOf(id, kinds),
    as: (id, memo) => ({ rev: promiseRev(id, compareVersion(root, draft, id, undefined, memo)?.after, records[id]), requires: strings(records[id]?.requires).filter(validPromise) }),
  };
}
/** The lines that stand, each id once: of two lines with one id the first is meant. */
export function linesOf(text: string): HeldLine[] {
  const out = new Map<string, HeldLine>();
  for (const l of parseAgreed(text).lines) if (!l.replaced && !out.has(l.id)) out.set(l.id, { id: l.id, text: l.text, rev: lineRev(l.text) });
  return [...out.values()];
}
/** "§shop.prices/total" is in the area whose heading is "§shop/prices". */
export function areaOf(id: string, dirKinds: readonly string[] = ["section"]): string {
  const [ns = ""] = id.slice(1).split("/"), parts = ns.split(".");
  return parts.length > 1 && !dirKinds.includes(parts[0]!) ? `§${parts[0]}/${parts[1]}` : id;
}

/**
 * The area's heading for what belongs to no promise, or to one that goes: of that promise, or of the work, where it is the
 * area with most of the changed promises, one that is there before one that isn't. `there` false: it has to be added. A
 * name of one part has nothing above it ("§shop/tax"), and its area's heading is then the part's own ("§shop/shop").
 */
export function headingFor(held: HeldDraft, of?: string): { id: string; there: boolean } {
  const headed = new Set([...[...held.open.keys()].filter((id) => held.areaOf(id) !== id).map(held.areaOf), ...held.promises.filter((p) => p.bare).map((p) => p.id)]);
  const one = (id: string) => { const at = held.areaOf(id), ns = id.slice(1).split("/")[0]!; return at !== id || headed.has(id) ? at : `\§${ns}/${ns.split(".").at(-1)}`; };
  const n = new Map<string, number>();
  for (const id of of === undefined ? held.promises.map((p) => p.id) : [of]) n.set(one(id), (n.get(one(id)) ?? 0) + 1);
  const all = [...n].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).map(([id]) => ({ id, there: held.open.has(id) }));
  return all.find((h) => h.there) ?? all[0] ?? { id: "", there: false };
}

/** An official promise as it is now. null: there is none. */
export function officialPromise(root: string, id: string): Pick<HeldPromise, "id" | "title" | "text" | "rev" | "words" | "code"> | null {
  const v = compareVersion(root, undefined, id), spec = readSpecFs(root);
  if (!v || (!v.after && spec.state !== "present")) return null;
  const record = spec.state === "present" ? spec.records[id] : undefined;
  return { id, title: v.title, text: v.after ?? "", rev: promiseRev(id, v.after, record), words: wordsOnly(id, v.after), code: [...new Set(strings(record?.code))].sort() };
}

/** Each of these promises as the folder's own spec has it, whether it has it or not. */
export function officialRevs(root: string, ids: readonly string[], memo: SpecMemo): Map<string, string> {
  const spec = readSpecFs(root), records = spec.state === "present" ? spec.records : {};
  return new Map(ids.map((id) => [id, promiseRev(id, compareVersion(root, undefined, id, undefined, memo)?.after, records[id])]));
}

/** The rows as a snapshot keeps them. */
export const rowsOf = (h: HeldDraft): SnapshotRow[] => h.promises.map((p) => ({
  id: p.id, title: p.title, change: p.change, rev: p.rev, words: p.words,
  ...(p.pin ? { pin: p.pin } : {}), ...(p.wordsPin ? { wordsPin: p.wordsPin } : {}), ...(p.decisions.length ? { decisions: p.decisions } : {}),
}));

/** The folder that holds `.sova`, canonical, at or above a path. */
export function rootAt(path: string): string {
  const at = canonical(path);
  for (let d = at; ;) {
    if (statSync(join(d, ".sova/spec"), { throwIfNoEntry: false })?.isDirectory()) return d;
    const up = join(d, "..");
    if (up === d) return at;
    d = up;
  }
}
