import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { UpdatesState } from "../../shared/protocol";
import { settingsLabel, settingsNeedsLook, setUpdatesState } from "./updates";
import { ACCOUNT_TABS, attentionFor, accountTabRequest, clearProfilesRequest, clearSettingsSection, closeSettings, openProfiles, openSettings, profilesRequest, settingsAccountFromHash, settingsAddressFromHash, settingsHashNamesSection, settingsNotice, openSettingsAddress, settingsSections, loadSettingsSections, SETTINGS_TABS, setSubagentSettingsPath, settingsOpenAt, settingsSection, settingsSectionAsk, showSettingsSection, settingsProjectFromHash, settingsTabFromHash, settingsName, settingsTabRequest, SETTINGS_TAB_LABEL, subagentSettingsChat, subagentSettingsPath, tabName } from "./settings-nav";

test("Configure Spec opens Profiles at the Spec writer's row, and a plain open asks for none", () => {
  openProfiles({ section: "spec" });
  assert.equal(settingsOpenAt(), "profiles");
  assert.equal(settingsSection(), "spec");
  assert.deepEqual(profilesRequest(), { part: "models" }, "at the Models part");
  clearSettingsSection();
  assert.equal(settingsSection(), null, "the section clears once it has scrolled into view");
  openProfiles({ section: "spec" });
  openProfiles();
  assert.equal(settingsSection(), null, "a later open without a section forgets the earlier one");
  closeSettings();
});

test("a section ask names its screen, and only its own answer or give-up clears it", () => {
  openSettings("overseer", "overseer-limits");
  const first = settingsSectionAsk();
  assert.deepEqual(first, { tab: "overseer", id: "overseer-limits" });
  showSettingsSection("alignment", "review");
  const second = settingsSectionAsk();
  assert.deepEqual(second, { tab: "alignment", id: "review" }, "a find-box pick asks for its own screen");
  clearSettingsSection(first!);
  assert.equal(settingsSectionAsk(), second, "an earlier ask's answer leaves a later one standing");
  showSettingsSection("alignment", "review");
  assert.notEqual(settingsSectionAsk(), second, "asking again for the same section is a new ask, so it scrolls again");
  clearSettingsSection(settingsSectionAsk()!);
  assert.equal(settingsSectionAsk(), null);
  closeSettings();
});

test("openProfiles opens Profiles on one profile, at the part asked, for one chat; closing forgets all three", () => {
  openProfiles({ profile: "user:claude", path: "/s/one.jsonl" });
  assert.equal(settingsOpenAt(), "profiles");
  assert.deepEqual(profilesRequest(), { profile: "user:claude", part: "models" }, "the gears and Manage Profiles open its Models part");
  assert.equal(subagentSettingsPath(), "/s/one.jsonl");
  clearProfilesRequest();
  assert.equal(profilesRequest(), null, "the tab takes the request once");
  openProfiles({ part: "start" });
  assert.deepEqual(profilesRequest(), { part: "start" });
  assert.equal(subagentSettingsPath(), undefined, "an open for no chat is nobody's chat");
  closeSettings();
  assert.equal(profilesRequest(), null);
});

test("the This chat key rides with the chat's path only, and closing forgets it", () => {
  openProfiles({ profile: "sova:claude", path: "/s/one.jsonl", chat: "sova:claude" });
  assert.equal(subagentSettingsChat(), "sova:claude");
  openProfiles({ chat: "sova:claude" });
  assert.equal(subagentSettingsChat(), undefined, "no chat open: no chip");
  openProfiles({ path: "/s/one.jsonl", chat: "user:fast" });
  closeSettings();
  assert.equal(subagentSettingsChat(), undefined);
});

test("Settings opens at the tab asked for, and closes", () => {
  assert.equal(settingsOpenAt(), null, "closed until something opens it");
  openSettings();
  assert.equal(settingsOpenAt(), "general", "the gear opens General");
  closeSettings();
  assert.equal(settingsOpenAt(), null);
  openSettings("profiles");
  assert.equal(settingsOpenAt(), "profiles", "Configure Delegate opens Profiles directly");
  closeSettings();
});

