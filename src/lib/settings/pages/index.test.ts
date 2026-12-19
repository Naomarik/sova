// The page list is design J's five groups of the 22 screens, in J's order (Keyboard the 22nd, under
// Personal settings after Themes); each screen carries only its id, old names, name from the one table
// (shared/settings-screen-names.ts) and group. Sections are not Frame's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCREENS, type Screen } from "../../../../shared/settings/declare";
import { SETTINGS_TABS } from "../../../../shared/settings-screen-names";
import { PAGE_GROUPS, PAGES, PAGES_BY_ID, pageOf, pagesInGroup } from "./index";

const EXPECTED = [
  ["Personal settings", "Personal", ["general", "themes", "keyboard", "notifications", "voice"]],
  ["Models and access", "Models", ["accounts", "models", "profiles"]],
  ["Agent behavior", "Agents", ["alignment", "overseer", "decisions", "summaries", "memory"]],
  ["Tools and services", "Tools", ["extensions", "mcp-servers", "search", "experimental"]],
  ["Projects and sharing", "Projects", ["merge-queue", "organizations", "mesh", "public-links", "outreach"]],
] as const;

test("the page list is J's five groups, in order, with the 22 screens in their places", () => {
  assert.deepEqual(
    PAGE_GROUPS.map((g) => [g.label, g.short, [...g.screens]]),
    EXPECTED,
  );
  assert.equal(PAGES.length, 22, "22 screens");
  assert.deepEqual(
    PAGES.map((p) => p.id),
    EXPECTED.flatMap((g) => g[2]),
    "the rail order is the groups' order",
  );
  for (const [i, g] of EXPECTED.entries()) {
    const group = PAGE_GROUPS[i]!;
    assert.deepEqual(
      pagesInGroup(group.id).map((p) => p.id),
      [...g[2]],
      `${g[0]}: its screens in order`,
    );
  }
});

test("the groups place every screen exactly once, by its own file, and the tabs are those same 22 screens", () => {
  const placed = PAGE_GROUPS.flatMap((g) => g.screens);
  assert.equal(placed.length, 22, "the groups place 22 screens");
  assert.equal(new Set(placed).size, placed.length, "no screen is placed twice in the groups");
  assert.deepEqual([...placed].sort(), [...SCREENS].sort(), "the groups place exactly SCREENS");
  for (const id of SCREENS) {
    const p = pageOf(id);
    assert.ok(p, `${id} has a page`);
    assert.equal(p.id, id, `${id}'s own file names itself ${id}`);
    assert.equal(PAGES.filter((x) => x.id === id).length, 1, `${id} is placed once`);
  }
  const ids = PAGES.map((p) => p.id);
  assert.deepEqual([...ids].sort(), [...SETTINGS_TABS].sort(), "the list is SETTINGS_TABS");
  for (const p of PAGES) assert.equal(PAGES_BY_ID[p.id], p, `${p.id} is in PAGES_BY_ID`);
  assert.equal(pageOf("organizations"), PAGES_BY_ID.organizations);
  assert.equal(pageOf("nope" as never), undefined);
});

test("each screen carries its name from the one table and no sections of its own", () => {
  const title = (id: Screen) => pageOf(id)!.title;
  assert.equal(title("general"), "General");
  assert.equal(title("mcp-servers"), "MCP Servers");
  assert.equal(title("organizations"), "Hand-off defaults");
  assert.equal(title("merge-queue"), "Merge Queue");
  assert.equal(title("public-links"), "Public links");
  assert.equal(new Set(PAGES.map((p) => p.title)).size, 22, "22 distinct names");
  // organizations answers to its old name too.
  assert.deepEqual(pageOf("organizations")?.aliases, ["Organizations"]);
  // A second source of sections never lives on Frame's pages: sections come from the screen pages.
  for (const p of PAGES) assert.ok(!("sections" in p), `${p.id} carries no sections`);
});
