// Settings addresses (address.ts): the plain screen link, a section inside it, the two screen-qualified
// old links that must never be read as sections, the retired Subagents link, and a section that is
// hidden, unavailable or unknown stopping at the owning screen with a reason.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCREENS, type Screen } from "../../../shared/settings/declare";
import { formatSettingsAddress, parseSettingsAddress, resolveSettingsAddress, SEED_SECTIONS, type SectionEntry, type SectionsOf } from "./address";

const ACCOUNTS = ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"] as const;
const fixture = (by: Partial<Record<Screen, readonly SectionEntry[]>>): SectionsOf => (screen) => by[screen] ?? [];
const refused = (): SectionsOf => () => {
  throw new Error("the sections lookup was asked about a link that names no section");
};

test("every screen has a plain address that round-trips without asking for sections", () => {
  assert.deepEqual([...SCREENS], ["general", "models", "accounts", "mcp-servers", "search", "extensions", "alignment", "profiles", "overseer", "notifications", "decisions", "summaries", "memory", "organizations", "merge-queue", "themes", "keyboard", "mesh", "public-links", "outreach", "voice", "experimental"]);
  for (const screen of SCREENS) {
    const hash = formatSettingsAddress(screen);
    assert.equal(hash, `#/settings/${screen}`);
    assert.deepEqual(parseSettingsAddress(hash), { screen, section: null }, hash);
    assert.deepEqual(resolveSettingsAddress(hash, refused()), { screen, section: null }, hash);
  }
});

test("the three section ids today's openers ask for stay on their own screens", () => {
  // The SettingsSection values in settings-nav: openSettings("general", "server"), openProfiles({section:"spec"}),
  // openSettings("overseer", "overseer-limits"). By hand, not from SEED_SECTIONS. SEED_SECTIONS is temporary
  // until builder a's page list carries these sections: this test then reads pageOf(screen).sections.
  assert.deepEqual(SEED_SECTIONS, { general: ["server"], overseer: ["overseer-limits"], profiles: ["spec"] });
  const seeds: SectionsOf = (screen) => (SEED_SECTIONS[screen] ?? []).map((id) => ({ id }));
  for (const [screen, ids] of Object.entries(SEED_SECTIONS) as [Screen, readonly string[]][]) {
    for (const id of ids) {
      const hash = formatSettingsAddress(screen, id);
      assert.equal(hash, `#/settings/${screen}/section/${id}`);
      assert.deepEqual(parseSettingsAddress(hash), { screen, section: id }, hash);
      assert.deepEqual(resolveSettingsAddress(hash, seeds), { screen, section: id }, hash);
    }
  }
  // Every seed id is a lowercase hyphenated slug (append-only ids are written this way).
  for (const ids of Object.values(SEED_SECTIONS)) for (const id of ids ?? []) assert.match(id, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/);
});

test("a section address round-trips for every screen and any single-segment id", () => {
  for (const screen of SCREENS) {
    for (const id of ["a", "x-1", "overseer-limits", "spec", "server", "Section", "with.dot"]) {
      const hash = formatSettingsAddress(screen, id);
      assert.equal(hash, `#/settings/${screen}/section/${id}`);
      assert.deepEqual(parseSettingsAddress(hash), { screen, section: id }, hash);
    }
    // No section: the plain screen address.
    assert.equal(formatSettingsAddress(screen, null), `#/settings/${screen}`);
    assert.equal(formatSettingsAddress(screen, undefined), `#/settings/${screen}`);
    assert.equal(formatSettingsAddress(screen, ""), `#/settings/${screen}`);
  }
});

test("the retired Subagents id opens Profiles, with or without a section", () => {
  const sections = fixture({ profiles: [{ id: "spec" }] });
  assert.deepEqual(parseSettingsAddress("#/settings/subagents"), { screen: "profiles", section: null });
  assert.deepEqual(resolveSettingsAddress("#/settings/subagents", sections), { screen: "profiles", section: null });
  assert.deepEqual(resolveSettingsAddress("#/settings/subagents/section/spec", sections), { screen: "profiles", section: "spec" });
  assert.deepEqual(resolveSettingsAddress("#/settings/subagents/section/nope", sections), {
    screen: "profiles",
    section: null,
    reason: 'There\'s no section named "nope" on this screen.',
  });
  assert.equal(formatSettingsAddress("profiles", "spec"), "#/settings/profiles/section/spec", "format never writes the retired id");
});

