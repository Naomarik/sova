// Settings addresses (address.ts): the plain screen link, a section inside it, the two screen-qualified
// old links that must never be read as sections, the retired Subagents link, and a section that is
// hidden, unavailable or unknown stopping at the owning screen with a reason. Only a lowercase
// hyphenated slug is a section id; any other /section… tail opens the screen with a fixed reason that
// never repeats the link's words. The provider tabs come from the caller (required), so an unknown
// provider still opens nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCREENS, type Screen } from "../../../shared/settings/declare";
import { PAGES } from "../settings-pages";
import { formatSettingsAddress, parseSettingsAddress, resolveSettingsAddress, screenQualifiedAddresses, type SectionEntry, type SectionsOf } from "./address";
import { sectionsOfPages } from "./page-sections";

const ACCOUNTS = ["claude", "openai", "antigravity", "ollama-cloud", "deepseek", "zai", "fireworks", "other"] as const;
const opts = { accounts: ACCOUNTS };
const parse = (hash: string) => parseSettingsAddress(hash, opts);
const resolve = (hash: string, sections: SectionsOf) => resolveSettingsAddress(hash, sections, opts);
/** The fixed words a bad /section… tail, or a well-formed id not on the screen, opens its screen with: no link text in them. */
const BAD_SECTION_REASON = "That section link isn't valid. This screen is open instead.";
const UNKNOWN_SECTION_REASON = "That section isn't on this screen. This screen is open instead.";
const fixture = (by: Partial<Record<Screen, readonly SectionEntry[]>>): SectionsOf => (screen) => by[screen] ?? [];
const refused = (): SectionsOf => () => {
  throw new Error("the sections lookup was asked about a link that names no section");
};

test("every screen has a plain address that round-trips without asking for sections", () => {
  assert.deepEqual([...SCREENS], ["general", "models", "accounts", "mcp-servers", "search", "extensions", "alignment", "profiles", "overseer", "notifications", "decisions", "summaries", "memory", "organizations", "merge-queue", "themes", "keyboard", "mesh", "public-links", "outreach", "voice", "experimental"]);
  for (const screen of SCREENS) {
    const hash = formatSettingsAddress(screen);
    assert.equal(hash, `#/settings/${screen}`);
    assert.deepEqual(parse(hash), { screen, section: null }, hash);
    assert.deepEqual(resolve(hash, refused()), { screen, section: null }, hash);
  }
});

test("the three section ids today's openers ask for are on their own screens' pages", () => {
  // The SettingsSection values in settings-nav: openSettings("general", "server"), openProfiles({section:"spec"}),
  // openSettings("overseer", "overseer-limits"), each read from Kit's pages, never a second list.
  const pages = sectionsOfPages(PAGES);
  const owners = (id: string) => SCREENS.filter((screen) => pages(screen).some((s) => s.id === id));
  for (const [screen, id] of [["general", "server"], ["overseer", "overseer-limits"], ["profiles", "spec"]] as const) {
    assert.deepEqual(owners(id), [screen], `${id} is ${screen}'s alone`);
    const hash = formatSettingsAddress(screen, id);
    assert.equal(hash, `#/settings/${screen}/section/${id}`);
    assert.deepEqual(parse(hash), { screen, section: id }, hash);
    assert.deepEqual(resolve(hash, pages), { screen, section: id }, hash);
  }
  // Every page's section id and address is a lowercase hyphenated slug, so a link can name it.
  for (const screen of SCREENS) for (const s of pages(screen)) assert.match(s.id, /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/, `${screen}: ${s.id}`);
});

test("a section address round-trips for every screen and any section-id slug", () => {
  for (const screen of SCREENS) {
    for (const id of ["a", "x-1", "overseer-limits", "spec", "server", "a1", "a-b-c", "x9-y8"]) {
      const hash = formatSettingsAddress(screen, id);
      assert.equal(hash, `#/settings/${screen}/section/${id}`);
      assert.deepEqual(parse(hash), { screen, section: id }, hash);
    }
    // No section: the plain screen address.
    assert.equal(formatSettingsAddress(screen, null), `#/settings/${screen}`);
    assert.equal(formatSettingsAddress(screen, undefined), `#/settings/${screen}`);
    assert.equal(formatSettingsAddress(screen, ""), `#/settings/${screen}`);
  }
});

