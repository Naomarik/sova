// Search and Read as the model sees them: small definitions with a lazy guide, Exa → local service as the
// one search fallback, plain reasons, one deadline and Stop, and Read's parts, find and cache (stand-in
// Exa, local service and readers; nothing leaves the process).
import assert from "node:assert/strict";
import { test } from "node:test";
import { WEB_TOOLS } from "../../pi-config/extensions/subagents/fork/mirror.ts";
import { CAPABILITY_TOOLS } from "../../shared/profiles";
import { UNTRUSTED_CLOSE, UNTRUSTED_OPEN } from "../memory/recall";
import { WEB_NAMES } from "./offered";
import { DocCache, PART } from "./parts";
import { NOTICE } from "./untrusted";
import { depthHead, READ_GUIDE, readTool, SEARCH_GUIDE, searchTool, webTools, WEB_TOOL_NAMES, type WebDeps } from "./tools";
import type { LocalWebService } from "./local-service";
import { UnreadablePageError, type readLink } from "./readers";

const owner = { path: "/chat.jsonl", sessionId: "s1" };
const textOf = (r: { content: { type: string; text?: string }[] }) => r.content.map((c) => c.text ?? "").join("\n");
const exaAnswer = (hits: [string, string, string][]) =>
  `data: ${JSON.stringify({ result: { content: [{ type: "text", text: hits.map(([t, u, s]) => `Title: ${t}\nURL: ${u}\nHighlights:\n${s}`).join("\n\n") }] } })}\n\n`;
const exaFetch = (status: number, body = "") => (async () => new Response(body, { status })) as unknown as typeof fetch;
const neverFetch = ((_u: string, init: { signal: AbortSignal }) =>
  new Promise((_r, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true }))) as unknown as typeof fetch;

function localOf(hits: { title: string; url: string; snippet: string }[] | Error, pages: Record<string, string> = {}): LocalWebService & { searches: string[]; fetches: string[] } {
  const searches: string[] = [];
  const fetches: string[] = [];
  return {
    searches,
    fetches,
    on: () => true,
    usable: () => true,
    search: async (q) => {
      searches.push(q);
      if (hits instanceof Error) throw hits;
      return hits;
    },
    fetchPage: async (url) => {
      fetches.push(url);
      if (!(url in pages)) throw new Error("HTTP 404");
      return { markdown: pages[url]!, title: "Page title", url };
    },
  };
}

const depsOf = (over: Partial<WebDeps>): Partial<WebDeps> => ({ local: () => null, which: async () => null, cache: new DocCache(), searchMs: 2_000, readMs: 2_000, depthMs: 2_000, ...over });
const run = (spec: ReturnType<typeof searchTool> | ReturnType<typeof readTool>, params: Record<string, unknown>, signal?: AbortSignal) =>
  (spec.execute as (id: string, p: unknown, s: AbortSignal | undefined, u: undefined, c: undefined) => Promise<{ content: { type: string; text?: string }[]; details: Record<string, unknown> }>)("t1", params, signal, undefined, undefined);

test("every chat is declared the same tools, byte for byte (a fork's mirror compares them)", () => {
  const decl = (o: typeof owner) => JSON.stringify(webTools(o).map((t) => ({ n: t.name, l: t.label, d: t.description, p: t.parameters, e: t.executionMode })));
  assert.equal(decl(owner), decl({ path: "/other.jsonl", sessionId: "s2" }));
});

