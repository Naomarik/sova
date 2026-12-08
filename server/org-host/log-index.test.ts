// The transition log read through its line index gives exactly what reading every segment whole gives (rows,
// their order, the problems), for every filter, as the log changes under it: appends, a torn and then finished
// last line, a new month, a truncation, a file replaced, a rewrite in place; and an unchanged log is not read
// again, a grown one only from where its index ends.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, test } from "node:test";
import { readRows, type LogProblem, type LogRow, type RowFilter } from "./log";
import { clearLogIndex, indexStats, logIndexLimit } from "./log-index";

/** The reader as it was before the index: every segment read and parsed whole. */
function readRowsWhole(dirs: string[], filter: RowFilter = {}, problems: LogProblem[] = []): LogRow[] {
  const want = filter.sessions ? new Set(filter.sessions) : filter.session ? new Set([filter.session]) : null;
  const rows: LogRow[] = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).filter((n) => n.endsWith(".jsonl")).sort()) {
      const file = join(dir, name);
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (!line.trim()) return;
          let row: LogRow;
          try {
            row = JSON.parse(line) as LogRow;
          } catch {
            problems.push({ file, why: `line ${i + 1} is not JSON` });
            return;
          }
          if (want && !want.has(row.session ?? "")) return;
          if (filter.since != null && row.at < filter.since) return;
          if (filter.until != null && row.at > filter.until) return;
          // the filters added with the index, as their callers applied them after the read
          if (filter.project != null && row.project !== filter.project) return;
          if (filter.feedOnly && row.feed === "quiet") return;
          if (filter.events && !filter.events.includes(row.event)) return;
          rows.push(row);
        });
    }
  }
  rows.sort((a, b) => a.at - b.at);
  if (filter.newestFirst) rows.reverse();
  return filter.limit != null ? rows.slice(0, filter.limit) : rows;
}

let root = "";
let portable = "";
let local = "";
const limit = logIndexLimit.lines;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "log-index-"));
  portable = join(root, "portable");
  local = join(root, "local");
  mkdirSync(portable);
  mkdirSync(local);
  clearLogIndex();
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  logIndexLimit.lines = limit;
  clearLogIndex();
});

let seed = 7;
const rand = (n: number): number => {
  seed = (seed * 1103515245 + 12345) % 2 ** 31;
  return seed % n;
};
const SESSIONS = ["s1", "s2", "build/p1/x", "ünï/ç", null];
const EVENTS = ["git/probe", "look/finished", "gather/start", "baton/start"];
let clock = 1000;
function line(): string {
  clock += rand(3); // ties included: the sort must keep the read order
  const row: Record<string, unknown> = { at: clock, org: "o", session: SESSIONS[rand(SESSIONS.length)], event: EVENTS[rand(EVENTS.length)], text: "é".repeat(rand(40)) };
  if (rand(3)) row.project = rand(2) ? "p1" : "p2";
  if (rand(4) === 0) row.feed = "quiet";
  if (row.session === null && rand(2)) delete row.session;
  return JSON.stringify(row);
}
const lines = (n: number): string => Array.from({ length: n }, line).join("\n") + "\n";

const FILTERS: RowFilter[] = [
  {},
  { session: "s1" },
  { session: "" },
  { session: "never" },
  { sessions: ["s2", "ünï/ç", "never"] },
  { since: 1100, until: 1300 },
  { since: 1200, newestFirst: true, limit: 5 },
  { session: "s1", newestFirst: true },
  { project: "p1", feedOnly: true },
  { project: "p9" },
  { since: 1050, project: "p2", newestFirst: true },
  { session: "s2", events: ["look/finished", "baton/start"] },
  { events: ["never"] },
];

function same(what: string): void {
  for (const f of FILTERS) {
    const pa: LogProblem[] = [];
    const pb: LogProblem[] = [];
    const a = readRows([portable, local], f, pa);
    const b = readRowsWhole([portable, local], f, pb);
    assert.deepEqual(a, b, `${what}: rows for ${JSON.stringify(f)}`);
    assert.deepEqual(pa, pb, `${what}: problems for ${JSON.stringify(f)}`);
  }
}

