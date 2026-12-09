// The org's transition log (design §5.5): one append-only JSONL segment per month,
// `<workspace>/statecharts/log/<yyyy-mm>.jsonl` for portable sessions and
// `<stateRoot>/statecharts/<org>/log/<yyyy-mm>.jsonl` for host-local ones.
//
// Privacy: a row never holds link tokens or hashes, never message text, never About text or contact
// values. `scrub` applies the statechart's `:redact` rules over the defaults, by key name, anywhere in the
// envelope and in `changed` (a dotted path matches when ANY of its segments has a rule, outermost first:
// `contact.email` is contact), and to a field-change record's from/to (`{field: "contact", from, to}`): "drop" removes the key, "contact" writes "[contact]", "digest" writes
// `{sha, len}` (sha-256 of the text, hex). A refusal's model tail is never logged.
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, fsyncSync, ftruncateSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, writeSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Json, Step } from "../statecharts";
import { noteRead } from "../idle-readout";
import { indexOf, indexStats, keysOf, linesAt, NONE, type LineKeys } from "./log-index";

export type RedactRule = "drop" | "contact" | "digest";

/** Keys scrubbed in every statechart's rows. */
export const DEFAULT_REDACT: Record<string, RedactRule> = {
  token: "drop",
  tokens: "drop",
  tokenHash: "drop",
  hash: "drop",
  secret: "drop",
  link: "drop",
  links: "drop",
  url: "drop",
  contact: "contact",
  email: "contact",
  phone: "contact",
  whatsapp: "contact",
  about: "digest",
  text: "digest",
  message: "digest",
  quote: "digest",
  // free text the operator or an overseer wrote (a build's start prompt)
  prompt: "digest",
};

/** The value keys of a field-change record (`{field: "contact", from, to}`): scrubbed by the field's rule. */
const FIELD_VALUE_KEYS = ["from", "to", "value", "old", "new"];

export interface LogRow {
  at: number;
  org: string;
  session: string | null;
  statechart: string | null;
  event: string;
  by: string | null;
  via?: string;
  reason?: string;
  envelope: Json;
  before: string[];
  after: string[];
  changed: Record<string, Json>;
  effects: string[];
  refused?: string;
  refusedStage?: string;
  refusedCheck?: string;
  held?: { id: string; until: number; what?: string | null; wait?: string; confirm?: boolean };
  /** r8a: "feed" or "quiet" (the project feed shows feed rows only). */
  feed?: "feed" | "quiet";
  /** The session's project, when it belongs to one. */
  project?: string | null;
  offHours?: number;
  /** The journal that wrote it. */
  j?: string;
  /** The row's own key in its journal (`<j>:<i>`): replay appends each row once. */
  k?: string;
  /** The engine's own time, when `at` was moved on to keep it unique (a log replay runs on it). */
  t?: number;
  /** A host start's data, scrubbed (its envelope is who started it). */
  start?: Json;
  /** The run a report answers. */
  invokeId?: string;
  /** No statechart step wrote it (`logAct`: a note, an idea, a confirm). */
  plain?: boolean;
  [extra: string]: Json | undefined;
}

export function digest(text: string): { sha: string; len: number } {
  return { sha: createHash("sha256").update(text).digest("hex"), len: text.length };
}

/** The rule for a key or a dotted path: the first segment, outermost first, that has one
    (`contact.email` is contact). */
function ruleFor(key: string, rules: Record<string, RedactRule>): RedactRule | undefined {
  if (rules[key]) return rules[key];
  for (const seg of key.split(".")) if (rules[seg]) return rules[seg];
  return undefined;
}

function apply(rule: RedactRule, v: unknown): Json | undefined {
  if (rule === "drop") return undefined;
  if (rule === "contact") return v == null ? null : "[contact]";
  if (v == null) return null;
  return digest(typeof v === "string" ? v : JSON.stringify(v));
}

/** `value` with every redacted key scrubbed, recursively. */
export function scrub(value: unknown, rules: Record<string, RedactRule> = DEFAULT_REDACT): Json {
  if (Array.isArray(value)) return value.map((v) => scrub(v, rules));
  if (value && typeof value === "object") {
    const out: Record<string, Json> = {};
    const obj = value as Record<string, unknown>;
    const fieldRule = typeof obj["field"] === "string" ? ruleFor(obj["field"], rules) : undefined;
    for (const [k, v] of Object.entries(obj)) {
      const rule = ruleFor(k, rules) ?? (fieldRule && FIELD_VALUE_KEYS.includes(k) ? fieldRule : undefined);
      if (rule) {
        const x = apply(rule, v);
        if (x !== undefined) out[k] = x;
      } else out[k] = scrub(v, rules);
    }
    return out;
  }
  if (value === undefined || typeof value === "function") return null;
  return value as Json;
}

