// Run: pnpm test -- src/lib/settings-rail-entry-dom.test.ts
// The Settings rail's General entry: its update dot and its accessible name with the reason, rendered
// server-side (Solid's SSR build). The rail entry has no component of its own: it is drawn inside
// SettingsDialog.tsx, so this is the smallest module that carries it (the dialog's graph includes
// ./settings/screens, whose 22 lazy screen chunks the SSR import compiles too).
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { UpdatesState } from "../../shared/protocol";
import { setUpdatesState } from "./updates";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const html = (fn: () => unknown) => renderToString(fn as never).replace(/ data-hk="[^"]*"/g, "").replaceAll(/<!--[^>]*-->/g, "");
const { SettingsDialog } = await importSsr(new URL("../components/SettingsDialog.tsx", import.meta.url), (s: string) => import.meta.resolve(s));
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

test("the rail entry carries the update dot and says why in its name, and carries neither with no update", () => {
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = typeof url === "string" ? url : url instanceof URL ? url.href : url.url;
    if (u.includes("/api/updates")) return Response.json(updates);
    return Response.json({});
  }) as typeof fetch;
  setUpdatesState(updates);
  const on = html(() => SettingsDialog({ onClose() {} }));
  const rail = /<button[^>]*id="settings-tab-general"[^>]*>([\s\S]*?)<\/button>/.exec(on);
  assert.ok(rail, "the rail's General tab is drawn");
  assert.match(rail[0]!, /aria-label="General · update available"/, "the rail entry is named with its reason");
  assert.match(rail[1]!, /<span class="settings-tab-name">General<\/span>\s*<span class="update-dot" aria-hidden="true"><\/span>/, "the General tab carries the dot");
  assert.equal(rail[1]!.replace(/<[^>]*>/g, "").trim(), "General", "the dot adds nothing to the tab's text");
  // The one dot in the rail is General's; no other tab carries one.
  const railList = /<nav class="settings-rail-wrap"[\s\S]*?<\/nav>/.exec(on)?.[0];
  assert.ok(railList, "the rail is drawn");
  assert.equal((railList.match(/class="update-dot"/g) ?? []).length, 1, "exactly one update dot in the rail list: a dot on a tab other than General");
  for (const [, id, body] of railList.matchAll(/<button[^>]*id="settings-tab-([a-z-]+)"[^>]*>([\s\S]*?)<\/button>/g)) {
    assert.equal(body!.includes('class="update-dot"'), id === "general", `${id} carries the dot only when it is General`);
  }
  // No update: no dot on the rail entry, and its name is its own text (no aria-label with a reason).
  setUpdatesState({ ...updates, available: false });
  const off = html(() => SettingsDialog({ onClose() {} }));
  const plain = /<button[^>]*id="settings-tab-general"[^>]*>([\s\S]*?)<\/button>/.exec(off);
  assert.ok(plain, "the rail's General tab is drawn with no update");
  assert.doesNotMatch(plain[0]!, /aria-label=/, "the General tab carries no reason with no update: its name is its text");
  assert.equal(plain[1]!.replace(/<[^>]*>/g, "").trim(), "General");
  assert.doesNotMatch(off, /class="update-dot"/, "no update dot anywhere in the dialog");
});
