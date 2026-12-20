// Run: pnpm test -- src/lib/settings-kit-item-ids.test.ts
// Item 172: every PageItem kind names its ids through ONE shared itemIdsOf (src/lib/settings-kit/section.ts), used by
// section.ts's sectionIds, find-table-source's placedFacts and R2's drawnRows:
// - Kit 69: a modelThinking item names its model and thinking settings (section placement and R2 drawn rows);
// - Kit 71: a row names the facts its copy.after slot draws (RowItem.facts), placed by the find table and checked both
//   ways by R1 (a drawn after-fact must be declared; a declared one must be drawn);
// - an exhaustive check over the PageItem union (below) fails typecheck when a new kind is added without naming its ids.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { Page, PageItem, Pages } from "../../shared/settings-kit";
import type { Screen } from "../../shared/settings/declare";
import { itemIdsOf, sectionIds } from "./settings-kit/section";
import { placedFacts } from "./settings/find-table-source";
import { drawnRows } from "./settings-kit/r2.test.helper";
import { declaredDrawnProblems } from "./settings-kit/r1.test.helper";
import "./settings-kit/all-declarations.test.helper";

// Every kind of the PageItem union, by its distinguishing key. If a member of PageItem carries a key outside this
// list (a new kind), MissingKinds is that member, not never, and the type of EVERY_KIND_CAUGHT fails typecheck.
type PageItemKinds = "row" | "modelThinking" | "fact" | "button" | "editor" | "group" | "reset" | "view";
type Caught = Extract<PageItem<Screen>, Partial<Record<PageItemKinds, unknown>>>;
type MissingKinds = Exclude<PageItem<Screen>, Caught>;
const EVERY_KIND_CAUGHT: [MissingKinds] extends [never] ? true : never = true;
void EVERY_KIND_CAUGHT;

const pageOf = (items: readonly unknown[], screen: Screen = "summaries"): Page<Screen> => ({ screen, sections: [{ id: "x", items }] }) as unknown as Page<Screen>;

test("item 172: the shared itemIdsOf names every PageItem kind's ids — a row and its after facts, a modelThinking picker's model and thinking, fact, button, editor, view, reset — and sectionIds walks groups", () => {
  assert.deepEqual(itemIdsOf({ row: "summaries.titles-fallback" } as never), ["summaries.titles-fallback"]);
  assert.deepEqual(
    itemIdsOf({ row: "summaries.titles-fallback", facts: ["summaries.long-titles"] } as never),
    ["summaries.titles-fallback", "summaries.long-titles"],
    "a row's declared after facts follow its setting",
  );
  assert.deepEqual(
    itemIdsOf({ modelThinking: { model: "overseer.model", thinking: "overseer.thinking" } } as never),
    ["overseer.model", "overseer.thinking"],
    "a modelThinking picker names both its model and thinking settings",
  );
  assert.deepEqual(itemIdsOf({ fact: "summaries.long-titles" } as never), ["summaries.long-titles"]);
  assert.deepEqual(itemIdsOf({ button: "summaries.shorten-titles" } as never), ["summaries.shorten-titles"]);
  assert.deepEqual(
    itemIdsOf({ editor: "e", settings: ["summaries.titles-primary"], actions: ["summaries.shorten-titles"], facts: ["summaries.long-titles"] } as never),
    ["summaries.titles-primary", "summaries.shorten-titles", "summaries.long-titles"],
    "an editor names its settings, actions and facts",
  );
  assert.deepEqual(
    itemIdsOf({ view: "v", parts: [], facts: ["summaries.long-titles"], actions: ["summaries.shorten-titles"] } as never),
    ["summaries.long-titles", "summaries.shorten-titles"],
    "a view names its facts and actions",
  );
  assert.deepEqual(itemIdsOf({ reset: ["summaries.titles-fallback"], label: "Reset", part: "summaries.shorten-titles" } as never), ["summaries.shorten-titles"], "a reset names its own declared action");
  // Groups are containers: sectionIds walks their body and names a { switch } group's switch head.
  assert.deepEqual(
    sectionIds([
      { group: "G", items: [{ row: "summaries.titles-fallback", facts: ["summaries.long-titles"] }] } as never,
      { group: { switch: "summaries.titles-on" }, items: [] } as never,
      { modelThinking: { model: "overseer.model", thinking: "overseer.thinking" } } as never,
    ]),
    ["summaries.titles-fallback", "summaries.long-titles", "summaries.titles-on", "overseer.model", "overseer.thinking"],
    "sectionIds names a row's after facts, a switch group's head and a modelThinking picker's two settings",
  );
});