/** `changed` ({path: [from, to]}) scrubbed: a redacted path's values by its rule, else recursively. */
export function scrubChanged(changed: Record<string, unknown> | undefined, rules: Record<string, RedactRule>): Record<string, Json> {
  const out: Record<string, Json> = {};
  for (const [path, pair] of Object.entries(changed ?? {})) {
    const rule = ruleFor(path, rules);
    const [from, to] = Array.isArray(pair) ? pair : [null, pair];
    if (rule === "drop") out[path] = ["[dropped]", "[dropped]"];
    else if (rule) out[path] = [apply(rule, from) ?? null, apply(rule, to) ?? null];
    else out[path] = [scrub(from, rules), scrub(to, rules)];
  }
  return out;
}

/** The log row of an engine step (before `at` is made unique). */
export function rowOfStep(org: string, step: Step, rules: Record<string, RedactRule>): LogRow {
  const row: LogRow = {
    at: step.at,
    org,
    session: step.sessionId,
    statechart: step.statechart ?? null,
    event: step.event,
    by: step.by ?? null,
    envelope: scrub(step.data ?? {}, rules),
    before: step.before,
    after: step.after,
    changed: scrubChanged(step.changed, rules),
    effects: step.effects ?? [],
  };
  if (step.via) row.via = step.via;
  if (step.reason) row.reason = step.reason;
  // the run a report answers (a log replay sends it again with it)
  if (step.invokeId) row.invokeId = step.invokeId;
  if (step.refused) {
    row.refused = step.refused.sentence;
    if (step.refused.stage) row.refusedStage = step.refused.stage;
    if (step.refused.check) row.refusedCheck = step.refused.check;
  }
  if (step.held) {
    row.held = { id: step.held.id, until: step.held.until, what: step.held.what ?? null };
    if (step.held.wait) row.held.wait = step.held.wait;
    if (step.held.confirm) row.held.confirm = true;
  }
  row.feed = step.feed ?? "feed";
  row.project = step.projectId ?? null;
  if (step.offHours != null) row.offHours = step.offHours;
  return row;
}