test("the reserved word section never collides with the accounts provider or merge-queue project links", () => {
  // Old screen-qualified links: their screen plus the provider or project, never a section; sections are not asked.
  assert.deepEqual(parseSettingsAddress("#/settings/accounts/claude"), { screen: "accounts", section: null, account: "claude" });
  assert.deepEqual(resolveSettingsAddress("#/settings/accounts/claude", refused()), { screen: "accounts", section: null, account: "claude" });
  assert.deepEqual(parseSettingsAddress("#/settings/merge-queue/prj_ab12cd34"), { screen: "merge-queue", section: null, project: "prj_ab12cd34" });
  assert.deepEqual(resolveSettingsAddress("#/settings/merge-queue/prj_ab12cd34", refused()), { screen: "merge-queue", section: null, project: "prj_ab12cd34" });
  assert.deepEqual(parseSettingsAddress("#/settings/merge-queue"), { screen: "merge-queue", section: null });
  assert.deepEqual(parseSettingsAddress("#/settings/accounts"), { screen: "accounts", section: null });
  for (const provider of ACCOUNTS) assert.deepEqual(parseSettingsAddress(`#/settings/accounts/${provider}`, { accounts: ACCOUNTS }), { screen: "accounts", section: null, account: provider });

  // The third segment `section` is always the section form: a fourth segment is a section id, never a project or provider.
  assert.deepEqual(parseSettingsAddress("#/settings/accounts/section/claude"), { screen: "accounts", section: "claude" });
  assert.deepEqual(parseSettingsAddress("#/settings/merge-queue/section/prj_ab12cd34"), { screen: "merge-queue", section: "prj_ab12cd34" });
  // Unknown section on those screens: the screen opens, nothing is read as a provider/project.
  const out = resolveSettingsAddress("#/settings/accounts/section/claude", fixture({ accounts: [] }), { accounts: ACCOUNTS });
  assert.deepEqual(out, { screen: "accounts", section: null, reason: 'There\'s no section named "claude" on this screen.' });
  assert.equal(out?.account, undefined);
  const mq = resolveSettingsAddress("#/settings/merge-queue/section/prj_ab12cd34", fixture({ "merge-queue": [] }));
  assert.deepEqual(mq, { screen: "merge-queue", section: null, reason: 'There\'s no section named "prj_ab12cd34" on this screen.' });
  assert.equal(mq?.project, undefined);
  // And a section that really is on the screen opens even though its id looks like a provider or project.
  assert.deepEqual(resolveSettingsAddress("#/settings/accounts/section/claude", fixture({ accounts: [{ id: "claude" }] }), { accounts: ACCOUNTS }), { screen: "accounts", section: "claude" });

  // A provider that is not one of the Accounts tabs opens nothing when the caller names them (old behavior);
  // a bad project id opens nothing, with or without the reserved word.
  assert.equal(parseSettingsAddress("#/settings/accounts/nope", { accounts: ACCOUNTS }), null);
  assert.equal(parseSettingsAddress("#/settings/merge-queue/nope"), null);
  assert.deepEqual(parseSettingsAddress("#/settings/accounts/nope"), { screen: "accounts", section: null, account: "nope" }, "without the tab list a word is still a provider");
  // A section on merge-queue or accounts is reached under its own tab, not behind a provider or project.
  assert.deepEqual(parseSettingsAddress("#/settings/accounts/claude/section/x"), null);
  assert.deepEqual(parseSettingsAddress("#/settings/merge-queue/prj_ab12cd34/section/x"), null);
});

