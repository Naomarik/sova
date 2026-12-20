// Run: pnpm test -- src/lib/test-dom-shim.test.ts
// Self-test of the shared unit DOM shim (src/lib/test-dom-shim.test.helper.ts): focus/selection/removal, the
// selectors it supports, and the real mouse event order (pointerdown -> focusout/focusin with relatedTarget ->
// focus -> click), including a cancelled pointerdown. No layout, no real browser APIs (see the helper's header).
import assert from "node:assert/strict";
import { test } from "node:test";
import { byMark, byText, click, contains, createTestDom, createUniversalCompiler, findAll, fireBubble, installTestDom, keyDown, makeNode, mouseClick, pointerDown, removeNode, tabTo, textOf, typeText, type DomNode } from "./test-dom-shim.test.helper";

test("the shim's document: focus, disabled focus, select (selection only), removal clears activeElement", () => {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  try {
    assert.equal((globalThis as Record<string, unknown>).document, doc, "installTestDom installs document");
    const box = makeNode(doc, "input");
    box.value = "Default";
    assert.equal(doc.activeElement, null, "the box starts unfocused");
    box.select!();
    assert.deepEqual([box.selectionStart, box.selectionEnd], [0, "Default".length]);
    assert.equal(doc.activeElement, null, "select does not change activeElement when the box is unfocused");
    box.focus!();
    assert.equal(doc.activeElement, box);
    box.select!();
    assert.equal(doc.activeElement, box, "select on a focused box leaves activeElement alone");
    const off = makeNode(doc, "button");
    off.disabled = true;
    off.focus!();
    assert.equal(doc.activeElement, box, "a disabled control takes no focus");
    const root = makeNode(doc, "root");
    root.children!.push(box);
    box.parent = root;
    doc.setRoot(root);
    doc.activeElement = box;
    removeNode(doc, box);
    assert.equal(doc.activeElement, null, "removing the focused node clears activeElement");
    assert.equal(contains(root, box), false);
  } finally {
    restore();
  }
  assert.equal((globalThis as Record<string, unknown>).document, undefined, "restore removes document");
});

test("the shim's querySelector: data-item, data-item + tag, #id and tag selectors", () => {
  const doc = createTestDom();
  const root = makeNode(doc, "root");
  const block = makeNode(doc, "div");
  block.props!["data-item"] = "keyboard.reset-all";
  const btn = makeNode(doc, "button");
  btn.id = "reset-button";
  block.children!.push(btn);
  btn.parent = block;
  const para = makeNode(doc, "p");
  para.id = "why";
  const inner = makeNode(doc, "div");
  inner.children!.push(para);
  para.parent = inner;
  block.children!.push(inner);
  inner.parent = block;
  root.children!.push(block);
  block.parent = root;
  doc.setRoot(root);
  assert.equal(doc.querySelector('[data-item="keyboard.reset-all"]'), block);
  assert.equal(doc.querySelector('[data-item="keyboard.reset-all"] button'), btn);
  assert.equal(doc.querySelector("#reset-button"), btn);
  assert.equal(doc.querySelector("p"), para);
  assert.equal(doc.getElementById("why"), para);
  assert.equal(doc.querySelectorAll("button").length, 1);
  assert.equal(byMark(root, "keyboard.reset-all")[0], block);
  assert.equal(byText(root, "p", ""), para);
  assert.equal(textOf(block), "");
});

