// Run: pnpm test server/session-scan.test.ts
// The one pass over a session file (server/session-scan.ts) against the separate passes it replaced
// (session-scan.legacy.test.helper.ts): over generated session files of every shape the list meets, read
// cold, read again as they grow, and read again after a rewrite, every record must be the same, byte for
// byte. Then the same through the thread pool. Uses a throwaway PI_CODING_AGENT_DIR; ~/.pi is never read or
// written.
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-scan-test-"));
process.env.PI_CODING_AGENT_DIR = agentDir; // before the modules below compute their paths
const dir = join(agentDir, "sessions", "--tmp-scan-test--");
mkdirSync(dir, { recursive: true });
after(() => rmSync(agentDir, { recursive: true, force: true }));

const { applyAlignCall } = await import("../pi-config/extensions/mode/align.ts");
const { scanFile, MAX_HEAD } = await import("./session-scan");
const { legacyScan } = await import("./session-scan.legacy.test.helper");
const { configureScanPool, scanPoolStats, scanSessionFile, stopScanPool } = await import("./session-scan-pool");
type ScanPrev = import("./session-scan").ScanPrev;
type FileScan = import("./session-scan").FileScan;

const LABEL = "kp7x2qf9zzab";
const labels = [LABEL];
const NOW = "2026-09-28T10:00:00.000Z";

// ---- Entries --------------------------------------------------------------------------------------

let seq = 0;
const nid = () => `e${++seq}`;
let parent: string | null = null;
/** An entry chained after the last one. */
function chained(o: Record<string, unknown>): Record<string, unknown> {
  const id = nid();
  const e = { id, parentId: parent, timestamp: NOW, ...o };
  parent = id;
  return e;
}
const header = (id: string, extra: Record<string, unknown> = {}) => ({ type: "session", version: 3, id, timestamp: NOW, cwd: "/tmp/scan", ...extra });
const modelChange = (provider: string, modelId: string) => chained({ type: "model_change", provider, modelId });
const user = (text: string) => chained({ type: "message", message: { role: "user", content: text, timestamp: Date.parse(NOW) } });
const assistant = (text: string, o: { stop?: string; error?: string; provider?: string; model?: string; tokens?: number } = {}) =>
  chained({
    type: "message",
    message: {
      role: "assistant",
      content: [{ type: "text", text }],
      provider: o.provider ?? "anthropic",
      model: o.model ?? "claude-x",
      usage: { input: o.tokens ?? 1000, output: 10, cacheRead: 5, cacheWrite: 7, totalTokens: (o.tokens ?? 1000) + 22 },
      stopReason: o.stop ?? "stop",
      ...(o.error ? { errorMessage: o.error } : {}),
      timestamp: Date.parse(NOW) + seq,
    },
  });
const toolResult = (text: string, toolName = "bash") => chained({ type: "message", message: { role: "toolResult", toolCallId: `c${seq}`, toolName, content: [{ type: "text", text }], isError: false } });
const outline = (now: string, overall?: string, topics = 2) => chained({ type: "custom", customType: "topic-outline", data: { now, ...(overall !== undefined ? { overall } : {}), generatedAt: 1_700_000_000_000 + seq, topics: Array.from({ length: topics }, (_, i) => ({ title: `t${i}` })) } });
const workerMark = () => chained({ type: "custom", customType: "subagents-worker-session", data: { v: 1 } });
const complete = (ref: string, name = "worker") => chained({ type: "custom_message", customType: "subagent-complete", display: true, content: `### ag_01 (${name}) — done\nSession: ${ref}\nModel: m\nbody` });
const compaction = () => chained({ type: "compaction", summary: "s", tokensBefore: 10, firstKeptEntryId: "e1" });
const overseerMark = () => chained({ type: "custom", customType: "sova-overseer", data: { v: 1 } });
const profile = (id: string) => chained({ type: "custom", customType: "sova-profile", data: { v: 1, profile: { id, label: id, icon: "star", custom: true } } });
const worktrees = () => chained({ type: "custom", customType: "worktrees", data: { v: 1, trees: [] } });
const modeOff = () => chained({ type: "custom", customType: "mode", data: { active: { mode: "code", minorModes: [] } } });

const alignEnv = { now: NOW, readFile: () => "" };
let alignDocs: any[] = [];
function alignResult(call: unknown) {
  const { details } = applyAlignCall(alignDocs, call, alignEnv);
  if (details.doc) alignDocs = [...alignDocs.filter((d: any) => d.id !== details.doc!.id), details.doc];
  return chained({ type: "message", message: { role: "toolResult", toolCallId: `c${seq}`, toolName: "align", content: [{ type: "text", text: "echo" }], details: JSON.parse(JSON.stringify(details)), isError: false } });
}
const Q = (topic: string) => ({ topic, ask: `${topic}?`, recommendation: { choice: "yes", why: "simpler" } });

