// Run: pnpm test -- src/lib/antigravity-refresh.browser.test.ts
// The reactive half of src/lib/antigravity-refresh.ts (Solid's browser build): watchAntigravity follows the form's
// saved accessor, so the model list is read again only after a save that changes Antigravity.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSignal } from "solid-js";
import { watchAntigravity, type AntigravityRefreshIo } from "./antigravity-refresh";

test("watchAntigravity follows the form's saved accessor: load notes only, each change refreshes as antigravitySaved says", () => {
  const notes: boolean[] = [];
  const reloads: number[] = [];
  const later: { fn: () => void; ms: number }[] = [];
  let n = 0;
  const io: AntigravityRefreshIo = {
    note: (on) => notes.push(on),
    reload: async () => {
      reloads.push(++n);
      return [];
    },
    later: (fn, ms) => void later.push({ fn, ms }),
  };
  const [saved, setSaved] = createSignal<boolean | undefined>(undefined);
  watchAntigravity(saved, io);
  assert.deepEqual(notes, [], "nothing is read before the form loads");

  setSaved(false);
  assert.deepEqual(notes, [false], "the load notes the saved value");
  assert.deepEqual(reloads, []);
  assert.equal(later.length, 0);

  setSaved(true);
  assert.deepEqual(notes, [false, true]);
  assert.deepEqual(reloads, [1]);
  assert.equal(later.length, 1);
  later[0]!.fn();
  assert.deepEqual(reloads, [1, 2]);

  setSaved(false);
  assert.deepEqual(reloads, [1, 2, 3]);
  assert.equal(later.length, 1, "turning off schedules nothing later");

  setSaved(undefined);
  assert.deepEqual(notes, [false, true, false], "closing forgets the value quietly");
  setSaved(true);
  assert.deepEqual(reloads, [1, 2, 3], "a reopened form's first read is only noted, never a change");
});

test("Experimental's own form: a save that changes Antigravity's saved value reads /api/models at once; a draft does not", async () => {
  const realFetch = globalThis.fetch;
  let stored = false;
  let puts = 0;
  const modelsReads: string[] = [];
  const settingsOf = () => ({
    experimental: { antigravity: stored, alignWorkerCard: false },
    alignment: { review: false },
    storage: { chatHomes: true },
    teamBriefing: { on: false, mode: "all", file: "/agent/team-briefing.json" },
  });
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u === "/api/models") {
      modelsReads.push(u);
      return Response.json([]);
    }
    assert.equal(u, "/api/settings");
    if (init?.method === "PUT") {
      puts++;
      const body = JSON.parse(String(init.body)) as { experimental?: { antigravity?: boolean } };
      stored = body.experimental?.antigravity === true;
    }
    return Response.json(settingsOf());
  }) as typeof fetch;
  const { experimentalForm } = await import("./experimental-draft");
  try {
    experimentalForm.reset();
    await experimentalForm.load();
    assert.deepEqual(modelsReads, [], "loading the form only notes the saved value");
    experimentalForm.field("experimental.antigravity").pick(true);
    assert.deepEqual(modelsReads, [], "a draft is not a saved value");
    await experimentalForm.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(puts, 1);
    assert.deepEqual(modelsReads, ["/api/models"], "turning Antigravity on and saving reads the model list at once");
    experimentalForm.reset();
    await experimentalForm.load();
    assert.equal(modelsReads.length, 1, "reopening notes the saved value without a read");
    experimentalForm.field("experimental.antigravity").pick(false);
    await experimentalForm.save();
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(modelsReads.length, 2, "turning Antigravity off and saving reads the model list once");
  } finally {
    globalThis.fetch = realFetch;
    experimentalForm.reset();
  }
});
