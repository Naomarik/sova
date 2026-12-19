// Settings' conditional settings, in-process over the app's own modules with a fake server: what the two routes
// answer (GET /api/settings: Team briefing's switch; GET /api/settings/agent-cpu: whether this computer can limit
// the agents' CPU; GET /api/settings/decisions: where the Jev key comes from) is all that changes. The find box's index finds a guarded setting only while the server says it is
// shown and available, and a link to a section holding only a hidden setting opens its screen saying why.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Page } from "../../../shared/settings-kit";
import { PAGES } from "../settings-pages";
import { closeSettings, loadSettingsSections, openSettingsAddress, settingsAddressFromHash, settingsNotice, settingsOpenAt, settingsSection } from "../settings-nav";
import { readSettingsFacts } from "./read-settings-facts";
import { findSettings } from "./find-index";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  closeSettings();
});

/** A fake server: Team briefing on or off, the CPU limit possible or not, the Jev key from a file or from SOVA_JEV_KEY,
    the mesh on with Logins syncing or not (or one route failing), anything else or `down` failing. */
type MeshFake = { on: boolean; logins: boolean; fail?: "on" | "logins" };
function server(s: { briefing: boolean; cpu: boolean; keyFrom?: "file" | "env"; down?: boolean; mesh?: MeshFake }): void {
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (s.down) return Response.json({ error: "down" }, { status: 500 });
    if (u.endsWith("/api/settings")) return Response.json({ teamBriefing: { on: s.briefing } });
    if (u.endsWith("/api/settings/agent-cpu")) return Response.json({ available: s.cpu });
    if (u.endsWith("/api/settings/decisions")) return Response.json({ settings: {}, defaults: {}, key: { present: true, last4: "abcd", source: s.keyFrom ?? "file", status: "ok" } });
    if (u.endsWith("/api/mesh")) {
      if (s.mesh?.fail === "on") return Response.json({ error: "down" }, { status: 500 });
      return Response.json({ peers: (s.mesh?.on ?? true) ? [{ id: "peer", label: "peer" }] : [] });
    }
    if (u.endsWith("/api/mesh/settings")) {
      if (s.mesh?.fail === "logins") return Response.json({ error: "down" }, { status: 500 });
      return Response.json({ sync: { logins: s.mesh?.logins ?? true } });
    }
    throw new Error(`unexpected ${u}`);
  }) as typeof fetch;
}

const BRIEF = "experimental.briefing-mode";
const CPU = "general.agent-cpu";
// A kit-drawn screen's section of one item folds the setting hit into the section hit, which names the row it opens (item).
const finds = async (query: string, id: string): Promise<boolean> => findSettings(query, await readSettingsFacts()).some((h) => h.id === id || h.item === id);

test("the find box finds a guarded setting only while the server says it is shown and available", async () => {
  for (const briefing of [true, false]) {
    for (const cpu of [true, false]) {
      server({ briefing, cpu });
      assert.equal(await finds("How the coordinator briefs", BRIEF), briefing, `briefing ${briefing}`);
      assert.equal(await finds("agents may use at most", CPU), cpu, `cpu ${cpu}`);
    }
  }
  server({ briefing: true, cpu: true, down: true });
  assert.deepEqual([await finds("How the coordinator briefs", BRIEF), await finds("agents may use at most", CPU)], [false, false], "a read that fails leaves both out");
});

test("a link to a section of only a hidden setting opens its screen and says why; shown, it opens the section", async () => {
  // A page whose one section holds only the coordinator's briefing mode, as if the kit drew its screen.
  const page = { screen: "experimental", sections: [{ id: "briefing", title: "Briefing", items: [{ row: BRIEF }] }] } as unknown as Page<"experimental">;
  const at = async (briefing: boolean) => {
    server({ briefing, cpu: true });
    await loadSettingsSections({ pages: { ...PAGES, experimental: page }, drawn: () => true });
    openSettingsAddress(settingsAddressFromHash("#/settings/experimental/section/briefing")!);
    return { open: settingsOpenAt(), section: settingsSection(), notice: settingsNotice()?.text ?? null };
  };
  assert.deepEqual(await at(false), { open: "experimental", section: null, notice: "Turn on Team briefing first." });
  assert.deepEqual(await at(true), { open: "experimental", section: "briefing", notice: null });
});

