// Run: node scripts/run-tests.mjs server/transcript-rows.test.ts. Older rows on demand: GET
// /api/transcript's rows (server/transcript-rows.ts): chunks, ranges and the moved/missing answers,
// put back together against the whole branch, the alignments open above each answer, and
// view=light, through the app built in-process (server/app.ts, no listener). The sockets' `?tail=rest`
// is transcript-rows.integration.test.ts. A throwaway PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi
// untouched.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { LightTranscript, TranscriptItem, TranscriptRows } from "../shared/protocol";
import { largeSessionText } from "./harness/pi/golden/fixtures/large";
import { fixtureSets } from "./harness/pi/golden/golden";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-rows-")));
process.env.PI_CODING_AGENT_DIR = agentDir;
const sessionsDir = join(agentDir, "sessions", "--tmp-rows--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });

const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { chunkStart, rangeStart, tailStart } = await import("./tail-hello");
const { normalizeEntries } = await import("./transcript");
const { activeBranch, parseLines } = await import("./harness/pi/reader");
const { summarize, isInput } = await import("../shared/row-counts");
const { canonicalPath } = await import("./paths");

after(() => {
  rmSync(agentDir, { recursive: true, force: true });
});


const T = "2026-09-28T00:00:00.000Z";
const header = (id: string) => ({ type: "session", version: 3, id, timestamp: T, cwd });
/** 150 turns of ~8 KB, every 10th with a tool call and its result, and an /explain row early on;
    `turn` may add entries at the end of a turn. */
function bigSession(name: string, extra: (lines: unknown[]) => void = () => {}, turn: (i: number, push: (e: Record<string, unknown>) => void) => void = () => {}): string {
  const path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${name}.jsonl`));
  const lines: unknown[] = [header(name)];
  let parent: string | null = null;
  const push = (e: Record<string, unknown>) => {
    lines.push({ ...e, parentId: parent, timestamp: T });
    parent = e.id as string;
  };
  for (let i = 0; i < 150; i++) {
    push({ type: "message", id: `u${i}`, message: { role: "user", content: [{ type: "text", text: `ask ${i} ${"q".repeat(4000)}` }], timestamp: 0 } });
    if (i === 3) push({ type: "custom", id: "ex1", customType: "explain-doc", data: { id: "X1", topic: "why", summary: "done", createdAt: T } });
    if (i % 10 === 5) {
      push({ type: "message", id: `c${i}`, message: { role: "assistant", content: [{ type: "toolCall", id: `t${i}`, name: "bash", arguments: { command: "ls" } }], stopReason: "toolUse", timestamp: 0 } });
      push({ type: "message", id: `r${i}`, message: { role: "toolResult", toolCallId: `t${i}`, toolName: "bash", content: [{ type: "text", text: "out ".repeat(500) }], isError: false, timestamp: 0 } });
    }
    push({
      type: "message",
      id: `a${i}`,
      message: { role: "assistant", content: [{ type: "text", text: `answer ${i} ${"a".repeat(4000)}` }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 },
    });
    turn(i, push);
  }
  extra(lines);
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  return path;
}
const wholeOf = (path: string) => normalizeEntries(activeBranch(parseLines(readFileSync(path, "utf8"))));

async function get(path: string, params: Record<string, string>): Promise<{ status: number; body: any }> {
  const qs = new URLSearchParams({ path, ...params }).toString();
  const res = await app.request(`/api/transcript?${qs}`);
  return { status: res.status, body: await res.json() };
}

/** Everything the REST rows give, a tail and then chunks up to the top. */
async function fetchAll(path: string): Promise<{ tail: TranscriptRows; chunks: TranscriptRows[]; list: TranscriptItem[] }> {
  const tail = (await get(path, { tail: "1" })).body as TranscriptRows;
  let list = tail.items;
  let older = tail.older;
  const chunks: TranscriptRows[] = [];
  while (older > 0) {
    const r = (await get(path, { before: list[0]!.id })).body as TranscriptRows;
    assert.equal(r.older + r.items.length, older, "each chunk ends right above the list");
    chunks.push(r);
    list = [...r.items, ...list];
    older = r.older;
  }
  return { tail, chunks, list };
}

describe("GET /api/transcript rows", () => {
  const path = bigSession("rest1");
  const whole = wholeOf(path);

  test("without the new parameters: the whole branch and its context, as before", async () => {
    const r = await get(path, {});
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.body), ["items", "context"]);
    assert.deepEqual(r.body.items, whole);
  });

  test("the tail, then chunks before the first row until older is 0, put back together are the whole branch", async () => {
    const { tail, chunks, list } = await fetchAll(path);
    assert.ok(tail.older > 0 && chunks.length > 1, `${chunks.length} chunks`);
    assert.deepEqual(list, whole);
    assert.ok("context" in tail);
    for (const c of chunks) {
      assert.ok(!("context" in c));
      assert.notEqual(c.items[0]!.kind, "tool-result", "a chunk never opens on a tool result");
      assert.ok(JSON.stringify(c.items).length <= 256 * 1024 + 9000, "about 256 KB");
    }
    // The tail is the hello's cut, exactly.
    const sizes = whole.map((it) => JSON.stringify(it).length);
    assert.equal(tail.older, tailStart(whole, sizes));
  });

  test("each answer sums up the rows before it: those counts plus the list's are the whole branch's", async () => {
    const { tail, chunks } = await fetchAll(path);
    for (const r of [tail, ...chunks]) {
      assert.deepEqual(r.olderSummary, summarize(whole.slice(0, r.older)));
      assert.equal(r.olderSummary.inputs.length + whole.slice(r.older).filter(isInput).length, whole.filter(isInput).length);
    }
    assert.deepEqual(chunks.at(-1)!.olderSummary, { inputs: [], ownInputs: [], messages: 0, replies: false });
  });

  test("a range down to the oldest input, in one request, reaches the top and concatenates", async () => {
    const tail = (await get(path, { tail: "1" })).body as TranscriptRows;
    const r = await get(path, { before: tail.items[0]!.id, from: "u0" });
    assert.equal(r.status, 200);
    assert.equal(r.body.older, 0);
    assert.deepEqual([...r.body.items, ...tail.items], whole);
  });

  test("a range to a tool result starts at its call; to an explanation by its id; a block id finds its entry", async () => {
    const tail = (await get(path, { tail: "1" })).body as TranscriptRows;
    const before = tail.items[0]!.id;
    const toResult = await get(path, { before, from: "r15" });
    assert.equal(toResult.body.items[0].id.split(":")[0], "c15");
    assert.deepEqual([...toResult.body.items, ...tail.items], whole.slice(toResult.body.older));
    const ex = await get(path, { before, explain: "X1" });
    assert.ok(ex.body.items.some((it: TranscriptItem) => it.report?.explain?.id === "X1"));
    assert.deepEqual([...ex.body.items, ...tail.items], whole.slice(ex.body.older));
    const block = await get(path, { before, from: "a2:7" });
    assert.equal(block.body.items[0].id.split(":")[0], "a2");
    // Already held: nothing to send.
    const held = await get(path, { before, from: tail.items.at(-1)!.id });
    assert.deepEqual(held.body.items, []);
    assert.equal(held.body.older, tail.older);
  });

  test("from alone: that row to the end (a view refreshing what it holds)", async () => {
    const r = await get(path, { from: whole[100]!.id });
    assert.deepEqual(r.body.items, whole.slice(r.body.older));
    assert.ok("context" in r.body, "the fill, as a turn-end refresh needs it");
    assert.ok(r.body.older <= 100);
  });

  test("a target not on the branch is missing; a moved branch is 409", async () => {
    const missing = await get(path, { before: whole.at(-1)!.id, from: "nope" });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, "missing");
    const noRow = await get(path, { before: "gone" });
    assert.equal(noRow.status, 409);
    assert.equal(noRow.body.code, "moved");
    // An unknown leaf (not written yet) is no proof of a move.
    assert.equal((await get(path, { before: whole.at(-1)!.id, leaf: "not-yet-written" })).status, 200);
  });

  test("a rewind: the old leaf, still in the file but off the branch, answers moved", async () => {
    const forked = bigSession("rest2", (lines) => {
      // A new branch off a100: the file's last entry is its leaf, so a149 is off the branch now.
      lines.push({ type: "message", id: "x1", parentId: "a100", timestamp: T, message: { role: "user", content: [{ type: "text", text: "again" }], timestamp: 0 } });
    });
    const r = await get(forked, { before: "u120", leaf: "a149" });
    assert.equal(r.status, 409);
    assert.equal(r.body.code, "moved");
    const ok = await get(forked, { before: "u90", leaf: "x1" });
    assert.equal(ok.status, 200);
    const ends = wholeOf(forked);
    assert.equal(ends.at(-1)!.id, "x1");
  });

  // The property as tail-hello's, on the generated large session and every real session in the
  // private golden set when there is one (golden/README.md): chunks from the hello's cut up, and a
  // range to every 97th row, put back together are the whole branch.
  const real = fixtureSets().find((s) => s.name === "real")?.fixtures ?? [];
  test(`chunks and ranges concatenate on the large session and ${real.length} real ones`, () => {
    // 301 turns: the large session rewinds at turn 300, leaving a ~1.2 MB branch of rows.
    const sessions = [{ name: "large", text: largeSessionText(301) }, ...real.map((f) => ({ name: f.name, text: readFileSync(f.path, "utf8") }))];
    for (const { name, text } of sessions) {
      const items = normalizeEntries(activeBranch(parseLines(text)));
      const sizes = items.map((it) => JSON.stringify(it).length);
      const seam = tailStart(items, sizes);
      let end = seam;
      let list = items.slice(seam);
      let chunks = 0;
      while (end > 0) {
        const s = chunkStart(items, sizes, end);
        assert.ok(s < end, name);
        list = [...items.slice(s, end), ...list];
        end = s;
        chunks++;
      }
      if (name === "large") assert.ok(seam > 0 && chunks > 2, `large: seam ${seam}, ${chunks} chunks`);
      assert.deepEqual(list, items, name);
      for (let t = 0; t < seam; t += 97) {
        const s = rangeStart(items, t);
        assert.ok(s <= t, name);
        if (s > 0) assert.notEqual(items[s]!.kind, "tool-result", name);
      }
    }
  });
});

describe("the alignments open above each answer", async () => {
  const { applyAlignCall } = await import("../pi-config/extensions/mode/align.ts");
  const { foldAlignRows, isOpenDoc } = await import("../src/lib/align");
  const alignEnv = { now: T, readFile: () => "" };
  const Q = (topic: string) => ({ topic, ask: `${topic}?`, recommendation: { choice: "yes", why: "simpler" } });
  // al_1 opens early and is done in the newest rows; al_2 is revised and stays open; al_3 is dropped.
  const script: Record<number, unknown> = {
    5: { ops: [{ op: "create", title: "One", summary: "s", questions: [Q("a")] }] },
    10: { ops: [{ op: "create", title: "Two", summary: "s", questions: [Q("a"), Q("b")] }] },
    12: { ops: [{ op: "create", title: "Three", summary: "s" }] },
    20: { doc: "al_2", ops: [{ op: "decide", q: "q1", decision: "yes" }] },
    30: { doc: "al_3", ops: [{ op: "drop_alignment", reason: "gone" }] },
    145: { doc: "al_1", ops: [{ op: "accept_all" }, { op: "status", to: "done" }] },
  };
  let docs: any[] = [];
  const path = bigSession("aligns1", () => {}, (i, push) => {
    if (!script[i]) return;
    const { details } = applyAlignCall(docs, script[i], alignEnv);
    if (details.doc) docs = [...docs.filter((d) => d.id !== details.doc!.id), details.doc];
    push({ type: "message", id: `al${i}`, message: { role: "toolResult", toolCallId: `tal${i}`, toolName: "align", content: [{ type: "text", text: "ok" }], details, isError: false, timestamp: 0 } });
  });
  const whole = wholeOf(path);
  const openIds = (entries: { doc: { id: string; phase: string } }[]) => entries.filter((e) => isOpenDoc(e.doc as any)).map((e) => e.doc.id).sort();

  test("the tail's summary names the ones open above it, at their newest revision there; the list's fold with it is the whole branch's", async () => {
    const { tail, chunks } = await fetchAll(path);
    assert.ok(whole.findIndex((it) => it.id === "al145") >= tail.older, "al_1's done is in the tail");
    assert.deepEqual(tail.olderSummary.aligns?.map((a) => [a.doc.id, a.doc.rev, a.rowId]), [["al_1", 1, "al5"], ["al_2", 2, "al20"]]);
    assert.deepEqual(openIds(foldAlignRows(tail.items, [], tail.olderSummary.aligns)), openIds(foldAlignRows(whole)));
    assert.deepEqual(openIds(foldAlignRows(tail.items, [], tail.olderSummary.aligns)), ["al_2"]);
    // Every fetch: only rows above what it returns, and nothing once it reaches the top.
    for (const r of chunks) {
      for (const a of r.olderSummary.aligns ?? []) assert.ok(whole.findIndex((it) => it.id === a.rowId) < r.older, `${a.rowId} above ${r.older}`);
      assert.deepEqual(r.olderSummary, summarize(whole.slice(0, r.older)));
    }
    assert.equal("aligns" in chunks.at(-1)!.olderSummary, false);
  });

  test("a `before=` fetch below al_2's newest revision still names it; one above it names only what's above", async () => {
    const at = whole.findIndex((it) => it.id === "al20");
    const below = (await get(path, { before: whole[at + 40]!.id, chars: String(1024) })).body as TranscriptRows;
    assert.ok(below.older > at);
    assert.deepEqual(below.olderSummary.aligns?.map((a) => a.rowId), ["al5", "al20"]);
    const above = (await get(path, { before: whole[at]!.id, chars: String(1024) })).body as TranscriptRows;
    assert.deepEqual(above.olderSummary.aligns?.map((a) => [a.doc.id, a.rowId]).sort(), [["al_1", "al5"], ["al_2", "al10"], ["al_3", "al12"]]);
  });
});

const { timelineRows, inputTurns, GAP_MS } = await import("../src/lib/timeline");
const { inputRows } = await import("../src/lib/inputs");
const { timelineEntries } = await import("../src/lib/spend");
const { contextFromItems } = await import("../src/lib/context");

describe("view=light", () => {
  const PNG = `iVBORw0KGgo${"A".repeat(200_000)}`;
  /** Every kind the session pane reads: inputs (one with an image), a spawn and its result, a
      worker's report, a compaction, model/thinking/mode changes, replies with usage. */
  function paneSession(): string {
    const path = canonicalPath(join(sessionsDir, "2026-09-28T00-00-00-000Z_light.jsonl"));
    const lines: unknown[] = [header("light")];
    let parent: string | null = null;
    let n = 0;
    const push = (e: Record<string, unknown>) => {
      const t = new Date(Date.parse(T) + n++ * 60_000).toISOString();
      lines.push({ ...e, parentId: parent, timestamp: t });
      parent = e.id as string;
    };
    push({ type: "model_change", id: "mc", provider: "anthropic", modelId: "m1" });
    push({ type: "thinking_level_change", id: "tl", thinkingLevel: "high" });
    for (let i = 0; i < 12; i++) {
      const content: unknown[] = [{ type: "text", text: `ask ${i}\nsecond line ${"q".repeat(3000)}` }];
      if (i === 2) content.push({ type: "image", data: PNG, mimeType: "image/png" });
      push({ type: "message", id: `u${i}`, message: { role: "user", content, timestamp: 0 } });
      if (i === 4) {
        push({ type: "message", id: `s${i}`, message: { role: "assistant", content: [{ type: "toolCall", id: "sp", name: "agent_spawn", arguments: { name: "scout", task: "t".repeat(5000) } }], stopReason: "toolUse", timestamp: 0 } });
        push({ type: "message", id: `sr${i}`, message: { role: "toolResult", toolCallId: "sp", toolName: "agent_spawn", content: [{ type: "text", text: "spawned ".repeat(500) }], details: { spawned: [{ id: "ag_01", name: "scout" }] }, isError: false, timestamp: 0 } });
        push({ type: "custom_message", id: "rep", customType: "subagent-complete", content: `### ag_01 (scout) — done · task success\nNothing left to do.\n${"found ".repeat(800)}`, display: true });
      }
      if (i === 6) push({ type: "compaction", id: "cp", summary: `summary ${"s".repeat(4000)}`, firstKeptEntryId: "u5", tokensBefore: 123456 });
      if (i === 8) push({ type: "model_change", id: "mc2", provider: "anthropic", modelId: "m2" });
      if (i === 9) push({ type: "custom", id: "md", customType: "mode", data: { mode: "plan", active: { mode: "plan" } } });
      push({ type: "message", id: `c${i}`, message: { role: "assistant", content: [{ type: "toolCall", id: `t${i}`, name: "write", arguments: { path: "/x", content: "w".repeat(8000) } }], stopReason: "toolUse", timestamp: 0 } });
      push({ type: "message", id: `r${i}`, message: { role: "toolResult", toolCallId: `t${i}`, toolName: "write", content: [{ type: "text", text: "ok ".repeat(2000) }], isError: false, timestamp: 0 } });
      push({
        type: "message",
        id: `a${i}`,
        message: { role: "assistant", content: [{ type: "thinking", thinking: "h".repeat(3000) }, { type: "text", text: `answer ${i} ${"a".repeat(6000)}` }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", usage: { input: 1000 + i, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 1010 + i }, timestamp: 0 },
      });
    }
    writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    return path;
  }
  const path = paneSession();
  const get = async (q: string) => {
    const r = await app.request(`/api/transcript?path=${encodeURIComponent(path)}${q}`);
    assert.equal(r.status, 200);
    const text = await r.text();
    return { text, body: JSON.parse(text) as { items: TranscriptItem[]; context: unknown } };
  };

  test("the pane reads the same timeline, turns, changes and fill from light rows as from the whole branch", async () => {
    const whole = await get("");
    const light = await get("&view=light");
    const w = whole.body.items, l = light.body.items;
    assert.deepEqual(l.map((it) => [it.id, it.kind]), w.map((it) => [it.id, it.kind]), "every row, in order");
    // Sanity: the fixture has what it claims, so the equalities below compare something.
    const rows = timelineRows(w, null, [], GAP_MS, {});
    for (const k of ["compaction", "spawn", "retire", "change"]) assert.ok(rows.some((r) => r.marker === k), `a ${k} marker`);
    assert.ok(inputTurns(w).some((t) => t.images === 1 && t.replies > 0 && t.tools > 0));
    assert.ok(rows.some((r) => r.marker === "retire" && r.meta === "Nothing left to do."), "with the report's own line");
    assert.ok(l.some((it) => it.tool?.spawned?.[0] === "scout"), "and who a spawn started");
    assert.deepEqual(timelineRows(l, null, [], GAP_MS, {}), rows);
    assert.deepEqual(timelineRows(l, null, [], GAP_MS, { inputsOnly: true }), timelineRows(w, null, [], GAP_MS, { inputsOnly: true }));
    assert.deepEqual(inputTurns(l), inputTurns(w));
    assert.deepEqual(inputRows(l), inputRows(w));
    assert.deepEqual(timelineEntries(l), timelineEntries(w));
    assert.deepEqual(contextFromItems(l, 1000), contextFromItems(w, 1000));
    assert.deepEqual(contextFromItems(l.slice(0, l.findIndex((it) => it.id === "cp") + 1), 1000), "compacted");
    assert.deepEqual(light.body.context, whole.body.context);
  });

  test("after=<row id>&set=<row set>: the rows after it, and the whole branch when the copy can't be vouched for", async () => {
    const whole = (await get("&view=light")).body as unknown as LightTranscript;
    assert.equal(whole.whole, true, "the first answer is the whole branch");
    assert.ok(whole.set, "and names its row set");
    const at = Math.floor(whole.items.length / 2);
    const id = whole.items[at]!.id;
    const asked = `&view=light&after=${encodeURIComponent(id)}&set=${encodeURIComponent(whole.set!)}`;
    const part = (await get(asked)).body as unknown as LightTranscript;
    assert.equal(part.whole, false, "only the rows after it");
    assert.equal(part.set, whole.set, "the same row set");
    assert.deepEqual(part.items, whole.items.slice(at + 1), "the rows after that one");
    assert.deepEqual([...whole.items.slice(0, at + 1), ...part.items], whole.items, "put back together");
    // Wire 2: the same cut, its rows in the contract's words.
    const whole2 = (await get("&view=light&wire=2")).body as unknown as LightTranscript;
    const part2 = (await get(`${asked}&wire=2`)).body as unknown as LightTranscript;
    assert.equal(part2.whole, false);
    assert.deepEqual([...whole2.items.slice(0, at + 1), ...part2.items], whole2.items, "put back together, on wire 2");
    // No row set named: the server can't know the page's copy still reads as it did, so the whole branch.
    const noSet = (await get(`&view=light&after=${encodeURIComponent(id)}`)).body as unknown as LightTranscript;
    assert.equal(noSet.whole, true);
    assert.deepEqual(noSet.items, whole.items);
    // A row the branch doesn't hold: the whole branch too.
    const unknown = (await get(`&view=light&after=nope&set=${encodeURIComponent(whole.set!)}`)).body as unknown as LightTranscript;
    assert.equal(unknown.whole, true);
    assert.deepEqual(unknown.items, whole.items);
  });

  test("light rows carry no reply text, tool output or image bytes", async () => {
    const whole = await get("");
    const light = await get("&view=light");
    // The whole branch's rows are slim too now (§chat.transcript/slim-rows): what's left between
    // them is the replies, thinking and image bytes.
    assert.ok(light.text.length * 5 < whole.text.length, `${light.text.length} vs ${whole.text.length}`);
    assert.ok(!light.text.includes("AAAAAAAAAA"), "no image bytes");
    for (const [what, s] of <[string, string][]>[["reply", "aaaaaaaaaa"], ["thinking", "hhhhhhhhhh"], ["output", "ok ok ok"], ["report body", "found found"], ["write content", "wwwwwwwwww"], ["spawn task", "tttttttttt"]])
      assert.ok(!light.text.includes(s), `no ${what}: ${light.body.items.filter((it) => JSON.stringify(it).includes(s)).map((it) => it.id).join(",")}`);
    const img = light.body.items.find((it) => it.id === "u2");
    assert.deepEqual(img?.images, [""], "an image stays, without its bytes");
  });
});

