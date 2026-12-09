// Run: pnpm test -- src/lib/api-signal.test.ts. A read the setup card starts carries its signal to fetch and
// keeps its own AbortError; at the api seam a click read bypasses the four background slots while a marked read
// waits for one (the list's reload at the front of the line), and the list read's `sent` clock starts only
// when it is actually sent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchGitSummary, fetchSessionContextView, fetchSessionInsight, fetchSessionSetup, fetchSessionTools, isBackgroundRead, readSessionList } from "./api";
import { backgroundReads } from "./request-gate";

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

/** A fetch whose answers the test gives, by call index: a JSON body, or the list's raw text. */
function answeringFetch() {
  const original = globalThis.fetch;
  const calls: string[] = [];
  const answers: { body?: unknown; text?: string }[] = [];
  globalThis.fetch = ((url: string) =>
    new Promise((resolve) => {
      const i = calls.push(String(url)) - 1;
      answers[i] = {};
      void (async () => {
        while (answers[i]!.body === undefined && answers[i]!.text === undefined) await new Promise((r) => setTimeout(r, 0));
        const a = answers[i]!;
        resolve({ ok: true, status: 200, statusText: "OK", headers: new Headers(), body: null, ...(a.text !== undefined ? { text: async () => a.text } : { json: async () => a.body }) });
      })();
    })) as unknown as typeof fetch;
  return {
    calls,
    /** Answer the call at `i` with a JSON body. */
    answer(i: number, body: unknown) {
      answers[i] = { body };
    },
    answerText(i: number, text: string) {
      answers[i] = { text };
    },
    restore: () => (globalThis.fetch = original),
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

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

test("only a GET marked background is a gated read; a write never is", () => {
  assert.equal(isBackgroundRead(undefined, true), true, "a GET with no explicit method");
  assert.equal(isBackgroundRead({ method: "GET" }, true), true);
  assert.equal(isBackgroundRead({ method: "get" }, true), true);
  assert.equal(isBackgroundRead({ method: "GET" }, false), false, "a click's read is not gated");
  assert.equal(isBackgroundRead({ method: "POST" }, true), false, "a write is never queued behind reads");
  assert.equal(isBackgroundRead({ method: "PUT" }, true), false);
});

test("a click read reaches fetch at once; a background read waits for a slot; the list's sent clock starts at the send", async () => {
  const stub = answeringFetch();
  const held: (() => void)[] = [];
  const slots = Array.from({ length: 4 }, () => backgroundReads.run(() => new Promise<void>((go) => held.push(go))));
  const waiting: Promise<unknown>[] = [];
  try {
    // Foreground: the setup card's three, and the page's first list read.
    const first = fetchSessionSetup("/tmp/a.jsonl");
    const git = fetchGitSummary("/tmp/a.jsonl");
    const tools = fetchSessionTools("/tmp/a.jsonl");
    const firstList = readSessionList({ scope: "open", again: false, saved: false, signal: new AbortController().signal, sent: () => {}, progress: () => {} });
    await flush();
    assert.equal(stub.calls.length, 4, "every click read went at once, the four background slots notwithstanding");
    stub.answer(0, {}); stub.answer(1, {}); stub.answer(2, {}); stub.answerText(3, "[]");
    await Promise.all([first, git, tools, firstList]);

    // Background, asked in this order: two polls, then the list's reload. The reload takes the front of the
    // gate's line — the list is the page — so the first free slot is its, and it still takes only one.
    waiting.push(fetchSessionInsight("/tmp/a.jsonl", undefined, true));
    waiting.push(fetchSessionContextView("/tmp/a.jsonl", true));
    let sent = 0;
    const reload = readSessionList({ scope: "open", again: true, saved: false, signal: new AbortController().signal, sent: () => sent++, progress: () => {} });
    waiting.push(reload);
    await flush();
    assert.equal(stub.calls.length, 4, "with no slot free, none of them is sent");
    assert.equal(sent, 0, "the queued list read has not started its clock");

    held.shift()!(); // one slot frees: the list's reload asked at the front of the line
    await flush();
    assert.equal(stub.calls.length, 5, "the list's reload is sent first, though the two polls asked before it");
    assert.equal(sent, 1, "and its clock starts at the send");

    held.shift()!();
    await flush();
    assert.equal(stub.calls.length, 6, "then the insight poll, in ask order");

    held.shift()!();
    await flush();
    assert.equal(stub.calls.length, 7, "then the Context tab's refresh");

    // Let the three background reads answer, so their slots go back.
    stub.answerText(4, "[]");
    stub.answer(5, {});
    stub.answer(6, {});
    await Promise.all(waiting);
  } finally {
    for (const go of held) go();
    await Promise.allSettled(slots);
    stub.restore();
  }
});