test("each definition stays small: 2-3 sentences, a few short parameters, no prompt additions; help gives the guide", async () => {
  const tools = webTools(owner);
  assert.deepEqual(tools.map((t) => t.name), [...WEB_TOOL_NAMES]);
  for (const t of tools) {
    const props = (t.parameters as { properties: Record<string, { description: string }> }).properties;
    const words = t.description.length + Object.values(props).reduce((n, p) => n + p.description.length, 0);
    const sentences = t.description.split(/(?<=\.)\s+/).length;
    assert.ok(sentences >= 2 && sentences <= 3, `${t.name}: ${sentences} sentences`);
    assert.ok(words <= 400, `${t.name}: description and parameter texts are ${words} characters`);
    assert.ok(JSON.stringify({ name: t.name, description: t.description, parameters: t.parameters }).length <= 600, `${t.name}: serialized definition too large`);
    assert.equal(t.promptSnippet, undefined);
    assert.equal(t.promptGuidelines, undefined);
    assert.ok("help" in props);
  }
  assert.equal(textOf(await run(tools[0] as ReturnType<typeof searchTool>, { help: true })), SEARCH_GUIDE);
  assert.equal(textOf(await run(tools[1] as ReturnType<typeof readTool>, { help: true })), READ_GUIDE);
});

test("the names are the same everywhere Sova lists them", () => {
  assert.deepEqual([...WEB_NAMES], [...WEB_TOOL_NAMES]);
  assert.deepEqual([...WEB_TOOLS], [...WEB_TOOL_NAMES]);
  for (const n of WEB_TOOL_NAMES) assert.ok(CAPABILITY_TOOLS.web.includes(n), n);
});

test("results are fenced web text between Sova's own lines, snippets trimmed", async () => {
  const long = "word ".repeat(200);
  const r = await run(searchTool(owner, depsOf({ exaFetch: exaFetch(200, exaAnswer([["T\u200Bone", "https://a.example/", long], ["Two", "https://b.example/", "short"]])) })), { query: "q", limit: 2 });
  const lines = textOf(r).split("\n");
  assert.match(lines[0]!, /^\[Sova\] 2 results for "q" from Exa\.$/);
  assert.equal(lines[1], UNTRUSTED_OPEN);
  assert.equal(lines.at(-2), UNTRUSTED_CLOSE);
  assert.ok(lines.at(-1)!.startsWith(NOTICE));
  assert.equal(lines[2], "1. Tone", "hidden characters stripped");
  assert.ok(lines[4]!.length <= 304 && lines[4]!.endsWith("…"));
  assert.deepEqual(r.details.urls, ["https://a.example/", "https://b.example/"]);
});