const jsonl = (entries: unknown[]) => entries.map((e) => `${JSON.stringify(e)}\n`).join("");

/** A seeded random source. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

const WORDS = ["alpha", "beta", "γάμμα", "дельта", "émoji 🎉", "tab\there", "line\nbreak", `https://${LABEL}.sova.example/p`, "plain", "\"quoted\"", "back\\slash"];
function text(r: () => number, len: number): string {
  let out = "";
  while (out.length < len) out += WORDS[Math.floor(r() * WORDS.length)] + " ";
  return out.slice(0, len);
}

/** One random entry; `big` allows long lines. */
function randomEntry(r: () => number, big: boolean, owner: string): Record<string, unknown> {
  const k = r();
  const long = big && r() < 0.15 ? Math.floor(r() * 400_000) + 20_000 : Math.floor(r() * 3_000);
  if (k < 0.2) return user(text(r, Math.max(1, long / 4)));
  if (k < 0.45) return assistant(text(r, long), { stop: ["stop", "toolUse", "error", "length", "pending"][Math.floor(r() * 5)], error: r() < 0.3 ? `bad ${text(r, 50)}` : undefined, tokens: Math.floor(r() * 50_000) });
  if (k < 0.7) return toolResult(text(r, long));
  if (k < 0.76) return outline(r() < 0.2 ? "" : text(r, 300), r() < 0.5 ? text(r, 300) : undefined, Math.floor(r() * 5));
  if (k < 0.8) return complete(r() < 0.5 ? `/tmp/${owner}-w${Math.floor(r() * 3)}.jsonl` : `w${Math.floor(r() * 3)}`, `n${Math.floor(r() * 3)}`);
  if (k < 0.82) return workerMark();
  if (k < 0.85) return compaction();
  if (k < 0.88) return modelChange("openai", `m${Math.floor(r() * 3)}`);
  if (k < 0.9) return modeOff();
  if (k < 0.92) return worktrees();
  return user(`Wake up: ${text(r, 30)}`);
}

// ---- Fixtures -------------------------------------------------------------------------------------

const files: string[] = [];
function fixture(name: string, body: string): string {
  const p = join(dir, `2026-09-28T00-00-00-000Z_${name}.jsonl`);
  writeFileSync(p, body);
  files.push(p);
  return p;
}
function reset() {
  parent = null;
  alignDocs = [];
}

