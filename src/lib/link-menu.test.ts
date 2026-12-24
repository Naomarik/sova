// A link's menu rows (src/lib/link-menu.ts): Open Link and Copy Link always; Open in Sova's Profile
// only in Sova's app window here; Copy Link Text only when the words aren't the address.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linkMenuRows, wordsAreAddress } from "./link-menu";

const HREF = "https://example.com/docs/";

test("the words are the address when, collapsed and trimmed, they are empty or the href up to trailing slashes", () => {
  for (const [text, want] of [
    ["", true],
    ["  \n ", true],
    [HREF, true],
    ["https://example.com/docs", true],
    ["https://example.com/docs///", true],
    [`  ${HREF}\n`, true],
    ["example.com/docs", false],
    ["https://example.com/doc", false],
    ["https://example.com/docs/ here", false],
    ["The docs", false],
  ] as const) assert.equal(wordsAreAddress(text, HREF), want, JSON.stringify(text));
  assert.equal(wordsAreAddress("https://example.com/", "https://example.com"), true, "a slash the href lacks");
});

test("rows: Open Link, Open in Sova's Profile only in the app window, Copy Link, Copy Link Text only for other words", () => {
  for (const appWindow of [false, true])
    for (const text of [HREF, "The docs"]) {
      const want = ["open", ...(appWindow ? ["profile"] : []), "copy", ...(text === HREF ? [] : ["copy-text"])];
      assert.deepEqual(linkMenuRows({ href: HREF, text }, appWindow).map((r) => r.id), want, JSON.stringify({ appWindow, text }));
    }
});

test("on an extension's page Open Link says a new tab", () => {
  assert.deepEqual(linkMenuRows({ href: HREF, text: HREF }, false, true).map((r) => [r.id, r.description]), [["open", "In a new tab"], ["copy", undefined]]);
});