test("Exa busy, rate-limited or failing goes to the local service once when it is on, and says so; otherwise a plain reason", async () => {
  const hits = [{ title: "L", url: "https://l.example/", snippet: "" }];
  const cases: { exa: typeof fetch; why: RegExp; plain: RegExp }[] = [
    { exa: exaFetch(429), why: /Exa was rate-limiting searches, so this came from the local search service\./, plain: /rate-limiting \(too many requests\); try again shortly, or turn on the local search service in Settings → Search\./ },
    { exa: exaFetch(500), why: /Exa failed \(Exa answered HTTP 500\), so this came from the local search service\./, plain: /Exa's search failed \(Exa answered HTTP 500\)\. Turning on the local search service/ },
  ];
  for (const c of cases) {
    const local = localOf(hits);
    const r = await run(searchTool(owner, depsOf({ exaFetch: c.exa, local: () => local })), { query: "q" });
    assert.match(textOf(r), c.why);
    assert.deepEqual(local.searches, ["q"]);
    await assert.rejects(run(searchTool(owner, depsOf({ exaFetch: c.exa })), { query: "q" }), c.plain);
  }
  // Switched on but not running: the reason says that, not "turn it on".
  await assert.rejects(run(searchTool(owner, depsOf({ exaFetch: exaFetch(429), localDown: () => "is switched on but isn't running (see Settings → Search)" })), { query: "q" }), /Exa's search is rate-limiting \(too many requests\), and the local search service is switched on but isn't running \(see Settings → Search\)\.$/);
  // Both fail: one plain sentence naming both.
  await assert.rejects(run(searchTool(owner, depsOf({ exaFetch: exaFetch(429), local: () => localOf(new Error("no container engine found")) })), { query: "q" }), /Exa was rate-limiting searches, and the local search service failed too: no container engine found$/);
});

test("with both Exa slots taken, a search goes to the local service at once when it is on", async () => {
  const held = [run(searchTool(owner, depsOf({ exaFetch: neverFetch, searchMs: 300 })), { query: "a" }), run(searchTool(owner, depsOf({ exaFetch: neverFetch, searchMs: 300 })), { query: "b" })];
  const local = localOf([{ title: "L", url: "https://l.example/", snippet: "s" }]);
  const r = await run(searchTool(owner, depsOf({ exaFetch: neverFetch, local: () => local })), { query: "c" });
  assert.match(textOf(r), /Exa was busy, so this came from the local search service\./);
  for (const p of held) await assert.rejects(p, /Search ran out of time \(0\.3 s\)\.$/);
});

test("one deadline per call, and Stop ends a call at once", async () => {
  const started = Date.now();
  await assert.rejects(run(searchTool(owner, depsOf({ exaFetch: neverFetch, searchMs: 200 })), { query: "q" }), /Search ran out of time \(0\.2 s\)\.$/);
  const stop = new AbortController();
  const p = run(searchTool(owner, depsOf({ exaFetch: neverFetch, searchMs: 60_000 })), { query: "q" }, stop.signal);
  setTimeout(() => stop.abort(new Error("user stop")), 20);
  await assert.rejects(p, /Search was stopped\.$/);
  assert.ok(Date.now() - started < 1_500);
  await assert.rejects(run(searchTool(owner, depsOf({})), {}), /needs a query/);
});

test("Read gives a page in parts with Sova's footer, finds passages, and keeps the page for the next call", async () => {
  const page = `${"alpha ".repeat(8_000)}\nThe needle is here.\n${"omega ".repeat(8_000)}`;
  const local = localOf([], { "https://p.example/doc": page });
  const tool = readTool(owner, depsOf({ local: () => local }));
  const first = textOf(await run(tool, { url: "https://p.example/doc" }));
  assert.match(first, /^\[Sova\] a web page, read by local search service\.\n<<untrusted content/);
  assert.match(first, /Title: Page title\nURL: https:\/\/p\.example\/doc\n\n/);
  const next = Number(/offset (\d+) to continue/.exec(first)?.[1]);
  assert.ok(next > 0 && next <= PART);
  const found = await run(tool, { url: "https://p.example/doc", find: "needle" });
  assert.match(textOf(found), /1 passage matching "needle" in a web page, read by local search service \(kept from an earlier read\)/);
  const at = (found.details.offsets as number[])[0]!;
  assert.match(textOf(await run(tool, { url: "https://p.example/doc", offset: at })), /^\[Sova\][^\n]*\n<<untrusted[^\n]*\nTitle: Page title\nURL: [^\n]+\n\n(?:alpha )+\nThe needle is here\./);
  assert.match(textOf(await run(tool, { url: "https://p.example/doc", find: "missing words entirely" })), /^\[Sova\] Nothing in a web page/);
  assert.deepEqual(local.fetches, ["https://p.example/doc"], "fetched once");
});

test("Read refuses a non-public or non-web link in one sentence, before reading anything", async () => {
  const local = localOf([], {});
  const tool = readTool(owner, depsOf({ local: () => local }));
  for (const url of ["http://127.0.0.1:8080/admin", "file:///etc/passwd", "http://localhost/", "http://169.254.169.254/"]) await assert.rejects(run(tool, { url }), /Can't read that link: .+\.$/, url);
  assert.deepEqual(local.fetches, []);
  await assert.rejects(run(tool, {}), /needs a url/);
});

test("a page Read can't read is a failure that tells the agent to stop and tell the user the fix: switch the service on when it is off, else why it isn't running", async () => {
  const DOWN = "is switched on but isn't running (see Settings → Search)";
  const failing = (err: UnreadablePageError): typeof readLink => async () => {
    throw err;
  };
  const scripted = () => new UnreadablePageError("the page has no readable text: it builds its text with scripts, which Sova's plain reader doesn't run", "empty", null);
  const refused = (localWhy: string | null) => new UnreadablePageError("the site answered HTTP 403 (it refuses automated readers)", "refused", localWhy);
  const url = "https://www.reddit.com/r/x/comments/1/";
  // Off: the service can usually read a refusing page, may read a textless one, and the user switches it on.
  const off: [UnreadablePageError, RegExp][] = [
    [refused(null), /The local search service can usually read such pages: stop here and tell the user they can switch it on in Settings → Search \(it needs Docker or Podman\)/],
    [scripted(), /The local search service may read it \(it gets through pages that check for bots first, such as Reddit's, though not pages built entirely by scripts\): stop here and tell the user they can switch it on in Settings → Search \(it needs Docker or Podman\)/],
  ];
  for (const [err, says] of off) await assert.rejects(run(readTool(owner, depsOf({ read: failing(err) })), { url }), says);
  // On but not running (the deps say so), or couldn't start (the reader says so): that reason, never "switch it on" or "can read".
  const cases: [Partial<WebDeps>, UnreadablePageError, string][] = [
    [{ localDown: () => DOWN }, scripted(), DOWN],
    [{ localDown: () => DOWN }, refused(DOWN), DOWN],
    [{}, refused("couldn't start (no container engine Sova can use)"), "couldn't start (no container engine Sova can use)"],
  ];
  for (const [over, err, why] of cases) {
    await assert.rejects(run(readTool(owner, depsOf({ ...over, read: failing(err) })), { url }), (e: Error) => {
      assert.ok(e.message.includes(`The local search service ${why}, so it didn't read the page. Stop here and tell the user that`), e.message);
      assert.doesNotMatch(e.message, /switch it on|can usually read|can often read|may read it/);
      return true;
    });
  }
  // Read through the service and still empty: a plain failure, no fix to offer.
  await assert.rejects(run(readTool(owner, depsOf({ read: failing(new UnreadablePageError("the page has no readable text, even through the local search service", "empty", null, true)) })), { url }), /: the page has no readable text, even through the local search service\.$/);
});

test("a page with no readable text is never kept: the next call reads it again (through the service once it is on)", async () => {
  const url = "https://www.reddit.com/r/x/comments/2/";
  const cache = new DocCache();
  let reads = 0;
  const plain: typeof readLink = async () => {
    reads++;
    throw new UnreadablePageError("the page has no readable text", "empty", null);
  };
  await assert.rejects(run(readTool(owner, depsOf({ cache, read: plain })), { url }), /no readable text/);
  await assert.rejects(run(readTool(owner, depsOf({ cache, read: plain })), { url }), /no readable text/);
  assert.equal(reads, 2, "read again, not served from the cache");
  const local = localOf([], { [url]: "The thread's text." });
  const r = await run(readTool(owner, depsOf({ cache, local: () => local })), { url });
  assert.match(textOf(r), /read by local search service\.\n/);
  assert.match(textOf(r), /The thread's text\./);
  assert.equal(r.details.cached, false);
});

test("the local service's empty answer is a failure too, and its refusal of the page is its own error", async () => {
  const url = "https://x.example/empty";
  const local = localOf([], { [url]: "  \n " });
  await assert.rejects(run(readTool(owner, depsOf({ local: () => local })), { url }), /: the page has no readable text, even through the local search service\.$/);
});

test("a researched answer that cites no web source says it may be from memory", () => {
  const cited = depthHead("q", { text: "PostgreSQL 17 did.\n\nSources:\n- https://www.postgresql.org/docs/17/sql-merge.html", by: "Claude Code Sonnet" });
  assert.match(cited, /^\[Sova\] Researched answer to "q", written by Claude Code Sonnet\. Its sources are web text/);
  const memory = depthHead("q", { text: "PostgreSQL 17 did.\n\nSources: none consulted", by: "Claude Code Sonnet" });
  assert.match(memory, /It cites no web source, so it may come from the model's memory: treat it as unverified/);
});