function buildFixtures(): void {
  reset();
  fixture("empty", "");
  fixture("header-only-no-newline", JSON.stringify(header("h1")));
  fixture("not-a-session", jsonl([{ type: "message", id: "x" }, user("hi")]));
  reset();
  fixture("null-in-head", `${JSON.stringify(header("n1"))}\nnull\n${JSON.stringify(user("hi"))}\n`);
  reset();
  fixture("husk", jsonl([header("k1"), modelChange("anthropic", "claude-x")]));
  reset();
  fixture("small", jsonl([header("s1"), modelChange("anthropic", "claude-x"), user(`Title with https://${LABEL}.sova.example/x link`), assistant("Hello there"), outline("doing things", "the gist")]));
  reset();
  fixture("torn-last-user", jsonl([header("t1"), user("first"), assistant("reply")]) + JSON.stringify(user("second, never finished")).slice(0, 40));
  reset();
  fixture("whole-last-line-no-newline", jsonl([header("t2"), user("first"), assistant("reply")]) + JSON.stringify(outline("the last, unterminated", "gist")));
  reset();
  fixture("outline-empty-after-good", jsonl([header("o1"), user("u"), outline("good now", "good gist"), assistant("a"), outline("", "empty now")]));
  reset();
  {
    // The outline far before the tail window: the backward search went on past MAX_TAIL.
    const r = rng(7);
    const lines: unknown[] = [header("o2"), user("deep"), outline("deep now", "deep gist", 4)];
    for (let i = 0; i < 400; i++) lines.push(toolResult(text(r, 8_000)));
    lines.push(assistant("end"));
    fixture("outline-deep", jsonl(lines));
  }
  reset();
  {
    // The first user message starts just before the head cap and runs past it: the title from a partial line.
    const pad = toolResult("x".repeat(MAX_HEAD - 5_000));
    fixture("title-past-head-cap", jsonl([header("p1"), pad, user("A pasted title ".repeat(2_000))]));
  }
  reset();
  {
    // Exactly MAX_HEAD bytes with no user message: the cap, not the end, decides.
    const start = jsonl([header("p2"), modelChange("anthropic", "claude-x")]);
    const skeleton = JSON.stringify(toolResult(""));
    const fill = MAX_HEAD - Buffer.byteLength(start) - Buffer.byteLength(skeleton) - 1;
    const filler = JSON.stringify({ ...JSON.parse(skeleton), message: { ...JSON.parse(skeleton).message, content: [{ type: "text", text: "y".repeat(fill) }] } });
    const p = fixture("exactly-head-cap", `${start}${filler}\n`);
    assert.equal(statSync(p).size, MAX_HEAD);
  }
  reset();
  fixture("one-huge-line", jsonl([header("b1"), user("big"), toolResult("z".repeat(2_500_000)), assistant("after the huge line")]));
  reset();
  fixture("crlf", jsonl([header("c1"), user("crlf")]).replace(/\n/g, "\r\n") + JSON.stringify(assistant("x")) + "\r\n");
  reset();
  fixture("profile-overseer", jsonl([header("v1"), overseerMark(), profile("p-one"), profile("p-two"), user("first"), profile("after-first")]));
  reset();
  fixture("worker-self", jsonl([header("w1"), workerMark(), user("work"), assistant("done")]));
  reset();
  fixture("worker-owner", jsonl([header("w2"), user("spawn"), complete("/tmp/a.jsonl", "alpha"), complete("w-b", "beta"), complete("/tmp/a.jsonl", "alpha2"), assistant("ok")]));
  reset();
  fixture(
    "align-waiting",
    jsonl([
      header("a1"),
      user("align"),
      alignResult({ ops: [{ op: "create", title: "Export", summary: "s", questions: [Q("Format"), Q("Zip")] }] }),
      alignResult({ ops: [{ op: "create", title: "Pane", summary: "s", questions: [Q("Cap")] }] }),
      assistant("asked"),
    ]),
  );
  reset();
  fixture("align-answered", jsonl([header("a2"), user("align"), alignResult({ ops: [{ op: "create", title: "X", summary: "s", questions: [Q("q")] }] }), user("my answer"), assistant("ok")]));
  reset();
  reset();
  fixture("worktrees-late", jsonl([header("m1"), user("tree"), ...Array.from({ length: 30 }, (_, i) => toolResult(`filler ${i} `.repeat(3_000))), worktrees(), assistant("ok")]));
  reset();
  fixture("worktrees-in-text-only", jsonl([header("m2"), user('says "customType":"worktrees" in text')]));
  reset();
  fixture("marker-in-text-only", jsonl([header("a3"), user('mentions "toolName":"align" in text'), assistant("no tool")]));
  for (let seed = 1; seed <= 24; seed++) {
    reset();
    const r = rng(seed * 7919);
    const big = seed % 3 === 0;
    const n = big ? 120 : 10 + Math.floor(r() * 80);
    const lines: unknown[] = [header(`r${seed}`, seed % 5 === 0 ? { parentSession: "/nowhere.jsonl" } : {})];
    if (r() < 0.8) lines.push(modelChange("anthropic", "claude-x"));
    for (let i = 0; i < n; i++) {
      lines.push(randomEntry(r, big, `r${seed}`));
      if (seed % 4 === 0 && r() < 0.05) lines.push(alignResult({ ops: [{ op: "create", title: `T${i}`, summary: "s", questions: [Q(`q${i}`)] }] }));
    }
    let body = jsonl(lines);
    if (seed % 6 === 0) body += JSON.stringify(randomEntry(r, false, `r${seed}`)).slice(0, 100); // torn
    fixture(`random-${seed}`, body);
  }
}

// ---- Comparing ------------------------------------------------------------------------------------

/** A record as plain data: Buffers as hex, so deepEqual compares bytes. */
function plain(scan: FileScan | null): unknown {
  return JSON.parse(JSON.stringify(scan, (_k, v) => (v && typeof v === "object" && v.type === "Buffer" && Array.isArray(v.data) ? Buffer.from(v.data).toString("hex") : v)));
}

/** A prev each side may change at will (the old align scan grew its stored entries in place). */
function clonePrev(p: ScanPrev): ScanPrev {
  return {
    outline: p.outline ? { ...structuredClone({ ...p.outline, mark: null }), mark: Buffer.from(p.outline.mark) } : null,
    align: p.align ? structuredClone(p.align) : null,
    worker: p.worker ? structuredClone(p.worker) : null,
    readiness: p.readiness ? { ...p.readiness } : null,
  };
}

const EMPTY: ScanPrev = { outline: null, align: null, worker: null };

