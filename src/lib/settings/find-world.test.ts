// What Settings knows of which declarations are shown and available: each declaration's own condition read
// against the facts the server answered, a fact not known reading as not holding; and the facts the find box reads
// are exactly the ones the declarations' conditions name, a secret declaration's included.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../../../shared/settings-kit";
import type { Decl, Screen } from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import { PAGES as KIT_PAGES } from "../settings-pages";
import { FACT_READERS } from "./find-facts";
import { FACT_READ_MS, readSettingsFacts } from "./read-settings-facts";
import { findSettings } from "./find-index";
import { conditionsNamed, settingsWorld } from "./find-world";
import { worldOf } from "./find-conditions";
import { pageConditions } from "../settings-kit/section";

test("the conditions the declarations name: Team briefing's switch, whether the mesh is on, Public links' route, this computer's CPU limit, and a Jev key not from the environment (a secret's)", () => {
  assert.deepEqual(conditionsNamed(), { values: ["experimental.team-briefing", "mesh.on", "mesh.sync-logins", "public-links.route", "voice.status"], holds: ["agent-cpu", "jev-key-not-from-env"] });
});

// The rule over every declaration, secret ones included, read here rather than through conditionsNamed: a condition no
// reader answers stays unknown forever, so what it guards is never shown or always says why not (a section link to
// Decisions' key once always said the key came from the environment).
test("every visibleWhen and available any declaration names has a reader, and no reader answers a condition none names", () => {
  const decls = settingsList();
  const pageIds = Object.values(KIT_PAGES).flatMap((p) => pageConditions(p as Page<Screen>).map((c) => c.setting));
  const values = [...new Set([...decls.flatMap((d) => (d.visibleWhen ? [d.visibleWhen.setting] : [])), ...pageIds])].sort();
  const holds = [...new Set(decls.flatMap((d) => (d.available ? [d.available.when] : [])))].sort();
  assert.deepEqual({ values: Object.keys(FACT_READERS.values).sort(), holds: Object.keys(FACT_READERS.holds).sort() }, { values, holds });
  assert.deepEqual(conditionsNamed(), { values, holds });
});

test("item 115: a page condition's fact is named among the conditions, and the find world's holds reads it (equals, in, variant; unknown is false)", () => {
  const fixture = {
    screen: "voice",
    sections: [
      { id: "setup", title: "Setup", when: { setting: "voice.status", in: ["not-installed", "installing"] }, items: [] },
      { id: "engine", title: "Engine", items: [{ view: "v", parts: [], when: { setting: "public-links.route", equals: "via", variant: true } }] },
      { id: "mixed", title: "Mixed", items: [{ view: "w", parts: [], when: { setting: "experimental.team-briefing", equals: true } }] },
    ],
  } as unknown as Page<Screen>;
  const named = conditionsNamed(settingsList(), { ...KIT_PAGES, voice: fixture } as never);
  for (const id of ["voice.status", "public-links.route", "experimental.team-briefing"]) assert.ok(named.values.includes(id), `${id} is named by a page condition`);
  const world = (values: Record<string, unknown>) => worldOf({ values, holds: {} }, () => undefined).world;
  assert.equal(world({ "voice.status": "installing" }).holds!({ setting: "voice.status", in: ["not-installed", "installing"] }), true);
  assert.equal(world({ "voice.status": "ready" }).holds!({ setting: "voice.status", in: ["not-installed", "installing"] }), false);
  assert.equal(world({}).holds!({ setting: "voice.status", equals: "ready" }), false, "an unknown fact holds nothing");
  assert.equal(world({ "public-links.route": { via: { nodeId: "n" } } }).holds!({ setting: "public-links.route", equals: "via", variant: true }), true);
  assert.equal(world({ "public-links.route": "quick" }).holds!({ setting: "public-links.route", equals: "via", variant: true }), false);
  assert.equal(world({ "public-links.route": "quick" }).holds!({ setting: "public-links.route", in: ["quick", "account"] }), true);
  assert.equal(world({ "experimental.team-briefing": true }).holds!({ setting: "experimental.team-briefing", equals: true }), true);
});

test("item 11: a declaration is shown only while its condition holds and the declaration it names is shown (transitive), and a variant condition reads the variant", () => {
  const conds: Record<string, Pick<Decl, "visibleWhen" | "available">> = {
    "a.one": { visibleWhen: { setting: "a.two", equals: true, because: "two" } },
    "a.two": { visibleWhen: { setting: "a.three", equals: true, because: "three" } },
    "a.via": { visibleWhen: { setting: "a.route", equals: "via", variant: true, because: "via" } },
  };
  const world = (values: Record<string, unknown>) => worldOf({ values, holds: {} }, (id) => conds[id]).world;
  assert.equal(world({ "a.two": true, "a.three": true }).shown("a.one"), true);
  assert.equal(world({ "a.two": true, "a.three": false }).shown("a.one"), false, "a.two is itself hidden, so a.one is too");
  assert.equal(world({ "a.two": false, "a.three": true }).shown("a.one"), false);
  assert.equal(world({ "a.route": { via: { nodeId: "n" } } }).shown("a.via"), true, "the variant condition reads the route's variant");
  assert.equal(world({ "a.route": "quick" }).shown("a.via"), false);
});

