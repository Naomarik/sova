// Run: pnpm test -- src/lib/settings-kit-confirm-escape.test.ts
// Item 187: ConfirmBox owns Escape for every screen. Escape closes ONLY the open confirm (as its Cancel; no action
// fires), stops the event so the Settings dialog stays open, and returns focus to the button that opened it; with no
// confirm open a second Escape reaches Settings as before. Each confirm kind is driven through the DOM shim:
// ConfirmBox (directly and through ButtonRow), ConfirmOptions inside ConfirmBox and drawn directly (Extensions'
// own confirm shape), RowConfirm, and two open confirms at once (the innermost/latest open wins).
import assert from "node:assert/strict";
import { test } from "node:test";
import { GENERAL } from "../../shared/settings/general";
import { action as declareAction } from "../../shared/settings/declare";
import { KEYBOARD } from "../../shared/settings/keyboard";
import type { ConfirmAnswer, Transport } from "../../shared/settings-kit";
import { createAction } from "./settings-kit/actions";
import { createRowConfirm } from "./settings-kit/row-confirm";
import type { Cells } from "./settings-kit/cells";
import { escapeDecision, takeConfirmEscape } from "./settings-kit/confirm-escape";
import { byMark, contains, createTestDom, createUniversalCompiler, handlerNames, installTestDom, makeNode, mouseClick, type DomNode, type TestDom } from "./test-dom-shim.test.helper";

type Listener = { type: string; fn: (e: any) => void; capture: boolean };
interface FakeWindow {
  listeners: Listener[];
  addEventListener(type: string, fn: (e: any) => void, capture?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, fn: (e: any) => void, capture?: boolean | AddEventListenerOptions): void;
}

const isCapture = (capture?: boolean | AddEventListenerOptions): boolean =>
  capture === true || (typeof capture === "object" && capture !== null && capture.capture === true);

function fakeWindow(): FakeWindow {
  const listeners: Listener[] = [];
  return {
    listeners,
    addEventListener(type, fn, capture) {
      listeners.push({ type, fn, capture: isCapture(capture) });
    },
    removeEventListener(type, fn, capture) {
      const cap = isCapture(capture);
      const at = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === cap);
      if (at >= 0) listeners.splice(at, 1);
    },
  };
}

async function mount() {
  const doc = createTestDom();
  const restoreDoc = installTestDom(doc);
  const win = fakeWindow();
  const g = globalThis as Record<string, unknown>;
  const priorWindow = g.window;
  g.window = win;
  const compiler = createUniversalCompiler(process.cwd());
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  let settingsEscapes = 0;
  root.props!.onKeyDown = (e: { key?: string }) => {
    if (e.key === "Escape") settingsEscapes++;
  };
  const solidUrl = new URL("./solid.js", import.meta.resolve("solid-js")).href;
  const fixtureUrl = compiler.compile(new URL("./settings-kit/confirm-escape-fixture.test.helper.tsx", import.meta.url).pathname);
  const [fx, shim, solid] = await Promise.all([import(fixtureUrl), import(compiler.shimUrl), import(solidUrl) as Promise<typeof import("solid-js")>]);
  const cells: Cells = {
    cell<T>(initial: T) {
      const [get, set] = solid.createSignal(initial);
      return { get, set: (v: T) => void solid.untrack(() => set(() => v)) };
    },
    untracked: (fn) => solid.untrack(fn),
  };
  return {
    doc,
    win,
    root,
    fx,
    shim,
    solid,
    cells,
    settingsEscapes: () => settingsEscapes,
    cleanup: () => {
      if (priorWindow === undefined) delete g.window;
      else g.window = priorWindow;
      restoreDoc();
      compiler.dispose();
    },
  };
}

const tick = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};

