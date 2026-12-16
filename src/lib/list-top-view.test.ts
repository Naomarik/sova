// Run: pnpm test src/lib/list-top-view.test.ts
// What a drawing at the top of the session list may ask: its own drawn options, its own declared commands
// and its own page, nothing else; one press buys one action; a flood is cut off; no box, no area.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { TopPlace } from "./list-top";
import { createCallLimit, createPressGate, listTopViewSupported, readViewCall, VIEW_CALLS_BURST, VIEW_CALLS_STOP, viewHeightCss } from "./list-top-view";

const place: Pick<TopPlace, "id" | "lines" | "commands"> = {
  id: "client-tabs",
  commands: ["build"],
  lines: [
    [
      {
        kind: "tabs",
        key: "client",
        id: "client",
        label: "Client",
        chosen: "all",
        options: [
          { id: "all", label: "All", filters: false },
          { id: "acorn", label: "Acorn", filters: true },
          { id: "birch", label: "Birch", filters: true, refused: "labels" },
        ],
      },
    ],
    [
      { kind: "button", key: "b", label: "Publish", run: "publish" },
      { kind: "status", key: "s", text: "Fine", tone: "ok" },
    ],
  ],
};
const ask = (call: unknown, args: unknown, more: object = {}) => readViewCall({ id: 1, call, args, ...more }, place);

describe("what a message may ask", () => {
  test("an option that is drawn, a declared command, its own page", () => {
    assert.deepEqual(ask("choose", { control: "client", option: "acorn" }), { id: 1, act: { do: "choose", control: "client", option: "acorn" } });
    assert.deepEqual(ask("run", { command: "build" }), { id: 1, act: { do: "run", command: "build" } });
    assert.deepEqual(ask("open", { route: "clients/acorn" }), { id: 1, act: { do: "open", href: "#/ext/client-tabs/clients/acorn" } });
    for (const home of [{}, { route: "" }]) assert.deepEqual(ask("open", home), { id: 1, act: { do: "open", href: "#/ext/client-tabs" } });
  });

  // The rule over its edges: whatever comes, the only acts that come out are the ones above.
  test("anything else does nothing: no message reaches another control, command, extension or address", () => {
    const strange: unknown[] = [undefined, null, 0, 1, true, "", "client", "all", "acorn", "birch", "none", "build", "publish", "constructor", "__proto__", "toString", "*", [], ["acorn"], {}, { id: "acorn" }, "../x", "/api/sessions", "//evil.example", "javascript:alert(1)", "https://evil.example", "a?b=c", "a#/ext/other", "x".repeat(201)];
    const calls: unknown[] = ["choose", "run", "open", "stage", "answer", "state", "resize", "showAll", "constructor", "", null, 7];
    let acts = 0;
    for (const call of calls)
      for (const a of strange)
        for (const b of strange)
          for (const args of [{ control: a, option: b }, { command: a }, { route: a }, { command: "build", ext: a }, { control: "client", option: "acorn", ext: b }, a]) {
            const r = ask(call, args);
            assert.ok(r, "a call with an id is answered");
            if (!("act" in r)) continue;
            acts++;
            const act = r.act;
            if (act.do === "choose") assert.deepEqual([act.control, ["all", "acorn"].includes(act.option)], ["client", true]);
            else if (act.do === "run") assert.equal(act.command, "build");
            else assert.match(act.href, /^#\/ext\/client-tabs(?:\/[A-Za-z0-9._~:%/-]*)?$/);
          }
    assert.ok(acts > 0);
  });

  test("the reason says what was wrong, and only a message with a number is answered", () => {
    assert.deepEqual(ask("choose", { control: "client", option: "birch" }), { id: 1, reason: "labels" });
    assert.deepEqual(ask("choose", { control: "client", option: "cedar" }), { id: 1, reason: "unknown" });
    assert.deepEqual(ask("choose", { control: "hidden", option: "all" }), { id: 1, reason: "unknown" });
    assert.deepEqual(ask("run", { command: "publish" }), { id: 1, reason: "unknown" }, "named by a button, not declared");
    assert.deepEqual(ask("run", { command: "build", params: {} }), { id: 1, reason: "malformed" });
    assert.deepEqual(ask("run", { command: "build" }, { ext: "other" }), { id: 1, reason: "malformed" });
    for (const raw of [null, "x", 3, [], {}, { id: "1", call: "run", args: { command: "build" } }, { id: 1.5, call: "run" }, { id: Infinity }]) assert.equal(readViewCall(raw, place), null);
  });
});

test("one press buys one action: not two, not one kept past a press elsewhere, not one the browser didn't see", () => {
  const g = createPressGate();
  assert.equal(g.take(true), false, "no press yet, however active the box is");
  g.pressed();
  assert.deepEqual([g.take(true), g.take(true)], [true, false]);
  g.pressed();
  g.pressed();
  assert.deepEqual([g.take(true), g.take(true)], [true, false], "unused presses don't add up");
  g.pressed();
  g.elsewhere();
  assert.equal(g.take(true), false, "Show All came after it");
  const other = createPressGate();
  g.pressed();
  other.pressed();
  assert.deepEqual([g.take(true), other.take(true)], [false, true], "another drawing was pressed after it");
  g.pressed();
  assert.deepEqual([g.take(false), g.take(true)], [false, true], "a refusal doesn't use the press up");
});

describe("the message limit", () => {
  test("a burst, then a steady pace; the rest is refused", () => {
    let t = 0;
    const take = createCallLimit(() => t);
    const n = (k: number) => Array.from({ length: k }, take);
    assert.ok(n(VIEW_CALLS_BURST).every((x) => x === "ok"));
    assert.equal(take(), "over");
    t += 1000;
    assert.deepEqual(n(11).filter((x) => x === "ok").length, 10);
  });

  test("a flood is stopped even at a pace that lets some through; pauses start it again", () => {
    let t = 0;
    const steady = (gap: number, count: number) => {
      const take = createCallLimit(() => t);
      for (let i = 0; i < count; i++) {
        if (take() === "stop") return i;
        t += gap;
      }
      return null;
    };
    assert.equal(steady(0, 10_000), VIEW_CALLS_BURST + VIEW_CALLS_STOP - 1);
    assert.notEqual(steady(20, 10_000), null, "50 a second");
    assert.equal(steady(100, 10_000), null, "10 a second, for good");
    const take = createCallLimit(() => t);
    for (let round = 0; round < 20; round++) {
      for (let i = 0; i < VIEW_CALLS_BURST + 50; i++) assert.notEqual(take(), "stop");
      t += 3000;
    }
  });
});

test("a browser that can't hold the box draws no area", () => {
  assert.equal(listTopViewSupported(), false, "no iframe here at all");
  const g = globalThis as { HTMLIFrameElement?: unknown };
  g.HTMLIFrameElement = { prototype: {} };
  assert.equal(listTopViewSupported(), false, "frames without the csp attribute");
  g.HTMLIFrameElement = { prototype: { csp: "" } };
  assert.equal(listTopViewSupported(), true);
  delete g.HTMLIFrameElement;
});

test("the areas drawn share one quarter of the window", () => {
  assert.equal(viewHeightCss(120, 1), "min(120px, 25vh)");
  assert.equal(viewHeightCss(120, 2), "min(120px, 12.5vh)");
  assert.equal(viewHeightCss(120, 0), "min(120px, 25vh)");
});
