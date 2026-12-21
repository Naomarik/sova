// The dialog focus trap's Tab rule (src/lib/trap-focus.ts, re-exported by components/ui.tsx): from a focused element
// inside the trap that it doesn't tab to (a heading or row with tabindex -1), Tab goes to the next tabbable control
// after it in document order and Shift+Tab to the one before, wrapping at the ends; outside the trap or on the root
// it goes to the first/last control. Fake elements only: no DOM, no Solid rendering.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createRoot } from "solid-js";
import { trapFocus } from "./trap-focus";

interface FakeKeyEvent {
  key: string;
  shiftKey: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
}

class FakeEl {
  tabIndex = 0;
  offsetParent: object | null = {};
  isConnected = true;
  parent: FakeEl | null = null;
  children: FakeEl[] = [];
  attrs = new Map<string, string>();
  listeners = new Map<string, Set<(e: FakeKeyEvent) => void>>();
  constructor(public readonly order: number) {}
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }
  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
    if (name === "tabindex") this.tabIndex = Number(value);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  contains(node: unknown): boolean {
    let p = node as FakeEl | null;
    while (p) {
      if (p === this) return true;
      p = p.parent;
    }
    return false;
  }
  compareDocumentPosition(other: FakeEl): number {
    return other.order > this.order ? 4 : other.order < this.order ? 2 : 0;
  }
  add(child: FakeEl): FakeEl {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  querySelectorAll(_selector: string): FakeEl[] {
    return this.children.filter((c) => c.tabIndex >= 0);
  }
  focus(): void {
    doc.activeElement = this;
  }
  addEventListener(type: string, fn: (e: FakeKeyEvent) => void): void {
    const set = this.listeners.get(type) ?? new Set();
    set.add(fn);
    this.listeners.set(type, set);
  }
  removeEventListener(type: string, fn: (e: FakeKeyEvent) => void): void {
    this.listeners.get(type)?.delete(fn);
  }
  pressTab(shiftKey: boolean): FakeKeyEvent {
    const e: FakeKeyEvent = {
      key: "Tab",
      shiftKey,
      defaultPrevented: false,
      preventDefault() {
        e.defaultPrevented = true;
      },
    };
    for (const fn of [...(this.listeners.get("keydown") ?? [])]) fn(e);
    return e;
  }
}

const body = new FakeEl(0);
const doc: { activeElement: unknown; body: unknown } = { activeElement: body, body };
(globalThis as unknown as { document?: unknown }).document = doc;
const active = () => doc.activeElement as FakeEl;

test("trapFocus: Tab from an untabbable focused element goes to the next tabbable control, Shift+Tab to the previous, wrapping", async () => {
  const root = new FakeEl(0);
  const rowBefore = root.add(new FakeEl(0.5));
  rowBefore.tabIndex = -1;
  const a = root.add(new FakeEl(1));
  const b = root.add(new FakeEl(2));
  const heading = root.add(new FakeEl(2.5));
  heading.tabIndex = -1;
  const c = root.add(new FakeEl(3));
  const rowAfter = root.add(new FakeEl(4));
  rowAfter.tabIndex = -1;

  doc.activeElement = root;
  let dispose!: () => void;
  createRoot((d) => {
    dispose = d;
    trapFocus(root as unknown as HTMLElement);
  });
  await Promise.resolve(); // the mount microtask sees focus already inside the trap
  assert.equal(active(), root, "opening focus stays where it was inside the trap");

  // From a heading (tabindex -1) between b and c: next is c, previous is b.
  doc.activeElement = heading;
  let e = root.pressTab(false);
  assert.equal(active(), c, "Tab from the heading goes to the next tabbable control after it");
  assert.equal(e.defaultPrevented, true);
  doc.activeElement = heading;
  e = root.pressTab(true);
  assert.equal(active(), b, "Shift+Tab from the heading goes to the previous tabbable control");

  // From an untabbable row before the first control: Tab goes to the first, Shift+Tab wraps to the last.
  doc.activeElement = rowBefore;
  root.pressTab(false);
  assert.equal(active(), a, "Tab before the first control goes to it");
  doc.activeElement = rowBefore;
  root.pressTab(true);
  assert.equal(active(), c, "Shift+Tab before the first control wraps to the last");

  // From an untabbable row after the last control: Tab wraps to the first, Shift+Tab goes to the last.
  doc.activeElement = rowAfter;
  root.pressTab(false);
  assert.equal(active(), a, "Tab after the last control wraps to the first");
  doc.activeElement = rowAfter;
  root.pressTab(true);
  assert.equal(active(), c, "Shift+Tab after the last control goes to it");

  // The normal ends still wrap, and a middle control is left to the browser (not prevented).
  doc.activeElement = a;
  root.pressTab(true);
  assert.equal(active(), c, "Shift+Tab from the first control wraps to the last");
  doc.activeElement = c;
  root.pressTab(false);
  assert.equal(active(), a, "Tab from the last control wraps to the first");
  doc.activeElement = b;
  e = root.pressTab(false);
  assert.equal(e.defaultPrevented, false, "a middle control's Tab is the browser's own");

  // Outside the trap (or on the root itself) Tab still goes to the first control, Shift+Tab to the last.
  doc.activeElement = body;
  root.pressTab(false);
  assert.equal(active(), a, "Tab from outside the trap goes to the first control");
  doc.activeElement = body;
  root.pressTab(true);
  assert.equal(active(), c, "Shift+Tab from outside the trap goes to the last control");
  doc.activeElement = root;
  root.pressTab(false);
  assert.equal(active(), a, "Tab on the root goes to the first control");

  // No tabbable control at all: the root takes focus.
  for (const el of [a, b, c]) el.setAttribute("disabled", "");
  doc.activeElement = b; // disabled, so not in the focusable list
  e = root.pressTab(false);
  assert.equal(active(), root, "with no tabbable control the root takes focus");
  assert.equal(e.defaultPrevented, true);
  dispose();
  assert.equal(active(), root, "cleanup returns focus to the opener (the root was focused before)");
});
