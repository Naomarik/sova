// A screen's head words: said once only when every setting the screen draws shares them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { SCREENS, isSetting, type Screen } from "../../../shared/settings/declare";
import type { Page } from "../../../shared/settings-kit";
import { settingsList } from "../../../shared/settings/index";
import { PAGES as KIT_PAGES } from "../settings-pages";
import { sectionIds } from "../settings-kit/section";
import { KIT_DRAWN } from "./kit-drawn";
import { headSettings, placedSettings, screenScope, type DrawnScope } from "./screen-scope";
import { SAVE_WORDS, saveWord, whereOf } from "./where-when";

const off = () => false;

test("a screen's head names a place or a save word exactly when every one of its settings shares it", () => {
  for (const screen of SCREENS) {
    const own = headSettings(screen, settingsList());
    const scope = screenScope(screen, off, settingsList());
    const words = new Set(own.map((d) => whereOf(d, off)?.word ?? "(none)"));
    const saves = new Set(own.map(saveWord));
    assert.equal(!!scope.where, own.length > 0 && words.size === 1 && !words.has("(none)"), `${screen}: where`);
    if (scope.where) assert.ok(words.has(scope.where.word), `${screen}: the where word is its settings' own`);
    assert.equal(!!scope.save, own.length > 0 && saves.size === 1, `${screen}: save`);
    if (scope.save) assert.ok(saves.has(scope.save), `${screen}: the save word is its settings' own`);
  }
});

test("the head speaks only for settings a screen draws: its buttons and facts never decide it, nor a hidden or unplaced setting", () => {
  for (const screen of SCREENS) {
    const all = settingsList().filter((d) => d.id.startsWith(`${screen}.`) && isSetting(d));
    assert.deepEqual(
      headSettings(screen, settingsList()).map((d) => d.id),
      all.filter((d) => d.visibleWhen === undefined).map((d) => d.id),
      screen,
    );
  }
  // A screen the kit draws hands its page's placed set over: only the placed settings that are shown count.
  const placed = new Set(["alignment.eagerness", "alignment.visuals"]);
  assert.deepEqual(headSettings("alignment", settingsList(), { placed }).map((d) => d.id), ["alignment.eagerness", "alignment.visuals"]);
  // A screen the kit doesn't draw yet hands none: its declared settings stand (less the hidden ones).
  assert.deepEqual(
    headSettings("general", settingsList(), {}).map((d) => d.id),
    settingsList().filter((d) => d.id.startsWith("general.") && isSetting(d) && d.visibleWhen === undefined).map((d) => d.id),
  );
});

test("no settings, no head words; what two settings share is said, what they don't isn't", () => {
  assert.deepEqual(screenScope("general", off, []), {});
  // Drawn settings of a screen drawn by hand: unconditional ones (a hidden one never decides the head, FR-8).
  const sets = settingsList().filter((d) => isSetting(d) && d.visibleWhen === undefined);
  const on = (d: (typeof sets)[number], n: number) => ({ ...d, id: `general.pair-${n}` });
  const word = (d: (typeof sets)[number]) => whereOf(d, off)?.word;
  // One place, two save kinds: the place only.
  const a = sets.find((x) => sets.some((y) => word(y) === word(x) && word(x) && saveWord(y) !== saveWord(x)))!;
  const b = sets.find((y) => word(y) === word(a) && saveWord(y) !== saveWord(a))!;
  assert.deepEqual(screenScope("general", off, [on(a, 1), on(b, 2)]), { where: whereOf(a, off) });
  // Two places, one save kind: the save word only.
  const c = sets.find((x) => sets.some((y) => word(y) !== word(x) && word(x) && word(y) && saveWord(y) === saveWord(x)))!;
  const d = sets.find((y) => word(y) !== word(c) && word(y) && saveWord(y) === saveWord(c))!;
  assert.deepEqual(screenScope("general", off, [on(c, 1), on(d, 2)]), { save: saveWord(c) });
});

