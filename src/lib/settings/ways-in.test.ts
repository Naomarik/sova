// Every way into Settings resolves to a real screen, through settings-nav and the address module: every way
// of shared/settings/ways.ts (including address.section), the command palette's settings:<tab> rows, the
// keyboard's settings-tab.<tab> keys, the Overseer's settings:<tab>[/spec] targets, the addresses the
// server and the owner card send, and the old links (Subagents, Organizations, a project's queue, a provider).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCREENS, type Screen } from "../../../shared/settings/declare";
import { WAYS, WAY_KINDS, WAY_PARTS } from "../../../shared/settings/ways";
import { KEYS } from "../../commands/keys";
import { settingsTarget } from "../overseer";
import { viewRows } from "../palette";
import {
  ACCOUNT_TABS,
  clearSettingsSection,
  closeSettings,
  openProfiles,
  openSettings,
  profilesRequest,
  SETTINGS_TAB_LABEL,
  SETTINGS_TABS,
  settingsAccountFromHash,
  settingsAddressFromHash,
  settingsOpenAt,
  settingsProjectFromHash,
  settingsSection,
  settingsSections,
  loadSettingsSections,
  settingsTabFromHash,
  tabNamed,
  type SettingsSection,
  type SettingsTab,
} from "../settings-nav";
import { formatSettingsAddress, parseSettingsAddress, resolveSettingsAddress, type SectionsOf } from "./address";

const isScreen = (id: string): id is Screen => (SCREENS as readonly string[]).includes(id);
/** The screens a way opens: its own, or all 22 for "any" (an entry per screen). */
const screensOf = (open: readonly (Screen | "any")[]): readonly Screen[] => (open.includes("any") ? [...SETTINGS_TABS] : (open as readonly Screen[]));
/** Each screen's sections, from Kit's pages: the same lookup the app's links resolve against. */
await loadSettingsSections();
const sections: SectionsOf = settingsSections;
/** The Accounts provider tabs the address parser needs: the caller always passes them, so an unknown provider names nothing. */
const addressOpts = { accounts: ACCOUNT_TABS };
const file = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
/** The screen that owns a deep-link section id ("server" → general, "spec" → profiles, "overseer-limits" → overseer). */
const ownersOf = (id: string): Screen[] => SCREENS.filter((screen) => sections(screen).some((s) => s.id === id));

test("every way is well formed, naming a real screen and known parts", () => {
  assert.ok(WAYS.length > 0, "the ways list is not empty");
  const ids = WAYS.map((w) => w.id);
  assert.equal(new Set(ids).size, ids.length, "way ids repeat");
  for (const w of WAYS) {
    assert.ok((WAY_KINDS as readonly string[]).includes(w.kind), `${w.id}: kind ${w.kind}`);
    for (const p of w.at ?? []) assert.ok((WAY_PARTS as readonly string[]).includes(p), `${w.id}: part ${p}`);
    assert.ok(w.opens.length > 0, `${w.id}: opens nothing`);
    for (const s of w.opens) if (s !== "any") assert.ok(isScreen(s), `${w.id}: opens ${s}, not a screen`);
  }
});