test("only a lowercase hyphenated slug is a section id: any other /section… tail opens the screen with a fixed reason that never echoes it", () => {
  // Crafted links: spaces, a sentence and HTML must leave nothing of themselves in the parsed or resolved result.
  const crafted: [string, readonly string[]][] = [
    ["spaces", ["not a slug", "slugged"]],
    ["a sentence", ["Please reset my account now", "Please", "reset"]],
    ["HTML", ['<img src=x onerror="alert(1)">', "img", "onerror", "alert", "<", ">"]],
    ["a script tag", ["<script>pwned()</script>", "script", "pwned"]],
    ["quotes and braces", [`"quoted" 'single' {brace}`, "quoted", "single", "brace"]],
    ["a URL", ["https://evil.example/path?q=1", "evil", "http", "path"]],
  ];
  for (const [kind, [tail, ...echo]] of crafted) {
    const hash = `#/settings/general/section/${tail}`;
    const parsed = parse(hash);
    assert.deepEqual(parsed, { screen: "general", section: null, invalidSection: true }, `${kind}: ${hash}`);
    const resolved = resolve(hash, fixture({ general: [{ id: "server" }] }));
    assert.deepEqual(resolved, { screen: "general", section: null, reason: BAD_SECTION_REASON }, `${kind}: ${hash}`);
    const shown = JSON.stringify({ parsed, resolved });
    for (const fragment of echo) assert.ok(!shown.includes(fragment), `${kind}: the result repeats "${fragment}" from the link: ${shown}`);
  }

  // Grammar edges, all not a section id.
  for (const bad of ["Section", "with.dot", "a_b", "a--b", "-a", "a-", "1a", "a1-", "a-b--c", "a%20b", "café", "a+b"]) {
    const hash = formatSettingsAddress("general", bad);
    assert.deepEqual(parse(hash), { screen: "general", section: null, invalidSection: true }, hash);
    assert.deepEqual(resolve(hash, fixture({ general: [{ id: "server" }] })), { screen: "general", section: null, reason: BAD_SECTION_REASON }, hash);
  }

  // A /section tail with a missing, empty or extra segment is a bad section link too, not a screen address.
  for (const hash of ["#/settings/general/section", "#/settings/general/section/", "#/settings/general/section/server/x", "#/settings/general/section/server/", "#/settings/general/section/a/b"]) {
    assert.deepEqual(parse(hash), { screen: "general", section: null, invalidSection: true }, hash);
    assert.deepEqual(resolve(hash, fixture({ general: [{ id: "server" }] })), { screen: "general", section: null, reason: BAD_SECTION_REASON }, hash);
  }

  // The retired id and the screen-qualified screens still land on their screen, with no project or provider read from the bad tail.
  assert.deepEqual(resolve("#/settings/subagents/section/<b>hi</b>", fixture({ profiles: [] })), { screen: "profiles", section: null, reason: BAD_SECTION_REASON });
  assert.deepEqual(resolve("#/settings/accounts/section/Claude", fixture({ accounts: [] })), { screen: "accounts", section: null, reason: BAD_SECTION_REASON });
  assert.deepEqual(resolve("#/settings/merge-queue/section/prj_ab12cd34", fixture({ "merge-queue": [] })), { screen: "merge-queue", section: null, reason: BAD_SECTION_REASON });
  // An unknown screen opens nothing, even with a bad section tail.
  assert.equal(parse("#/settings/nope/section/not a slug"), null);
  assert.equal(resolve("#/settings/nope/section/not a slug", () => []), null);
});

test("the retired Subagents id opens Profiles, with or without a section", () => {
  const sections = fixture({ profiles: [{ id: "spec" }] });
  assert.deepEqual(parse("#/settings/subagents"), { screen: "profiles", section: null });
  assert.deepEqual(resolve("#/settings/subagents", sections), { screen: "profiles", section: null });
  assert.deepEqual(resolve("#/settings/subagents/section/spec", sections), { screen: "profiles", section: "spec" });
  assert.deepEqual(resolve("#/settings/subagents/section/nope", sections), {
    screen: "profiles",
    section: null,
    reason: UNKNOWN_SECTION_REASON,
  });
  assert.ok(!JSON.stringify(resolve("#/settings/subagents/section/nope", sections)).includes("nope"));
  assert.equal(formatSettingsAddress("profiles", "spec"), "#/settings/profiles/section/spec", "format never writes the retired id");
});

