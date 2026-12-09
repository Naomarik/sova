// Run: pnpm test -- src/lib/api-signal.test.ts. A read the setup card starts carries its signal to fetch,
// and a read stopped on the way keeps its own AbortError: never "The Sova server isn't reachable."
import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchGitSummary, fetchSessionSetup, fetchSessionTools } from "./api";

interface Call {
  url: string;
  init?: RequestInit;
}

/** A fetch whose requests the test holds: it records each call, aborts like fetch, and never answers. */
function heldFetch() {
  const original = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = ((url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
    });
  }) as unknown as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

test("the setup card's three reads pass their signal to fetch and stop with it", async () => {
  const stub = heldFetch();
  try {
    const controller = new AbortController();
    const setup = fetchSessionSetup("/tmp/a.jsonl", false, controller.signal);
    const git = fetchGitSummary("/tmp/a.jsonl", true, controller.signal);
    const tools = fetchSessionTools("/tmp/a.jsonl", controller.signal);
    await Promise.resolve();
    assert.equal(stub.calls.length, 3);
    assert.ok(stub.calls.every((c) => c.init?.signal === controller.signal), "each read carries the card's signal");
    assert.match(stub.calls[1]!.url, /fresh=1/);
    controller.abort();
    for (const p of [setup, git, tools]) await assert.rejects(p, (e: Error) => e.name === "AbortError", "a stopped read is an AbortError, not an unreachable server");
  } finally {
    stub.restore();
  }
});

test("a read without a signal is a plain request that has no signal to stop", async () => {
  const stub = heldFetch();
  try {
    void fetchSessionSetup("/tmp/a.jsonl");
    await Promise.resolve();
    assert.equal(stub.calls[0]!.init?.signal, undefined);
  } finally {
    stub.restore();
  }
});