test("mouseClick fires the real order and respects a cancelled pointerdown; keydown/input helpers reach props", () => {
  const doc = createTestDom();
  const root = makeNode(doc, "root");
  const old = makeNode(doc, "button");
  const fresh = makeNode(doc, "button");
  old.parent = root;
  fresh.parent = root;
  root.children!.push(old, fresh);
  doc.setRoot(root);
  const seen: string[] = [];
  old.props!.onFocusOut = (e: { relatedTarget?: unknown }) => seen.push(`focusout:${(e.relatedTarget as { id?: string }).id}`);
  fresh.props!.onPointerDown = () => seen.push("pointerdown");
  fresh.props!.onFocusIn = (e: { relatedTarget?: unknown }) => seen.push(`focusin:${(e.relatedTarget as { id?: string }).id}`);
  fresh.props!.onClick = () => seen.push("click");
  old.id = "old";
  fresh.id = "new";
  old.focus!();
  mouseClick(doc, fresh);
  assert.deepEqual(seen, ["pointerdown", "focusout:new", "focusin:old", "click"], "pointerdown -> focusout/focusin with relatedTarget -> focus -> click");
  assert.equal(doc.activeElement, fresh, "focus moved to the clicked node");

  // A cancelled pointerdown skips the focus moves (the browser keeps focus where it was) but the click still fires.
  seen.length = 0;
  old.focus!();
  fresh.props!.onPointerDown = (e: { preventDefault(): void }) => {
    seen.push("pointerdown-cancelled");
    e.preventDefault();
  };
  mouseClick(doc, fresh);
  assert.deepEqual(seen, ["pointerdown-cancelled", "click"]);
  assert.equal(doc.activeElement, old);
  assert.equal(pointerDown(fresh).defaultPrevented, true);

  // keydown bubbles to an ancestor form handler with the same target; input sets value and calls onInput.
  const form = makeNode(doc, "form");
  form.parent = root;
  root.children!.push(form);
  fresh.parent = form;
  let prevented = false;
  form.props!.onKeyDown = (e: { key: string; target?: unknown; preventDefault(): void }) => {
    seen.push(`keydown:${e.key}:${e.target === fresh}`);
    if (e.key === "Enter") e.preventDefault();
  };
  seen.length = 0;
  const kd = keyDown(fresh, "Enter");
  assert.equal(kd.defaultPrevented, true);
  assert.deepEqual(seen, ["keydown:Enter:true"]);
  let typed = "";
  fresh.props!.onInput = (e: { currentTarget?: { value?: string } }) => (typed = e.currentTarget?.value ?? "");
  typeText(fresh, "Desk");
  assert.equal(fresh.value, "Desk");
  assert.equal(typed, "Desk");
  let clicks = 0;
  fresh.props!.onClick = () => clicks++;
  click(fresh);
  assert.equal(clicks, 1);
  // click(): a programmatic activation fires the click handler; a disabled control takes none.
  fresh.click!();
  assert.equal(clicks, 2);
  fresh.disabled = true;
  fresh.click!();
  assert.equal(clicks, 2);
  fresh.disabled = false;
  let stopped = false;
  fresh.props!.onPointerDown = (e: { stopPropagation(): void }) => {
    stopped = true;
    e.stopPropagation();
  };
  const r = fireBubble(fresh, ["onPointerDown"], { type: "pointerdown" });
  assert.equal(stopped, true);
  assert.equal(r.stopped, true);
  void findAll(root, () => true);
  void prevented;
});

test("mouseClick clicks nothing when the focus change removes the clicked node", () => {
  const doc = createTestDom();
  const root = makeNode(doc, "root");
  const old = makeNode(doc, "button");
  const gone = makeNode(doc, "button");
  old.parent = root;
  gone.parent = root;
  root.children!.push(old, gone);
  doc.setRoot(root);
  let clicks = 0;
  gone.props!.onClick = () => clicks++;
  old.props!.onFocusOut = () => removeNode(doc, gone);
  old.focus!();
  mouseClick(doc, gone);
  assert.equal(clicks, 0, "the node removed by the focus change receives no click");
  assert.equal(contains(root, gone), false);
  const stays = makeNode(doc, "button");
  stays.parent = root;
  root.children!.push(stays);
  stays.props!.onClick = () => clicks++;
  mouseClick(doc, stays);
  assert.equal(clicks, 1, "a node still in the document when the click runs receives it");
});

