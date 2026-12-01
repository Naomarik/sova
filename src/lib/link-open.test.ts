// Where an outside link opens (src/lib/link-open.ts): which window is Sova's app window here, which
// anchor is an outside link, and which clicks the window's one listener takes (prevents the browser's
// own open and hands the link to the server) or leaves to the browser. No DOM: a stand-in window,
// location, Element and fetch, put back after.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { installOutsideLinkClicks, isAppWindowOf, isThisPage, outsideHrefOf, type AnchorLike, type RouteOf } from "./link-open";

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

// ---- a phone, another computer, an ordinary tab: a link to this computer opens where it answers --------

describe("away from the app window, a link to this computer opens at its working address", () => {
  const opened: string[] = [];
  const assigned: string[] = [];
  const asked: Array<[string, boolean]> = [];
  const LOCAL = "http://localhost:5173/a?b=1#c";
  const WORKING = "https://box.example.ts.net:5173/a?b=1#c";
  /** The links' resolver, stood in: this computer's links move to the ts.net name, main Sova's to this page. */
  const routeOf: RouteOf = (href, peer) => {
    asked.push([href, peer]);
    if (peer) return { kind: "peer", open: href, rows: [] };
    if (href.startsWith("http://localhost:4800/")) return { kind: "sova", open: href.replace("http://localhost:4800", "https://box.example.ts.net"), rows: [] };
    return href.startsWith("http://localhost:") ? { kind: "copy", open: href.replace("http://localhost:", "https://box.example.ts.net:"), rows: [] } : { kind: "outside", open: href, rows: [] };
  };
  const savedDoc = (globalThis as Record<string, unknown>).document;
  before(() => {
    g.document = { createElement: () => ({ click(this: { href: string }) { opened.push(this.href); } }) };
    Object.defineProperty(globalThis, "location", {
      configurable: true,
      get: () => ({ hostname, origin: `https://${hostname}`, pathname: "/", assign: (u: string) => assigned.push(u) }),
    });
  });
  after(() => {
    g.document = savedDoc;
  });
  beforeEach(() => {
    opened.length = assigned.length = asked.length = 0;
    display = "browser";
    hostname = "box.example.ts.net";
  });

  test("a tap on a link whose working address differs is taken and opened there, in a new tab, at once", () => {
    const { win, listeners } = fakeWindow();
    installOutsideLinkClicks(win, routeOf);
    for (const [why, ev] of [
      ["a tap", {}],
      ["a middle click", { type: "auxclick", button: 1 }],
      ["Ctrl", { ctrlKey: true }],
    ] as Array<[string, Ev]>) {
      opened.length = 0;
      assert.equal(dispatch(listeners, { ...ev, target: new FakeElement(anchor(LOCAL)) }), true, why);
      assert.deepEqual(opened, [WORKING], `${why}: opened synchronously, inside the click`);
    }
    assert.deepEqual(handedOff, [], "nothing is handed to a browser away from the app window");
  });

  test("left to the browser: a link that works as written, and any link in another mesh computer's chat", () => {
    const { win, listeners } = fakeWindow();
    installOutsideLinkClicks(win, routeOf);
    assert.equal(dispatch(listeners, {}), false, "an outside link");
    const inPeer = { ...anchor(LOCAL), closest: (sel: string) => (sel === "[data-peer-host]" ? {} : null) };
    assert.equal(dispatch(listeners, { target: new FakeElement(inPeer) }), false, "a peer's chat");
    assert.deepEqual(asked.at(-1), [LOCAL, true], "the resolver was told it is a peer's");
    assert.deepEqual(opened, []);
  });

  test("main Sova's own link opens in the Sova the page is in: in place, or in a new tab when asked for one", () => {
    const { win, listeners } = fakeWindow();
    installOutsideLinkClicks(win, routeOf);
    assert.equal(dispatch(listeners, { target: new FakeElement(anchor("http://localhost:4800/#/s/abc")) }), true);
    assert.deepEqual([assigned, opened], [["https://box.example.ts.net/#/s/abc"], []]);
    assigned.length = 0;
    assert.equal(dispatch(listeners, { type: "auxclick", button: 1, target: new FakeElement(anchor("http://localhost:4800/#/s/abc")) }), true);
    assert.deepEqual([assigned, opened], [[], ["https://box.example.ts.net/#/s/abc"]]);
  });
});

test("this page with another route: same origin and path; anything else is not", () => {
  const page = { origin: "https://box.example.ts.net", pathname: "/" };
  assert.equal(isThisPage("https://box.example.ts.net/#/s/1", page), true);
  assert.equal(isThisPage("https://box.example.ts.net/?x=1#/s/1", page), true);
  assert.equal(isThisPage("https://box.example.ts.net/api/x", page), false);
  assert.equal(isThisPage("https://box.example.ts.net:5173/", page), false);
  assert.equal(isThisPage("not a url", page), false);
});