test("the reserved word section never collides with the accounts provider or merge-queue project links", () => {
  // Old screen-qualified links: their screen plus the provider or project, never a section; sections are not asked.
  assert.deepEqual(parse("#/settings/accounts/claude"), { screen: "accounts", section: null, account: "claude" });
  assert.deepEqual(resolve("#/settings/accounts/claude", refused()), { screen: "accounts", section: null, account: "claude" });
  assert.deepEqual(parse("#/settings/merge-queue/prj_ab12cd34"), { screen: "merge-queue", section: null, project: "prj_ab12cd34" });
  assert.deepEqual(resolve("#/settings/merge-queue/prj_ab12cd34", refused()), { screen: "merge-queue", section: null, project: "prj_ab12cd34" });
  assert.deepEqual(parse("#/settings/merge-queue"), { screen: "merge-queue", section: null });
  assert.deepEqual(parse("#/settings/accounts"), { screen: "accounts", section: null });
  for (const provider of ACCOUNTS) assert.deepEqual(parse(`#/settings/accounts/${provider}`), { screen: "accounts", section: null, account: provider });

  // The reserved word after the tab is always the section form: what follows is a section id, never a project or provider.
  assert.deepEqual(parse("#/settings/accounts/section/claude"), { screen: "accounts", section: "claude" });
  const out = resolve("#/settings/accounts/section/claude", fixture({ accounts: [] }));
  assert.deepEqual(out, { screen: "accounts", section: null, reason: UNKNOWN_SECTION_REASON });
  assert.equal(out?.account, undefined);
  assert.ok(!JSON.stringify(out).includes("claude"), "an unknown section id is never echoed, even a well-formed slug");
  // A project id's underscore is not a section-id slug, so that tail opens the screen with the fixed reason and reads no project.
  const mq = resolve("#/settings/merge-queue/section/prj_ab12cd34", fixture({ "merge-queue": [] }));
  assert.deepEqual(mq, { screen: "merge-queue", section: null, reason: BAD_SECTION_REASON });
  assert.equal(mq?.project, undefined);
  // And a section that really is on the screen opens even when its id looks like a provider.
  assert.deepEqual(resolve("#/settings/accounts/section/claude", fixture({ accounts: [{ id: "claude" }] })), { screen: "accounts", section: "claude" });

  // A bad project id opens nothing; a section behind a provider or project is not a section address.
  assert.equal(parse("#/settings/merge-queue/nope"), null);
  assert.equal(parse("#/settings/accounts/claude/section/x"), null);
  assert.equal(parse("#/settings/merge-queue/prj_ab12cd34/section/x"), null);
});

test("an unknown Accounts provider opens nothing: the provider tabs are required, not read from the link", () => {
  // `#/settings/accounts/nope` opened nothing before, and still must: the caller passes ACCOUNT_TABS.
  assert.equal(parseSettingsAddress("#/settings/accounts/nope", { accounts: ACCOUNTS }), null);
  assert.equal(resolveSettingsAddress("#/settings/accounts/nope", refused(), { accounts: ACCOUNTS }), null);
  for (const bad of ["anthropic", "ollama", "claude-x", "Claude", "claude_1", ""]) {
    assert.equal(parseSettingsAddress(`#/settings/accounts/${bad}`, { accounts: ACCOUNTS }), null, bad);
    assert.equal(resolveSettingsAddress(`#/settings/accounts/${bad}`, refused(), { accounts: ACCOUNTS }), null, bad);
  }
  // The list is the caller's: a provider it doesn't name names nothing, and one it names is a provider.
  assert.equal(parseSettingsAddress("#/settings/accounts/claude", { accounts: [] }), null);
  assert.deepEqual(parseSettingsAddress("#/settings/accounts/claude", { accounts: ["claude"] }), { screen: "accounts", section: null, account: "claude" });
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
  const at = (id: string) => resolve(formatSettingsAddress("general", id), sections);
  assert.deepEqual(at("server"), { screen: "general", section: "server" });
  assert.deepEqual(at("updates"), { screen: "general", section: null, reason: "Updates show once this server is set up to update itself." });
  assert.deepEqual(at("cloud"), { screen: "general", section: null, reason: "This computer has no cloud provider." });
  assert.deepEqual(at("quiet"), { screen: "general", section: null, reason: "That section is hidden right now." });
  assert.deepEqual(at("missing"), { screen: "general", section: null, reason: "That section isn't available here." });
  assert.deepEqual(at("both"), { screen: "general", section: null, reason: "Off and unsupported here." });
  assert.deepEqual(at("both-bare"), { screen: "general", section: null, reason: "That section is hidden right now." }, "hidden is said before unavailable when both are set without words");
  // The same id on another screen is its own section: a hidden one here does not hide it there.
  assert.deepEqual(resolve("#/settings/profiles/section/updates", sections), { screen: "profiles", section: "updates" });
});

