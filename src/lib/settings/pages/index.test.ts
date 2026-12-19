// The page list is design J's five groups of the 22 screens, in J's order (Keyboard the 22nd, under
// Personal settings after Themes), every screen named by SETTINGS_TAB_LABEL and equal to the dialog's tabs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { SCREENS } from "../../../../shared/settings/declare";
import { SETTINGS_TAB_LABEL, SETTINGS_TABS } from "../../settings-nav";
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

test("every SCREENS id is placed exactly once, by its own file, and the dialog's tabs are the same 22 screens", () => {
  const ids = PAGES.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "no screen is placed twice");
  for (const id of SCREENS) assert.equal(ids.filter((x) => x === id).length, 1, `${id} is placed exactly once`);
  assert.deepEqual([...ids].sort(), [...SCREENS].sort(), "the list is SCREENS");
  // The nav's tab ids (which open the dialog) and the dialog's own TABS hold these same 22 screens.
  assert.deepEqual([...ids].sort(), [...SETTINGS_TABS].sort(), "the list is SETTINGS_TABS");
  const dialog = readFileSync(new URL("../../../components/SettingsDialog.tsx", import.meta.url), "utf8");
  const tabIds = [...dialog.matchAll(/\{ id: "([a-z-]+)", label: "[^"]+", icon: "[a-z-]+" as const \}/g)].map((m) => m[1]);
  assert.deepEqual([...tabIds].sort(), [...ids].sort(), "the list is the dialog's tabs");
  for (const p of PAGES) assert.equal(PAGES_BY_ID[p.id], p, `${p.id} is in PAGES_BY_ID`);
  assert.equal(pageOf("organizations"), PAGES_BY_ID.organizations);
  assert.equal(pageOf("nope" as never), undefined);
});

test("every title is the screen's own name in the one name table, never a copy", () => {
  for (const p of PAGES) assert.equal(p.title, SETTINGS_TAB_LABEL[p.id], p.id);
  assert.equal(new Set(PAGES.map((p) => p.title)).size, 22, "22 distinct names");
  // organizations answers to its old name too; its title follows the name table's rename.
  assert.deepEqual(pageOf("organizations")?.aliases, ["Organizations"]);
  assert.equal(pageOf("organizations")?.title, SETTINGS_TAB_LABEL.organizations);
});

test("every screen keeps a typed sections list for its screen brief, section ids unique per screen", () => {
  for (const p of PAGES) {
    assert.ok(Array.isArray(p.sections), `${p.id} has a sections list`);
    const ids = p.sections.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `${p.id}: a section id is listed twice`);
    for (const s of p.sections) {
      assert.match(s.id, /^[a-z][a-z0-9-]*$/, `${p.id}/${s.id} is an address part`);
      assert.ok(s.title.trim(), `${p.id}/${s.id} has a title`);
      assert.ok(Array.isArray(s.items), `${p.id}/${s.id} has an items list`);
      if (s.hidden) assert.ok(s.hidden.because.trim(), `${p.id}/${s.id}: hidden says why`);
      if (s.unavailable) assert.ok(s.unavailable.because.trim(), `${p.id}/${s.id}: unavailable says why`);
    }
  }
});

test("today's three deep-link sections are seeded under their address ids, with their headings", () => {
  const seeded = (id: "general" | "overseer" | "profiles") => pageOf(id)!.sections.map((s) => [s.id, s.title]);
  assert.deepEqual(seeded("general"), [["server", "Server · this machine"]]);
  assert.deepEqual(seeded("overseer"), [["overseer-limits", "Limits"]]);
  assert.deepEqual(seeded("profiles"), [["spec", "Spec writer"]]);
});