test("FR-8: a hidden immediate setting never drops the save word the drawn staged settings share", () => {
  const sets = settingsList().filter((d) => isSetting(d) && !d.visibleWhen && !d.setElsewhere);
  const staged = sets.find((d) => saveWord(d) === SAVE_WORDS.staged && whereOf(d, off))!;
  type Extra = { save?: "immediate"; visibleWhen?: { setting: string; equals: unknown; because: string } };
  const twin = (id: string, extra: Extra = {}) => ({ ...staged, id, ...extra }) as unknown as typeof staged;
  const drawn = [twin("general.drawn-a"), twin("general.drawn-b")];
  const placed = new Set(["general.drawn-a", "general.drawn-b"]);
  // 1. Hidden by its own condition (visibleWhen): with no world known an unknown condition reads as not shown (Find's
  //    rule with no facts), so the immediate setting is left out and the drawn staged settings keep their word.
  const conditional = twin("general.conditional", { save: "immediate", visibleWhen: { setting: "general.drawn-a", equals: true, because: "Turn it on first." } });
  assert.equal(screenScope("general", off, [...drawn, conditional]).save, "Applies when you save");
  // The injected world decides instead of the mere presence of a condition: shown, it counts; hidden, it doesn't.
  const allShown: DrawnScope = { shown: () => true };
  const hiddenOne: DrawnScope = { shown: (id) => id !== "general.conditional" };
  assert.deepEqual(screenScope("general", off, [...drawn, conditional], allShown), { where: whereOf(staged, off) });
  assert.equal(screenScope("general", off, [...drawn, conditional], hiddenOne).save, "Applies when you save");
  // 2. Not placed on the screen's page: left out when the page's placed set is handed over (a screen the kit draws);
  //    a screen still drawn by hand hands none and counts the settings it declares.
  const unplaced = twin("general.unplaced", { save: "immediate" });
  assert.equal(screenScope("general", off, [...drawn, unplaced], { placed }).save, "Applies when you save");
  assert.equal(screenScope("general", off, [...drawn, unplaced]).save, undefined, "no placed set: declared settings count");
  // A placed immediate setting still removes the word; and a hidden conditional placed setting counts only while shown.
  assert.equal(screenScope("general", off, [...drawn, unplaced], { placed: new Set([...placed, "general.unplaced"]), shown: () => true }).save, undefined);
  assert.equal(screenScope("general", off, [...drawn, conditional], { placed: new Set([...placed, "general.conditional"]), shown: () => true }).save, undefined);
  assert.equal(screenScope("general", off, [...drawn, conditional], { placed, shown: () => true }).save, "Applies when you save");
  // 3. The where tag follows the same rule: a hidden immediate setting in another place drops no tag either.
  const otherPlace = sets.find((d) => whereOf(d, off)?.word !== whereOf(staged, off)?.word)!;
  const conditionalOther = { ...otherPlace, id: "general.conditional-place", visibleWhen: { setting: "general.drawn-a", equals: true, because: "Turn it on first." } } as unknown as typeof staged;
  assert.deepEqual(screenScope("general", off, [...drawn, conditionalOther]), { where: whereOf(staged, off), save: "Applies when you save" });
  assert.equal(screenScope("general", off, [staged, otherPlace]).where, undefined, "two places at the head only when both are drawn");
  // 4. setElsewhere alone is not what the head reads: a declaration set outside Settings that the screen still draws
  //    (Summaries' line model is set elsewhere only for its limits) counts, so its place still decides the head.
  const setElsewhere = { ...staged, id: "general.set-elsewhere", save: "immediate", setElsewhere: { where: "a chat's own card", by: ["server/example.ts"] } } as unknown as typeof staged;
  assert.equal(screenScope("general", off, [staged, setElsewhere]).save, undefined, "drawn and set elsewhere still counts");
});

test("FR-8: Overseer's head says This host and Applies when you save once its page places its settings", () => {
  // The rule test the Overseer review asks for: its hidden immediate memory setting (set in the Overseer chat) is not
  // on its page, so the drawn staged settings give This host + Applies when you save (once the kit draws Overseer and
  // its entry hands the page's placed set over, as screens.tsx does).
  const overseer = settingsList().filter((d) => d.id.startsWith("overseer."));
  const placed = new Set(overseer.filter((d) => isSetting(d) && d.id !== "overseer.memory").map((d) => d.id));
  const memory = overseer.find((d) => d.id === "overseer.memory");
  assert.ok(memory && isSetting(memory) && memory.save === "immediate" && memory.setElsewhere, "overseer.memory is immediate and set elsewhere");
  assert.deepEqual(screenScope("overseer", off, overseer, { placed }), { where: { word: "This host", place: "host", synced: false }, save: "Applies when you save" });
  // Drawn by hand (no placed set handed over), today's behaviour stands: the immediate memory setting decides the head.
  assert.deepEqual(screenScope("overseer", off, overseer), { where: { word: "This host", place: "host", synced: false } });
});

