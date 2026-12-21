// Run: pnpm test -- src/lib/outreach-reads.browser.test.ts
// Settings → Outreach's reads across visits (desk 5 B1): mounting the screen's real wiring (the hook its component
// runs: deferred effects, onMount open, onCleanup close) over its module forms, closing it and opening it again, or
// switching to another tab and back, reads the settings, roster and link once each — exactly 3 requests every time.
// The test resets no module state by hand: the wiring's own open/close does it, and a stale answer left from the last
// visit must not fire a second link read or land after the visit ended. Solid's reactive build (--conditions=browser)
// runs the effects and mount/cleanup; the component's own open → close → reopen and tab-switch are also driven in
// server/forms-dialog-frame-browser.integration.test.ts in Chrome.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "solid-js";
import { outreachForm, outreachPausedForm } from "./outreach-draft";
import { createOutreachScreen, useOutreachScreen } from "./outreach-screen";

if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser");

const calls: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request) => {
  const path = typeof input === "string" ? input : input instanceof URL ? input.pathname + input.search : input.url;
  const url = new URL(path, "http://x");
  calls.push(`${url.pathname}${url.search}`);
  if (url.pathname === "/api/outreach/senders") return Response.json({ senders: [{ id: "local", where: "local", label: "This host", status: { state: "open", me: "…400" }, chosen: true }] });
  if (url.pathname === "/api/outreach/sender/link") return Response.json({ phase: "idle" });
  if (url.pathname === "/api/outreach") {
    return Response.json({ file: { version: 1, sender: { local: {} }, acceptFrom: [], paused: false }, selected: "local", sender: { state: "open", me: "…400" }, protected: [], sandboxWarning: null, peers: [] });
  }
  return Response.json({ error: "no route" }, { status: 404 });
}) as typeof fetch;

process.on("exit", () => {
  globalThis.fetch = realFetch;
});

const tick = () => new Promise<void>((r) => setTimeout(r, 10));
/** Waits until the request log stops growing (the wiring's open chain has settled). */
async function settle(): Promise<void> {
  let stable = 0;
  let last = -1;
  for (let i = 0; i < 200 && stable < 3; i++) {
    await tick();
    if (calls.length === last) stable++;
    else {
      stable = 0;
      last = calls.length;
    }
  }
}

// The screen over the module forms the component draws (outreach-draft.ts); nothing is reset between mounts.
const screen = createOutreachScreen([outreachForm, outreachPausedForm]);

/** Mounts the screen's real wiring as OutreachSettingsSection does; answers its dispose. */
function mountScreen(): () => void {
  let dispose!: () => void;
  dispose = createRoot((d) => {
    useOutreachScreen(screen);
    return d;
  });
  return () => {
    dispose();
  };
}

const counts = () => ({
  settings: calls.filter((c) => c === "/api/outreach").length,
  roster: calls.filter((c) => c === "/api/outreach/senders").length,
  link: calls.filter((c) => c.startsWith("/api/outreach/sender/link")).length,
});

function assertThree(why: string): void {
  assert.deepEqual(counts(), { settings: 1, roster: 1, link: 1 }, `${why}: the link is read once, never twice (${calls.join(" | ")})`);
  assert.equal(calls.length, 3, `${why}: exactly 3 requests (${calls.join(" | ")})`);
}

test("open → close → reopen reads 3 requests each time, resets nothing by hand", async () => {
  calls.length = 0;
  const first = mountScreen();
  await settle();
  assertThree("first open");
  first();
  await settle();
  calls.length = 0;
  const second = mountScreen();
  await settle();
  assertThree("reopened after closing");
  second();
  await settle();
});

test("open → switch to another tab and back reads 3 requests each time", async () => {
  // Another tab is another root: leaving Outreach unmounts it (its cleanup runs), coming back mounts it again.
  calls.length = 0;
  const outreach = mountScreen();
  await settle();
  assertThree("Outreach open");
  outreach();
  await settle();
  let otherDispose!: () => void;
  createRoot((d) => {
    otherDispose = d;
  });
  await settle();
  otherDispose();
  calls.length = 0;
  const back = mountScreen();
  await settle();
  assertThree("back on Outreach after another tab");
  back();
  await settle();
});