test("item 11: Mesh's real declarations follow the whole chain, and the hidden link names the failing reason", () => {
  const world = (values: Record<string, unknown>) => settingsWorld({ values, holds: {} }).world;
  const allOn = world({ "mesh.on": true, "mesh.sync-logins": true });
  assert.deepEqual([allOn.shown("mesh.sync-logins"), allOn.shown("mesh.subscriptions")], [true, true]);
  const meshOff = world({ "mesh.on": false, "mesh.sync-logins": true });
  assert.deepEqual([meshOff.shown("mesh.sync-logins"), meshOff.shown("mesh.subscriptions")], [false, false]);
  assert.equal(meshOff.hiddenBecause("mesh.subscriptions"), "Turn on the mesh first.", "the chain's failing link gives the reason");
  const loginsOff = world({ "mesh.on": true, "mesh.sync-logins": false });
  assert.deepEqual([loginsOff.shown("mesh.sync-logins"), loginsOff.shown("mesh.subscriptions")], [true, false]);
  assert.equal(loginsOff.hiddenBecause("mesh.subscriptions"), "Turn on Logins first.");
  const unknownOn = world({ "mesh.sync-logins": true });
  assert.equal(unknownOn.shown("mesh.subscriptions"), false, "an unknown mesh.on hides the chain below it");
  assert.equal(unknownOn.hiddenBecause("mesh.subscriptions"), "Turn on the mesh first.");
});

test("a declaration is shown while its condition's setting has the value it names, and available while its fact holds", () => {
  const brief = "experimental.briefing-mode";
  const cpu = "general.agent-cpu";
  const plain = "experimental.team-briefing";
  const cpuWhy = declOf(cpu)!.available!.because;
  const at = (values: Record<string, unknown>, holds: Record<string, boolean>) => settingsWorld({ values, holds });
  // Nothing known: the guarded ones are left out, the plain one is always in.
  const none = at({}, {});
  assert.deepEqual([none.visibility(brief), none.visibility(cpu), none.visibility(plain)], [
    { shown: false, available: true },
    { shown: true, available: false },
    { shown: true, available: true },
  ]);
  assert.deepEqual([none.world.shown(brief), none.world.unavailable(cpu), none.world.unavailable(plain)], [false, cpuWhy, null]);
  // A hidden one says why in its declaration's own words; one with no condition has nothing to say.
  assert.deepEqual([none.world.hiddenBecause(brief), none.world.hiddenBecause(plain)], ["Turn on Team briefing first.", undefined]);
  // The facts say Team briefing is on and the CPU can be limited.
  const on = at({ "experimental.team-briefing": true }, { "agent-cpu": true });
  assert.deepEqual([on.visibility(brief), on.visibility(cpu)], [{ shown: true, available: true }, { shown: true, available: true }]);
  // The other way: Team briefing off, the CPU can't be limited.
  const off = at({ "experimental.team-briefing": false }, { "agent-cpu": false });
  assert.deepEqual([off.visibility(brief), off.visibility(cpu)], [{ shown: false, available: true }, { shown: true, available: false }]);
});

test("a fact whose read fails stays unknown; the others are kept", async () => {
  const facts = await readSettingsFacts({
    values: { a: async () => 1, b: async () => Promise.reject(new Error("down")) },
    holds: { c: async () => true, d: async () => Promise.reject(new Error("down")) },
  });
  assert.deepEqual(facts, { values: { a: 1 }, holds: { c: true } });
});

test("a fact whose read hangs counts as unknown after its time, and the others are kept: the read never waits on it", async () => {
  assert.equal(FACT_READ_MS, 2000, "two seconds per read");
  const hung = () => new Promise<never>(() => {});
  const started = Date.now();
  const facts = await readSettingsFacts({ values: { a: async () => 1, b: hung }, holds: { c: async () => true, d: hung } }, 50);
  assert.deepEqual(facts, { values: { a: 1 }, holds: { c: true } });
  assert.ok(Date.now() - started < 1000, "settled at the timeout, not later");
});

test("the voice.status reader reads GET /api/voice's state, and findSettings hides the inactive face both ways", async () => {
  const real = globalThis.fetch;
  const urls: string[] = [];
  try {
    for (const state of ["ready", "not-installed"] as const) {
      globalThis.fetch = (async (url: string | URL | Request) => {
        const u = String(url);
        urls.push(u);
        if (u.includes("/api/voice")) return Response.json({ state });
        return Response.json({ error: "no" }, { status: 404 });
      }) as typeof fetch;
      const facts = await readSettingsFacts();
      assert.equal(facts.values["voice.status"], state, `voice.status reads GET /api/voice (${state})`);
      const voiceHits = (q: string) => findSettings(q, facts).filter((e) => e.screen === "voice");
      const engine = voiceHits("Engine on this host").some((e) => e.kind === "section" && e.section === "engine");
      const setup = voiceHits("Setup").some((e) => e.kind === "section" && e.section === "setup");
      if (state === "ready") {
        assert.ok(engine, "ready: Engine on this host is found");
        assert.equal(setup, false, "ready: no Setup-section hit");
      } else {
        assert.equal(engine, false, "not-installed: no ready-face hit");
        assert.ok(setup, "not-installed: Setup is found");
      }
    }
    assert.ok(urls.some((u) => u.includes("/api/voice")), "the reader called /api/voice");
  } finally {
    globalThis.fetch = real;
  }
});
