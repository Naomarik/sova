// Run: pnpm test -- src/lib/poll-gate.browser.test.ts (Solid's reactive build). Polls are background
// reads: with the page's four background slots taken, a poll waits; when one frees, it reads at once.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

// The poll listens for visibility changes; a bare stand-in is enough here.
(globalThis as { document?: unknown }).document ??= { hidden: false, addEventListener() {}, removeEventListener() {} };

const solid = await import("solid-js");
const { createPoll } = await import("./poll");
const { backgroundReads } = await import("./request-gate");

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

test("a poll's read waits for a background slot and starts as soon as one frees", async () => {
  // Take every background slot by hand, as four slow refreshes would.
  const held: (() => void)[] = [];
  const slots = Array.from({ length: 4 }, () => backgroundReads.run(() => new Promise<void>((go) => held.push(go))));
  try {
    let reads = 0;
    const dispose = solid.createRoot((d) => {
      createPoll(async () => {
        reads++;
        return { n: reads };
      }, null);
      return d;
    });
    await flush();
    assert.equal(reads, 0, "no slot: the poll has not read");
    held.shift()!();
    await flush();
    assert.equal(reads, 1, "a slot freed: the poll read at once");
    dispose();
  } finally {
    for (const go of held) go();
    await Promise.allSettled(slots);
  }
});