/** Dispatches one Escape from the focused element (or the root): window capture listeners first, then bubbling to Settings' root. */
function pressEscape(doc: TestDom, win: FakeWindow, root: DomNode) {
  const active = doc.activeElement;
  const target = active && contains(root, active) ? active : root;
  const ev: any = {
    type: "keydown",
    key: "Escape",
    code: "Escape",
    target,
    relatedTarget: null,
    defaultPrevented: false,
    stopped: false,
    immediateStopped: false,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
    stopImmediatePropagation() {
      this.immediateStopped = true;
      this.stopped = true;
    },
  };
  for (const l of [...win.listeners]) {
    if (l.type !== "keydown" || !l.capture) continue;
    l.fn(ev);
    if (ev.immediateStopped) break;
  }
  if (!ev.stopped) {
    for (let cur: DomNode | null | undefined = target; cur; cur = cur.parent ?? null) {
      ev.currentTarget = cur;
      for (const name of handlerNames("onKeyDown")) {
        const h = cur.props?.[name];
        if (typeof h === "function") h(ev);
      }
      if (ev.stopped) break;
    }
  }
  return ev;
}

const keydownListeners = (win: FakeWindow): Listener[] => win.listeners.filter((l) => l.type === "keydown");

test("item 187: the DOM-free escape decision picks the innermost/latest open confirm and stops the event; no confirm or another key leaves it alone", () => {
  const outer = { cancel: () => false };
  const inner = { cancel: () => false };
  assert.deepEqual(escapeDecision([], "Escape"), { confirm: null, stop: false }, "no open confirm: Escape reaches Settings");
  assert.deepEqual(escapeDecision([outer], "Escape"), { confirm: outer, stop: true }, "one open confirm cancels and stops the event");
  assert.deepEqual(escapeDecision([outer, inner], "Escape"), { confirm: inner, stop: true }, "innermost/latest open confirm wins");
  assert.deepEqual(escapeDecision([outer, inner], "Enter"), { confirm: null, stop: false }, "another key is left alone");

  const stub = (key = "Escape") => ({
    key,
    defaultPrevented: false,
    prevented: false,
    stopped: false,
    preventDefault() {
      this.prevented = true;
      this.defaultPrevented = true;
    },
    stopPropagation() {
      this.stopped = true;
    },
  });
  const one = stub();
  assert.equal(takeConfirmEscape([outer, inner], one), inner, "the event stub is handed the innermost/latest confirm");
  assert.equal(one.prevented, true, "preventDefault is asked");
  assert.equal(one.stopped, true, "stopPropagation is asked (Settings' Escape handler isn't reached)");
  const enter = stub("Enter");
  assert.equal(takeConfirmEscape([outer], enter), null);
  assert.equal(enter.prevented, false);
  assert.equal(enter.stopped, false);
  const handled = stub();
  handled.defaultPrevented = true;
  assert.equal(takeConfirmEscape([outer], handled), null, "an event already handled isn't taken");
  assert.equal(handled.prevented, false);
  const empty = stub();
  assert.equal(takeConfirmEscape([], empty), null, "a second Escape with no confirm open reaches Settings");
  assert.equal(empty.stopped, false);
  assert.equal(empty.prevented, false);
});

