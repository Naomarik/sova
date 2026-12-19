// "Find a setting": what search lists, what it leaves out, and what a hit names.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCREENS, type Decl } from "../../../shared/settings/declare";
import { declOf, settingsList } from "../../../shared/settings/index";
import { SETTINGS_TAB_LABEL } from "../settings-nav";
import { PAGES } from "./pages";
import { FIND_LABEL, SEARCH_ENTRIES, buildIndex, entryOf, normalizeWords, pageForHit, searchSettings, screenEntry } from "./search";

const all = settingsList();
const isListed = (d: Decl): boolean => !d.secret && !d.visibleWhen && !d.available;

test("every listed id exists in the declarations, and every screen has its one destination", () => {
  const ids = SEARCH_ENTRIES.flatMap((e) => (e.id ? [e.id] : []));
  assert.equal(new Set(ids).size, ids.length, "a declaration is listed twice");
  for (const id of ids) assert.ok(declOf(id), `${id} is not a declared setting, button or fact`);
  assert.equal(SEARCH_ENTRIES.filter((e) => e.kind === "screen").length, 22, "one destination per screen");
  for (const p of PAGES) {
    const e = screenEntry(p.id);
    assert.ok(e, `${p.id} has a destination`);
    assert.equal(e.screenTitle, p.title);
    assert.equal(e.group, p.group);
    assert.equal(e.label, p.title);
    assert.equal(e.id, undefined, "a destination is not a declaration");
    assert.equal(pageForHit(e), p);
  }
  assert.ok(SEARCH_ENTRIES.every((e) => (SCREENS as readonly string[]).includes(e.screen)), "every entry names a screen");
});

test("every visible, non-secret declaration is findable by its label, and by each of its words and aliases", () => {
  const listed = all.filter(isListed);
  assert.ok(listed.length > 200, `${listed.length} listed declarations`);
  for (const d of listed) {
    assert.ok(
      searchSettings(d.label).some((h) => h.id === d.id),
      `${d.id} is found by its label ${JSON.stringify(d.label)}`,
    );
    assert.ok(entryOf(d.id), `${d.id} is listed`);
    for (const word of [...(d.words ?? []), ...(d.aliases ?? [])]) {
      assert.ok(
        searchSettings(word).some((h) => h.id === d.id),
        `${d.id} is found by ${JSON.stringify(word)}`,
      );
    }
  }
  // The rule isn't vacuous: there is a listed declaration with words and one without.
  assert.ok(listed.some((d) => d.words?.length));
  assert.ok(listed.some((d) => !d.words?.length));
});

test("a secret entry is never listed, nor a hidden or unavailable one, and nothing runtime enters search", () => {
  const secret = all.filter((d) => d.secret);
  const hidden = all.filter((d) => d.visibleWhen);
  const unavailable = all.filter((d) => d.available);
  assert.ok(secret.length > 0 && hidden.length > 0 && unavailable.length > 0, "each exclusion class is exercised");
  for (const d of [...secret, ...hidden, ...unavailable]) {
    assert.equal(entryOf(d.id), undefined, `${d.id} is left out`);
    const shared = all.some((o) => o.id !== d.id && isListed(o) && o.label === d.label);
    if (!shared) assert.ok(!searchSettings(d.label).some((h) => h.id === d.id), `${d.id} is not found by its label`);
  }
  for (const d of all.filter(isListed)) assert.ok(entryOf(d.id), `${d.id} is listed`);
  // Every entry's searchable text is exactly its own static declaration words (or screen title/alias), never
  // a runtime name: no server, login, model or project value can leak in.
  for (const e of SEARCH_ENTRIES) {
    if (e.kind === "screen") {
      const p = PAGES.find((x) => x.id === e.screen)!;
      assert.equal(e.text, normalizeWords([p.title, ...(p.aliases ?? [])].join(" ")), `${e.screen} destination text`);
      assert.deepEqual(e.names, [p.title, ...(p.aliases ?? [])].map(normalizeWords), `${e.screen} destination names`);
    } else {
      const d = declOf(e.id!)!;
      assert.equal(e.text, normalizeWords([d.label, ...(d.words ?? []), ...(d.aliases ?? [])].join(" ")), `${d.id} text`);
      assert.deepEqual(e.names, [d.label, ...(d.aliases ?? [])].map(normalizeWords), `${d.id} names`);
      assert.equal(e.screen, d.id.slice(0, d.id.indexOf(".")), `${d.id} names its own screen`);
    }
  }
});

test("a hit names its screen, its section when the page list places it, and the declaration", () => {
  const hit = searchSettings("Compress thinking").find((h) => h.id === "general.compress-work")!;
  assert.equal(hit.screen, "general");
  assert.equal(hit.screenTitle, SETTINGS_TAB_LABEL.general);
  assert.equal(hit.label, "Compress thinking & tool calls");
  assert.equal(hit.section, undefined, "not placed in a section today");
  // Once a page list places a declaration in a section, its hit names that section's address id.
  const placed = PAGES.map((p) => (p.id === "profiles" ? { ...p, sections: [{ id: "spec", title: "Spec writer", items: ["profiles.helpers"] }] } : p));
  const hitPlaced = buildIndex(placed).find((e) => e.id === "profiles.helpers")!;
  assert.equal(hitPlaced.section, "spec");
  assert.equal(hitPlaced.screen, "profiles");
  assert.equal(hitPlaced.label, "Models");
  assert.ok(searchSettings("Models").every((h) => h.section === undefined), "today's page list places nothing yet");
});

test("\"Organizations\" finds the organizations screen, titled by the name table (Hand-off defaults)", () => {
  const hits = searchSettings("Organizations");
  const screen = hits.find((h) => h.kind === "screen" && h.screen === "organizations");
  assert.ok(screen, "the screen is found by its old name");
  assert.equal(screen.label, SETTINGS_TAB_LABEL.organizations);
  assert.equal(screen.screenTitle, SETTINGS_TAB_LABEL.organizations);
  assert.equal(hits[0], screen, "the old name names the screen first");
  // And the screen is found by its current title too, whatever the name table says.
  assert.ok(searchSettings(SETTINGS_TAB_LABEL.organizations).some((h) => h.kind === "screen" && h.screen === "organizations"));
});

test("the find box's count reads all 22, from the page list, and an empty query matches nothing", () => {
  assert.equal(FIND_LABEL, "Find a setting · all 22");
  assert.equal(FIND_LABEL, `Find a setting · all ${PAGES.length}`);
  assert.deepEqual(searchSettings(""), []);
  assert.deepEqual(searchSettings("   "), []);
  assert.deepEqual(searchSettings("!?"), []);
  // Matching folds case and punctuation: "HAND-OFF" finds the Hand-off sessions declaration.
  assert.ok(searchSettings("HAND-OFF").some((h) => h.id === "organizations.messages-max"));
});