test("a hidden or unavailable section opens its screen with its reason", () => {
  const sections = fixture({
    general: [
      { id: "server" },
      { id: "updates", hidden: true, reason: "Updates show once this server is set up to update itself." },
      { id: "cloud", unavailable: true, reason: "This computer has no cloud provider." },
      { id: "quiet", hidden: true },
      { id: "missing", unavailable: true },
      { id: "both", hidden: true, unavailable: true, reason: "Off and unsupported here." },
      { id: "both-bare", hidden: true, unavailable: true },
    ],
    profiles: [{ id: "spec" }, { id: "updates" }],
  });
  const at = (id: string) => resolveSettingsAddress(formatSettingsAddress("general", id), sections);
  assert.deepEqual(at("server"), { screen: "general", section: "server" });
  assert.deepEqual(at("updates"), { screen: "general", section: null, reason: "Updates show once this server is set up to update itself." });
  assert.deepEqual(at("cloud"), { screen: "general", section: null, reason: "This computer has no cloud provider." });
  assert.deepEqual(at("quiet"), { screen: "general", section: null, reason: "That section is hidden right now." });
  assert.deepEqual(at("missing"), { screen: "general", section: null, reason: "That section isn't available here." });
  assert.deepEqual(at("both"), { screen: "general", section: null, reason: "Off and unsupported here." });
  assert.deepEqual(at("both-bare"), { screen: "general", section: null, reason: "That section is hidden right now." }, "hidden is said before unavailable when both are set without words");
  // The same id on another screen is its own section: a hidden one here does not hide it there.
  assert.deepEqual(resolveSettingsAddress("#/settings/profiles/section/updates", sections), { screen: "profiles", section: "updates" });
});

test("an unknown section of a known screen opens that screen with a reason, never another screen's section", () => {
  const sections = fixture({ general: [{ id: "server" }], profiles: [{ id: "spec" }] });
  assert.deepEqual(resolveSettingsAddress("#/settings/general/section/spec", sections), {
    screen: "general",
    section: null,
    reason: 'There\'s no section named "spec" on this screen.',
  });
  assert.deepEqual(resolveSettingsAddress("#/settings/general/section/nope", sections), {
    screen: "general",
    section: null,
    reason: 'There\'s no section named "nope" on this screen.',
  });
  // The lookup is asked only for the screen the link names.
  const seen: Screen[] = [];
  resolveSettingsAddress("#/settings/general/section/nope", (screen) => {
    seen.push(screen);
    return [];
  });
  assert.deepEqual(seen, ["general"]);
});

test("anything that is not a Settings address names nothing", () => {
  for (const bad of [
    "",
    "#/",
    "#/settings",
    "#/settings/",
    "#/settings/nope",
    "#/settings/General",
    "#/settings/general/",
    "#/settings/general/x",
    "#/settings/general/section",
    "#/settings/general/section/",
    "#/settings/general/section/x/y",
    "#/settings/general/section/x/",
    "#/settings/general//section/x",
    "#/settings/merge-queue/",
    "#/settings/merge-queue/prj_",
    "#/settings/merge-queue/prj_x/section/y",
    "#/settings/merge-queue/section",
    "#/settings/accounts/",
    "#/settings/accounts/Claude",
    "#/settings/accounts/claude/x",
    "#/settings/subagents/x",
    "#/settings/section/x",
    "#/overseer",
    "settings:general",
    "#/settings/general?x=1",
    "#/settings/general#top",
    " #/settings/general",
    "#/settings/general/section/a%20b/",
  ]) {
    assert.equal(parseSettingsAddress(bad), null, bad);
    assert.equal(resolveSettingsAddress(bad, () => []), null, bad);
  }
  // An unknown screen with a section still names no screen, even if a lookup would answer for it.
  assert.equal(resolveSettingsAddress("#/settings/nope/section/spec", () => [{ id: "spec" }]), null);
  // Bad provider/tab ids with the Accounts list passed.
  assert.equal(parseSettingsAddress("#/settings/accounts/anthropic", { accounts: ACCOUNTS }), null);
  assert.equal(parseSettingsAddress("#/settings/accounts/ollama", { accounts: ACCOUNTS }), null);
});