test("the compiled shim's nodes: hasAttribute/removeAttribute, querySelectorAll, no-op listeners and Portal", async () => {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  try {
    const shim = (await import(compiler.shimUrl)) as {
      createElement: (tag: string) => DomNode & {
        hasAttribute(name: string): boolean;
        removeAttribute(name: string): void;
        addEventListener(type: string, fn: unknown): void;
        removeEventListener(type: string, fn: unknown): void;
        querySelectorAll(sel: string): DomNode[];
      };
      Portal: (props: { children: unknown }) => unknown;
    };

    // Attribute helpers read and write the props bag; false/null/undefined are absent; removing id clears node.id.
    const el = shim.createElement("div");
    el.setAttribute!("data-on", "yes");
    el.setAttribute!("data-off", false);
    el.setAttribute!("data-null", null);
    el.setAttribute!("id", "box");
    assert.equal(el.hasAttribute!("data-on"), true);
    assert.equal(el.hasAttribute!("data-off"), false, "false is not an attribute");
    assert.equal(el.hasAttribute!("data-null"), false, "null is not an attribute");
    assert.equal(el.hasAttribute!("data-missing"), false);
    assert.equal(el.hasAttribute!("id"), true);
    assert.equal(el.id, "box");
    el.removeAttribute!("data-on");
    assert.equal("data-on" in el.props!, false, "removeAttribute deletes the prop");
    assert.equal(el.getAttribute!("data-on"), null);
    assert.equal(el.hasAttribute!("data-on"), false);
    el.removeAttribute!("id");
    assert.equal(el.id, "", "removeAttribute('id') clears the node id");
    assert.equal(el.hasAttribute!("id"), false);

    // querySelectorAll returns every matching descendant, supports descendant parts and a node scope, never itself.
    const root = shim.createElement("root");
    const left = shim.createElement("div");
    left.props!["data-item"] = "left";
    const l1 = shim.createElement("button");
    l1.id = "l1";
    const l2 = shim.createElement("button");
    l2.id = "l2";
    left.children!.push(l1, l2);
    l1.parent = left;
    l2.parent = left;
    const right = shim.createElement("div");
    right.props!["data-item"] = "right";
    const r1 = shim.createElement("button");
    r1.id = "r1";
    right.children!.push(r1);
    r1.parent = right;
    root.children!.push(left, right);
    left.parent = root;
    right.parent = root;
    assert.deepEqual(root.querySelectorAll!("button").map((n) => n.id), ["l1", "l2", "r1"]);
    assert.deepEqual(root.querySelectorAll!("div button").map((n) => n.id), ["l1", "l2", "r1"]);
    assert.deepEqual(root.querySelectorAll!('[data-item="left"] button').map((n) => n.id), ["l1", "l2"]);
    assert.deepEqual(left.querySelectorAll!("button").map((n) => n.id), ["l1", "l2"], "a node's querySelectorAll searches descendants, not itself");
    assert.deepEqual(left.querySelectorAll!("p").map((n) => n.id), [], "no match answers []");

    // Node listeners are accepted and removed without error, and never stored or dispatched by the event helpers.
    let heard = 0;
    const handler = () => heard++;
    assert.doesNotThrow(() => el.addEventListener!("click", handler));
    el.addEventListener!("keydown", handler);
    el.removeEventListener!("click", handler);
    click(el);
    fireBubble(el, ["onClick"], { type: "click" });
    assert.equal(heard, 0, "listeners are no-ops: the shim dispatches props through its event helpers");
    let activated = 0;
    el.props!.onClick = () => activated++;
    el.click!();
    assert.equal(activated, 1, "click() activates a connected node through its onClick prop");
    el.disabled = true;
    el.click!();
    assert.equal(activated, 1, "click() on a disabled node does nothing");
    el.disabled = false;

    // Portal renders its children (the compile shim mounts them in the same tree's parent).
    const child: DomNode = { kind: "el", tag: "p", props: {}, children: [], parent: null };
    assert.equal(shim.Portal({ children: child }), child, "Portal renders its children");
    assert.equal(shim.Portal({ children: "inside" }), "inside");
  } finally {
    restore();
    compiler.dispose();
  }
});

test("tabTo fires the Tab keydown, runs a microtask checkpoint, then moves focus (unless the keydown is cancelled)", async () => {
  const doc = createTestDom();
  const root = makeNode(doc, "root");
  const old = makeNode(doc, "button");
  const next = makeNode(doc, "button");
  old.parent = root;
  next.parent = root;
  root.children!.push(old, next);
  doc.setRoot(root);
  const order: string[] = [];
  old.props!.onFocusOut = (e: { relatedTarget?: unknown }) => order.push(`focusout:${(e.relatedTarget as { id?: string }).id}`);
  next.props!.onFocusIn = (e: { relatedTarget?: unknown }) => order.push(`focusin:${(e.relatedTarget as { id?: string }).id}`);
  old.id = "old";
  next.id = "next";
  old.focus!();
  const moved = await tabTo(doc, next, (ev) => {
    order.push("keydown");
    queueMicrotask(() => order.push("microtask"));
    assert.equal(ev.key, "Tab");
    assert.equal(ev.target, old, "the keydown targets the focused control before focus moves");
  });
  assert.equal(moved, true);
  assert.equal(doc.activeElement, next);
  assert.deepEqual(order, ["keydown", "microtask", "focusout:next", "focusin:old"], "keydown -> microtask checkpoint -> focusout/focusin");

  // A cancelled Tab keydown still reaches the microtask checkpoint but never moves focus.
  order.length = 0;
  old.focus!();
  const blocked = await tabTo(doc, next, (ev) => {
    order.push("keydown");
    queueMicrotask(() => order.push("microtask"));
    ev.preventDefault?.();
  });
  assert.equal(blocked, false);
  assert.equal(doc.activeElement, old);
  assert.deepEqual(order, ["keydown", "microtask"], "no focus move when Tab is cancelled");
});
