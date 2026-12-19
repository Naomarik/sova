// A screen's head words: said once only when every setting on the screen shares them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SCREENS, isSetting } from "../../../shared/settings/declare";
import { settingsList } from "../../../shared/settings/index";
import { headSettings, screenScope } from "./screen-scope";
import { saveWord, whereOf } from "./where-when";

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

test("the head speaks only for settings: a screen's buttons and facts never decide it", () => {
  for (const screen of SCREENS) {
    const all = settingsList().filter((d) => d.id.startsWith(`${screen}.`));
    assert.deepEqual(
      headSettings(screen, settingsList()).map((d) => d.id),
      all.filter(isSetting).map((d) => d.id),
      screen,
    );
  }
});

test("no settings, no head words; what two settings share is said, what they don't isn't", () => {
  assert.deepEqual(screenScope("general", off, []), {});
  const sets = settingsList().filter(isSetting);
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
