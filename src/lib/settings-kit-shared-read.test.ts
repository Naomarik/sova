// One live read per screen (src/components/form/shared-read.ts): the worker picker's rows share the live model list,
// so a screen with many worker rows makes one request, not one per row (the review desk's count before Profiles).
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { onCleanup } from "solid-js";
import { sharedRead } from "../components/form/shared-read";

test("rows on one screen share one read; the last row to go disposes of it; the next screen reads afresh", () => {
  let reads = 0;
  let disposed = 0;
  const live = sharedRead(() => {
    reads++;
    onCleanup(() => void disposed++);
    return { n: reads };
  });
  const rows = [live.acquire(), live.acquire(), live.acquire(), live.acquire()];
  assert.equal(reads, 1, "four worker rows, one request");
  assert.ok(rows.every((r) => r === rows[0]), "each row reads the same list");
  live.release();
  live.release();
  live.release();
  assert.equal(disposed, 0, "held while a row still shows");
  live.release();
  assert.equal(disposed, 1, "the last row to go disposes of it");
  live.release();
  assert.equal(disposed, 1, "an extra release does nothing");
  live.acquire();
  assert.equal(reads, 2, "the next screen reads afresh");
});

test("two ModelWorkerRows on one screen make one delegate-options request; disposing both lets the next screen read afresh", async () => {
  const { createTestDom, installTestDom, createUniversalCompiler, makeNode } = await import("./test-dom-shim.test.helper");
  const { bindForTest } = await import("./settings-kit/testing.test.helper");
  const realFetch = globalThis.fetch;
  let reads = 0;
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.includes("/api/settings/delegate/options")) {
      reads++;
      return Response.json({ backends: [{ id: "claude-code", label: "Claude Code", models: [{ id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low"] }] }] });
    }
    if (url.includes("/api/settings/delegate")) return Response.json({ backends: [{ id: "claude-code", label: "Claude Code" }] });
    return new Response("no route", { status: 404 });
  }) as typeof fetch;
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  try {
    const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
    const [worker, shim, solid] = await Promise.all([
      import(pathToFileURL(compiler.compile(join(import.meta.dirname, "..", "components", "form", "model-worker.tsx"))).href),
      import(compiler.shimUrl),
      import(solidUrl) as Promise<typeof import("solid-js")>,
    ]);
    const field = await bindForTest("memory.fallback", { stored: null });
    const root = makeNode(doc, "root");
    doc.setRoot(root);
    const mountRow = (): (() => void) => {
      let dispose!: () => void;
      solid.createRoot((d) => {
        dispose = d;
        shim.insert(root, () => shim.createComponent(worker.ModelWorkerRow as never, { field, copy: { picker: "worker" } }));
      });
      return dispose;
    };
    const waitForReads = async (n: number): Promise<void> => {
      const end = Date.now() + 1000;
      while (reads < n && Date.now() < end) await new Promise((r) => setTimeout(r, 2));
      assert.ok(reads >= n, `the delegate options read (${n}) ran`);
    };
    const first = mountRow();
    const second = mountRow();
    await waitForReads(1);
    for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 2));
    assert.equal(reads, 1, "two worker rows on one screen make one delegate-options request");
    first();
    second();
    await new Promise((r) => setTimeout(r, 5));
    const third = mountRow();
    await waitForReads(2);
    assert.equal(reads, 2, "disposing both rows lets the next screen read afresh");
    third();
  } finally {
    restore();
    compiler.dispose();
    globalThis.fetch = realFetch;
  }
});