test("an unknown section of a known screen opens that screen with a reason, never another screen's section", () => {
  const sections = fixture({ general: [{ id: "server" }], profiles: [{ id: "spec" }] });
  const spec = resolve("#/settings/general/section/spec", sections);
  assert.deepEqual(spec, { screen: "general", section: null, reason: UNKNOWN_SECTION_REASON });
  assert.ok(!JSON.stringify(spec).includes("spec"), "the unknown section id is never echoed");
  const nope = resolve("#/settings/general/section/nope", sections);
  assert.deepEqual(nope, { screen: "general", section: null, reason: UNKNOWN_SECTION_REASON });
  assert.ok(!JSON.stringify(nope).includes("nope"), "the unknown section id is never echoed");
  // Even a well-formed slug that reads like a sentence is not repeated: one fixed reason for every unknown id.
  const slug = resolve("#/settings/general/section/please-reset-my-account", sections);
  assert.deepEqual(slug, { screen: "general", section: null, reason: UNKNOWN_SECTION_REASON });
  assert.ok(!JSON.stringify(slug).includes("please-reset-my-account") && !JSON.stringify(slug).includes("reset"));
  // The lookup is asked only for the screen the link names.
  const seen: Screen[] = [];
  resolveSettingsAddress(
    "#/settings/general/section/nope",
    (screen) => {
      seen.push(screen);
      return [];
    },
    opts,
  );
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
    "#/settings/general//section/x",
    "#/settings/merge-queue/",
    "#/settings/merge-queue/prj_",
    "#/settings/merge-queue/prj_x/section/y",
    "#/settings/accounts/",
    "#/settings/accounts/claude/x",
    "#/settings/subagents/x",
    "#/settings/section/x",
    "#/overseer",
    "settings:general",
    "#/settings/general?x=1",
    "#/settings/general#top",
    " #/settings/general",
  ]) {
    assert.equal(parse(bad), null, bad);
    assert.equal(resolve(bad, () => []), null, bad);
  }
});

test("screenQualifiedAddresses lists every account provider tab and the merge-queue project form, each parsed by the router itself", () => {
  const list = screenQualifiedAddresses(opts);
  const accounts = list.filter((a) => a.kind === "account");
  assert.deepEqual(accounts.map((a) => a.form), ACCOUNTS.map((p) => `#/settings/accounts/${p}`));
  assert.deepEqual(accounts.map((a) => a.id), [...ACCOUNTS]);
  for (const a of accounts) {
    assert.equal(a.screen, "accounts");
    assert.equal(a.pattern, false);
    assert.deepEqual(parse(a.example), { screen: "accounts", section: null, account: a.id });
  }
  const project = list.filter((a) => a.kind === "project");
  assert.equal(project.length, 1);
  assert.equal(project[0]!.screen, "merge-queue");
  assert.equal(project[0]!.form, "#/settings/merge-queue/<prj_…>");
  assert.equal(project[0]!.pattern, true);
  assert.deepEqual(parse(project[0]!.example), { screen: "merge-queue", section: null, project: "prj_0" });
  assert.equal(parse(project[0]!.form), null, "the project form names the route; its example is the concrete hash the parser opens");
  // An empty provider list still lists the project form and no account tab: the list follows the caller's opts.
  assert.deepEqual(screenQualifiedAddresses({ accounts: [] }).map((a) => [a.kind, a.form]), [["project", "#/settings/merge-queue/<prj_…>"]]);
});
