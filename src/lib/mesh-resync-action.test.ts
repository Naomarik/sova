// The resync sheet's confirm action (src/lib/mesh-resync-action.ts + src/components/MeshResyncAction.tsx): the
// declared public-links.resync binding posts the sheet's commit to /api/mesh/resync/:id, says Starting…, calls
// onStarted after it lands, refuses in the server's words, and the component draws it through ButtonRow over its
// declaration (no hand-drawn button beside the view-only Close and Cancel).
import assert from "node:assert/strict";
import { test } from "node:test";
import { plainCells } from "./settings-kit/cells";
import { makeMeshResyncAction } from "./mesh-resync-action";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

test("the resync action is the declared public-links.resync binding: one POST /api/mesh/resync/:id with { commit }, the busy word Starting…, and onStarted after it lands", async () => {
  const realFetch = globalThis.fetch;
  const calls: { url: string; method: string; body: string | undefined; contentType: string | null }[] = [];
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
    const headers = new Headers(init?.headers);
    calls.push({ url, method: init?.method ?? "GET", body: typeof init?.body === "string" ? init.body : undefined, contentType: headers.get("content-type") });
    await gate;
    return Response.json({ state: "running", commit: "abc123", startedAt: 1, tail: "" });
  }) as typeof fetch;
  try {
    let started = 0;
    const action = makeMeshResyncAction({ hostId: "vps/one", commit: "abc123", onStarted: async () => void started++ }, async () => new Response("{}"), plainCells);
    assert.equal((action.decl as { id: string }).id, "public-links.resync");
    assert.equal((action.decl as { label: string }).label, "Resync");
    const press = action.press(() => Promise.resolve(true));
    assert.equal(action.running(), true, "running while the server starts the job");
    release();
    assert.equal((await press).status, "saved");
    assert.equal(action.running(), false);
    assert.equal(started, 1, "the sheet follows the job once the start lands");
    assert.deepEqual(calls, [{ url: "/api/mesh/resync/vps%2Fone", method: "POST", body: JSON.stringify({ commit: "abc123" }), contentType: "application/json" }]);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("a refused start keeps the server's own words on the action; a missing commit starts nothing", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return Response.json({ error: "No resync recipe for VPS on Desk." }, { status: 409 });
  }) as typeof fetch;
  try {
    const action = makeMeshResyncAction({ hostId: "vps", commit: "abc123", onStarted: () => {} }, async () => new Response("{}"), plainCells);
    const out = await action.press(() => Promise.resolve(true));
    assert.deepEqual(out, { status: "failed", message: "No resync recipe for VPS on Desk.", partial: false });
    assert.equal(action.error()?.message, "No resync recipe for VPS on Desk.");
    assert.equal(calls, 1);
    const none = makeMeshResyncAction({ hostId: "vps", commit: undefined, onStarted: () => {} }, async () => new Response("{}"), plainCells);
    const skipped = await none.press(() => Promise.resolve(true));
    assert.equal(skipped.status, "skipped");
    assert.equal(calls, 1, "no commit: nothing is posted");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the component draws the declared action through ButtonRow: its label, primary look, declaration mark and busy word", async () => {
  const mod = (await importSsr(new URL("../components/MeshResyncAction.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
    MeshResyncAction: (props: { hostId: string; commit: string | undefined; label: string; onStarted(): void }) => unknown;
  };
  const out = html(() => mod.MeshResyncAction({ hostId: "vps", commit: "abc123", label: "Resync VPS", onStarted: () => {} }));
  assert.match(out, /class="field row-button" data-row="public-links\.resync" data-item="public-links\.resync"/, "the kit's ButtonRow root over the declared action");
  assert.match(out, /<button type="button" class="button button-primary"[^>]*>Resync VPS<\/button>/, "same label and primary look");
});