export function segmentOf(at: number): string {
  const d = new Date(at);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}.jsonl`;
}

export function segmentFile(dir: string, at: number): string {
  return join(dir, segmentOf(at));
}

export interface RowFilter {
  session?: string;
  sessions?: string[];
  since?: number;
  until?: number;
  limit?: number;
  newestFirst?: boolean;
  /** Only rows of this project (`row.project`). */
  project?: string;
  /** Only rows the project feed shows (`row.feed` is not "quiet"). */
  feedOnly?: boolean;
  /** Only rows of these events. */
  events?: string[];
}

export interface LogProblem {
  file: string;
  why: string;
}

/** Rows of every segment under `dirs`, filtered; unparseable lines are reported, never thrown. Each file is read
    through its line index (`log-index.ts`): only the lines the filter wants are parsed, each time afresh. */
export function readRows(dirs: string[], filter: RowFilter = {}, problems: LogProblem[] = []): LogRow[] {
  const want = filter.sessions ? new Set(filter.sessions) : filter.session ? new Set([filter.session]) : null;
  const events = filter.events ? new Set(filter.events) : null;
  const rows: LogRow[] = [];
  const read0 = indexStats.bytesRead;
  // The filter, twice on purpose: `keep` over a line's own keys (the unindexed tail), and the index loop below over the
  // same keys as interned ids, kept inline as integer compares (the hot path of every read of the log). Same tests in
  // the same order: a change to one is made to the other.
  const keep = (k: LineKeys): boolean =>
    !(want && (k.session == null || !want.has(k.session))) &&
    !(filter.since != null && k.at < filter.since) &&
    !(filter.until != null && k.at > filter.until) &&
    !(filter.project != null && k.project !== filter.project) &&
    !(filter.feedOnly && k.quiet) &&
    !(events && (k.event == null || !events.has(k.event)));
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort()) {
      const file = join(dir, name);
      const fd = openSync(file, "r");
      try {
        const { ix, tail, tailLine } = indexOf(file, fd);
        for (const n of ix.problems) problems.push({ file, why: `line ${n} is not JSON` });
        // a name this file never saw matches none of its lines (NONE marks a line without one)
        const ids = (xs: Set<string> | null): Set<number> | null => (xs ? new Set([...xs].map((x) => ix.strings.has(x)).filter((i) => i !== NONE)) : null);
        const sesIds = ids(want);
        const evIds = ids(events);
        const projId = filter.project != null ? ix.strings.has(filter.project) : 0;
        const hit: number[] = [];
        // keep(), over the index (see above).
        for (let i = 0; i < ix.n; i++) {
          if (sesIds && !sesIds.has(ix.ses[i]!)) continue;
          if (filter.since != null && ix.at[i]! < filter.since) continue;
          if (filter.until != null && ix.at[i]! > filter.until) continue;
          if (filter.project != null && (projId === NONE || ix.proj[i] !== projId)) continue;
          if (filter.feedOnly && ix.quiet[i]) continue;
          if (evIds && !evIds.has(ix.ev[i]!)) continue;
          hit.push(i);
        }
        for (const line of linesAt(fd, ix, hit)) rows.push(JSON.parse(line) as LogRow);
        if (tail.trim()) {
          const k = keysOf(tail);
          if (!k) problems.push({ file, why: `line ${tailLine} is not JSON` });
          else if (keep(k.keys)) rows.push(k.row as LogRow);
        }
      } finally {
        closeSync(fd);
      }
    }
  }
  if (indexStats.bytesRead > read0) noteRead("statecharts log rows", indexStats.bytesRead - read0);
  rows.sort((a, b) => a.at - b.at);
  if (filter.newestFirst) rows.reverse();
  return filter.limit != null ? rows.slice(0, filter.limit) : rows;
}

/** The newest `at` in the newest month's segments of each dir (to keep `at` unique across restarts): the
    month's own `<yyyy-mm>.jsonl` and any imported beside it (`<yyyy-mm>.imported-<pid>.jsonl`). */
export function lastAt(dirs: string[]): number {
  let last = 0;
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    const names = readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort();
    const month = names.at(-1)?.slice(0, 7);
    for (const name of month ? names.filter((n) => n.startsWith(month)) : [])
      for (const line of readFileSync(join(dir, name), "utf8").split("\n")) {
        if (!line.trim()) continue;
        try {
          last = Math.max(last, (JSON.parse(line) as LogRow).at ?? 0);
        } catch {
          // a broken line blocks nothing here
        }
      }
  }
  return last;
}

/** A last line without its newline, found before an append: `cut` only while a journal is replayed and
    the fragment begins one of its lines not yet on disk (the write that tore), else kept in place and
    closed with a newline. */
export interface TornTail {
  file: string;
  fragment: string;
  cut: boolean;
}

function fsyncDirOf(file: string): void {
  try {
    const fd = openSync(dirname(file), "r");
    try {
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // some filesystems refuse a directory fsync; the file's own fsync still holds
  }
}

/** The bytes after the file's last newline ("" when it ends with one, or is empty), and where they start. */
export function tailOf(fd: number): { fragment: string; at: number } {
  const size = fstatSync(fd).size;
  if (size === 0) return { fragment: "", at: 0 };
  const last = Buffer.alloc(1);
  readSync(fd, last, 0, 1, size - 1);
  if (last[0] === 0x0a) return { fragment: "", at: size };
  // read backwards for the last newline
  const chunk = 64 * 1024;
  let end = size;
  const parts: Buffer[] = [];
  while (end > 0) {
    const start = Math.max(0, end - chunk);
    const buf = Buffer.alloc(end - start);
    readSync(fd, buf, 0, buf.length, start);
    const nl = buf.lastIndexOf(0x0a);
    if (nl >= 0) {
      parts.unshift(buf.subarray(nl + 1));
      return { fragment: Buffer.concat(parts).toString("utf8"), at: start + nl + 1 };
    }
    parts.unshift(buf);
    end = start;
  }
  return { fragment: Buffer.concat(parts).toString("utf8"), at: 0 };
}

/**
 * Append whole lines to `file`, checking its last byte first: a torn last line (a write cut short) is
 * cut only on a `replay` whose `lines` (those of the journal not yet on disk) one begins with it: the
 * write that tore. Otherwise it is kept as it is, closed with a newline so nothing joins onto it, and
 * reported through `onTorn`. `durable`: fsync the file, and its directory when the file is new.
 */
export function appendLines(file: string, lines: readonly string[], durable: boolean, onTorn?: (t: TornTail) => void, replay = false): void {
  if (!lines.length) return;
  mkdirSync(dirname(file), { recursive: true });
  const created = !existsSync(file);
  const fd = openSync(file, created ? "a" : "r+");
  try {
    let lead = "";
    let pos = 0;
    if (!created) {
      const { fragment, at } = tailOf(fd);
      pos = at + Buffer.byteLength(fragment);
      if (fragment) {
        const cut = replay && lines.some((l) => l.startsWith(fragment));
        if (cut) {
          ftruncateSync(fd, at);
          pos = at;
        } else lead = "\n";
        onTorn?.({ file, fragment, cut });
      }
    }
    const buf = Buffer.from(lead + lines.join("\n") + "\n", "utf8");
    writeSync(fd, buf, 0, buf.length, created ? null : pos);
    if (durable) fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  if (created && durable) fsyncDirOf(file);
}

/** Append rows to their segment files (one write per file). */
export function appendRows(entries: { file: string; row: LogRow }[], durable = false, onTorn?: (t: TornTail) => void, replay = false): void {
  const byFile = new Map<string, string[]>();
  for (const { file, row } of entries) byFile.set(file, [...(byFile.get(file) ?? []), JSON.stringify(row)]);
  for (const [file, lines] of byFile) appendLines(file, lines, durable, onTorn, replay);
}