test("every way resolves to a real screen, and to its section, project or account where it names one", () => {
  for (const w of WAYS) {
    for (const screen of screensOf(w.opens)) {
      const hash = formatSettingsAddress(screen);
      assert.deepEqual(parseSettingsAddress(hash, addressOpts), { screen, section: null }, `${w.id}: ${hash}`);
      assert.deepEqual(resolveSettingsAddress(hash, sections, addressOpts), { screen, section: null }, `${w.id}: ${hash}`);
      assert.equal(settingsTabFromHash(hash), screen, `${w.id}: settingsTabFromHash(${hash})`);
      assert.equal(tabNamed(screen), screen, `${w.id}: tabNamed(${screen})`);
      openSettings(screen);
      assert.equal(settingsOpenAt(), screen, `${w.id}: opens ${screen}`);
      closeSettings();
    }
    for (const part of w.at ?? []) {
      if (part === "server" || part === "overseer-limits" || part === "spec") {
        const owners = ownersOf(part);
        assert.equal(owners.length, 1, `${w.id}: ${part} is one screen's section`);
        const owner = owners[0]!;
        if (!w.opens.includes("any")) assert.ok(w.opens.includes(owner), `${w.id}: names ${part}, which is ${owner}'s section`);
        // The address opens the section on its owner...
        const hash = formatSettingsAddress(owner, part);
        assert.deepEqual(resolveSettingsAddress(hash, sections, addressOpts), { screen: owner, section: part }, `${w.id}: ${hash}`);
        // ...and settings-nav's own opener opens the same section.
        if (owner === "profiles" && part === "spec") {
          openProfiles({ section: "spec" });
          assert.equal(settingsOpenAt(), "profiles", `${w.id}: ${hash} opens Profiles`);
          assert.equal(settingsSection(), "spec", `${w.id}: ${hash} at spec`);
        } else {
          openSettings(owner as SettingsTab, part as SettingsSection);
          assert.equal(settingsOpenAt(), owner, `${w.id}: ${hash} opens ${owner}`);
          assert.equal(settingsSection(), part, `${w.id}: ${hash} at ${part}`);
        }
        clearSettingsSection();
        closeSettings();
        // On any other screen that id opens that screen and says why it stopped there.
        for (const other of SETTINGS_TABS) {
          if (other === owner) continue;
          if (!w.opens.includes("any") && !w.opens.includes(other)) continue;
          const otherHash = formatSettingsAddress(other, part);
          assert.deepEqual(resolveSettingsAddress(otherHash, sections, addressOpts), { screen: other, section: null, reason: "That section isn't on this screen. This screen is open instead." }, `${w.id}: ${otherHash}`);
        }
      } else if (part === "project") {
        assert.ok(w.opens.includes("merge-queue"), `${w.id}: names a project, opens ${w.opens.join(", ")}`);
        const hash = "#/settings/merge-queue/prj_way01";
        assert.deepEqual(parseSettingsAddress(hash, addressOpts), { screen: "merge-queue", section: null, project: "prj_way01" }, w.id);
        assert.deepEqual(resolveSettingsAddress(hash, sections, addressOpts), { screen: "merge-queue", section: null, project: "prj_way01" }, w.id);
        assert.equal(settingsProjectFromHash(hash), "prj_way01", w.id);
        assert.equal(settingsTabFromHash(hash), "merge-queue", w.id);
      } else if (part === "account") {
        assert.ok(w.opens.includes("accounts"), `${w.id}: names an account, opens ${w.opens.join(", ")}`);
        for (const provider of ACCOUNT_TABS) {
          const hash = `#/settings/accounts/${provider}`;
          assert.deepEqual(parseSettingsAddress(hash, addressOpts), { screen: "accounts", section: null, account: provider }, `${w.id}: ${hash}`);
          assert.deepEqual(resolveSettingsAddress(hash, sections, addressOpts), { screen: "accounts", section: null, account: provider }, `${w.id}: ${hash}`);
          assert.equal(settingsAccountFromHash(hash), provider, `${w.id}: ${hash}`);
          assert.equal(settingsTabFromHash(hash), "accounts", `${w.id}: ${hash}`);
        }
      } else if (part === "profile") {
        assert.ok(w.opens.includes("profiles"), `${w.id}: names a profile, opens ${w.opens.join(", ")}`);
        openProfiles({ profile: "user:way01", path: "/s/way01.jsonl" });
        assert.equal(settingsOpenAt(), "profiles", w.id);
        assert.deepEqual(profilesRequest(), { profile: "user:way01", part: "models" }, w.id);
        closeSettings();
      } else {
        // row (MCP Servers) and key (Keyboard): a row or key inside the screen the way names, with no address of its own.
        assert.ok(part === "row" || part === "key", `${w.id}: part ${part}`);
        const expected: Screen = part === "row" ? "mcp-servers" : "keyboard";
        assert.ok(w.opens.includes(expected), `${w.id}: names ${part}, opens ${w.opens.join(", ")}`);
      }
    }
  }
});