test("item 187: ConfirmBox (direct): Escape cancels with no action, stops the event, returns focus to the opener, then a second Escape reaches Settings", async () => {
  const m = await mount();
  try {
    const answers: boolean[] = [];
    const dispose = m.shim.render(() => m.solid.createComponent(m.fx.ConfirmBoxMount, { onAnswer: (yes: boolean) => answers.push(yes) }), m.root);
    const opener = byMark(m.root, "probe.opener")[0]!;
    mouseClick(m.doc, opener);
    await tick();
    assert.equal(m.doc.activeElement, opener, "the opener has focus when the confirm opens");
    assert.equal(byMark(m.root, "probe.confirm#confirm").length, 1, "ConfirmBox is drawn");
    const open = keydownListeners(m.win);
    assert.equal(open.length, 1, "the open confirm registered one window keydown listener");
    assert.equal(open[0]!.capture, true, "on the window in the CAPTURE phase");

    const first = pressEscape(m.doc, m.win, m.root);
    assert.equal(first.defaultPrevented, true, "Escape is default-prevented");
    assert.equal(first.stopped, true, "Escape is stopped so Settings stays open");
    await tick();
    assert.equal(m.settingsEscapes(), 0, "Settings' Escape handler isn't reached");
    assert.deepEqual(answers, [false], "Escape closed it as Cancel (false), never as yes");
    assert.equal(byMark(m.root, "probe.confirm#confirm").length, 0, "the confirm closed");
    assert.equal(keydownListeners(m.win).length, 0, "its window listener is removed on close");
    assert.equal(m.doc.activeElement, opener, "focus returned to the button that opened it");

    const second = pressEscape(m.doc, m.win, m.root);
    assert.equal(second.stopped, false, "with no confirm open Escape is not stopped");
    assert.equal(second.defaultPrevented, false);
    assert.equal(m.settingsEscapes(), 1, "a second Escape reaches Settings as today");
    dispose();
  } finally {
    m.cleanup();
  }
});

test("item 187: ConfirmBox (ButtonRow's inline confirm): Escape cancels with no action, stops the event, returns focus to the opener, then a second Escape reaches Settings", async () => {
  const m = await mount();
  try {
    const fired: string[] = [];
    const transport: Transport = async () => {
      fired.push("transport");
      return Response.json({});
    };
    const action = createAction(
      GENERAL["general.upgrade"],
      async () => {
        fired.push("run");
        return { status: "saved", notes: [] };
      },
      transport,
      m.cells,
      { question: () => "Upgrade Now?" },
    );
    const dispose = m.shim.render(() => m.solid.createComponent(m.fx.ButtonRowMount, { action }), m.root);
    const opener = byMark(m.root, "general.upgrade")[0]!.querySelector!("button")!;
    mouseClick(m.doc, opener);
    await tick();
    assert.ok(action.asking() !== null, "the button asked its confirm");
    assert.equal(byMark(m.root, "general.upgrade#confirm").length, 1, "its ConfirmBox is drawn");
    assert.equal(keydownListeners(m.win).length, 1);
    assert.equal(keydownListeners(m.win)[0]!.capture, true, "window capture listener");

    const first = pressEscape(m.doc, m.win, m.root);
    assert.equal(first.defaultPrevented, true);
    assert.equal(first.stopped, true);
    await tick();
    assert.equal(m.settingsEscapes(), 0, "Settings' Escape handler isn't reached");
    assert.equal(action.asking(), null, "the confirm closed as Cancel");
    assert.equal(fired.length, 0, "no action ran");
    assert.equal(byMark(m.root, "general.upgrade#confirm").length, 0, "the confirm is gone");
    assert.equal(keydownListeners(m.win).length, 0, "its listener is removed on close");
    assert.equal(m.doc.activeElement, opener, "focus returned to the opener button");

    const second = pressEscape(m.doc, m.win, m.root);
    assert.equal(second.stopped, false);
    assert.equal(m.settingsEscapes(), 1, "a second Escape reaches Settings as today");
    dispose();
  } finally {
    m.cleanup();
  }
});

