// Run: pnpm test -- src/lib/settings-heading-dot-dom.test.ts
// The Updates heading's update dot and its own heading name, rendered server-side (Solid's SSR build):
// renders UpdatesSettingsSection alone, the smallest component carrying the heading, not the dialog.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { UpdatesState } from "../../shared/protocol";
import { setUpdatesState } from "./updates";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (fn: () => unknown) => renderToString(fn as never).replace(/ data-hk="[^"]*"/g, "").replaceAll(/<!--[^>]*-->/g, "");
const { UpdatesSettingsSection } = await importSsr(new URL("../components/UpdatesSettings.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  setUpdatesState(null as never);
});

const updates: UpdatesState = {
  settings: { source: { kind: "stable" }, autoCheck: true, autoUpgrade: false },
  running: { head: "abc1234", startedHead: "abc1234", version: "v0.1.0", baseVersion: null, pastBase: null, branch: "master", kind: "developer", canUpgrade: true, whyNot: null },
  lastCheck: null,
  checking: false,
  checksOff: false,
  nextCheckAt: null,
  job: null,
  available: true,
  autoRefusal: null,
};

test("the Updates heading carries the update dot, and its own name is the heading text, not the reason", () => {
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (u.includes("/api/updates")) return Response.json(updates);
    return Response.json({});
  }) as typeof fetch;
  setUpdatesState(updates);
  const headingOf = (out: string) => /<h3[^>]*id="settings-updates-title"[^>]*>([\s\S]*?)<\/h3>/.exec(out)?.[1];
  const on = headingOf(html(() => UpdatesSettingsSection()));
  assert.ok(on, "the Updates heading is drawn");
  assert.match(on, /Updates · this machine\s*<span class="update-dot" aria-hidden="true"><\/span>\s*$/, "the heading carries the dot, hidden from screen readers");
  assert.equal(on.replace(/<[^>]*>/g, "").trim(), "Updates · this machine", "the heading's own name, not the reason");
  // No update: no dot on the heading.
  setUpdatesState({ ...updates, available: false });
  const off = headingOf(html(() => UpdatesSettingsSection()));
  assert.equal(off?.replace(/<[^>]*>/g, "").trim(), "Updates · this machine");
  assert.doesNotMatch(off!, /update-dot/, "no update dot with no update");
});
