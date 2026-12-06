// Exa's keyless search: its answer parsed, its errors told apart, and never more than 2 calls at once
// (a stand-in fetch; nothing leaves the process).
import assert from "node:assert/strict";
import { test } from "node:test";
import { BusyError, EXA_IN_FLIGHT, exaInFlight, exaResultText, exaSearch, parseExaText, RateLimitedError } from "./exa";

const TEXT = "Title: One\nURL: https://one.example/a\nPublished: N/A\nHighlights:\nfirst snippet\nmore\n\nTitle: Two\nURL: https://two.example/\nText: second body\n---\nTitle: No link\nURL: ftp://x\nText: dropped";
const sse = (text: string) => `event: message\ndata: ${JSON.stringify({ result: { content: [{ type: "text", text }] } })}\n\n`;

test("Exa's text answer becomes title, link and snippet per result; non-http results are dropped", () => {
  assert.deepEqual(parseExaText(exaResultText(sse(TEXT))), [
    { title: "One", url: "https://one.example/a", snippet: "first snippet\nmore" },
    { title: "Two", url: "https://two.example/", snippet: "second body" },
  ]);
  // Plain JSON works as well as an event stream.
  assert.equal(exaResultText(JSON.stringify({ result: { content: [{ type: "text", text: "hi" }] } })), "hi");
});

test("Exa's own errors: a rate limit is told apart from any other failure", () => {
  assert.throws(() => exaResultText(JSON.stringify({ error: { code: -32000, message: "Rate limit exceeded" } })), RateLimitedError);
  assert.throws(() => exaResultText(`data: ${JSON.stringify({ result: { isError: true, content: [{ type: "text", text: "429 Too Many Requests" }] } })}`), RateLimitedError);
  assert.throws(() => exaResultText(JSON.stringify({ error: { message: "bad query" } })), (e: Error) => !(e instanceof RateLimitedError) && /bad query/.test(e.message));
  assert.throws(() => exaResultText(""), /empty/);
});

test("an HTTP 429 is a RateLimitedError, another status a plain failure", async () => {
  const signal = new AbortController().signal;
  const at = (status: number) => (async () => new Response("no", { status })) as unknown as typeof fetch;
  await assert.rejects(exaSearch("q", 3, { signal, wait: true, fetch: at(429) }), RateLimitedError);
  await assert.rejects(exaSearch("q", 3, { signal, wait: true, fetch: at(500) }), /Exa answered HTTP 500/);
  assert.equal(exaInFlight(), 0, "slots are given back after failures");
});

test("at most 2 Exa calls run at once: a third is busy at once, or waits for a slot when asked to", async () => {
  const held: (() => void)[] = [];
  let started = 0;
  const slow = (async () => {
    started++;
    await new Promise<void>((r) => held.push(r));
    return new Response(sse(TEXT));
  }) as unknown as typeof fetch;
  const signal = new AbortController().signal;
  const first = [exaSearch("a", 2, { signal, wait: true, fetch: slow }), exaSearch("b", 2, { signal, wait: true, fetch: slow })];
  await new Promise((r) => setImmediate(r));
  assert.equal(exaInFlight(), EXA_IN_FLIGHT);
  await assert.rejects(exaSearch("c", 2, { signal, wait: false, fetch: slow }), BusyError);
  const waiting = exaSearch("d", 2, { signal, wait: true, fetch: slow });
  const stopper = new AbortController();
  const stopped = exaSearch("e", 2, { signal: stopper.signal, wait: true, fetch: slow });
  stopper.abort(new Error("stop"));
  await assert.rejects(stopped, /stop/);
  await new Promise((r) => setImmediate(r));
  assert.equal(started, 2, "the waiting call has not started");
  held.shift()!();
  await first[0];
  await new Promise((r) => setImmediate(r));
  assert.equal(started, 3, "the waiting call took the freed slot");
  while (held.length) held.shift()!();
  await Promise.all([first[1], waiting]);
  assert.equal(exaInFlight(), 0);
});