test("a link to Decisions' key section opens it while the key is the file's, and says why not while SOVA_JEV_KEY sets it", async () => {
  // Decisions' key section as its page has it once the kit draws the screen: the one secret setting, the key.
  const page = { screen: "decisions", sections: [{ id: "secret-key", title: "Secret key", items: [{ row: "decisions.jev-key" }] }] } as unknown as Page<"decisions">;
  const at = async (keyFrom: "file" | "env" | "down") => {
    server({ briefing: true, cpu: true, ...(keyFrom === "down" ? { down: true } : { keyFrom }) });
    await loadSettingsSections({ pages: { ...PAGES, decisions: page }, drawn: () => true });
    openSettingsAddress(settingsAddressFromHash("#/settings/decisions/section/secret-key")!);
    return { open: settingsOpenAt(), section: settingsSection(), notice: settingsNotice()?.text ?? null };
  };
  const why = "The key comes from SOVA_JEV_KEY in the server's environment, so it can't be changed here.";
  assert.deepEqual(await at("file"), { open: "decisions", section: "secret-key", notice: null });
  assert.deepEqual(await at("env"), { open: "decisions", section: null, notice: why });
  // A read that fails leaves it unknown: the section stays closed with its reason, as before.
  assert.deepEqual(await at("down"), { open: "decisions", section: null, notice: why });
});

test("item 11: the mesh chain hides everything below each off link, lists all when all are on, and hides an unknown fact", async () => {
  const LOGINS = "mesh.sync-logins";
  const SUBS = "mesh.subscriptions";
  const HOST = "mesh.host-name";
  const at = async (mesh: MeshFake) => {
    server({ briefing: true, cpu: true, mesh });
    const facts = await readSettingsFacts();
    const ids = (q: string) => findSettings(q, facts).map((h) => h.id);
    return { logins: ids("Logins").includes(LOGINS), subs: ids("Sync subscriptions").includes(SUBS), host: ids("This host's name").includes(HOST) };
  };
  assert.deepEqual(await at({ on: true, logins: true }), { logins: true, subs: true, host: true }, "all on lists Logins, Sync subscriptions and the rest of the screen");
  assert.deepEqual(await at({ on: false, logins: true }), { logins: false, subs: false, host: true }, "mesh off hides Logins and everything below it, even though the Logins fact is true");
  assert.deepEqual(await at({ on: true, logins: false }), { logins: true, subs: false, host: true }, "Logins off hides only what is below it");
  assert.deepEqual(await at({ on: true, logins: true, fail: "on" }), { logins: false, subs: false, host: true }, "an unknown mesh.on hides the chain");
  assert.deepEqual(await at({ on: true, logins: true, fail: "logins" }), { logins: true, subs: false, host: true }, "an unknown Logins fact hides what is below it, not Logins itself");
});

test("item 11: a section link holding only a mesh chain setting follows the whole chain", async () => {
  const page = { screen: "mesh", sections: [{ id: "logins", title: "Logins", items: [{ row: "mesh.subscriptions" }] }] } as unknown as Page<"mesh">;
  const at = async (mesh: MeshFake) => {
    server({ briefing: true, cpu: true, mesh });
    await loadSettingsSections({ pages: { ...PAGES, mesh: page }, drawn: () => true });
    openSettingsAddress(settingsAddressFromHash("#/settings/mesh/section/logins")!);
    return { open: settingsOpenAt(), section: settingsSection(), notice: settingsNotice()?.text ?? null };
  };
  assert.deepEqual(await at({ on: true, logins: true }), { open: "mesh", section: "logins", notice: null });
  assert.deepEqual(await at({ on: true, logins: false }), { open: "mesh", section: null, notice: "Turn on Logins first." });
  assert.deepEqual(await at({ on: false, logins: true }), { open: "mesh", section: null, notice: "Turn on the mesh first." }, "the chain hides it and the reason names the first failing link");
  assert.deepEqual(await at({ on: true, logins: true, fail: "on" }), { open: "mesh", section: null, notice: "Turn on the mesh first." }, "an unknown fact leaves the section closed");
});