describe("what a light row says about pictures, drawings and tours", async () => {
  const { clearRowsCache, imageKeyOf, lightEncodesForTests, lightExtrasForTests, lightRow, pageAboveForTests } = await import("./transcript-rows");
  const b64 = (s: string) => Buffer.from(s).toString("base64");
  const picture = (s: string, mimeType = "image/png") => ({ type: "image", data: b64(s), mimeType });
  const tour = { v: 1, tourId: "tour-demo", editionId: "ed-1", title: "Drafts", steps: 3, status: "ready" };
  const LONG = "d/".repeat(300);
  /** One reply with every way a drawing can be written: which are drawn, and in what order, is the chat's own rule. */
  const REPLY = [
    "```vis flow\ntitle: First\na -> b\n```",
    "```vis flow\nthis is -> -> broken\n```",
    "````md\n```vis flow\nx -> y\n```\n````",
    "- in a list\n\n  ```vis flowchart\n  c -> d\n  ```",
    "> ~~~vis flow\n> title: Quoted\n> e -> f\n> ~~~",
    "```vis nosuchkind\nx\n```",
    "```vis project.gantt\n{}\n```",
    "A `vis flow` mention.",
    "```vis flow\ntitle: Never closed\ng -> h",
  ].join("\n\n");
  const DRAWN = [{ kind: "flow", title: "First" }, { kind: "flow" }, { kind: "flow", title: "Quoted" }, { kind: "project.gantt" }, { kind: "flow", title: "Never closed" }];

  const lines: any[] = [header("gallery")];
  const push = (id: string, message: Record<string, unknown>) => lines.push({ type: "message", id, parentId: lines.length > 1 ? lines.at(-1).id : null, timestamp: T, message: { timestamp: 0, ...message } });
  const said = (id: string, ...content: unknown[]) => push(id, { role: "assistant", content, stopReason: "stop" });
  const result = (id: string, toolCallId: string, toolName: string, content: unknown[], more: Record<string, unknown> = {}) => push(id, { role: "toolResult", toolCallId, toolName, isError: false, content, ...more });
  const call = (id: string, name: string, args: Record<string, unknown>) => ({ type: "toolCall", id, name, arguments: args });
  push("u1", { role: "user", content: [{ type: "text", text: "two\n```vis flow\na -> b\n```" }, picture("one"), picture("two")] });
  said("a1", { type: "text", text: "Plain." }, { type: "text", text: REPLY }, call("t1", "Read", { file_path: `/${LONG}notes.md` }), call("t2", "mcp__sova__read_link", { url: `https://example.org/${LONG}` }), call("t3", "bash", { command: LONG }), call("t4", "write", { path: `/${"x".repeat(5000)}.md` }));
  result("r1", "t1", "Read", [picture("two", "image/jpeg")]);
  result("ok", "c1", "record_tour", [{ type: "text", text: "report" }, picture("inspection")], { details: tour });
  result("queued", "c2", "show_tour", [], { details: { ...tour, status: "queued" } });
  result("failed", "c3", "show_tour", [], { details: tour, isError: true });
  result("malformed", "c4", "show_tour", [], { details: { ...tour, script: "x" } });
  result("other", "c5", "bash", [], { details: tour });
  const design = { designCard: { runId: "run-1" }, more: "x" };
  result("design", "c6", "lookbook", [], { details: design });
  result("design-failed", "c7", "lookbook", [], { details: design, isError: true });
  result("design-read", "c8", "lookbook", [], { details: { read: "A" } });
  result("design-unnamed", "c9", "lookbook", [], { details: { designCard: { runId: "" } } });
  result("design-other", "c10", "bash", [], { details: design });
  const path = canonicalPath(join(sessionsDir, "2026-09-28T00-00-00-000Z_gallery.jsonl"));
  const save = () => writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  save();
  const read = async (q = ""): Promise<TranscriptItem[]> => ((await (await app.request(`/api/transcript?path=${encodeURIComponent(path)}${q}`)).json()) as { items: TranscriptItem[] }).items;
  after(() => pageAboveForTests(32 * 1024 * 1024));

  for (const paged of [false, true])
    for (const wire of [1, 2])
      test(`${paged ? "a long chat, read in pages" : "a chat held whole"}, wire ${wire}`, async () => {
        pageAboveForTests(paged ? 1 : 0);
        clearRowsCache();
        const rows = await read(`&view=light&wire=${wire}`);
        const at = (id: string) => rows.find((r) => r.id === id)!;
        const drawn = rows.filter((r) => r.drawings);
        assert.deepEqual(drawn.map((r) => [r.kind, r.drawings]), [["assistant-text", DRAWN]], "the one reply that draws, never the user's own fence");
        assert.deepEqual(at("u1").images, ["", ""]);
        const keys = at("u1").imageKeys!;
        assert.ok(keys.length === 2 && keys.every((k) => /^[0-9a-f]{16}$/.test(k)) && keys[0] !== keys[1]);
        assert.deepEqual(at("r1").imageKeys, [keys[1]], "the same bytes, the same key, whatever type they were stored with");
        assert.deepEqual(rows.filter((r) => r.tool?.tour).map((r) => [r.id, r.tool!.tour]), ["ok", "queued"].map((id) => [id, { tourId: "tour-demo", title: "Drafts", steps: 3 }]));
        assert.equal(at("ok").tool?.details, undefined);
        assert.deepEqual(rows.filter((r) => r.tool && "designRun" in r.tool).map((r) => [r.id, r.tool!.designRun, r.tool!.details]), [["design", "run-1", undefined]], "the run a Lookbook call left a card for");
        assert.equal(at("ok").imageKeys, undefined, "a tour's inspection pictures stay behind its report");
        const lengths = Object.fromEntries(rows.filter((r) => r.kind === "tool-call").map((r) => [r.text, r.tool!.summary!.length]));
        assert.deepEqual(lengths, { Read: 609, mcp__sova__read_link: 620, bash: 200, write: 200 }, "a file's path and a link stay whole, up to 4,096");
      });

  test("a chat's own drawing kind keeps its title, as the page reads it, and its neighbours their places", async () => {
    const { drawingsOf } = await import("./vis-fences");
    const { parseOwnDrawing } = await import("../shared/drawing-kinds");
    const fence = (kind: string, body: string) => `\`\`\`vis ${kind}\n${body}\n\`\`\``;
    const bodies = ["title:  The plan \nrows", "rows\ntitle: Not first", "title:\nrows", `title: ${"t".repeat(300)}\nrows`];
    const own = bodies.map((b) => drawingsOf(fence("project.gantt", b))[0]!);
    assert.deepEqual(own, [{ kind: "project.gantt", title: "The plan" }, { kind: "project.gantt" }, { kind: "project.gantt" }, { kind: "project.gantt", title: "t".repeat(200) }]);
    for (const [i, body] of bodies.entries()) {
      const page = parseOwnDrawing({ kind: "project.gantt", accepts: "text" }, `${body}\n`);
      assert.equal(page.ok && page.drawing.title, own[i]!.title, body.slice(0, 30));
    }
    assert.deepEqual(drawingsOf([fence("flow", "title: One\na -> b"), fence("project.gantt", bodies[0]!), fence("flow", "title: Three\nc -> d")].join("\n\n")), [{ kind: "flow", title: "One" }, { kind: "project.gantt", title: "The plan" }, { kind: "flow", title: "Three" }]);
  });

  test("the Gallery lists a page by its whole long address", async () => {
    const { galleryOf } = await import("../src/lib/gallery");
    const url = `https://example.org/${"p".repeat(210)}`;
    const rows = normalizeEntries([
      { type: "message", id: "w", timestamp: T, message: { role: "assistant", content: [{ type: "toolCall", id: "cw", name: "WebFetch", arguments: { url, prompt: "Read it." } }], stopReason: "toolUse", timestamp: 0 } },
      { type: "message", id: "wr", timestamp: T, message: { role: "toolResult", toolCallId: "cw", toolName: "WebFetch", isError: false, content: [{ type: "text", text: "page" }], timestamp: 0 } },
    ] as never);
    assert.deepEqual(galleryOf(rows.map(lightRow), []).links.map((l) => l.url), [url]);
  });

  test("a page's address stays whole, whichever link tool opened it; another call's line is cut", () => {
    const url = `https://example.org/${"p".repeat(210)}`;
    const line = (name: string) => lightRow(normalizeEntries([{ type: "message", id: "w", timestamp: T, message: { role: "assistant", content: [{ type: "toolCall", id: "cw", name, arguments: { url, prompt: "Read it." } }], stopReason: "toolUse", timestamp: 0 } } as never]).find((r) => r.kind === "tool-call")!).tool!.summary;
    for (const name of ["WebFetch", "web_fetch", "fetch_content", "read_link", "mcp__sova__read_link", "MCP__Sova__Read_Link"]) assert.equal(line(name), url, name);
    for (const name of ["mcp__docs__read_link", "search_web"]) assert.equal(line(name), url.slice(0, 200), name);
  });

  test("only the light view carries them", async () => {
    pageAboveForTests(0);
    for (const q of ["", "&wire=2", "&tail=1"]) assert.ok((await read(q)).every((r) => !("drawings" in r) && !("imageKeys" in r) && !r.tool?.tour && !r.tool?.designRun), q || "whole");
  });

  test("a reply's drawings are the ones the chat's own renderer draws, in its order", async () => {
    const { renderMarkdown } = await import("../src/lib/markdown");
    const { drawingsOf } = await import("./vis-fences");
    // The chat's own kinds are the page's to know: here none, so its fence stays source there.
    const page = renderMarkdown(REPLY).visuals.map((v) => ({ kind: v.kind, ...(v.spec.title ? { title: v.spec.title } : {}) }));
    assert.deepEqual(drawingsOf(REPLY).filter((d) => !d.kind.includes(".")), page);
  });

  test("pictures and fences are read once for both wires; an append encodes and reads only its own row", async () => {
    pageAboveForTests(0);
    clearRowsCache();
    const read0 = lightExtrasForTests();
    await read("&view=light");
    const first = lightExtrasForTests() - read0;
    assert.equal(first, 3, "the message, the reply and the read");
    await read("&view=light&wire=2");
    assert.equal(lightExtrasForTests() - read0, first);
    const encoded = lightEncodesForTests();
    push("u2", { role: "user", content: [{ type: "text", text: "again" }, picture("one")] });
    save();
    const rows = await read("&view=light");
    assert.equal(lightEncodesForTests() - encoded, 1);
    assert.equal(lightExtrasForTests() - read0, first + 1);
    assert.deepEqual(rows.at(-1)!.imageKeys, [imageKeyOf(`data:image/png;base64,${b64("one")}`)]);
  });
});

describe("the Slim tools setting's folded agent and team calls", () => {
  const call = (id: string, name: string, args: unknown) =>
    normalizeEntries([{ type: "message", id, timestamp: T, message: { role: "assistant", content: [{ type: "toolCall", id: `c${id}`, name, arguments: args }], stopReason: "toolUse", timestamp: 0 } } as never]).find((r: TranscriptItem) => r.kind === "tool-call");

  test("a spawn or a team creation says so on its row (the Timeline's marker); other ops and today's tools don't add it", () => {
    const spawn = call("1", "agent_ops", { op: "spawn", name: "scout", prompt: "look" });
    assert.deepEqual([spawn?.tool?.spawn, spawn?.tool?.spawnOf, spawn?.tool?.summary], ["scout", "agent", "spawn · scout"]);
    assert.equal(call("2", "team_ops", { op: "create", name: "Alpha", objective: "o", members: [] })?.tool?.spawnOf, "team");
    assert.equal(call("3", "agent_ops", { op: "wait" })?.tool?.spawnOf, undefined);
    const today = call("4", "agent_spawn", { name: "scout", prompt: "look" });
    assert.deepEqual([today?.tool?.spawn, today?.tool?.spawnOf], ["scout", undefined], "agent_spawn's row as before");
  });
});
