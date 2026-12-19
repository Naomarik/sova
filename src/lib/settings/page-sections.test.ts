// The sections a link may name come from Kit's pages: each section, then the addresses its items answer to (a
// group's included), each hidden or unavailable by Kit's sectionState in the world passed, with that state's reason.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../../../shared/settings-kit";
import { SCREENS } from "../../../shared/settings/declare";
import { declOf } from "../../../shared/settings/index";
import { sectionIds } from "../settings-kit/section";
import { PAGES } from "../settings-pages";
import { resolveSettingsAddress } from "./address";
import { EVERY_ITEM_SHOWN, pageSections, searchSectionsOfPages, sectionsOfPages } from "./page-sections";
import { settingsWorld } from "./find-world";

/** The made-up page below as if the kit drew its screen. */
const KIT = () => true;
const HAND = () => false;

const page = {
  screen: "organizations",
  sections: [
    { id: "photos", title: "Photos", items: [{ row: "organizations.photos", addresses: ["photo-row"] }] },
    { id: "about", items: [{ view: "sample", parts: [] }, { group: "More", items: [{ view: "inner", parts: [], addresses: ["inner-view"] }] }] },
  ],
} as unknown as Page<"organizations">;

test("a page lists its sections and their items' addresses, in page order, all open when every item is shown", () => {
  assert.deepEqual(pageSections(page, EVERY_ITEM_SHOWN, KIT), [{ id: "photos" }, { id: "photo-row" }, { id: "about" }, { id: "inner-view" }]);
});

test("a section and its addresses are hidden or unavailable as Kit's sectionState says, with its reason", () => {
  const hidden = pageSections(page, { shown: () => false, unavailable: () => null }, KIT);
  assert.deepEqual(hidden.slice(0, 2), [
    { id: "photos", hidden: true, reason: "Not shown now." },
    { id: "photo-row", hidden: true, reason: "Not shown now." },
  ]);
  assert.deepEqual(hidden.slice(2), [{ id: "about" }, { id: "inner-view" }], "views alone are always shown");
  const away = pageSections(page, { shown: () => true, unavailable: () => "Needs a GPU." }, KIT);
  assert.deepEqual(away[0], { id: "photos", unavailable: true, reason: "Needs a GPU." });
  // The resolver stops at the screen with that reason.
  const sections = sectionsOfPages({ ...PAGES, organizations: page }, () => ({ shown: () => true, unavailable: () => "Needs a GPU." }), KIT);
  assert.deepEqual(resolveSettingsAddress("#/settings/organizations/section/photos", sections, { accounts: [] }), { screen: "organizations", section: null, reason: "Needs a GPU." });
});

// Desk 2's T3: the trunk drew the old Alignment screen while Kit's page already named Plan choices, so the find box
// sent "Eagerness" to a heading the screen didn't have. A page counts only once the kit draws its screen.
test("a screen the kit doesn't draw gives only its placeholders: sections and addresses that draw nothing", () => {
  const hand = {
    screen: "organizations",
    sections: [
      { id: "photos", title: "Photos", items: [{ row: "organizations.photos", addresses: ["photo-row"] }] },
      { id: "limits", title: "Limits", items: [] },
      { id: "editor", items: [{ editor: "profile-editor", settings: ["profiles.helpers"], addresses: ["spec"] }] },
    ],
  } as unknown as Page<"organizations">;
  assert.deepEqual(pageSections(hand, EVERY_ITEM_SHOWN, HAND), [{ id: "limits" }, { id: "editor" }, { id: "spec" }], "a drawn row's section and address are left out");
  assert.deepEqual(pageSections(hand, EVERY_ITEM_SHOWN, KIT).map((s) => s.id), ["photos", "photo-row", "limits", "editor", "spec"]);
  assert.deepEqual(searchSectionsOfPages({ ...PAGES, organizations: hand }, EVERY_ITEM_SHOWN, HAND)("organizations"), [
    { id: "limits", title: "Limits", items: [] },
    { id: "editor", items: [] },
  ], "and it places no setting in a section");
  const links = sectionsOfPages({ ...PAGES, organizations: hand }, () => EVERY_ITEM_SHOWN, HAND);
  assert.equal(resolveSettingsAddress("#/settings/organizations/section/photos", links, { accounts: [] })?.section, null, "a link to it opens the screen");
  // Today's pages: the old screens' links all still resolve (Overseer's Limits, General's Server, Profiles' spec).
  for (const [screen, id] of [["overseer", "overseer-limits"], ["general", "server"], ["profiles", "spec"]] as const) {
    assert.ok(sectionsOfPages(PAGES)(screen).some((s) => s.id === id), `${screen}/${id}`);
  }
});

