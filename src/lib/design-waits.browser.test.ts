// A Lookbook asks who waits on a provider only while one of its designs is at work in a session, and each
// design gets its own session's wait from that one feed.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DesignRecord } from "../../shared/design";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const solid = await import("solid-js");
const asked: string[] = [];
let answered: () => void = () => {};
globalThis.fetch = (async (url: string | URL | Request) => {
  asked.push(String(url instanceof Request ? url.url : url));
  queueMicrotask(() => setTimeout(answered, 0));
  return new Response(JSON.stringify({ sessions: { s1: { provider: "zai", inUse: 1, limit: 1, lowered: false } } }), { headers: { "content-type": "application/json" } });
}) as typeof fetch;
const { createDesignWaits } = await import("./design-waits");

const rec = (label: string, over: Partial<DesignRecord>): DesignRecord => ({ label, runId: "r", direction: "Minimalist", model: "zai/glm-5.3", modelName: "glm-5.3", parents: [], status: "writing", route: "tool", versions: [], vision: true, workerState: "working", createdAt: "", updatedAt: "", ...over });

test("the feed is read only while a design is at work, and answers each design by its own session", async () => {
  const [designs, setDesigns] = solid.createSignal<DesignRecord[]>([rec("A", { status: "ready", workerState: "idle", sessionId: "s1" }), rec("B", { status: "queued" })]);
  const held = solid.createRoot((dispose) => ({ dispose, wait: createDesignWaits(designs) }));
  assert.equal(asked.length, 0, "none at work in a session yet");
  const first = new Promise<void>((r) => (answered = r));
  setDesigns([rec("A", { sessionId: "s1" }), rec("B", { sessionId: "s2" })]);
  await first;
  assert.equal(asked.length, 1, "one read, however many designs");
  assert.match(asked[0]!, /\/api\/provider-limits\/waiting$/);
  assert.equal(held.wait(designs()[0]!)?.provider, "zai");
  assert.equal(held.wait(designs()[1]!), undefined);
  setDesigns([rec("A", { status: "ready", workerState: "idle", sessionId: "s1" })]);
  assert.equal(held.wait(rec("A", { sessionId: "s1" })), undefined, "nothing at work: the feed is let go");
  held.dispose();
});