test("item 172: find-table placedFacts sees a row's declared after fact and a modelThinking picker's settings are placed; one shared itemIdsOf feeds section.ts, find-table-source and R2 drawnRows", () => {
  const pages = { summaries: pageOf([{ row: "summaries.titles-fallback", facts: ["summaries.long-titles"] }]) } as unknown as Pages;
  assert.ok(placedFacts(pages).has("summaries.long-titles"), "a fact a row's after slot declares is a placed fact");
  assert.deepEqual([...placedFacts(pages)].sort(), ["summaries.long-titles"]);
  assert.deepEqual(
    sectionIds(pageOf([{ modelThinking: { model: "overseer.model", thinking: "overseer.thinking" } }], "overseer").sections[0]!.items),
    ["overseer.model", "overseer.thinking"],
    "the find table's sections place both settings a modelThinking item draws",
  );
  const src = (rel: string) => readFileSync(join(import.meta.dirname, "..", "..", rel), "utf8");
  assert.match(src("src/lib/settings-kit/section.ts"), /export function itemIdsOf/, "section.ts exports the one shared itemIdsOf");
  assert.match(src("src/lib/settings/find-table-source.ts"), /import \{[^}]*\bitemIdsOf\b[^}]*\} from "\.\.\/settings-kit\/section"/, "find-table-source uses the shared itemIdsOf");
  assert.match(src("src/lib/settings-kit/r2.test.helper.ts"), /import \{[^}]*\bitemIdsOf\b[^}]*\} from "\.\/section"/, "R2's helper uses the shared itemIdsOf");
});

test("item 172: R2's drawnRows names a modelThinking item's two settings through the shared itemIdsOf", () => {
  const page = pageOf([{ modelThinking: { model: "overseer.model", thinking: "overseer.thinking" } }, { row: "summaries.titles-fallback" }], "overseer");
  assert.deepEqual(
    [...drawnRows(page)].sort(),
    ["overseer.model", "overseer.thinking", "summaries.titles-fallback"],
    "a modelThinking item's model and thinking are settings the page draws as rows (so their forms are required and generated)",
  );
});

test("item 172: R1 checks a row's declared after facts both ways: a declared fact must be drawn inside the row's mark, and a fact drawn there must be declared", () => {
  const declared = pageOf([{ row: "summaries.titles-fallback", facts: ["summaries.long-titles"] }]);
  const rowWith = '<fieldset class="field picker row-model" data-item="summaries.titles-fallback"><legend class="field-label">Fallback</legend><span data-item="summaries.long-titles">12 long titles</span></fieldset>';
  const rowWithout = '<fieldset class="field picker row-model" data-item="summaries.titles-fallback"><legend class="field-label">Fallback</legend></fieldset>';
  assert.deepEqual(declaredDrawnProblems("summaries", declared.sections[0]!.items, [rowWith]), [], "the declared after fact is drawn inside the row's mark");
  assert.deepEqual(declaredDrawnProblems("summaries", declared.sections[0]!.items, [rowWithout]), [
    "row summaries.titles-fallback: declares fact summaries.long-titles, whose mark isn't drawn inside it in any state",
  ]);
  const undeclared = pageOf([{ row: "summaries.titles-fallback" }]);
  assert.deepEqual(declaredDrawnProblems("summaries", undeclared.sections[0]!.items, [rowWith]), [
    "row summaries.titles-fallback: draws fact summaries.long-titles, which it doesn't declare (facts)",
  ]);
  assert.deepEqual(declaredDrawnProblems("summaries", undeclared.sections[0]!.items, [rowWithout]), [], "nothing declared, nothing drawn");
});