test("item 187: ConfirmOptions inside ConfirmBox: Escape cancels the confirm with no action, stops the event, returns focus to the opener, then a second Escape reaches Settings", async () => {
  const m = await mount();
  try {
    const fired: string[] = [];
    const decl = declareAction({
      id: "general.probe-confirm-options",
      label: "Remove",
      confirm: "Remove it?",
      confirmOptions: [{ key: "delete-data", label: "Also delete its data" }],
      effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }],
    });
    const action = createAction(
      decl,
      async () => {
        fired.push("run");
        return { status: "saved", notes: [] };
      },
      async () => {
        fired.push("transport");
        return Response.json({});
      },
      m.cells,
    );
    const dispose = m.shim.render(() => m.solid.createComponent(m.fx.ButtonRowMount, { action }), m.root);
    const opener = byMark(m.root, "general.probe-confirm-options")[0]!.querySelector!("button")!;
    mouseClick(m.doc, opener);
    await tick();
    assert.ok(action.asking() !== null);
    assert.equal(byMark(m.root, "general.probe-confirm-options#confirm").length, 1, "the ConfirmBox group is drawn");
    assert.equal(byMark(m.root, "general.probe-confirm-options#delete-data").length, 1, "ConfirmOptions is drawn inside the ConfirmBox");
    assert.equal(keydownListeners(m.win).length, 1, "the ConfirmBox owns Escape for the whole group: ConfirmOptions inside it registers no second listener");
    assert.equal(keydownListeners(m.win)[0]!.capture, true, "window capture listener");

    const first = pressEscape(m.doc, m.win, m.root);
    assert.equal(first.defaultPrevented, true);
    assert.equal(first.stopped, true);
    await tick();
    assert.equal(m.settingsEscapes(), 0);
    assert.equal(action.asking(), null, "the confirm closed as Cancel");
    assert.equal(fired.length, 0, "no action ran");
    assert.equal(byMark(m.root, "general.probe-confirm-options#confirm").length, 0);
    assert.equal(keydownListeners(m.win).length, 0, "listeners removed on close");
    assert.equal(m.doc.activeElement, opener, "focus returned to the button that opened it");

    const second = pressEscape(m.doc, m.win, m.root);
    assert.equal(second.stopped, false);
    assert.equal(m.settingsEscapes(), 1, "a second Escape reaches Settings as today");
    dispose();
  } finally {
    m.cleanup();
  }
});

test("item 187: ConfirmOptions drawn directly (a screen's own confirm, Extensions' shape): Escape cancels it (Keep), stops the event, returns focus to the opener, then a second Escape reaches Settings", async () => {
  const m = await mount();
  try {
    let destroyed = 0;
    let cancelled = 0;
    const dispose = m.shim.render(
      () =>
        m.solid.createComponent(m.fx.DirectOptionsMount, {
          onDestroy: () => destroyed++,
          onCancel: () => cancelled++,
        }),
      m.root,
    );
    const opener = byMark(m.root, "extensions.remove")[0]!;
    mouseClick(m.doc, opener);
    await tick();
    assert.equal(byMark(m.root, "extensions.remove#confirm").length, 1, "the screen's own confirm is drawn");
    assert.equal(byMark(m.root, "extensions.remove#delete-data").length, 1, "ConfirmOptions is drawn directly");
    const open = keydownListeners(m.win);
    assert.equal(open.length, 1, "ConfirmOptions registers its own window listener while direct");
    assert.equal(open[0]!.capture, true, "in the CAPTURE phase");

    const first = pressEscape(m.doc, m.win, m.root);
    assert.equal(first.defaultPrevented, true);
    assert.equal(first.stopped, true);
    await tick();
    assert.equal(m.settingsEscapes(), 0, "Settings' Escape handler isn't reached");
    assert.equal(cancelled, 1, "Escape pressed the confirm's Keep (Cancel)");
    assert.equal(destroyed, 0, "the destructive control didn't fire");
    assert.equal(byMark(m.root, "extensions.remove#confirm").length, 0, "the confirm closed");
    assert.equal(keydownListeners(m.win).length, 0, "its window listener is removed on close");
    assert.equal(m.doc.activeElement, opener, "focus returned to the button that opened it");

    const second = pressEscape(m.doc, m.win, m.root);
    assert.equal(second.stopped, false);
    assert.equal(m.settingsEscapes(), 1, "a second Escape reaches Settings as today");
    dispose();
  } finally {
    m.cleanup();
  }
});