test("the section-address way resolves every section link through address.ts and settings-nav, and an unknown one opens its screen with the fixed reason", () => {
  const way = WAYS.find((w) => w.id === "address.section");
  assert.ok(way, "the section-address way is listed");
  assert.equal(way.kind, "address");
  assert.deepEqual(way.opens, ["any"]);
  assert.ok(way.by.includes("src/lib/settings/address.ts"));
  let seen = 0;
  for (const screen of SCREENS) {
    for (const entry of sections(screen)) {
      const hash = formatSettingsAddress(screen, entry.id);
      assert.deepEqual(parseSettingsAddress(hash, addressOpts), { screen, section: entry.id }, hash);
      const res = resolveSettingsAddress(hash, sections, addressOpts);
      if (entry.hidden || entry.unavailable) {
        assert.equal(res?.screen, screen, hash);
        assert.equal(res?.section, null, hash);
        assert.ok(res?.reason, `${hash} says why it stopped at the screen`);
      } else {
        assert.deepEqual(res, { screen, section: entry.id }, hash);
      }
      // Through the dialog's own resolver: a shown section opens at it; a hidden or unavailable one at its screen with the reason.
      const nav = settingsAddressFromHash(hash);
      assert.equal(nav?.tab, screen, hash);
      assert.equal(nav?.section, res?.section, hash);
      assert.equal(nav?.reason, res && "reason" in res ? res.reason : undefined, hash);
      seen++;
    }
  }
  assert.ok(seen >= 3, `every page's sections are covered (${seen})`);
  // A well-formed id on no page opens the screen with the fixed reason, never echoing the id.
  const unknown = formatSettingsAddress("general", "no-such-section");
  const unknownReason = "That section isn't on this screen. This screen is open instead.";
  assert.deepEqual(resolveSettingsAddress(unknown, sections, addressOpts), { screen: "general", section: null, reason: unknownReason });
  assert.deepEqual(settingsAddressFromHash(unknown), { tab: "general", section: null, reason: unknownReason });
  // A malformed tail opens the screen with the fixed invalid-link reason, never repeating the link.
  const malformed = "#/settings/general/section/<b>not-a-slug</b>";
  assert.deepEqual(settingsAddressFromHash(malformed), { tab: "general", section: null, reason: "That section link isn't valid. This screen is open instead." });
});

test("the command palette's settings:<tab> row for every tab resolves to its screen", () => {
  const rows = viewRows({ settingsTabs: SETTINGS_TABS.map((id) => ({ id, label: SETTINGS_TAB_LABEL[id] })), detailsTabs: [], chatOpen: false });
  for (const tab of SETTINGS_TABS) {
    const row = rows.find((r) => r.id === `settings:${tab}`);
    assert.ok(row, `no palette row for ${tab}`);
    assert.equal(row.kind, "view", tab);
    assert.equal(row.keyId, `settings-tab.${tab}`, tab);
    assert.equal(row.label, `Settings → ${SETTINGS_TAB_LABEL[tab]}`, tab);
    // The palette runs openSettings on the id after the prefix: it must name a real tab, and open it.
    const named = tabNamed(row.id.slice("settings:".length));
    assert.equal(named, tab, tab);
    openSettings(named!);
    assert.equal(settingsOpenAt(), tab, tab);
    closeSettings();
    assert.equal(resolveSettingsAddress(formatSettingsAddress(tab), sections, addressOpts)?.screen, tab, tab);
  }
  // No settings:<id> row names a screen that isn't there.
  assert.deepEqual(rows.filter((r) => r.id.startsWith("settings:") && tabNamed(r.id.slice("settings:".length)) === null).map((r) => r.id), []);
  // The handler really opens the tab the row's id names.
  assert.match(file("../../components/CommandPalette.tsx"), /id\.startsWith\("settings:"\)\) return leave\(\), openSettings\(id\.slice\("settings:"\.length\)/);
});

