// Run: pnpm test server/transcript-rows-incremental.test.ts. What the file-backed rows cache promises
// (server/transcript-rows.ts): a read after an append — or after a half-written line, a truncation, a
// rewrite, a fork, a rewind, an align document, an /explain run, a shell-run marker, or an entry that
// changes how earlier rows read — gives byte for byte what a build from nothing gives, on both wires, in the
// light view, in `older`/`olderSummary`, in the history chunks, at either size (a build that keeps its rows,
// and one that pages them from the file), whichever kind of read was held before the change, and on the read
// after the first one too. And a chat's hello and tail cut, reused across attaches, are the cut a plain
// build's are.
//
// The paged side especially: it keeps the index, the lengths and the light rows and no row's encoding (so a
// wire-1 window is encoded from what the file gives), a rebuild swaps a fresh row set into the cache instead
// of writing over the one a reader may be holding, a change that isn't a plain append starts again from the
// file (a paged read lets its entries go once they are built, so they can't be built over), a read that
// throws leaves no cache entry, `grow` carries an appended model change into `models`, a window's entries are
// laid out once and looked up per line (never a scan of the branch for every line), a window is the rows a
// build that keeps them gives, and the tool-content read of a long chat reads only the entries that hold the
// calls it was asked for.
//
// Fixtures only: a throwaway folder under the OS temp dir, no agent dir, no ~/.pi.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import type { LightTranscript, TranscriptItem } from "../shared/protocol";
import { MCP_LIST } from "./harness/state-kinds";
import { entriesAt, parsePiBranch } from "./harness/pi/reader";
import { rowFor } from "./wire-rows";
import { mergeLight } from "../src/lib/light-rows";

