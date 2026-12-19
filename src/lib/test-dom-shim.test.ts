// Run: pnpm test -- src/lib/test-dom-shim.test.ts
// Self-test of the shared unit DOM shim (src/lib/test-dom-shim.test.helper.ts): focus/selection/removal, the
// selectors it supports, and the real mouse event order (pointerdown -> focusout/focusin with relatedTarget ->
// focus -> click), including a cancelled pointerdown. No layout, no real browser APIs (see the helper's header).
import assert from "node:assert/strict";
import { test } from "node:test";
import { byMark, byText, click, contains, createTestDom, findAll, fireBubble, installTestDom, keyDown, makeNode, mouseClick, pointerDown, removeNode, tabTo, textOf, typeText } from "./test-dom-shim.test.helper";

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