describe("the log read through its index", () => {
  test("equals the whole read as the log changes under it", () => {
    const oct = join(portable, "2026-10.jsonl");
    const nov = join(portable, "2026-11.jsonl");
    const here = join(local, "2026-11.jsonl");
    writeFileSync(oct, lines(200) + "not json\n\n" + lines(50));
    writeFileSync(here, lines(30));
    same("first read");
    same("unchanged");
    appendFileSync(oct, lines(10));
    same("appended");
    appendFileSync(oct, '{"at": 5, "session": "s1"'); // torn: a line being written
    same("torn tail");
    appendFileSync(oct, ', "event": "x"}\n' + lines(3));
    same("tail finished");
    appendFileSync(oct, '{"at": 99999, "session": "s1", "event": "git/probe"}'); // a whole line, no newline yet
    same("whole line without its newline");
    appendFileSync(oct, "\n");
    writeFileSync(nov, lines(40)); // the month rolls over
    same("new month");
    appendFileSync(nov, lines(5));
    appendFileSync(here, "{broken\n" + lines(5));
    same("appends in both dirs");
    truncateSync(nov, 300); // cut mid-line
    same("truncated");
    appendFileSync(nov, lines(7));
    same("appended after a truncation");
    const repl = join(portable, "next.tmp");
    writeFileSync(repl, lines(60));
    renameSync(repl, oct); // replaced: a new file under the old name
    same("replaced");
    const text = readFileSync(here, "utf8");
    writeFileSync(here, text.replace(/"s1"/, '"s2"')); // rewritten in place, same size
    utimesSync(here, new Date(), new Date(Date.now() + 5000));
    same("rewritten in place, same size");
    writeFileSync(here, text.slice(0, 10) + "X" + text.slice(11) + lines(2)); // rewritten in place under the index, longer
    same("rewritten under the index and grown");
    rmSync(nov);
    same("a segment removed");
  });

  test("an unchanged log is not read again, a grown one only from its index's end", () => {
    const file = join(portable, "2026-12.jsonl");
    writeFileSync(file, lines(2000));
    const size = readFileSync(file).length;
    readRows([portable], { session: "never" });
    assert.ok(indexStats.bytesRead >= size, "the first read indexes the whole file");
    indexStats.bytesRead = 0;
    readRows([portable], { session: "never" });
    assert.equal(indexStats.bytesRead, 0, "nothing read when nothing changed and no line is wanted");
    const more = lines(3);
    appendFileSync(file, more);
    readRows([portable], { session: "never" });
    // the new lines, plus the few guard bytes that prove the indexed part unchanged
    assert.ok(indexStats.bytesRead >= Buffer.byteLength(more) && indexStats.bytesRead <= Buffer.byteLength(more) + 256, `read ${indexStats.bytesRead}`);
    // a session's read takes its own lines (one far from the rest), not the file
    const rare = JSON.stringify({ at: 1, org: "o", session: "rare", event: "e" });
    appendFileSync(file, rare + "\n");
    readRows([portable], { session: "never" });
    indexStats.bytesRead = 0;
    assert.equal(readRows([portable], { session: "rare" }).length, 1);
    assert.equal(indexStats.bytesRead, Buffer.byteLength(rare));
  });

  test("the index holds at most its limit of lines, dropping the least recently read file", () => {
    logIndexLimit.lines = 150;
    const a = join(portable, "2026-01.jsonl");
    const b = join(local, "2026-02.jsonl");
    writeFileSync(a, lines(100));
    writeFileSync(b, lines(100));
    readRows([portable]);
    readRows([local]);
    assert.deepEqual({ files: indexStats.files, lines: indexStats.lines }, { files: 1, lines: 100 });
    logIndexLimit.lines = 50;
    readRows([portable]); // one file over the limit stays indexed alone
    assert.deepEqual({ files: indexStats.files, lines: indexStats.lines }, { files: 1, lines: 100 });
    same("after evictions");
  });
});
