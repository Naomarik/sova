// The reads scan's own rules (read-point-picks.test.helper.ts): every local name an import binds is scanned — its
// own name and each `as` alias, both when the import takes the reader twice (`{ x, x as y }`) — so a setting read
// through an alias is never hidden by a call under the own name. A local name never called, a reader no import
// clause in the text binds (a snippet), and the whole module taken are read whole. Test-side only.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { localNamesOf, readsThrough, usesOf, type Use } from "./read-point-picks.test.helper";

type Id = "x.a" | "x.b";
/** One reader `x`, whose answer reads `x.a` or `x.b` by field, or both whole. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  x: (u) => ("whole" in u ? ["x.a", "x.b"] : u.field === "a" || u.field === "x.a" ? ["x.a"] : u.field === "b" || u.field === "x.b" ? ["x.b"] : []),
};
const through = (text: string, taken: readonly string[] = ["x"]) => readsThrough(text, READERS, taken);

describe("the reads scan follows every local name an import binds", () => {
  test("the own name alone, and an alias alone", () => {
    assert.deepEqual(through('import { x } from "./m";\nconst a = x().a;'), ["x.a"]);
    assert.deepEqual(through('import { x as y } from "./m";\nconst b = y().b;'), ["x.b"]);
    assert.deepEqual(localNamesOf('import { x as y } from "./m";', "x"), ["y"], "the alias is a local name the import binds");
  });

  test("both at once: { x, x as y } reads what each local name takes", () => {
    const text = 'import { x, x as y } from "./m";\nconst a = x().a;\nconst b = y().b;';
    assert.deepEqual(localNamesOf(text, "x"), ["x", "y"]);
    assert.deepEqual(through(text), ["x.a", "x.b"], "the alias's setting is read beside the own name's, not hidden by it");
    assert.deepEqual(through('import { x, x as y } from "./m";\nconst a = x().a;'), ["x.a", "x.b"], "an alias bound but never called is read whole");
  });

  test("a multi-line clause with a type-only name beside the alias", () => {
    const text = 'import {\n  type Other,\n  x as y,\n} from "./m";\nconst b = y().b;';
    assert.deepEqual(localNamesOf(text, "x"), ["y"]);
    assert.deepEqual(through(text), ["x.b"]);
  });

  test("a snippet with no import clause, and the whole module taken", () => {
    assert.deepEqual(through("const a = x().a;"), ["x.a"], "a reader no import clause binds is scanned under its own name");
    assert.deepEqual(through('import * as m from "./m";\nconst a = m.x().a;', ["*"]), ["x.a", "x.b"], "the whole module is read whole");
    assert.deepEqual(through('import "./m";', ["*"]), ["x.a", "x.b"], "a bare import is read whole");
  });

  test("a module that takes no reader of the owner is not scanned", () => {
    assert.deepEqual(through('import { x } from "./m";\nconst a = x().a;', []), []);
    assert.deepEqual(through('import { other } from "./m";\nconst a = other().a;', []), [], "another module's import of the same name is not the owner's");
  });

  test("the three forms that used to read as nothing: a destructuring default, a quoted key, an alias beside a call", () => {
    assert.deepEqual(usesOf("const { a = null, b: c = 1 } = x();", "x"), [{ field: "a" }, { field: "b" }], "a destructuring with a default names the field");
    assert.deepEqual(usesOf('const { "x.a": s } = x();', "x"), [{ field: "x.a" }], "a quoted key drops its quotes");
    assert.deepEqual(usesOf('const { "x.a" = null } = x();', "x"), [{ field: "x.a" }], "a quoted key with a default too");
    assert.deepEqual(through('import { x } from "./m";\nconst a = x().a;\nconst d = x;\nd().b;'), ["x.a", "x.b"], "a local alias beside a real call reads the whole answer");
    assert.deepEqual(through('import { x } from "./m";\nconst a = x().a;\nfunction f(g = x) { return g().b; }'), ["x.a", "x.b"], "handed on as a default parameter beside a real call reads the whole answer");
    assert.deepEqual(through('import { x } from "./m";\nexport { x };\nconst a = x().a;'), ["x.a"], "an import or export list alone is no use handed on");
  });

  test("usesOf reads a call's field, an index, a destructuring, and ignores another object's method", () => {
    assert.deepEqual(usesOf("const a = x().a;", "x"), [{ field: "a" }]);
    assert.deepEqual(usesOf('const a = x()["x.a"];', "x"), [{ field: "x.a" }]);
    assert.deepEqual(usesOf("const { a, b: c } = x();", "x"), [{ field: "a" }, { field: "b" }]);
    assert.deepEqual(usesOf("const r = x();", "x"), [{ whole: true }]);
    assert.deepEqual(usesOf("obj.x(a);", "x"), []);
    assert.deepEqual(usesOf("function x() { return 1; }", "x"), [], "a definition is no call");
  });

  test("F1: a destructuring's default and quoted key are the key, not part of it", () => {
    assert.deepEqual(usesOf("const { a = null, b: c = 1 } = x();", "x"), [{ field: "a" }, { field: "b" }]);
    assert.deepEqual(usesOf('const { "x.a": a } = x();', "x"), [{ field: "x.a" }]);
    assert.deepEqual(usesOf("const { ...rest } = x();", "x"), [{ whole: true }]);
    assert.deepEqual(through('const { a = null } = x();'), ["x.a"]);
    assert.deepEqual(through('const { "x.b": b } = x();'), ["x.b"]);
  });

  test("F1: a local name named without a call beside a real call is read whole", () => {
    assert.deepEqual(through('const a = x().a;\nconst d = x;\nd().b;'), ["x.a", "x.b"], "the handed-on copy is read whole beside the call");
    assert.deepEqual(through('import { x as y } from "./m";\nconst a = y().a;\nconst d = y;'), ["x.a", "x.b"], "the alias handed on is read whole too");
    assert.deepEqual(through('import { x } from "./m";\nconst a = x().a;\nexport { x };'), ["x.a"], "an export list alone is no use handed on");
    assert.deepEqual(through('import { x } from "./m";\nconst a = x().a;'), ["x.a"], "a plain call is not read whole");
  });

  test("deep: a property chain is one dotted field; a bracketed id stops the chain", () => {
    const readers: Record<string, (use: Use) => readonly Id[]> = {
      x: (u) => ("whole" in u ? ["x.a", "x.b"] : u.field === "a.b" ? ["x.b"] : u.field === "a" ? ["x.a"] : []),
    };
    assert.deepEqual(usesOf("const v = x().a.b;", "x", true), [{ field: "a.b" }]);
    assert.deepEqual(usesOf('const v = x()["x.a"].value;', "x", true), [{ field: "x.a" }]);
    assert.deepEqual(readsThrough("const v = x().a.b;", readers, ["x"], { deep: true }), ["x.b"]);
    assert.deepEqual(readsThrough("const v = x()?.a?.b;", readers, ["x"], { deep: true }), ["x.b"]);
  });
});
