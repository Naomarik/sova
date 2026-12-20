// One live read per screen (src/components/form/shared-read.ts): the worker picker's rows share the live model list,
// so a screen with many worker rows makes one request, not one per row (the review desk's count before Profiles).
import assert from "node:assert/strict";
import { test } from "node:test";
import { onCleanup } from "solid-js";
import { sharedRead } from "../components/form/shared-read";
import { bootUniversal } from "./universal-mount.test.helper";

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
  const env = await bootUniversal();
  try {
    const worker = await env.importModule(new URL("../components/form/model-worker.tsx", import.meta.url));
    const field = await bindForTest("memory.fallback", { stored: null });
    const mountRow = (): (() => void) => env.mount(worker, "ModelWorkerRow", { field, copy: { picker: "worker" } });
    const drawPromise = Date.now() + 3000;
    const optionDrawn = () => env.findAll((n) => n.kind === "el" && n.tag === "option" && env.text(n).includes("Sonnet 5.5")).length > 0;
    const first = mountRow();
    const second = mountRow();
    await env.until("two worker rows draw the delegate options", () => reads >= 1 && optionDrawn(), Math.max(1, drawPromise - Date.now()));
    assert.equal(reads, 1, "two worker rows on one screen make one delegate-options request");
    first();
    second();
    const third = mountRow();
    await env.until("disposing both rows lets the next screen read afresh", () => reads >= 2 && optionDrawn());
    assert.equal(reads, 2, "disposing both rows lets the next screen read afresh");
    third();
  } finally {
    env.cleanup();
    globalThis.fetch = realFetch;
  }
});
