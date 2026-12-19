// The find box's keys (desk 2's X2/X3 and the empty-Enter point): the rule over its edges.
import assert from "node:assert/strict";
import { test } from "node:test";
import { enterRow, findKey } from "./find-keys";

const input = (type?: string) => ({ tagName: "INPUT", ...(type ? { type } : {}) });

test("`/` opens the box from anything but where the user is typing, and never while it is open", () => {
  for (const target of [input("checkbox"), input("radio"), input("button"), { tagName: "BUTTON" }, { tagName: "DIV" }, null]) {
    assert.equal(findKey({ key: "/", target }, false), "open", JSON.stringify(target));
  }
  for (const target of [input(), input("text"), input("search"), input("number"), { tagName: "TEXTAREA" }, { tagName: "DIV", isContentEditable: true }]) {
    assert.equal(findKey({ key: "/", target }, false), null, JSON.stringify(target));
  }
  assert.equal(findKey({ key: "/", target: input("checkbox") }, true), null);
  for (const mod of ["ctrlKey", "metaKey", "altKey"] as const) assert.equal(findKey({ key: "/", [mod]: true, target: null }, false), null, mod);
});

test("Esc closes the open box from anywhere in the dialog, and leaves a closed one to the dialog", () => {
  for (const target of [input(), input("checkbox"), { tagName: "BUTTON" }, null]) {
    assert.equal(findKey({ key: "Escape", target }, true), "close", JSON.stringify(target));
    assert.equal(findKey({ key: "Escape", target }, false), null, JSON.stringify(target));
  }
  assert.equal(findKey({ key: "a", target: null }, false), null);
});

test("Enter opens the row stepped to, else a typed query's first match, and nothing on the empty list", () => {
  const rows = ["general", "models", "themes"];
  assert.equal(enterRow(rows, 2, false), "themes");
  assert.equal(enterRow(rows, 1, true), "models");
  assert.equal(enterRow(rows, -1, true), "general");
  assert.equal(enterRow(rows, -1, false), undefined, "an empty box's Enter jumps nowhere");
  assert.equal(enterRow([], -1, true), undefined);
});