test("FR-8: placedSettings is the settings Kit's sectionIds places on every page, and only a kit-drawn screen's entry hands it over", () => {
  const decls = settingsList();
  for (const screen of SCREENS) {
    const page = KIT_PAGES[screen] as Page<Screen>;
    const kit = new Set(
      sectionIds(page.sections.flatMap((s) => s.items)).filter((id) => {
        const d = decls.find((x) => x.id === id);
        return !!d && isSetting(d);
      }),
    );
    assert.deepEqual([...placedSettings(page)].sort(), [...kit].sort(), screen);
  }
  // The frame's screen-chunk table loads a kit-drawn screen's page and hands the page's placed set over only while the
  // kit draws that screen: a hand-drawn screen's page is placeholders, and handing it over would say it places
  // nothing. Read from the table's syntax tree: each entry imports its own page, and its spread `placed` is guarded
  // by kitDraws("<screen>") over placedSettings(p.PAGE).
  const table = new URL("../../components/settings/screens.tsx", import.meta.url);
  const source = ts.createSourceFile(table.pathname, readFileSync(table, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let entries: ts.ObjectLiteralExpression | undefined;
  const findTable = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === "SCREEN_CHUNKS" && node.initializer && ts.isObjectLiteralExpression(node.initializer)) entries = node.initializer;
    if (!entries) ts.forEachChild(node, findTable);
  };
  findTable(source);
  assert.ok(entries, "screens.tsx has its SCREEN_CHUNKS table");
  const entryOf = (screen: Screen): ts.Node => {
    for (const p of entries!.properties) {
      if (!ts.isPropertyAssignment(p)) continue;
      const name = ts.isStringLiteralLike(p.name) ? p.name.text : ts.isIdentifier(p.name) ? p.name.text : undefined;
      if (name === screen) {
        const init = ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer) ? p.initializer.body : p.initializer;
        return init;
      }
    }
    assert.fail(`${screen}: no entry in SCREEN_CHUNKS`);
  };
  for (const screen of SCREENS) {
    const entry = entryOf(screen);
    let loadsPage = false;
    let kitDrawsPlaced = false;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text.endsWith(`settings-pages/${screen}`))
        loadsPage = true;
      const unparenthesized = ts.isParenthesizedExpression(node) ? node.expression : null;
      const spread = ts.isSpreadAssignment(node) ? node : null;
      const expr = spread ? (ts.isParenthesizedExpression(spread.expression) ? spread.expression.expression : spread.expression) : unparenthesized;
      if (
        spread &&
        expr &&
        ts.isConditionalExpression(expr) &&
        ts.isCallExpression(expr.condition) &&
        ts.isIdentifier(expr.condition.expression) &&
        expr.condition.expression.text === "kitDraws" &&
        expr.condition.arguments[0] &&
        ts.isStringLiteralLike(expr.condition.arguments[0]) &&
        expr.condition.arguments[0].text === screen &&
        ts.isObjectLiteralExpression(expr.whenTrue) &&
        expr.whenTrue.properties.some(
          (p) =>
            ts.isPropertyAssignment(p) &&
            ts.isIdentifier(p.name) &&
            p.name.text === "placed" &&
            ts.isCallExpression(p.initializer) &&
            ts.isIdentifier(p.initializer.expression) &&
            p.initializer.expression.text === "placedSettings",
        )
      )
        kitDrawsPlaced = true;
      ts.forEachChild(node, visit);
    };
    visit(entry);
    if (KIT_DRAWN.has(screen)) assert.ok(loadsPage, `${screen} is kit-drawn: its entry in screens.tsx must load its page for the head's placed set`);
    assert.ok(kitDrawsPlaced, `${screen}: its entry hands the page's placed set over only while kitDraws("${screen}") is true`);
  }
});
