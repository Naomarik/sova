// Where an outside link opens (src/lib/link-open.ts): which window is Sova's app window here, which
// anchor is an outside link, and which clicks the window's one listener takes (prevents the browser's
// own open and hands the link to the server) or leaves to the browser. No DOM: a stand-in window,
// location, Element and fetch, put back after.
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { installOutsideLinkClicks, isAppWindowOf, outsideHrefOf, type AnchorLike } from "./link-open";

const PAGE = "http://127.0.0.1:4800";
const OUT = "https://example.com/docs";

const anchor = (href: string, target = "_blank", attrs: string[] = []): AnchorLike => ({ href, target, hasAttribute: (n) => attrs.includes(n) });

test("Sova's app window: a loopback page in any display mode but browser; no way to ask is a tab", () => {
  const mode = (m: string) => (q: string) => q === `(display-mode: ${m})`;
  for (const [host, matches, want] of [
    ["127.0.0.1", mode("standalone"), true],
    ["localhost", mode("window-controls-overlay"), true],
    ["[::1]", mode("minimal-ui"), true],
    ["127.0.0.1", mode("browser"), false],
    ["127.0.0.1", null, false],
    ["sova.example.ts.net", mode("standalone"), false],
    ["192.168.1.5", mode("standalone"), false],
  ] as const) assert.equal(isAppWindowOf(host, matches), want, `${host} ${matches ? "" : "(no matchMedia)"}`);
});

test("an outside link is an http(s) anchor opening in a new tab on another origin, never a download", () => {
  for (const [why, a, want] of [
    ["another origin, new tab", anchor(OUT), OUT],
    ["http too", anchor("http://example.com/"), "http://example.com/"],
    ["the page's own origin", anchor(`${PAGE}/#/s/1`), null],
    ["the same tab", anchor(OUT, ""), null],
    ["a named frame", anchor(OUT, "docs"), null],
    ["a download", anchor(OUT, "_blank", ["download"]), null],
    ["mailto:", anchor("mailto:a@example.com"), null],
    ["not an address", anchor("not a url"), null],
    ["loopback on another port is outside", anchor("http://127.0.0.1:5173/"), "http://127.0.0.1:5173/"],
  ] as const) assert.equal(outsideHrefOf(a, PAGE), want, why);
});

// ---- the window's listener ------------------------------------------------------------------------

class FakeElement {
  constructor(private readonly link: AnchorLike | null) {}
  closest(): AnchorLike | null {
    return this.link;
  }
}

const saved = { Element: globalThis.Element, window: globalThis.window, location: globalThis.location, fetch: globalThis.fetch };
const handedOff: string[] = [];
let display = "standalone";
let hostname = "127.0.0.1";
const g = globalThis as Record<string, unknown>;
g.Element = FakeElement;
g.fetch = async (path: string, init: RequestInit) => {
  assert.equal(path, "/api/links/open");
  handedOff.push((JSON.parse(String(init.body)) as { url: string }).url);
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};
Object.defineProperty(globalThis, "location", { configurable: true, get: () => ({ hostname, origin: `http://${hostname}:4800` }) });
g.window = { matchMedia: (q: string) => ({ matches: q === `(display-mode: ${display})` }) };
after(() => {
  Object.defineProperty(globalThis, "location", { configurable: true, writable: true, value: saved.location });
  Object.assign(globalThis, { Element: saved.Element, window: saved.window, fetch: saved.fetch });
});
beforeEach(() => {
  handedOff.length = 0;
  display = "standalone";
  hostname = "127.0.0.1";
});

type Listener = (e: MouseEvent) => void;
function fakeWindow() {
  const listeners: Record<string, Listener[]> = {};
  const win = { addEventListener: (type: string, fn: Listener) => (listeners[type] ??= []).push(fn) };
  return { win: win as unknown as Window, listeners };
}

interface Ev {
  type?: "click" | "auxclick";
  button?: number;
  isTrusted?: boolean;
  defaultPrevented?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  target?: unknown;
}

/** Dispatches one event to every listener of its type; answers whether it was taken (prevented). */
function dispatch(listeners: Record<string, Listener[]>, ev: Ev): boolean {
  let prevented = false;
  const e = { type: "click", button: 0, isTrusted: true, defaultPrevented: false, altKey: false, target: new FakeElement(anchor(OUT)), ...ev, preventDefault: () => void (prevented = true) };
  for (const fn of listeners[e.type] ?? []) fn(e as unknown as MouseEvent);
  return prevented;
}

test("taken and handed off: a trusted plain click or middle click on an outside link in the app window, modifiers but Alt included", () => {
  const { win, listeners } = fakeWindow();
  installOutsideLinkClicks(win);
  for (const [why, ev] of [
    ["a plain click", {}],
    ["a middle click", { type: "auxclick", button: 1 }],
    ["Ctrl", { ctrlKey: true }],
    ["Cmd", { metaKey: true }],
    ["Shift", { shiftKey: true }],
  ] as Array<[string, Ev]>) {
    handedOff.length = 0;
    assert.equal(dispatch(listeners, ev), true, why);
    assert.deepEqual(handedOff, [OUT], why);
  }
});

test("left to the browser, nothing handed off", () => {
  const { win, listeners } = fakeWindow();
  installOutsideLinkClicks(win);
  for (const [why, ev, setup] of [
    ["an untrusted click (Sova's own fallback open)", { isTrusted: false }],
    ["a click another handler took", { defaultPrevented: true }],
    ["Alt", { altKey: true }],
    ["a click with another button", { button: 1 }],
    ["an auxclick that isn't the middle button", { type: "auxclick", button: 2 }],
    ["not inside a link", { target: new FakeElement(null) }],
    ["a target that isn't an element", { target: {} }],
    ["an in-app link", { target: new FakeElement(anchor("http://127.0.0.1:4800/#/s/1")) }],
    ["a link opening in the same tab", { target: new FakeElement(anchor(OUT, "")) }],
    ["an ordinary tab here", {}, () => (display = "browser")],
    ["another computer's page", {}, () => (hostname = "sova.example.ts.net")],
  ] as Array<[string, Ev, (() => void)?]>) {
    display = "standalone";
    hostname = "127.0.0.1";
    setup?.();
    assert.equal(dispatch(listeners, ev), false, why);
    assert.deepEqual(handedOff, [], why);
  }
});

test("installed twice on one window, a click is still handed off once", () => {
  const { win, listeners } = fakeWindow();
  installOutsideLinkClicks(win);
  installOutsideLinkClicks(win);
  assert.equal(dispatch(listeners, {}), true);
  assert.deepEqual(handedOff, [OUT]);
});