test("Accounts sits after Models, MCP Servers after Accounts, Search after MCP Servers, Extensions after Search, Alignment after Extensions, Profiles after Alignment, Overseer after Profiles, Notifications after Overseer and Decisions after Notifications, Keyboard after Themes, Public links after Mesh, Outreach after Public links, Voice after Outreach in the ids' own order (the rail's is design J's groups, lib/settings/pages)", () => {
  assert.deepEqual([...SETTINGS_TABS], ["general", "models", "accounts", "mcp-servers", "search", "extensions", "alignment", "profiles", "overseer", "notifications", "decisions", "summaries", "memory", "organizations", "merge-queue", "themes", "keyboard", "mesh", "public-links", "outreach", "voice", "experimental"]);
  // Modes and Teams were stubs that only pointed at Subagents; they are gone, with no alias. Subagents
  // is gone too: its screen is Profiles' Models part (§chat.subagent-profiles/settings).
  for (const gone of ["modes", "teams", "subagents"]) assert.ok(!(SETTINGS_TABS as readonly string[]).includes(gone), `${gone} is not a tab`);
});

test("the mode menu's gear actions open Settings → Profiles and switch nothing", () => {
  // The menu's action path, read from the component: it opens Profiles on the chat's profile (at
  // the spec writer for Configure Spec) and returns before any postMode call, so this chat's mode is
  // never touched by it.
  const menu = readFileSync(new URL("../components/ModeMenu.tsx", import.meta.url), "utf8");
  const action = /if \(it\.kind === "action"\) \{([\s\S]*?)\n    \}/.exec(menu)?.[1] ?? "";
  assert.match(action, /manageProfiles\(it\.id === CONFIGURE_SPEC\.id \? "spec" : undefined\)/, "Configure Spec opens Profiles at the spec writer; Configure Delegate at the Models part's top");
  const manage = /const manageProfiles = \(section\?: "spec"\) => \{([\s\S]*?)\n  \};/.exec(menu)?.[1] ?? "";
  assert.match(manage, /openProfiles\(\{[^\n]*part: "models"[^\n]*section/, "on this chat's profile, at its Models part");
  assert.match(action, /return;/);
  assert.doesNotMatch(action, /postMode|setBusy/);
  assert.ok(menu.indexOf('if (it.kind === "action")') < menu.indexOf("postMode(patch"), "the action returns before the switch");
});

test("closing Settings forgets the chat it was opened for", () => {
  // Profiles opens on that chat's profile: a reopened dialog must not still open on the old one.
  setSubagentSettingsPath("/sessions/one.jsonl");
  assert.equal(subagentSettingsPath(), "/sessions/one.jsonl");
  openSettings("profiles");
  closeSettings();
  assert.equal(subagentSettingsPath(), undefined, "the next open starts with no chat's pick");
});

test("#/settings/<tab> names a tab (a Needs you row, a notification's tap); anything else names none", () => {
  assert.equal(settingsTabFromHash("#/settings/outreach"), "outreach");
  assert.equal(settingsTabFromHash("#/settings/public-links"), "public-links");
  assert.equal(settingsTabFromHash("#/settings/nope"), null);
  assert.equal(settingsTabFromHash("#/settings/subagents"), "profiles", "the retired Subagents tab's link opens Profiles");
  assert.equal(settingsTabFromHash("#/settings/outreach/x"), null);
  // The Merge Queue tab alone takes a project: the All settings row opens it on that project.
  assert.equal(settingsTabFromHash("#/settings/merge-queue"), "merge-queue");
  assert.equal(settingsTabFromHash("#/settings/merge-queue/prj_ab12cd34"), "merge-queue");
  assert.equal(settingsProjectFromHash("#/settings/merge-queue/prj_ab12cd34"), "prj_ab12cd34");
  assert.equal(settingsProjectFromHash("#/settings/merge-queue"), null);
  assert.equal(settingsTabFromHash("#/settings/memory/prj_ab12cd34"), null);
  assert.equal(settingsTabFromHash("#/settings"), null);
  assert.equal(settingsTabFromHash("#/overseer"), null);
});

test("#/settings/accounts/<provider> opens Accounts on that provider tab; anything else names none", () => {
  assert.deepEqual([...ACCOUNT_TABS], ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"]);
  for (const t of ACCOUNT_TABS) {
    assert.equal(settingsTabFromHash(`#/settings/accounts/${t}`), "accounts", t);
    assert.equal(settingsAccountFromHash(`#/settings/accounts/${t}`), t);
  }
  assert.equal(settingsTabFromHash("#/settings/accounts"), "accounts", "the plain tab still opens");
  assert.equal(settingsAccountFromHash("#/settings/accounts"), null, "and names no provider: the last one opens");
  for (const bad of ["#/settings/accounts/anthropic", "#/settings/accounts/", "#/settings/accounts/claude/x", "#/settings/models/claude"]) {
    assert.equal(settingsAccountFromHash(bad), null, bad);
  }
  assert.equal(settingsTabFromHash("#/settings/accounts/nope"), null);
  assert.equal(settingsTabFromHash("#/settings/merge-queue/prj_abc"), "merge-queue", "the project link is unchanged");
});

test("#/settings/<tab>/section/<id> opens that section of its screen; a section the screen lacks opens the screen and says why", async () => {
  // The tab is known from the link alone; its sections are read from Kit's pages once a link names one.
  assert.equal(settingsTabFromHash("#/settings/overseer/section/overseer-limits"), "overseer");
  assert.equal(settingsHashNamesSection("#/settings/overseer/section/overseer-limits"), true);
  for (const plain of ["#/settings/overseer", "#/settings/merge-queue/prj_abc", "#/settings/accounts/claude", "#/settings/overseer/section/Bad", "#/nope"]) {
    assert.equal(settingsHashNamesSection(plain), false, plain);
  }
  // The facts a section's condition names, injected: Team briefing off, this computer can limit the agents' CPU,
  // the Jev key comes from its file, Public links' route at its no-file default (Free) so Cloudflare Free shows (the
  // other route sections list on their own routes), Voice's status Ready (so its ready sections show). A test needs
  // no server for them.
  await loadSettingsSections({ facts: { values: { "experimental.team-briefing": false, "public-links.route": "quick", "voice.status": "ready" }, holds: { "agent-cpu": true, "jev-key-not-from-env": true } } });
  const READY_SECTIONS = ["engine", "models", "this-device", "other-devices", "maintenance"];
  // The ready face, explicitly: Setup is the one hidden Voice section and the five ready sections open at themselves.
  const voiceReady = settingsSections("voice");
  assert.deepEqual(voiceReady.filter((s) => !s.hidden).map((s) => s.id), READY_SECTIONS, "ready: the five ready Voice sections are shown");
  assert.deepEqual(voiceReady.filter((s) => s.hidden).map((s) => s.id), ["setup"], "ready: Setup alone is hidden");
  for (const id of READY_SECTIONS) assert.deepEqual(settingsAddressFromHash(`#/settings/voice/section/${id}`), { tab: "voice", section: id }, `ready/${id}`);
  // Every section a screen lists and shows opens at itself, on that screen and no other. A section hidden under these
  // facts (a page condition, item 115: Public links' other route sections and Voice's Setup while Ready) opens its
  // screen and says why; a screen that hides every section it lists is unexpected, and the hidden set is the expected
  // one (a break hiding a ready Voice section under Ready is red here too).
  const hidden: string[] = [];
  for (const tab of SETTINGS_TABS) {
    const sections = settingsSections(tab);
    for (const { id, hidden: isHidden } of sections) {
      if (isHidden) {
        hidden.push(`${tab}/${id}`);
        const stopped = settingsAddressFromHash(`#/settings/${tab}/section/${id}`);
        assert.equal(stopped?.tab, tab, `${tab}/${id}: a hidden section still opens its screen`);
        assert.equal(stopped?.section, null, `${tab}/${id}: a hidden section isn't a destination`);
        assert.ok(stopped?.reason, `${tab}/${id}: says why it stopped at the screen`);
        continue;
      }
      assert.deepEqual(settingsAddressFromHash(`#/settings/${tab}/section/${id}`), { tab, section: id }, `${tab}/${id}`);
      for (const other of SETTINGS_TABS.filter((t) => t !== tab && !settingsSections(t).some((s) => s.id === id))) {
        const at = settingsAddressFromHash(`#/settings/${other}/section/${id}`);
        assert.equal(at?.tab, other, `${other}/${id}: the screen it names`);
        assert.equal(at?.section, null, `${other}/${id}: another screen's section isn't this one's`);
        assert.ok(at?.reason, `${other}/${id}: says why it stopped at the screen`);
      }
    }
    if (sections.length > 0) assert.ok(sections.some((s) => !s.hidden), `${tab}: a screen that lists sections hides every one of them unexpectedly`);
  }
  assert.deepEqual(hidden, ["public-links/account", "public-links/gateway", "public-links/hosts-sending", "public-links/through", "voice/setup"], "under these facts only Public links' other route sections and Voice's Setup are hidden");
  // And the other voice face, explicitly: not installed shows Setup and hides the five ready sections (each hidden one still opens Voice with a reason).
  await loadSettingsSections({ facts: { values: { "experimental.team-briefing": false, "voice.status": "not-installed" }, holds: { "agent-cpu": true, "jev-key-not-from-env": true } } });
  const voiceSetupFace = settingsSections("voice");
  assert.deepEqual(voiceSetupFace.filter((s) => !s.hidden).map((s) => s.id), ["setup"], "not installed: Setup alone is shown");
  assert.deepEqual(voiceSetupFace.filter((s) => s.hidden).map((s) => s.id), READY_SECTIONS, "not installed: the five ready sections are hidden");
  assert.deepEqual(settingsAddressFromHash("#/settings/voice/section/setup"), { tab: "voice", section: "setup" }, "not installed: Setup opens at itself");
  for (const id of READY_SECTIONS) {
    const at = settingsAddressFromHash(`#/settings/voice/section/${id}`);
    assert.equal(at?.tab, "voice", `not installed/${id}: opens Voice`);
    assert.equal(at?.section, null, `not installed/${id}: hidden on the Setup face`);
    assert.ok(at?.reason, `not installed/${id}: says why it stopped at Voice`);
  }
  assert.ok(settingsSections("overseer").some((s) => s.id === "overseer-limits"), "today's deep-link sections are listed");
  assert.deepEqual(settingsAddressFromHash("#/settings/subagents/section/spec"), { tab: "profiles", section: "spec" }, "the retired id still opens Profiles");
  assert.equal(settingsAddressFromHash("#/settings/nope/section/spec"), null, "an unknown screen opens nothing");
  // An address opens where it points: Profiles' spec as Configure Spec does (a profile request at Models).
  openSettingsAddress(settingsAddressFromHash("#/settings/profiles/section/spec")!);
  assert.deepEqual([settingsOpenAt(), settingsSection(), profilesRequest()], ["profiles", "spec", { part: "models" }]);
  closeSettings();
  openSettingsAddress(settingsAddressFromHash("#/settings/overseer/section/overseer-limits")!);
  assert.deepEqual([settingsOpenAt(), settingsSection(), settingsNotice()], ["overseer", "overseer-limits", null]);
  openSettingsAddress(settingsAddressFromHash("#/settings/general/section/nope")!);
  assert.deepEqual([settingsOpenAt(), settingsSection(), settingsNotice()?.tab], ["general", null, "general"]);
  closeSettings();
  clearSettingsSection();
  clearProfilesRequest();
  // A link's reason is said on its screen, and goes with the dialog.
  const at = settingsAddressFromHash("#/settings/general/section/nope")!;
  openSettings(at.tab, at.section, { notice: at.reason! });
  assert.deepEqual(settingsNotice(), { tab: "general", text: at.reason });
  openSettings("general");
  assert.equal(settingsNotice(), null, "an open without a reason says none");
  openSettings(at.tab, at.section, { notice: at.reason! });
  closeSettings();
  assert.equal(settingsNotice(), null);
});

test("openSettings asks Accounts for a provider tab, and closing forgets it", () => {
  openSettings("accounts", null, { account: "claude" });
  assert.equal(settingsOpenAt(), "accounts");
  assert.equal(accountTabRequest(), "claude", "the Mesh page's Claude login line opens Accounts → Claude");
  openSettings("accounts");
  assert.equal(accountTabRequest(), null, "a plain open asks for none");
  openSettings("accounts", null, { account: "zai" });
  closeSettings();
  assert.equal(accountTabRequest(), null);
});

test("each openSettings asks an open dialog for its tab afresh, even the tab it opened at", () => {
  openSettings("accounts", null, { account: "claude" });
  const first = settingsTabRequest();
  assert.deepEqual(first, { tab: "accounts" });
  assert.equal(accountTabRequest(), "claude");
  openSettings("accounts", null, { account: "claude" });
  assert.notEqual(settingsTabRequest(), first, "a second ask for the same tab is a new request, so the dialog moves back to it");
  closeSettings();
  assert.equal(settingsTabRequest(), null);
});

test("the sidebar gear's name and dot follow the same one answer as settingsName, and the gear draws them", () => {
  const available: UpdatesState = {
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
  try {
    setUpdatesState({ ...available, available: false });
    assert.equal(settingsLabel(), "Settings", "the gear's accessible name with no update");
    assert.equal(settingsNeedsLook(), false, "no dot on the gear with no update");
    setUpdatesState(available);
    assert.equal(settingsLabel(), "Settings · update available", "the gear's accessible name carries the reason");
    assert.equal(settingsNeedsLook(), true, "the gear's dot follows the same answer");
  } finally {
    setUpdatesState(null as never);
  }
  // The gear in the sidebar is drawn from those same two: its label/tooltip and its dot under <Show when={settingsNeedsLook()}>.
  const src = readFileSync(new URL("../components/Sidebar.tsx", import.meta.url), "utf8");
  const gears = [...src.matchAll(/<button[^>]*onClick=\{\(\) => props\.onOpenSettings\(\)\}[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
  assert.equal(gears.length, 2, "the sidebar draws its Settings gear twice: the foot's and the spine's");
  for (const gear of gears) {
    assert.match(gear, /title=\{withKey\(settingsLabel\(\), "settings\.open"\)\}/, "the gear's tooltip is its name");
    assert.match(gear, /aria-label=\{settingsLabel\(\)\}/, "the gear's accessible name is its name");
    assert.match(gear, /<Show when=\{settingsNeedsLook\(\)\}>\s*<span class="update-dot" aria-hidden="true" \/>\s*<\/Show>/, "the gear carries the dot under the one answer");
  }
});

test("the dialog spells no screen's name: its rail and titles take each from the page list, which reads SETTINGS_TAB_LABEL", () => {
  const src = readFileSync(new URL("../components/SettingsDialog.tsx", import.meta.url), "utf8");
  const spelled = SETTINGS_TABS.filter((t) => src.includes(`"${SETTINGS_TAB_LABEL[t]}"`) || src.includes(`>${SETTINGS_TAB_LABEL[t]}<`));
  assert.deepEqual(spelled, [], "a screen's name typed into the dialog is a second copy of the name table");
  assert.ok(src.includes("{p.title}") && src.includes("{props.page.title}"), "the rail and the panel's title draw the page's title");
});

test("one answer names every dot: General and the gear while an update is available, every distinct reason once, and nothing without", () => {
  // Without an update no tab, and so no name, says anything.
  const off = attentionFor(false);
  assert.deepEqual(off, {});
  assert.equal(settingsName(off), "Settings");
  for (const t of SETTINGS_TABS) assert.equal(tabName(t, off[t]), undefined, `${t} named without an update`);
  // With one, General alone carries it, and the gear's name and General's read the same reason.
  const on = attentionFor(true);
  assert.deepEqual(Object.keys(on), ["general"]);
  assert.equal(tabName("General", on.general), "General · update available");
  assert.equal(settingsName(on), "Settings · update available");
  // A second reason (none exists yet): the gear names each distinct one once, whichever tabs carry it.
  assert.equal(settingsName({ general: "update available", models: "sign-in expired", accounts: "sign-in expired" }), "Settings · update available, sign-in expired");
});
