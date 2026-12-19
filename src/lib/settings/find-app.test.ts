// Settings' conditional settings, in-process over the app's own modules with a fake server: what the two routes
// answer (GET /api/settings: Team briefing's switch; GET /api/settings/agent-cpu: whether this computer can limit
// the agents' CPU) is all that changes. The find box's index finds a guarded setting only while the server says it is
// shown and available, and a link to a section holding only a hidden setting opens its screen saying why.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Page } from "../../../shared/settings-kit";
import { PAGES } from "../settings-pages";
import { closeSettings, loadSettingsSections, openSettingsAddress, settingsAddressFromHash, settingsNotice, settingsOpenAt, settingsSection } from "../settings-nav";
import { readSettingsFacts } from "./find-facts";
import { findSettings } from "./find-index";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  closeSettings();
});

/** A fake server: Team briefing on or off, the CPU limit possible or not; anything else, or `down`, fails. */
function server(s: { briefing: boolean; cpu: boolean; down?: boolean }): void {
  globalThis.fetch = (async (url: string | URL | Request) => {
    const u = String(url);
    if (s.down) return Response.json({ error: "down" }, { status: 500 });
    if (u.endsWith("/api/settings")) return Response.json({ teamBriefing: { on: s.briefing } });
    if (u.endsWith("/api/settings/agent-cpu")) return Response.json({ available: s.cpu });
    throw new Error(`unexpected ${u}`);
  }) as typeof fetch;
}

const BRIEF = "experimental.briefing-mode";
const CPU = "general.agent-cpu";
const finds = async (query: string, id: string): Promise<boolean> => findSettings(query, await readSettingsFacts()).some((h) => h.id === id);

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