test("no screen's page names one address twice", () => {
  const all = sectionsOfPages(PAGES);
  for (const screen of SCREENS) {
    const ids = all(screen).map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `${screen}: ${ids.join(", ")}`);
  }
});

test("item 115: a section's when hides the section and its addresses; a view's when hides that view's ids; the find box follows both", () => {
  const at = (route: unknown) => settingsWorld({ values: { "public-links.route": route }, holds: {} }).world;
  const conditioned = {
    screen: "public-links",
    sections: [
      { id: "hosts-sending", title: "Hosts sending links here", when: { setting: "public-links.route", equals: "self" }, items: [{ view: "hosts", parts: [], addresses: ["hosts-view"] }] },
      {
        id: "through",
        title: "Through another computer",
        items: [{ view: "through", parts: [], actions: ["public-links.resync"], when: { setting: "public-links.route", equals: "via", variant: true } }],
      },
    ],
  } as unknown as Page<"public-links">;
  assert.deepEqual(pageSections(conditioned, at("quick"), KIT), [
    { id: "hosts-sending", hidden: true, reason: "Not shown now." },
    { id: "hosts-view", hidden: true, reason: "Not shown now." },
    { id: "through", hidden: true, reason: "Not shown now." },
  ], "a hidden section and its address are hidden; a section whose only view's condition fails is hidden too");
  assert.deepEqual(pageSections(conditioned, at("self"), KIT), [{ id: "hosts-sending" }, { id: "hosts-view" }, { id: "through", hidden: true, reason: "Not shown now." }]);
  assert.deepEqual(pageSections(conditioned, at({ via: { nodeId: "n" } }), KIT), [{ id: "hosts-sending", hidden: true, reason: "Not shown now." }, { id: "hosts-view", hidden: true, reason: "Not shown now." }, { id: "through" }]);
  const rows = searchSectionsOfPages({ ...PAGES, "public-links": conditioned }, at("quick"), KIT)("public-links");
  assert.deepEqual(rows.map((r) => ({ id: r.id, hidden: r.hidden ?? false })), [{ id: "hosts-sending", hidden: true }, { id: "through", hidden: true }]);
});

test("Alignment's reset action is placed in its section, so a find hit on it lands there (F1)", () => {
  const sections = searchSectionsOfPages(PAGES)("alignment");
  assert.deepEqual(sections.find((s) => s.id === "defaults"), { id: "defaults", items: ["alignment.reset"] }, JSON.stringify(sections));
});

test("the find box's sections carry each section's heading, the declarations it shows, and its state now", () => {
  const pages = { ...PAGES, organizations: page };
  assert.deepEqual(searchSectionsOfPages(pages, EVERY_ITEM_SHOWN, KIT)("organizations"), [
    { id: "photos", title: "Photos", items: ["organizations.photos"] },
    { id: "about", items: [] },
  ]);
  assert.deepEqual(searchSectionsOfPages(pages, { shown: () => false, unavailable: () => null }, KIT)("organizations")[0], { id: "photos", title: "Photos", items: ["organizations.photos"], hidden: true });
  assert.deepEqual(searchSectionsOfPages(pages, { shown: () => true, unavailable: () => "No." }, KIT)("organizations")[0], { id: "photos", title: "Photos", items: ["organizations.photos"], unavailable: true });
});