test("item 187: RowConfirm (a row-raised confirm): Escape cancels with no answer, stops the event, returns focus to the opener, then a second Escape reaches Settings", async () => {
  const m = await mount();
  try {
    const binding = createRowConfirm(KEYBOARD["keyboard.sets"], m.cells);
    const answers: ConfirmAnswer[] = [];
    const dispose = m.shim.render(
      () => m.solid.createComponent(m.fx.RowConfirmMount, { binding, onAnswer: (reply: ConfirmAnswer) => answers.push(reply) }),
      m.root,
    );
    const opener = byMark(m.root, "keyboard.sets#entry")[0]!;
    mouseClick(m.doc, opener);
    await tick();
    assert.ok(binding.asking() !== null, "the row raised its confirm");
    assert.equal(byMark(m.root, "keyboard.sets#confirm").length, 1, "RowConfirm draws the kit ConfirmBox");
    assert.equal(keydownListeners(m.win).length, 1, "one window capture listener while open");

    const first = pressEscape(m.doc, m.win, m.root);
    assert.equal(first.defaultPrevented, true);
    assert.equal(first.stopped, true);
    await tick();
    assert.equal(m.settingsEscapes(), 0);
    assert.equal(binding.asking(), null, "the confirm closed as Cancel");
    assert.deepEqual(answers, [false], "the row's ask answered no; nothing fired");
    assert.equal(byMark(m.root, "keyboard.sets#confirm").length, 0, "the confirm is gone");
    assert.equal(keydownListeners(m.win).length, 0, "its listener is removed on close");
    assert.equal(m.doc.activeElement, opener, "focus returned to the row's button that opened it");

    const second = pressEscape(m.doc, m.win, m.root);
    assert.equal(second.stopped, false);
    assert.equal(m.settingsEscapes(), 1, "a second Escape reaches Settings as today");
    dispose();
  } finally {
    m.cleanup();
  }
});

test("item 187: two open confirms: Escape cancels only the innermost/latest open confirm; the next Escape cancels the outer one; the third reaches Settings", async () => {
  const m = await mount();
  try {
    const answers: { which: string; yes: boolean }[] = [];
    const dispose = m.shim.render(
      () =>
        m.solid.createComponent(m.fx.TwoConfirmsMount, {
          onFirst: (yes: boolean) => answers.push({ which: "first", yes }),
          onSecond: (yes: boolean) => answers.push({ which: "second", yes }),
        }),
      m.root,
    );
    const opener = byMark(m.root, "probe.opener")[0]!;
    mouseClick(m.doc, opener);
    await tick();
    assert.equal(byMark(m.root, "probe.first#confirm").length, 1);
    assert.equal(byMark(m.root, "probe.second#confirm").length, 1);
    assert.equal(keydownListeners(m.win).length, 2, "both open confirms registered a window capture listener");

    const first = pressEscape(m.doc, m.win, m.root);
    assert.equal(first.stopped, true);
    await tick();
    assert.deepEqual(answers, [{ which: "second", yes: false }], "only the latest open confirm cancelled");
    assert.equal(byMark(m.root, "probe.second#confirm").length, 0, "the latest open confirm closed");
    assert.equal(byMark(m.root, "probe.first#confirm").length, 1, "the outer confirm stays open");
    assert.equal(keydownListeners(m.win).length, 1, "one listener left for the outer confirm");
    assert.equal(m.settingsEscapes(), 0);

    const second = pressEscape(m.doc, m.win, m.root);
    assert.equal(second.stopped, true);
    await tick();
    assert.deepEqual(answers, [{ which: "second", yes: false }, { which: "first", yes: false }], "the next Escape cancels the outer confirm");
    assert.equal(byMark(m.root, "probe.first#confirm").length, 0);
    assert.equal(keydownListeners(m.win).length, 0);
    assert.equal(m.doc.activeElement, opener, "focus returned to the opener after the outer confirm closed");

    const third = pressEscape(m.doc, m.win, m.root);
    assert.equal(third.stopped, false);
    assert.equal(m.settingsEscapes(), 1, "with no confirm open Escape reaches Settings");
    dispose();
  } finally {
    m.cleanup();
  }
});