/** The next read's prev, from a record (the worker entry stays the last one when nothing was read). */
const nextPrev = (scan: FileScan | null, prev: ScanPrev): ScanPrev => (scan ? { outline: scan.outline, align: scan.align, worker: scan.worker ?? prev.worker, readiness: scan.readiness } : prev);

/** A read's record, or what it threw (summarize lists neither). */
async function outcome(read: () => Promise<FileScan | null>): Promise<{ scan: FileScan | null; threw?: string }> {
  try {
    return { scan: await read() };
  } catch (err) {
    return { scan: null, threw: String(err) };
  }
}

async function same(path: string, prev: ScanPrev, what: string): Promise<{ oldScan: FileScan | null; newScan: FileScan | null }> {
  const size = statSync(path).size;
  const before = await outcome(() => legacyScan(path, size, clonePrev(prev), labels));
  const now = await outcome(() => scanFile({ path, size, prev: clonePrev(prev), labels }));
  assert.deepEqual({ ...now, scan: plain(now.scan) }, { ...before, scan: plain(before.scan) }, `${what}: ${path}`);
  return { oldScan: before.scan, newScan: now.scan };
}

buildFixtures();

describe("one pass over a session file gives the separate passes' record", () => {
  test("every fixture, read cold", async () => {
    let read = 0;
    for (const f of files) if ((await same(f, EMPTY, "cold")).newScan) read++;
    assert.ok(read >= files.length - 5, "most fixtures are sessions");
  });

  test("every fixture read again as it grows: from the last read's resume points, line by line and with torn lines", async () => {
    for (const f of files.filter((p) => !p.includes("empty") && !p.includes("not-a-session"))) {
      const body = Buffer.from(readFileText(f));
      if (body.length > 3_000_000) continue;
      // Grow it from a quarter, in uneven steps (some cut mid-line), each read resuming from the last one's record.
      const r = rng(body.length);
      let at = Math.floor(body.length / 4);
      writeFileSync(f, body.subarray(0, at));
      let prevOld = EMPTY;
      let prevNew = EMPTY;
      for (let step = 0; ; step++) {
        const size = statSync(f).size;
        const before = await outcome(() => legacyScan(f, size, clonePrev(prevOld), labels));
        const now = await outcome(() => scanFile({ path: f, size, prev: clonePrev(prevNew), labels }));
        assert.deepEqual({ ...now, scan: plain(now.scan) }, { ...before, scan: plain(before.scan) }, `grown step ${step} at ${size}: ${f}`);
        const [oldScan, newScan] = [before.scan, now.scan];
        prevOld = nextPrev(oldScan, prevOld);
        prevNew = nextPrev(newScan, prevNew);
        if (at >= body.length) break;
        const next = Math.min(body.length, at + 1 + Math.floor(r() * (body.length / 3)));
        appendFileSync(f, body.subarray(at, next));
        at = next;
      }
      // The same bytes again: nothing grew.
      await same(f, prevNew, "unchanged");
    }
  });

  test("a file rewritten under the last read: shorter, or as long with other bytes before the resume point", async () => {
    for (const name of ["outline-deep", "align-waiting", "worker-owner", "random-3", "random-8", "worktrees-late"]) {
      const f = files.find((p) => p.includes(`_${name}.jsonl`))!;
      const body = readFileText(f);
      const first = (await same(f, EMPTY, "before the rewrite")).newScan;
      const prev = nextPrev(first, EMPTY);
      // As long or longer, but the bytes before the outline's resume point differ.
      writeFileSync(f, body.replace(/"cwd":"\/tmp\/scan"/, '"cwd":"/tmp/scan-other"') + jsonl([assistant("more")]));
      await same(f, prev, "rewritten, longer");
      // Rewritten in place with the worktrees marker gone, and back again; the last line read is rewritten too, so the
      // append check (the bytes before the last resume point) sees it. A rewrite that keeps those bytes and doesn't
      // shrink the file passes for an append, for every part of the record alike (outline, align, worker and worktrees
      // marks): only a whole read could tell, and SessionManager's in-place migrations never add or drop an entry.
      const lastLineChanged = (text: string) => text.replace(/\}\n$/, ',"rewritten":true}\n');
      writeFileSync(f, lastLineChanged(body.replaceAll('"customType":"worktrees"', '"customType":"worktreez"')) + jsonl([assistant("more")]));
      await same(f, prev, "rewritten without the worktrees marker");
      const unmarked = nextPrev((await same(f, EMPTY, "unmarked, cold")).newScan, EMPTY);
      writeFileSync(f, lastLineChanged(lastLineChanged(body)) + jsonl([assistant("more"), assistant("and more")]));
      await same(f, unmarked, "rewritten with the worktrees marker back");
      // Shorter than the last read.
      truncateSync(f, Math.floor(statSync(f).size / 2));
      await same(f, prev, "rewritten, shorter");
      writeFileSync(f, body);
    }
  });

  test("scanIo counts the bytes read: a whole file cold, only the tail window and what grew after", async () => {
    const { scanIo } = await import("./session-scan");
    const f = files.find((p) => p.includes("_outline-deep.jsonl"))!;
    const size = statSync(f).size;
    let at = scanIo.bytes;
    const first = await scanFile({ path: f, size, prev: EMPTY, labels });
    const cold = scanIo.bytes - at;
    assert.ok(cold >= size && cold < size + 64 * 1024, `cold: ${cold} for ${size}`);
    appendFileSync(f, jsonl([assistant("grown a little")]));
    at = scanIo.bytes;
    await scanFile({ path: f, size: statSync(f).size, prev: nextPrev(first, EMPTY), labels });
    const grown = scanIo.bytes - at;
    assert.ok(grown < size / 4, `grown: ${grown} of ${statSync(f).size}`);
  });

  test("an old file's align scan comes back lean (no stored entries), as summarize stored it", async () => {
    const f = files.find((p) => p.includes("_align-waiting.jsonl"))!;
    const scan = await scanFile({ path: f, size: statSync(f).size, prev: EMPTY, labels, leanAlign: true });
    assert.equal(scan!.align.found, true);
    assert.equal(scan!.align.entries, undefined);
    assert.ok(scan!.align.summary);
  });
});

