// Run: pnpm test src/lib/settings-kit-section-where.test.ts
// Item 21: a section's or group's where tag, derived from the declarations through Frame's whereOf (never typed):
// the one place every declared item with a where agrees on, omitted when it equals the screen head's own place.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageItem } from "../../shared/settings-kit";
import type { Decl, Screen } from "../../shared/settings/declare";
import { declOf, settingsList } from "../../shared/settings/index";
import { SCREENS } from "../../shared/settings/declare";
import { screenScope } from "./settings/screen-scope";
import { whereOf } from "./settings/where-when";
import { sectionIds, sectionShape, sectionState } from "./settings-kit/section";
import { groupWhere, pageHeadWhere, sectionWhere, visibleWhere, whereForDecl } from "./settings-kit/section-where";
import "./settings-kit/all-declarations.test.helper";

const decls = (id: string): Decl | undefined => declOf(id);
const never = () => false;
const allSynced = () => true;
const item = (x: unknown) => x as PageItem<Screen>;
const sectionStateFor = (items: readonly PageItem<Screen>[], world: { shown: (id: string) => boolean; unavailable: () => string | null }) =>
  sectionState({ id: "x", items } as never, world);

test("item 21: a section's where is the one place every declared item with a where agrees on, else nothing", () => {
  // experimental.antigravity: web (This host, synced with "settings"); team-briefing / briefing-mode: team-briefing (This computer, never synced).
  assert.deepEqual(sectionWhere([item({ row: "experimental.antigravity" })], never, decls), { word: "This host", place: "host", synced: false });
  assert.deepEqual(sectionWhere([item({ row: "experimental.team-briefing" }), item({ row: "experimental.briefing-mode" })], never, decls), {
    word: "This computer",
    place: "computer",
    synced: false,
  });
  assert.equal(sectionWhere([item({ row: "experimental.antigravity" }), item({ row: "experimental.team-briefing" })], never, decls), undefined, "two places don't agree");
  // A probe fact that declares its where counts; one without is left out; no item with one answers nothing.
  assert.deepEqual(sectionWhere([item({ fact: "search.sources" })], never, decls), { word: "This host", place: "host", synced: false });
  assert.equal(sectionWhere([item({ fact: "accounts.claude-cli" })], never, decls), undefined);
  assert.deepEqual(sectionWhere([item({ fact: "accounts.claude-cli" }), item({ fact: "search.sources" })], never, decls), { word: "This host", place: "host", synced: false });
  // synced comes from the live answer: web syncs under "settings"; a store with no sync stays unsynced.
  assert.deepEqual(sectionWhere([item({ row: "experimental.antigravity" })], allSynced, decls), { word: "This host", place: "host", synced: true });
  assert.deepEqual(sectionWhere([item({ row: "experimental.antigravity" })], (c) => c === "logins", decls), { word: "This host", place: "host", synced: false });
  // An item with a store and one whose store isn't synced disagree on synced while syncing: no tag.
  assert.equal(
    sectionWhere([item({ row: "general.chat-homes" }), item({ row: "general.agent-cpu" })], allSynced, decls),
    undefined,
    "web is synced, agent-cpu is not",
  );
  assert.deepEqual(sectionWhere([item({ row: "general.chat-homes" }), item({ row: "general.agent-cpu" })], never, decls), { word: "This host", place: "host", synced: false });
});

test("item 21: a group's where counts its switch head and its body; a tag equal to the screen head's place is omitted", () => {
  assert.deepEqual(groupWhere("experimental.antigravity", [], never, decls), { word: "This host", place: "host", synced: false });
  assert.deepEqual(groupWhere("experimental.team-briefing", [item({ row: "experimental.briefing-mode" })], never, decls), {
    word: "This computer",
    place: "computer",
    synced: false,
  });
  assert.equal(groupWhere("experimental.team-briefing", [item({ row: "experimental.antigravity" })], never, decls), undefined, "the head and body disagree");
  assert.deepEqual(groupWhere(undefined, [item({ row: "experimental.antigravity" })], never, decls), { word: "This host", place: "host", synced: false });
  const head = (screen: Screen) => screenScope(screen, never, settingsList()).where;
  // Experimental mixes places: no head where, so its tags show. Search's head says This host, so a section saying the same adds nothing.
  assert.equal(head("experimental"), undefined);
  const host = { word: "This host", place: "host", synced: false } as const;
  assert.equal(visibleWhere(host, head("experimental")), host);
  assert.equal(head("search")?.place, "host");
  assert.equal(visibleWhere(host, head("search")), undefined);
  assert.deepEqual(visibleWhere({ word: "This computer", place: "computer", synced: false }, head("search")), { word: "This computer", place: "computer", synced: false });
  // Synced differently from the head's place: it still prints.
  assert.deepEqual(visibleWhere({ word: "This host", place: "host", synced: true }, host), { word: "This host", place: "host", synced: true });
  assert.equal(head("general"), undefined);
});

test("item 21: a { switch } group's head counts as one of the section's declared items, for its state, forms and the find box", () => {
  const items = [{ group: { switch: "experimental.team-briefing" }, items: [{ row: "experimental.briefing-mode" }] }] as unknown as PageItem<Screen>[];
  assert.deepEqual(sectionIds(items), ["experimental.team-briefing", "experimental.briefing-mode"]);
  assert.deepEqual(sectionShape({ id: "features", items } as never).items, [{ ids: ["experimental.team-briefing"] }, { ids: ["experimental.briefing-mode"] }]);
  // The section's state sees both: only the head shown keeps it, only the body shown keeps it, neither hides it.
  const world = (shown: readonly string[]) => ({ shown: (id: string) => shown.includes(id), unavailable: () => null });
  assert.deepEqual(sectionStateFor(items, world(["experimental.team-briefing"])), {});
  assert.deepEqual(sectionStateFor(items, world(["experimental.briefing-mode"])), {});
  assert.deepEqual(sectionStateFor(items, world([])), { hidden: { because: "Not shown now." } });
});

test("item 21: section-where reads each declaration's where exactly as Frame's whereOf does, and each screen head as screenScope does", () => {
  for (const d of settingsList()) {
    for (const syncing of [never, allSynced]) assert.deepEqual(whereForDecl(d, syncing), whereOf(d, syncing), d.id);
  }
  for (const screen of SCREENS) assert.deepEqual(pageHeadWhere(screen, never, settingsList()), screenScope(screen, never, settingsList()).where, screen);
});