test("the keyboard's settings-tab.<tab> row for every tab resolves to its screen", () => {
  for (const tab of SETTINGS_TABS) {
    const row = KEYS.find((k) => k.id === `settings-tab.${tab}`);
    assert.ok(row, `no key row for ${tab}`);
    assert.equal(row.group, "Settings", tab);
    assert.equal(row.rebindable, true, `${tab}: a person may rebind it`);
    assert.equal(row.label, `Settings → ${SETTINGS_TAB_LABEL[tab]}`, tab);
    assert.equal(tabNamed(row.id.slice("settings-tab.".length)), tab, tab);
    openSettings(tab);
    assert.equal(settingsOpenAt(), tab, tab);
    closeSettings();
  }
  // App binds each of the 22 tabs to openSettings(tab), not a hand-written subset.
  assert.match(file("../../commands/app-keys.ts"), /SETTINGS_TABS\.map\([\s\S]{0,200}settings-tab\.\$\{t\}[\s\S]{0,80}openSettings\(t\)/);
});

test("the Overseer's settings:<tab>[/spec] targets resolve to their screens and to the spec section", () => {
  for (const tab of SETTINGS_TABS) {
    assert.deepEqual(settingsTarget(`settings:${tab}`), { tab, section: null }, tab);
    const plain = resolveSettingsAddress(formatSettingsAddress(tab), sections, addressOpts);
    assert.equal(plain?.screen, tab, tab);
    // The /spec form opens Profiles' spec section on Profiles, and elsewhere stops at the screen with a reason.
    assert.deepEqual(settingsTarget(`settings:${tab}/spec`), { tab, section: "spec" }, `${tab}/spec`);
    const spec = resolveSettingsAddress(formatSettingsAddress(tab, "spec"), sections, addressOpts);
    assert.equal(spec?.screen, tab, `${tab}/spec`);
    assert.equal(spec?.section, tab === "profiles" ? "spec" : null, `${tab}/spec section`);
    if (tab !== "profiles") assert.ok(spec?.reason, `${tab}/spec says why it stopped at the screen`);
  }
  assert.deepEqual(settingsTarget("settings:subagents/spec"), { tab: "profiles", section: "spec" }, "the retired id opens Profiles' spec section");
  assert.equal(settingsTarget("settings:nope"), null);

  // The server's navigator names only real tabs, maps the retired Subagents tab to Profiles, and sends settings:<tab>.
  const server = file("../../../server/overseer-tools.ts");
  const block = /export const SETTINGS_TABS = \[([^\]]+)\] as const[^;]*;/.exec(server)?.[1] ?? "";
  const serverTabs = [...block.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(serverTabs.length >= 7, "the server's settings_tab list is found");
  for (const tab of serverTabs) {
    assert.ok((SETTINGS_TABS as readonly string[]).includes(tab), `server names ${tab}`);
    assert.deepEqual(settingsTarget(`settings:${tab}`), { tab, section: null }, tab);
  }
  assert.match(server, /RETIRED_TABS[^=]*=\s*\{\s*subagents:\s*"profiles"/);
  assert.match(server, /href:\s*`settings:\$\{tab\}`/);
});

test("the addresses the server and the owner card send resolve to real screens", () => {
  const health = file("../../../server/outreach/health.ts");
  const senderHref = /SENDER_SETTINGS_HREF\s*=\s*"([^"]+)"/.exec(health)?.[1];
  assert.ok(senderHref, "SENDER_SETTINGS_HREF is found");
  assert.match(health, /href:\s*SENDER_SETTINGS_HREF/, "the sender alert carries it");
  assert.deepEqual(parseSettingsAddress(senderHref, addressOpts), { screen: "outreach", section: null });
  assert.deepEqual(resolveSettingsAddress(senderHref, sections, addressOpts), { screen: "outreach", section: null });
  assert.equal(settingsTabFromHash(senderHref), "outreach");

  const project = file("../../../server/project-settings.ts");
  const hrefs = [...project.matchAll(/["'`](#\/settings\/[^"'`]+)["'`]/g)].map((m) => m[1]!);
  assert.ok(hrefs.length >= 3, "the project settings rows' addresses are found");
  const resolvedScreens = new Set<string>();
  for (const raw of hrefs) {
    const hash = raw.replace(/\$\{projectId\}/g, "prj_waytest");
    const parsed = parseSettingsAddress(hash, addressOpts);
    assert.ok(parsed, `${raw} names no Settings screen`);
    assert.ok(isScreen(parsed.screen), raw);
    assert.deepEqual(resolveSettingsAddress(hash, sections, addressOpts), parsed, raw);
    assert.equal(settingsTabFromHash(hash), parsed.screen, raw);
    resolvedScreens.add(parsed.screen);
    if (raw.includes("${projectId}")) {
      assert.deepEqual(parsed, { screen: "merge-queue", section: null, project: "prj_waytest" }, raw);
      assert.equal(settingsProjectFromHash(hash), "prj_waytest", raw);
    }
  }
  assert.deepEqual([...resolvedScreens].sort(), ["general", "merge-queue", "profiles"], "General, a project's queue and Profiles are the addresses the project page sends");

  const owner = file("../../components/OwnerCardAssistant.tsx");
  assert.match(owner, /href="#\/settings\/organizations"/, "the owner card's assistant link is found");
  assert.deepEqual(parseSettingsAddress("#/settings/organizations", addressOpts), { screen: "organizations", section: null });
  assert.deepEqual(resolveSettingsAddress("#/settings/organizations", sections, addressOpts), { screen: "organizations", section: null });
  assert.equal(settingsTabFromHash("#/settings/organizations"), "organizations");
});

test("old links and the organizations id keep working", () => {
  // The id stays "organizations" though the screen's label is "Hand-off defaults": old links and code name the id.
  assert.ok((SETTINGS_TABS as readonly string[]).includes("organizations"));
  assert.equal(typeof SETTINGS_TAB_LABEL.organizations, "string");
  assert.ok(SETTINGS_TAB_LABEL.organizations.length > 0);
  assert.equal(tabNamed("organizations"), "organizations");
  assert.equal(tabNamed("subagents"), "profiles", "the retired Subagents id still opens Profiles");
  for (const [hash, screen] of [
    ["#/settings/subagents", "profiles"],
    ["#/settings/organizations", "organizations"],
  ] as const) {
    assert.equal(settingsTabFromHash(hash), screen, hash);
    assert.deepEqual(parseSettingsAddress(hash, addressOpts), { screen, section: null }, hash);
    assert.deepEqual(resolveSettingsAddress(hash, sections, addressOpts), { screen, section: null }, hash);
  }
  for (const tab of SETTINGS_TABS) assert.equal(settingsTabFromHash(`#/settings/${tab}`), tab, tab);
  assert.equal(settingsTabFromHash("#/settings/merge-queue/prj_ab12cd34"), "merge-queue");
  assert.equal(settingsProjectFromHash("#/settings/merge-queue/prj_ab12cd34"), "prj_ab12cd34");
  for (const provider of ACCOUNT_TABS) {
    assert.equal(settingsTabFromHash(`#/settings/accounts/${provider}`), "accounts", provider);
    assert.equal(settingsAccountFromHash(`#/settings/accounts/${provider}`), provider, provider);
  }
  assert.equal(settingsTabFromHash("#/settings/accounts/nope"), null, "an unknown provider still opens nothing");
  assert.equal(settingsTabFromHash("#/settings/merge-queue/nope"), null);
});