describe("the thread pool gives the same records as the main thread", () => {
  test("every fixture through two threads, then a pool that can't start falls back to the main thread", async () => {
    configureScanPool({ size: 2, smallFile: 0 });
    try {
      const before = scanPoolStats.threaded;
      const bytesBefore = (await import("./session-scan")).scanIo.bytes;
      const results = await Promise.all(files.map(async (f) => ({ f, threaded: await outcome(() => scanSessionFile({ path: f, size: statSync(f).size, prev: EMPTY, labels })) })));
      assert.equal(scanPoolStats.threaded - before, files.length, "every read went to a thread");
      const { scanIo } = await import("./session-scan");
      const total = files.reduce((n, f) => n + statSync(f).size, 0);
      assert.ok(scanIo.bytes - bytesBefore >= total, "the threads' bytes are counted here");
      for (const { f, threaded } of results) {
        const here = await outcome(() => scanFile({ path: f, size: statSync(f).size, prev: EMPTY, labels }));
        assert.deepEqual({ ...threaded, scan: plain(threaded.scan) }, { ...here, scan: plain(here.scan) }, f);
        if (threaded.scan?.outline) assert.ok(Buffer.isBuffer(threaded.scan.outline.mark), "the mark is a Buffer again");
      }
      // A thread's resume points read on: a grown file through the pool, from a pool's record.
      const f = files.find((p) => p.includes("_outline-deep.jsonl"))!;
      const first = await scanSessionFile({ path: f, size: statSync(f).size, prev: EMPTY, labels });
      appendFileSync(f, jsonl([outline("grown now", "grown gist"), assistant("grown")]));
      const size = statSync(f).size;
      const grown = await scanSessionFile({ path: f, size, prev: nextPrev(first, EMPTY), labels });
      assert.deepEqual(plain(grown), plain(await legacyScan(f, size, clonePrev(nextPrev(first, EMPTY)), labels)));

      configureScanPool({ size: 2, smallFile: 0, url: join(agentDir, "no-such-worker.ts") });
      const inlineBefore = scanPoolStats.inline;
      const fallback = await Promise.all(files.slice(0, 6).map((p) => outcome(() => scanSessionFile({ path: p, size: statSync(p).size, prev: EMPTY, labels }))));
      for (let i = 0; i < fallback.length; i++) {
        const here = await outcome(() => scanFile({ path: files[i]!, size: statSync(files[i]!).size, prev: EMPTY, labels }));
        assert.deepEqual({ ...fallback[i]!, scan: plain(fallback[i]!.scan) }, { ...here, scan: plain(here.scan) });
      }
      // Later reads stay on the main thread once a thread couldn't start.
      await scanSessionFile({ path: files[5]!, size: statSync(files[5]!).size, prev: EMPTY, labels });
      assert.ok(scanPoolStats.inline > inlineBefore, "read on the main thread");
    } finally {
      configureScanPool({ size: 0 });
      stopScanPool();
    }
  });
});

function readFileText(p: string): string {
  return readFileSync(p, "utf8");
}
