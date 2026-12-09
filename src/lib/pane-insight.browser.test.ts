// Run: pnpm test -- src/lib/pane-insight.browser.test.ts (Solid's reactive build). The insight poll: one read
// at a time, closing the pane stops the poll but never aborts a read the session view still needs, and the
// owner's cleanup aborts.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot, createSignal } from "solid-js";
import type { SessionInsight } from "../../shared/protocol";
import { createPaneInsight } from "./pane-insight";

if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");

const flush = () => new Promise<void>((r) => setImmediate(r));
const insight = (): SessionInsight => ({ outline: null, compactions: [], teams: [], workers: [] }) as unknown as SessionInsight;

interface Held {
  signal: AbortSignal | undefined;
  answer(value: SessionInsight): void;
}

/** A fetch the test answers by hand: the pane's insight route only, everything else untouched. */
function holdFetch(): { calls: Held[]; restore(): void } {
  const original = globalThis.fetch;
  const calls: Held[] = [];
  globalThis.fetch = ((_input: string, init?: RequestInit) =>
    new Promise((resolve) => {
      calls.push({
        signal: init?.signal ?? undefined,
        answer: (value) => resolve({ ok: true, status: 200, statusText: "OK", headers: new Headers(), json: async () => value }),
      });
    })) as unknown as typeof fetch;
  return { calls, restore: () => (globalThis.fetch = original) };
}

test("closing the pane stops the poll but lets the read on its way land; the owner's cleanup aborts", async () => {
  const fetch = holdFetch();
  try {
    const [polling, setPolling] = createSignal(true);
    const root = createRoot((dispose) => {
      const pane = createPaneInsight("/tmp/pane-insight-test.jsonl", polling);
      return { pane, dispose };
    });
    const { load } = root.pane;
    await flush();
    assert.equal(fetch.calls.length, 1, "the creation read, and the first poll joins it instead of asking twice");

    setPolling(false);
    await flush();
    assert.equal(fetch.calls[0]!.signal?.aborted, false, "closing the pane does not abort the read on its way");

    fetch.calls[0]!.answer(insight());
    await flush();
    assert.ok(root.pane.insight.data, "the answer lands while the pane is closed");

    load();
    assert.equal(fetch.calls.length, 2, "the store still reads after the pane closes");
    fetch.calls[1]!.answer(insight());
    await flush();

    setPolling(true);
    await flush();
    assert.equal(fetch.calls.length, 3, "reopening polls again");
    root.dispose();
    assert.equal(fetch.calls[2]!.signal?.aborted, true, "the component's own cleanup aborts the read in flight");
  } finally {
    fetch.restore();
  }
});