const dir = mkdtempSync(join(tmpdir(), "sova-rows-inc-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const {
  allRows,
  cachedRowsForTests,
  clearRowsCache,
  failLoadForTests,
  lightEncodesForTests,
  lightRow,
  pageAboveForTests,
  rowsOf,
  rowsOfBranch,
  sliceMsForTests,
  transcriptLight,
  transcriptRows,
  windowOf,
} = await import("./transcript-rows");
const { piToolContent } = await import("./transcript-tool");
const { rowsOf: historyRows } = await import("./transcript");
const { cutTail, pullFields } = await import("./tail-hello");

const T = "2026-09-28T00:00:00.000Z";
const ISO = (n: number): string => new Date(Date.UTC(2026, 8, 28, 0, n)).toISOString();
const context = async () => null;
const v1 = (it: TranscriptItem): TranscriptItem => rowFor(it, 1);

type Line = Record<string, unknown>;

/** A chat of six turns: a model change, an align document, an /explain run's two entries, a tool call with
    its result, a command with the markers naming it, then the user's message and the reply. */
function session(name: string): { path: string; lines: Line[] } {
  const path = join(dir, `${name}.jsonl`);
  const lines: Line[] = [{ type: "session", version: 3, id: `id-${name}`, timestamp: T, cwd: dir }];
  let parent: string | null = null;
  let n = 0;
  const push = (e: Line) => {
    lines.push({ ...e, parentId: parent, timestamp: ISO(n) });
    parent = e.id as string;
    n++;
  };
  push({ type: "model_change", id: "m0", provider: "anthropic", modelId: "claude-sonnet-4-5" });
  for (let i = 0; i < 6; i++) {
    push({ type: "message", id: `u${i}`, message: { role: "user", content: [{ type: "text", text: `ask ${i} ${"q".repeat(300)}` }], timestamp: 0 } });
    if (i === 2) {
      push({ type: "custom", id: "align2", customType: "align-doc", data: { version: 1, doc: { id: "d1", title: "Look", markdown: "# Look\nwords", questions: [{ id: "q", text: "Which?", status: "open" }] } } });
      push({ type: "custom", id: "ex1", customType: "explain-doc", data: { id: "X1", topic: "why", summary: "running", status: "running", createdAt: T } });
    }
    if (i === 3) {
      push({ type: "message", id: "c3", message: { role: "assistant", content: [{ type: "toolCall", id: "t3", name: "mcp__docs__search", arguments: { query: "ls" } }], stopReason: "toolUse", timestamp: 0 } });
      push({ type: "message", id: "r3", message: { role: "toolResult", toolCallId: "t3", toolName: "mcp__docs__search", content: [{ type: "text", text: "out ".repeat(100) }], isError: false, timestamp: 0 } });
      push({ type: "custom", id: "shell3", customType: "sova-shell-entry", data: { command: "echo hi", output: "hi\n", exitCode: 0 } });
      push({ type: "custom", id: "run3", customType: "sova-shell-run", data: { targetId: "shell3", durationMs: 42 } });
      push({ type: "custom", id: "closed3", customType: "sova-shell-closed", data: { targetId: "shell3", why: "limit" } });
    }
    if (i === 4) push({ type: "custom", id: "ex2", customType: "explain-doc", data: { id: "X1", topic: "why", summary: "done", createdAt: T } });
    push({ type: "message", id: `a${i}`, message: { role: "assistant", content: [{ type: "text", text: `answer ${i} ${"a".repeat(300)}` }], provider: "anthropic", model: "claude-sonnet-4-5-20250929", stopReason: "stop", usage: { input: 1000 + i, output: 20, cacheRead: 500, cacheWrite: 0 }, timestamp: 0 } });
  }
  write(path, lines);
  return { path, lines };
}

const text = (lines: readonly Line[]): string => lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
const write = (path: string, lines: readonly Line[]): void => writeFileSync(path, text(lines));
const leafOf = (lines: readonly Line[]): string => lines[lines.length - 1]!.id as string;

/** An entry pi would write next, parented on `parent`. */
const entry = (id: string, parent: string | null, body = `more ${id}`): Line => ({
  type: "message",
  id,
  parentId: parent,
  timestamp: ISO(90),
  message: { role: "user", content: [{ type: "text", text: body }], timestamp: 0 },
});

/** A plain chat of `n` turns, written straight: a branch long enough that a scan of it for every line shows
    in a count of the work, which is what the window's test asserts (never a clock). */
function turns(name: string, n: number): { path: string; lines: Line[] } {
  const path = join(dir, `${name}.jsonl`);
  const lines: Line[] = [{ type: "session", version: 3, id: `id-${name}`, timestamp: T, cwd: dir }];
  let parent: string | null = null;
  for (let i = 0; i < n; i++) {
    const u = `tu${i}`;
    lines.push({ ...entry(u, parent, `ask ${i} ${"q".repeat(200)}`), timestamp: ISO(n) });
    const a = `ta${i}`;
    lines.push({
      type: "message",
      id: a,
      parentId: u,
      timestamp: ISO(n),
      message: { role: "assistant", content: [{ type: "text", text: `answer ${i} ${"a".repeat(200)}` }], provider: "anthropic", model: "claude-sonnet-4-5-20250929", stopReason: "stop", usage: { input: 10, output: 2, cacheRead: 0, cacheWrite: 0 }, timestamp: 0 },
    });
    parent = a;
  }
  write(path, lines);
  return { path, lines };
}

/** An MCP server list arriving mid-chat: it renames earlier tool rows, so every row is built again. */
function appendList(lines: Line[]): void {
  lines.push({
    type: "custom",
    id: "mcplist",
    parentId: leafOf(lines),
    timestamp: ISO(95),
    customType: MCP_LIST.type,
    data: { v: 1, servers: [{ id: "m1", name: "docs", version: "1", owner: { kind: "computer" }, kind: "command", record: { tools: [{ name: "search" }] } }] },
  });
}

/** Wait (a bounded number of turns) until `ok`: a held read reaches the point a test does something at. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 500 && !ok(); i++) await new Promise((r) => setTimeout(r, 1));
  assert.ok(ok(), "the read reached its first slice");
}

/** A light answer parsed, without its row-set version (`set`): that names one build, so a read held in the
    cache and a build from nothing each have their own. The rows and `whole` stay, so both still compare. */
const lightBody = (t: string): Omit<LightTranscript, "set"> => {
  const { set: _set, ...rest } = JSON.parse(t) as LightTranscript;
  return rest;
};

/** Every answer the cache serves for one file, as text: both wires' tail answers, a chunk, a range, an
    explain run, the light view on each wire, and each row's wire-1 JSON and length. */
async function answers(path: string): Promise<string> {
  const rows = await rowsOf(path);
  const all = await allRows(path);
  const tail = await transcriptRows(path, { tail: true }, context);
  const chunk = await transcriptRows(path, { chars: 1 }, context);
  const before = await transcriptRows(path, { before: all[Math.floor(all.length / 2)]?.id ?? "none" }, context);
  const from = await transcriptRows(path, { from: all[0]?.id ?? "none" }, context);
  const explain = await transcriptRows(path, { explain: "X1" }, context);
  const wire2 = await transcriptRows(path, { tail: true }, context, 2);
  const light = await transcriptLight(path, context);
  const light2 = await transcriptLight(path, context, 2);
  // A paged read keeps no row's encoding: the wire-1 bytes a build from nothing keeps are encoded here from
  // the rows both reads agree on, so every answer still compares.
  return JSON.stringify({ rows: all, json: all.map((it) => JSON.stringify(rowFor(it, 1))), sizes: rows.sizes, tail, chunk, before, from, explain, wire2, light: lightBody(light), light2: lightBody(light2) });
}

/** A build from nothing: no cache, keeping every row. */
async function fresh(path: string): Promise<string> {
  clearRowsCache();
  pageAboveForTests(0);
  return answers(path);
}

/** The same answers from the cache the previous read left (grown, or built again by itself), keeping rows. */
async function kept(path: string): Promise<string> {
  pageAboveForTests(0);
  return answers(path);
}

/** …and built from the file a window at a time (paging), from nothing and then grown. */
async function paged(path: string): Promise<string> {
  pageAboveForTests(1);
  return answers(path);
}

/** How the read held before a change kept its rows: every row kept, or the index alone (paged). */
type Held = "kept" | "paged";

/** The cache's answers for `path`, read as a held read of `held`'s kind keeps them. */
async function answersFor(held: Held, path: string): Promise<string> {
  pageAboveForTests(held === "paged" ? 1 : 0);
  return answers(path);
}

/** A build from nothing of a chat under a name no read touched: the cache has nothing to answer with. */
async function builtFromNothing(path: string): Promise<string> {
  pageAboveForTests(0);
  return answers(path);
}

/**
 * The read held before `change` equals a build from nothing after it, on every answer, whether it kept its
 * rows or paged them — and both reads after the change, not only the first (a failed one must leave a cache
 * the next one can build from). The change is made to two copies of the same chat: the one the cache answers
 * for, and one built from nothing to compare against. The kept read after the change either grew its rows (the
 * same `json` array, appended to) or built them again, as `rebuilt` says; an append after it still compares.
 */
async function sameAfter(name: string, change: (path: string, lines: Line[]) => void, rebuilt = true): Promise<void> {
  for (const held of ["kept", "paged"] as const) {
    const { path, lines } = session(`${name}-${held}`);
    const { path: wantPath, lines: wantLines } = session(`${name}-${held}-want`);
    // The read held from before the change: every row kept, or a paged read (its entries let go).
    pageAboveForTests(held === "paged" ? 1 : 0);
    const heldRows = await rowsOf(path);
    const before = heldRows.json;
    await answers(path);
    change(path, lines);
    change(wantPath, wantLines);
    const want = await builtFromNothing(wantPath);
    const first = await answersFor(held, path);
    const second = await answersFor(held, path);
    assert.equal(first, want, `${name}, read ${held} before the change: the first read after it`);
    assert.equal(second, want, `${name}, read ${held} before the change: the second read after it, on the cache the first left`);
    if (held === "kept") assert.equal((await rowsOf(path)).json === before, !rebuilt, `${name}: ${rebuilt ? "built every row again" : "grew the rows it kept"}`);
    // A paged append is grown in place too, never parsed again whole (the cost this cache exists to avoid).
    else assert.equal((await rowsOf(path)) === heldRows, !rebuilt, `${name}, read paged before the change: ${rebuilt ? "built every row again" : "grew the rows it held"}`);
    // …and an append after the change still builds as a whole read does.
    write(path, [...lines, entry(`after-${name}`, leafOf(lines))]);
    write(wantPath, [...wantLines, entry(`after-${name}`, leafOf(wantLines))]);
    const grown = await answersFor(held, path);
    assert.equal(grown, await fresh(wantPath), `${name}, read ${held} before the change: an append after it differs from a build from nothing`);
  }
}

describe("a read equals a build from nothing after a change", () => {
  test("after an appended turn", async () => {
    await sameAfter("append", (path, lines) => {
      lines.push(entry("x1", leafOf(lines), "one more"));
      lines.push({ type: "message", id: "x2", parentId: "x1", timestamp: ISO(91), message: { role: "assistant", content: [{ type: "text", text: "reply" }], provider: "anthropic", model: "claude-sonnet-4-5-20250929", stopReason: "stop", usage: { input: 9, output: 2, cacheRead: 1, cacheWrite: 0 }, timestamp: 0 } });
      write(path, lines);
    }, false);
  });

  test("after a half-written last line", async () => {
    await sameAfter("torn-line", (path, lines) => {
      writeFileSync(path, `${text(lines)}{"type":"message","id":"torn","parentId":"a5","timestamp":"${ISO(92)}","message":{"role":"user","content":[{"type":"text","text":"half`);
    }, false);
  });

  test("after a half-written last line, then its ending", async () => {
    const { path, lines } = session("torn");
    await fresh(path);
    const before = (await rowsOf(path)).json;
    // A turn being written: no newline yet, so no line parses, and the bytes before it still do.
    writeFileSync(path, `${text(lines)}{"type":"message","id":"torn","parentId":"a5","timestamp":"${ISO(92)}","message":{"role":"user","content":[{"type":"text","text":"half`);
    assert.equal((await rowsOf(path)).json, before, "a half-written line adds no row");
    assert.equal(await kept(path), await fresh(path), "a half-written last line");
    // Finished: that line is an entry like any other.
    write(path, [...lines, entry("torn", "a5", "now whole")]);
    assert.equal(await kept(path), await fresh(path), "and once the line ends");
    assert.equal(await paged(path), await fresh(path));
  });

  test("after a truncation", async () => {
    await sameAfter("truncate", (path, lines) => {
      // Each copy cut at its own first lines: the two headers differ in their id, not in what they hold.
      truncateSync(path, text(lines.slice(0, 6)).length);
    });
  });

  test("after a rewrite of the same size (the fold's checksums catch it)", async () => {
    await sameAfter("rewrite", (path) => {
      const before = readFileSync(path, "utf8");
      const other = before.replace(/"answer 4 /g, '"ANSWER 4 ');
      assert.equal(other.length, before.length, "the same bytes, other words");
      writeFileSync(path, other);
      const later = new Date(Date.now() + 5000);
      utimesSync(path, later, later);
    });
  });

  test("after a fork (an entry parented before the leaf)", async () => {
    await sameAfter("fork", (path, lines) => {
      lines.push(entry("fork1", "u4", "a different way"));
      write(path, lines);
    });
  });

  test("after a rewind", async () => {
    await sameAfter("rewind", (path, lines) => {
      lines.push({ type: "custom", id: "rw1", parentId: "u5", timestamp: ISO(94), customType: "sova-rewind", data: { targetId: "u4", fromLeafId: "a5" } });
      write(path, lines);
    });
  });

  test("after an MCP server list arrives mid-chat (earlier tool rows read differently)", async () => {
    await sameAfter("mcp", (path, lines) => {
      appendList(lines);
      write(path, lines);
    });
    // …and the appended list really does rename the earlier tool row, which is why no row is reused.
    const { path, lines } = session("mcp-rename");
    await fresh(path);
    const before = JSON.parse(await answers(path)) as { rows: TranscriptItem[] };
    assert.equal(before.rows.some((r) => r.mcp !== undefined), false, "no list yet: no row knows an MCP");
    appendList(lines);
    write(path, lines);
    pageAboveForTests(0);
    const after = JSON.parse(await answers(path)) as { rows: TranscriptItem[] };
    const call = after.rows.find((r) => r.kind === "tool-call")!;
    assert.deepEqual(call.mcp, { server: "docs", tool: "search" }, "the appended list renames the earlier tool row");
  });

  test("after an align document is appended (the older revision gives no row)", async () => {
    await sameAfter("align-doc", (path, lines) => {
      lines.push({ type: "custom", id: "align9", parentId: leafOf(lines), timestamp: ISO(93), customType: "align-doc", data: { version: 1, doc: { id: "d2", title: "Look again", markdown: "# Look\nmore", questions: [] } } });
      write(path, lines);
    });
  });

  test("after an /explain run is appended", async () => {
    await sameAfter("explain", (path, lines) => {
      lines.push({ type: "custom", id: "ex9", parentId: leafOf(lines), timestamp: ISO(93), customType: "explain-doc", data: { id: "X9", topic: "why", summary: "done", createdAt: T } });
      write(path, lines);
    });
  });

  test("after a shell-run marker is appended (the shell before it reads its duration)", async () => {
    await sameAfter("shell-run", (path, lines) => {
      lines.push({ type: "custom", id: "run9", parentId: leafOf(lines), timestamp: ISO(93), customType: "sova-shell-run", data: { targetId: "shell3", durationMs: 99 } });
      write(path, lines);
    });
  });
});

describe("the answers are an independent build's", () => {
  test("rows, sizes and the light rows equal parsePiBranch + rowsOf", async () => {
    const { path } = session("independent");
    pageAboveForTests(0);
    const rows = await rowsOf(path);
    const all = await allRows(path);
    const { branch } = parsePiBranch(readFileSync(path, "utf8"));
    const want = historyRows(branch);
    const wantJson = want.map((it) => JSON.stringify(rowFor(it, 1)));
    assert.equal(JSON.stringify(all), JSON.stringify(want), "every row");
    assert.deepEqual(rows.json, wantJson, "every row's wire-1 JSON");
    assert.deepEqual(rows.sizes, wantJson.map((s) => s.length), "and its length");
    const lightWant = { items: want.map((it) => lightRow(rowFor(it, 1))), context: null, whole: true };
    assert.deepEqual(lightBody(await transcriptLight(path, context)), lightWant, "the light view");
    const lightWant2 = { items: want.map((it) => rowFor(lightRow(it), 2)), context: null, whole: true };
    assert.deepEqual(lightBody(await transcriptLight(path, context, 2)), lightWant2, "the light view on wire 2");
  });
});

describe("a chat's hello and cut, reused", () => {
  test("an unchanged branch gives the same cut; after an append, the grown branch does", () => {
    const { path } = session("hello");
    const { branch } = parsePiBranch(readFileSync(path, "utf8"));
    const first = rowsOfBranch(branch);
    // A tail client: the cut hello and its history, with the encodings the cache kept.
    const tail = cutTail(first.items, { history: true, json: first.json, sizes: first.sizes, v1 });
    // A pull client: no history pushed, the rows before it summed up.
    const pull = cutTail(first.items, { history: false, json: first.json, sizes: first.sizes, v1 });
    const plainTail = cutTail(historyRows(branch), { history: true, v1 });
    const plainPull = cutTail(historyRows(branch), { history: false, v1 });
    assert.equal(JSON.stringify(tail), JSON.stringify(plainTail), "tail client: the same hello, history and older");
    assert.equal(JSON.stringify(pull), JSON.stringify(plainPull), "pull client: the same hello and older");
    assert.equal(JSON.stringify(pullFields(tail.items, tail.older, true)), JSON.stringify(pullFields(plainTail.items, plainTail.older, true)), "the same olderSummary");
    assert.equal(tail.history.map((p) => p.raw).join(""), plainTail.history.map((p) => p.raw).join(""), "the same history bytes, newest first");
    // An attach again with the branch unmoved: the same rows, not a second build.
    const again = rowsOfBranch(branch);
    assert.equal(again.items, first.items, "an unchanged branch is not built again");
    assert.equal(JSON.stringify(cutTail(again.items, { history: true, json: again.json, sizes: again.sizes, v1 })), JSON.stringify(tail), "and its cut is the same");
    // The branch grows: what a build from nothing over the grown branch gives.
    const last = branch[branch.length - 1]!;
    const grownEntry = parsePiBranch(text([{ ...entry("h1", last.id), timestamp: ISO(96) }])).branch[0]!;
    const grown = [...branch, grownEntry];
    const after = rowsOfBranch(grown);
    assert.notEqual(after.items, first.items, "a branch that moved is built again");
    assert.equal(JSON.stringify(cutTail(after.items, { history: true, json: after.json, sizes: after.sizes, v1 })), JSON.stringify(cutTail(historyRows(grown), { history: true, v1 })), "the grown branch's cut");
  });
});

describe("above the limit a read keeps the index, not the encodings", () => {
  test("no row's JSON is kept, and every answer is still a build from nothing's", async () => {
    const { path } = session("keep-index");
    pageAboveForTests(1);
    const rows = await rowsOf(path);
    assert.equal(rows.paged, true);
    assert.equal(rows.json.length, 0, "no row's encoding is kept");
    assert.equal(rows.items.length, 0, "no row is kept");
    assert.equal(rows.sizes.length, rows.metas.length, "every row's length is kept, for the cuts");
    assert.equal(rows.lightItems.length, rows.metas.length, "every light row is kept");
    assert.equal(await paged(path), await fresh(path), "the answers are a build from nothing's, a wire-1 window included");
  });

  test("a whole-list reader reuses what it built while the file does not change", async () => {
    const { path } = session("whole-reuse");
    pageAboveForTests(1);
    const rows = await rowsOf(path);
    const first = await allRows(path);
    const again = await allRows(path);
    assert.equal(again, first, "the same rows, not a second build");
    assert.equal(await rowsOf(path), rows, "and the file is not read again");
  });
});

describe("an append encodes only the light rows it added", () => {
  test("each wire keeps its light rows; an append encodes only the new row and the whole answer is unchanged", async () => {
    const { path, lines } = session("light-encodings");
    pageAboveForTests(0);
    clearRowsCache();
    const first = await transcriptLight(path, context);
    await transcriptLight(path, context, 2);
    const before = lightEncodesForTests();

    lines.push(entry("z1", leafOf(lines)));
    write(path, lines);
    const grown = await transcriptLight(path, context);
    assert.equal(lightEncodesForTests() - before, 1, "wire 1 encoded only the appended row");

    const before2 = lightEncodesForTests();
    const grown2 = await transcriptLight(path, context, 2);
    assert.equal(lightEncodesForTests() - before2, 1, "wire 2 encoded only the appended row");

    // And both are byte for byte what a build from nothing answers, but for the row set's version, which
    // names the build (a fresh one has another).
    clearRowsCache();
    pageAboveForTests(0);
    assert.deepEqual(lightBody(grown), lightBody(await transcriptLight(path, context)));
    assert.deepEqual(lightBody(grown2), lightBody(await transcriptLight(path, context, 2)));
    assert.notEqual(first, grown);
  });

  test("a slice re-sends kept rows without encoding them again", async () => {
    const { path } = session("light-slice");
    pageAboveForTests(0);
    clearRowsCache();
    const whole = await transcriptLight(path, context);
    const rows = await rowsOf(path);
    const before = lightEncodesForTests();
    const json = await transcriptLight(path, context);
    assert.equal(lightEncodesForTests(), before, "the whole answer is the kept string");
    assert.equal(json, whole);
    assert.ok(rows.lightV1 && rows.lightV1.count === rows.metas.length, "every row is kept");
  });
});

describe("a paged chat appended to", () => {
  test("a model change reaches the windows after it", async () => {
    const { path, lines } = session("paged-model");
    await fresh(path);
    await paged(path);
    lines.push({ type: "model_change", id: "m9", parentId: leafOf(lines), timestamp: ISO(97), provider: "openai", modelId: "gpt-5" });
    lines.push({ type: "message", id: "z9", parentId: "m9", timestamp: ISO(98), message: { role: "assistant", content: [{ type: "text", text: "a later reply" }], stopReason: "stop", timestamp: 0 } });
    write(path, lines);
    const rows = await rowsOf(path);
    assert.equal(rows.paged, true, "still paged after the append");
    const i = rows.metas.findIndex((m) => m.id === "z9:0");
    assert.ok(i >= 0, "the appended reply has a row");
    // A window that starts at the reply: its model comes from the model change before it, never the reply.
    const [reply] = await windowOf(rows, i, i + 1);
    assert.equal(reply?.model, "openai/gpt-5", "a window starting after the model change knows it");
    assert.equal(await paged(path), await fresh(path), "and the appended paged rows are a build from nothing's");
  });
});

describe("a read that throws", () => {
  test("leaves no cache entry, so the next read is a build from nothing", async () => {
    const { path, lines } = session("throwing");
    const { path: wantPath, lines: wantLines } = session("throwing-want");
    // A paged read is held (its entries let go), then the file changes under it and the read fails.
    pageAboveForTests(1);
    await rowsOf(path);
    lines.push(entry("boom1", leafOf(lines)));
    wantLines.push(entry("boom1", leafOf(wantLines)));
    write(path, lines);
    write(wantPath, wantLines);
    failLoadForTests(path);
    await assert.rejects(rowsOf(path), /injected read failure/, "the read throws");
    assert.equal(cachedRowsForTests(path), false, "a read that throws leaves no cache entry");
    const want = await builtFromNothing(wantPath);
    assert.equal(await answersFor("paged", path), want, "and the next read builds the file from nothing");
  });
});

describe("a rebuild leaves the rows a reader holds alone", () => {
  test("it fills a fresh row set and swaps it into the cache", async () => {
    const { path, lines } = session("swap-direct");
    await fresh(path);
    const held = await rowsOf(path);
    const rows = held.metas.length;
    appendList(lines);
    write(path, lines);
    const now = await rowsOf(path);
    assert.notEqual(now, held, "a rebuild is a new row set, so a reader on the old one keeps its own rows");
    assert.equal(held.metas.length, rows, "the rows a reader held before the rebuild are untouched");
    assert.equal(await kept(path), await fresh(path), "and the swapped set answers a build from nothing's");
  });

  test("a light view held at a slice while the file grows keeps no short list as the whole one", async () => {
    for (const [held, above] of [["kept", 0], ["paged", 1]] as const) {
      for (const wire of [1, 2] as const) {
        const where = `wire ${wire} (${held})`;
        const { path, lines } = session(`grow-midway-${held}-${wire}`);
        clearRowsCache();
        pageAboveForTests(above);
        // The row set exists and the OTHER wire's list is encoded, so this wire's list is what the answer below
        // encodes — in slices, which is where the append lands.
        await transcriptLight(path, context, wire === 1 ? 2 : 1);
        let once = true;
        sliceMsForTests(0, async () => {
          if (!once) return;
          once = false;
          lines.push(entry("late", leafOf(lines), "appended mid-encode"));
          write(path, lines);
          await rowsOf(path); // grow() writes into the very rows this encode is walking, and clears the kept lists
        });
        try {
          const prefix = JSON.parse(await transcriptLight(path, context, wire)) as LightTranscript;
          const whole = JSON.parse(await transcriptLight(path, context, wire)) as LightTranscript;
          assert.equal(whole.whole, true, `${where}: the next answer is the whole branch`);
          assert.equal(whole.items.at(-1)?.id, "late", `${where}: and it has the appended row`);
          assert.deepEqual(prefix.items, whole.items.slice(0, prefix.items.length), `${where}: the answer in flight was the rows its encode started with`);
          clearRowsCache();
          pageAboveForTests(above);
          const want = JSON.parse(await transcriptLight(path, context, wire)) as LightTranscript;
          assert.deepEqual(lightBody(JSON.stringify(whole)), lightBody(JSON.stringify(want)), `${where}: the kept list is a build from nothing's`);
        } finally {
          sliceMsForTests();
        }
      }
    }
    pageAboveForTests(0);
  });

  test("a light view that started before the rebuild finishes over its own rows", async () => {
    const { path, lines } = session("swap-light");
    const primed = await rowsOf(path);
    // The row after the tool call an appended MCP list renames: held there, the view has already encoded the
    // rows before it, so anything but its own row set shows as a mix.
    const hold = primed.metas.findIndex((m) => m.id === "c3:0") + 1;
    assert.ok(hold > 0, "the fixture's tool row is there to hold past");
    let seen = 0;
    let gate: (() => void) | null = null;
    let open = false;
    // Slices of 0 ms, and the yield at `hold` waits for the test: the read is suspended mid-build, holding
    // the row set it started on.
    sliceMsForTests(0, () =>
      new Promise<void>((r) => {
        seen++;
        if (open || seen < hold) r();
        else gate = r;
      }),
    );
    try {
      const first = transcriptLight(path, context);
      await until(() => gate !== null);
      appendList(lines);
      write(path, lines);
      await rowsOf(path); // every earlier row reads differently now: the cache builds them again
      open = true;
      gate!();
      await first;
      const got = await transcriptLight(path, context);
      clearRowsCache();
      const want = await transcriptLight(path, context);
      assert.deepEqual(lightBody(got), lightBody(want), "the light view the cache keeps is a build from nothing's, never a mix of two row sets");
    } finally {
      sliceMsForTests();
    }
  });
});

describe("the tool content of a paged chat", () => {
  test("reads only the entries that hold the requested calls", async () => {
    const { path } = session("tool-content");
    // The same content a read that keeps every row gives (that read builds the answer itself).
    pageAboveForTests(0);
    const want = await piToolContent(path, ["c3:0", "r3"]);
    assert.deepEqual(Object.keys(want).sort(), ["c3:0", "r3"], "the call and its result");
    pageAboveForTests(1);
    const read = { bytes: 0, looks: 0 };
    const first = await piToolContent(path, ["c3:0", "r3"], { read });
    assert.deepEqual(first, want, "the paged read's content is the whole read's");
    const file = statSync(path).size;
    const firstBytes = read.bytes;
    assert.ok(firstBytes > 0, "the window read its entries");
    read.bytes = 0;
    const second = await piToolContent(path, ["c3:0", "r3"], { read });
    assert.deepEqual(second, want, "and again, the file unchanged");
    // Only the entries holding the call and its result: a fraction of the branch, never the whole file.
    assert.ok(read.bytes < file / 4, `the second read read a window (${read.bytes} bytes), not the file (${file})`);
    assert.equal(firstBytes, read.bytes, "the same window, not the whole branch");
  });
});

describe("a window read of a paged chat", () => {
  test("is parsed in slices, never in one turn", async () => {
    const { path } = session("slice-window");
    pageAboveForTests(1);
    await rowsOf(path);
    let gate: (() => void) | null = null;
    let open = false;
    // A slice of 0 ms, and the turn between slices waits for the test: reaching it means the parse stopped
    // between two lines instead of running the whole window in one blocking turn.
    sliceMsForTests(0, () => new Promise<void>((r) => (open ? r() : (gate = r))));
    try {
      const tail = transcriptRows(path, { tail: true }, context);
      await until(() => gate !== null);
      open = true;
      gate!();
      assert.equal((await tail).status, 200, "and the answer is still the window's");
    } finally {
      sliceMsForTests();
    }
    assert.equal(await paged(path), await fresh(path), "the sliced window's answer is a build from nothing's");
  });

  test("is the rows a build that keeps them gives", async () => {
    const { path } = session("window-same");
    pageAboveForTests(0);
    const kept = await rowsOf(path);
    pageAboveForTests(1);
    const rows = await rowsOf(path);
    assert.equal(rows.paged, true, "the file is read a window at a time");
    const n = rows.metas.length;
    const mid = Math.floor(n / 2);
    for (const [from, end] of [[0, n], [1, 3], [mid, mid + 7], [n - 2, n]] as const) {
      assert.deepEqual(await windowOf(rows, from, end), kept.items.slice(from, end), `the window [${from}, ${end}) is the kept build's rows`);
    }
  });

  test("lays the window's entries out once, never a scan of the branch per line", async () => {
    const { path } = turns("window-cost", 120);
    pageAboveForTests(1);
    const rows = await rowsOf(path);
    const n = rows.metas.length;
    const e0 = rows.metas[0]!.entry;
    const e1 = rows.metas[n - 1]!.entry;
    const first = rows.branch[e0]!;
    const last = rows.branch[e1]!;
    const lines = await entriesAt(path, first.offset, last.offset + last.length - first.offset, { sliceMs: 1e9 });
    assert.ok(lines.length > 200 && e1 - e0 + 1 > 200, `a branch worth counting (${e1 - e0 + 1} entries, ${lines.length} lines)`);
    const read = { bytes: 0, looks: 0 };
    const items = await windowOf(rows, 0, n, read);
    assert.equal(items.length, n, "the whole branch's rows");
    // Each entry laid out once and each line looked up once: a scan of the branch for every line would count
    // their product (thousands here), and laying the entries out twice would double the first term.
    assert.equal(read.looks, e1 - e0 + 1 + lines.length, "one layout of the window's entries and one lookup per line");
    assert.ok(read.bytes > 0, "and the window's bytes were read");
  });
});

describe("the light view after one row", () => {
  const light = async (path: string, wire: 1 | 2 = 1, ask: { after?: string; set?: string } = {}) =>
    JSON.parse(await transcriptLight(path, context, wire, ask)) as LightTranscript;

  test("each cut: the rows held and the answer after them are the whole light answer, on both wires", async () => {
    const { path } = session("light-after");
    for (const [where, above] of [["kept", 0], ["paged", 1]] as const) {
      clearRowsCache();
      pageAboveForTests(above);
      for (const wire of [1, 2] as const) {
        const whole = await light(path, wire);
        assert.equal(whole.whole, true, `${where}, wire ${wire}: the first answer is the whole branch`);
        assert.ok(whole.set, `${where}, wire ${wire}: and names its row set`);
        assert.ok(whole.items.length > 10, `${where}, wire ${wire}: a branch worth cutting`);
        for (let i = 0; i < whole.items.length; i++) {
          const part = await light(path, wire, { after: whole.items[i]!.id, set: whole.set });
          assert.equal(part.whole, false, `${where}, wire ${wire}, cut ${i}: only the rows after that one`);
          assert.equal(part.set, whole.set, `${where}, wire ${wire}, cut ${i}: the same row set`);
          assert.deepEqual(part.items, whole.items.slice(i + 1), `${where}, wire ${wire}, cut ${i}: the rows after it`);
          assert.deepEqual([...whole.items.slice(0, i + 1), ...part.items], whole.items, `${where}, wire ${wire}, cut ${i}: put back together`);
        }
      }
    }
    pageAboveForTests(0);
  });

  test("the whole branch when the row set was built again, and only the rows after an append", async () => {
    const { path, lines } = session("light-after-append");
    clearRowsCache();
    pageAboveForTests(0);
    const held = await light(path);
    const last = held.items.at(-1)!.id;
    lines.push(entry("more1", leafOf(lines), "one more"));
    write(path, lines);
    const grown = await light(path, 1, { after: last, set: held.set });
    assert.equal(grown.whole, false, "an append: the row set is the one the page holds");
    assert.equal(grown.set, held.set, "the same row set");
    assert.deepEqual(grown.items, (await light(path)).items.slice(held.items.length), "the rows after the last one held");
    assert.deepEqual([...held.items, ...grown.items], (await light(path)).items, "and they put back together");

    // A change that builds every row again, with the row the page's copy ends at still on the branch: the new
    // rows alone would leave the held ones as they read before it.
    const rebuilt = async (name: string, change: (path: string, lines: Line[]) => void, why: string) => {
      const { path, lines } = session(name);
      clearRowsCache();
      pageAboveForTests(0);
      const held = await light(path);
      change(path, lines);
      const next = await light(path, 1, { after: held.items.at(-1)!.id, set: held.set });
      assert.equal(next.whole, true, `${why}: the whole branch`);
      assert.notEqual(next.set, held.set, `${why}: another row set`);
      assert.deepEqual(next.items, (await light(path)).items, `${why}: the whole light answer`);
    };
    await rebuilt("light-after-mcp", (path, lines) => (appendList(lines), write(path, lines)), "an MCP list appended (earlier tool rows read differently)");
    await rebuilt(
      "light-after-rewrite",
      (path, lines) => {
        // An earlier line rewritten, then an append: the branch grew, and a row before the one held changed.
        const at = lines.findIndex((l) => l.id === "u2");
        lines[at] = { ...lines[at]!, message: { role: "user", content: [{ type: "text", text: "rewritten ask" }], timestamp: 0 } };
        lines.push(entry("rw-append", leafOf(lines)));
        write(path, lines);
      },
      "an earlier row rewritten",
    );
    await rebuilt(
      "light-after-align",
      (path, lines) => {
        // A newer align document: the branch's newest one moves, so every align row reads under it.
        lines.push({ type: "custom", id: "align9", parentId: leafOf(lines), timestamp: ISO(96), customType: "align-doc", data: { version: 1, doc: { id: "d2", title: "Later", markdown: "# Later", questions: [] } } });
        write(path, lines);
      },
      "a newer align document appended",
    );
    await rebuilt(
      "light-after-shell",
      (path, lines) => {
        // A command's run measured again: the row's took-time changes (facts.shellDurations).
        lines.push({ type: "custom", id: "run9", parentId: leafOf(lines), timestamp: ISO(97), customType: "sova-shell-run", data: { targetId: "shell3", durationMs: 99 } });
        write(path, lines);
      },
      "a command's run marker appended",
    );
    await rebuilt("light-after-fork", (path, lines) => (lines.push(entry("forked", "u3")), write(path, lines)), "a fork");
    await rebuilt("light-after-rewind", (path, lines) => write(path, lines.slice(0, -2)), "a rewind past the row the copy ends at");
  });

  test("the rule: for each change to the file, the rows held plus the answer after them are the whole light answer", async () => {
    // The reviewer's rule form: whatever the change and whichever the server chose (whole or part), the page's
    // merge of the rows it held and the answer is exactly a fresh whole answer — on both wires, and for a read
    // that kept its rows and one that paged them.
    type Change = { name: string; rebuilt: boolean; change: (path: string, lines: Line[]) => void };
    const align = (lines: Line[]) => {
      lines.push({ type: "custom", id: "align9", parentId: leafOf(lines), timestamp: ISO(96), customType: "align-doc", data: { version: 1, doc: { id: "d2", title: "Later", markdown: "# Later", questions: [] } } });
    };
    const changes: Change[] = [
      {
        name: "an append",
        rebuilt: false,
        change: (path, lines) => {
          lines.push(entry("light-appended", leafOf(lines), "one more"));
          write(path, lines);
        },
      },
      {
        name: "a half-written last line",
        rebuilt: false,
        change: (path, lines) => writeFileSync(path, `${text(lines)}{"type":"message","id":"light-torn","parentId":"${leafOf(lines)}","timestamp":"${ISO(92)}","message":{"role":"user","content":[{"type":"text","text":"half`),
      },
      { name: "a truncation", rebuilt: true, change: (path, lines) => write(path, lines.slice(0, -2)) },
      {
        name: "a same-size rewrite",
        rebuilt: true,
        change: (path, lines) => {
          const at = lines.findIndex((l) => l.id === "u2");
          const message = lines[at]!.message as { content: { text: string }[] };
          message.content[0]!.text = message.content[0]!.text.replace("ask 2", "Ask 2");
          write(path, lines);
        },
      },
      {
        name: "a fork",
        rebuilt: true,
        change: (path, lines) => {
          lines.push(entry("light-forked", "u3"));
          write(path, lines);
        },
      },
      { name: "a rewind", rebuilt: true, change: (path, lines) => write(path, lines.slice(0, -2)) },
      {
        name: "an MCP list",
        rebuilt: true,
        change: (path, lines) => {
          appendList(lines);
          write(path, lines);
        },
      },
      {
        name: "an align document",
        rebuilt: true,
        change: (path, lines) => {
          align(lines);
          write(path, lines);
        },
      },
      {
        name: "an /explain run",
        rebuilt: true,
        change: (path, lines) => {
          lines.push({ type: "custom", id: "ex9", parentId: leafOf(lines), timestamp: ISO(93), customType: "explain-doc", data: { id: "X9", topic: "why", summary: "done", createdAt: T } });
          write(path, lines);
        },
      },
      {
        name: "a shell-run marker",
        rebuilt: true,
        change: (path, lines) => {
          lines.push({ type: "custom", id: "run9", parentId: leafOf(lines), timestamp: ISO(93), customType: "sova-shell-run", data: { targetId: "shell3", durationMs: 99 } });
          write(path, lines);
        },
      },
    ];
    for (const [held, above] of [["kept", 0], ["paged", 1]] as const) {
      for (const wire of [1, 2] as const) {
        for (const c of changes) {
          const where = `${c.name}, wire ${wire}, read ${held}`;
          const { path, lines } = session(`light-rule-${held}-${wire}-${c.name.replace(/[^a-z0-9]+/gi, "-")}`);
          clearRowsCache();
          pageAboveForTests(above);
          const copy = JSON.parse(await transcriptLight(path, context, wire)) as LightTranscript;
          assert.equal(copy.whole, true, `${where}: the first answer is the whole branch`);
          c.change(path, lines);
          const answer = JSON.parse(await transcriptLight(path, context, wire, { after: copy.items.at(-1)!.id, set: copy.set })) as LightTranscript;
          assert.equal(answer.whole, c.rebuilt, `${where}: ${c.rebuilt ? "the whole branch" : "only the rows after the last one held"}`);
          if (c.rebuilt) assert.notEqual(answer.set, copy.set, `${where}: another row set`);
          const merged = mergeLight({ items: copy.items, set: copy.set }, answer);
          clearRowsCache();
          pageAboveForTests(above);
          const want = JSON.parse(await transcriptLight(path, context, wire)) as LightTranscript;
          assert.deepEqual(merged.items, want.items, `${where}: the rows held and the answer are the whole light answer`);
        }
      }
    }
    pageAboveForTests(0);
  });

  test("the whole branch when the row it names isn't on it, and when no row set is named", async () => {
    const { path } = session("light-after-unknown");
    clearRowsCache();
    pageAboveForTests(0);
    const held = await light(path);
    const unknown = await light(path, 1, { after: "no-such-row", set: held.set });
    assert.equal(unknown.whole, true, "an id the branch doesn't hold");
    assert.deepEqual(unknown.items, held.items);
    const noSet = await light(path, 1, { after: held.items[3]!.id });
    assert.equal(noSet.whole, true, "no row set named: the server can't vouch for the copy");
    assert.deepEqual(noSet.items, held.items);
  });
});
