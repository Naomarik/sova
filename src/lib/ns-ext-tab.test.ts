// An extension's New Session tab (ext-contract-v1.23): the answer it gives, how it is asked, the
// messages its frame may post and the start it may ask for.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import type { ExtensionInfo } from "../../shared/protocol";
import {
  askNewSessionTabs,
  clampFrameHeight,
  extTabBlocked,
  NS_FRAME_HEIGHT_MIN,
  NS_PRIMARY,
  NS_SIZE,
  NS_TAB_ANSWER_MAX_BYTES,
  newSessionTabExtensions,
  parseTabMessage,
  startFallbackHost,
  tabHolds,
  validateTabAnswer,
} from "./ns-ext-tab";
import { createSlotPolicy, MUTE_AFTER } from "./reply-slot";
import { ICON_NAMES } from "./icon-names";
import { START_SESSION, START_SESSION_ACK } from "./start-session";

/** Lets the asks' promises run until `ok` holds (every answer here is handed over by the test, never timed). */
const until = async (ok: () => boolean) => {
  for (let i = 0; i < 1000 && !ok(); i++) await new Promise((r) => setTimeout(r, 0));
  assert.ok(ok());
};
const ext = (id: string, over: Partial<ExtensionInfo> = {}): ExtensionInfo => ({ id, title: id, status: "ok", offers: { screens: ["new-session"] }, ...over });

describe("validateTabAnswer", () => {
  const good = { label: "Office Box", icon: "building", host: "office", route: "new-session" };

  test("a whole answer is a tab; absent fields fall back to the extension's icon, any host, its home", () => {
    assert.deepEqual(validateTabAnswer({ tab: good }, { id: "acme" }).tab, { id: "ext:acme", extension: "acme", label: "Office Box", icon: "building", host: "office", route: "new-session" });
    assert.deepEqual(validateTabAnswer({ tab: { label: "Box" } }, { id: "acme", icon: "wrench" }), {
      tab: { id: "ext:acme", extension: "acme", label: "Box", icon: "wrench", host: null, route: null },
      bad: false,
    });
    assert.equal(validateTabAnswer({ tab: { label: "Box", host: null, route: "" } }, { id: "a" }).tab?.icon, "sliders");
  });

  test("an icon Sova doesn't draw gives the extension's own, else sliders; every name it draws is a shipped icon", () => {
    assert.equal(validateTabAnswer({ tab: { label: "Box", icon: "no-such-icon" } }, { id: "a", icon: "wrench" }).tab?.icon, "wrench");
    assert.equal(validateTabAnswer({ tab: { label: "Box", icon: "no-such-icon" } }, { id: "a", icon: "nor-this" }).tab?.icon, "sliders");
    for (const name of ICON_NAMES) assert.ok(existsSync(join(import.meta.dirname, "..", "..", "public", "icons", `${name}.svg`)), name);
  });

  test("no tab this time is not a fault", () => {
    for (const raw of [{}, { tab: null }]) assert.deepEqual(validateTabAnswer(raw, { id: "a" }), { tab: null, bad: false });
  });

  test("each rule's edge refuses the whole answer", () => {
    const bad: unknown[] = [
      null,
      [],
      "tab",
      { tab: [] },
      { tab: "Box" },
      { tab: { ...good, label: "" } },
      { tab: { ...good, label: "x".repeat(25) } },
      { tab: { ...good, label: " Box" } },
      { tab: { ...good, label: "<b>Box</b>" } },
      { tab: { ...good, label: "Box\nTwo" } },
      { tab: { ...good, icon: "Building" } },
      { tab: { ...good, icon: "../x" } },
      { tab: { ...good, host: "Office" } },
      { tab: { ...good, host: 3 } },
      { tab: { ...good, route: "#/x" } },
      { tab: { ...good, route: "a b" } },
    ];
    for (const raw of bad) assert.deepEqual(validateTabAnswer(raw, { id: "a" }), { tab: null, bad: true }, JSON.stringify(raw));
    assert.equal(validateTabAnswer({ tab: { ...good, label: "x".repeat(24) } }, { id: "a" }).bad, false, "24 characters is the most");
  });
});

describe("askNewSessionTabs", () => {
  const answer = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  /** A policy of its own per case: nothing hidden, nothing muted. */
  const fresh = () => {
    const kept = new Map<string, string>();
    return createSlotPolicy({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) }, "test.ns-tab.off");
  };
  const idOf = (url: string) => url.split("/")[2]!;

  test("asks only running extensions with a page whose offers name the place, once each", async () => {
    const list = [
      ext("b"),
      ext("down", { status: "down" }),
      ext("nopage", { page: false }),
      ext("changed", { changed: true }),
      ext("other", { offers: { screens: ["card"] } }),
      ext("none", { offers: undefined }),
      ext("a"),
    ];
    assert.deepEqual(newSessionTabExtensions(list).map((e) => e.id), ["b", "a"]);
    const asked: string[] = [];
    await askNewSessionTabs(list, { policy: fresh(), fetch: async (url) => (asked.push(url), answer({ tab: { label: "X" } })) });
    assert.deepEqual(asked.sort(), ["/ext/a/api/screens/new-session", "/ext/b/api/screens/new-session"]);
    assert.deepEqual(await askNewSessionTabs([ext("x", { offers: { screens: ["row"] } })], { policy: fresh(), fetch: async () => assert.fail("never asked") }), []);
  });

  test("each tab is told as its answer arrives, so a slow one holds no other back; the result keeps that order", async () => {
    // Every order the three answers can arrive in: the tabs come in exactly that order, whatever the list's.
    const ids = ["a", "b", "c"];
    const orders = ids.flatMap((x) => ids.filter((y) => y !== x).flatMap((y) => ids.filter((z) => z !== x && z !== y).map((z) => [x, y, z])));
    for (const order of orders) {
      const held = new Map<string, () => void>();
      const told: string[] = [];
      const asking = askNewSessionTabs(ids.map((id) => ext(id)), {
        policy: fresh(),
        onTab: (t) => told.push(t.extension),
        fetch: (url) => new Promise<Response>((r) => held.set(idOf(url), () => r(answer({ tab: { label: idOf(url).toUpperCase() } })))),
      });
      await until(() => held.size === 3);
      for (const [i, id] of order.entries()) {
        held.get(id)!();
        await until(() => told.length === i + 1);
        assert.deepEqual(told, order.slice(0, i + 1), `told ${id} before the rest answered`);
      }
      assert.deepEqual((await asking).map((t) => t.extension), order);
    }
  });

  test("a bad, failed, oversize or late answer is no tab, warned; the others still show", async () => {
    const warned: string[] = [];
    const tabs = await askNewSessionTabs([ext("bad"), ext("http"), ext("big"), ext("late"), ext("good")], {
      policy: fresh(),
      timeoutMs: 30,
      warn: (m) => warned.push(m),
      fetch: async (url) => {
        if (url.includes("/bad/")) return answer({ tab: { label: "<x>" } });
        if (url.includes("/http/")) return answer({ error: "no" }, 500);
        if (url.includes("/big/")) return answer({ tab: { label: "Big" }, pad: "x".repeat(NS_TAB_ANSWER_MAX_BYTES) });
        if (url.includes("/late/")) return new Promise<Response>(() => {});
        return answer({ tab: { label: "Good" } });
      },
    });
    assert.deepEqual(tabs.map((t) => t.extension), ["good"]);
    assert.deepEqual(warned.map((w) => w.slice(0, w.indexOf("]") + 1)).sort(), ["[ext bad]", "[ext big]", "[ext http]", "[ext late]"]);
  });

  test("Hide in New Session: never asked; MUTE_AFTER misses in a row: muted, never asked again until the page reloads", async () => {
    const policy = fresh();
    policy.setOff("hidden", true);
    const asked: string[] = [];
    const ask = () =>
      askNewSessionTabs([ext("hidden"), ext("bad"), ext("ok"), ext("empty")], {
        policy,
        warn: () => {},
        fetch: async (url) => (asked.push(idOf(url)), answer(url.includes("/bad/") ? { tab: { label: "<x>" } } : url.includes("/empty/") ? {} : { tab: { label: "Ok" } })),
      });
    for (let i = 0; i < MUTE_AFTER; i++) await ask();
    assert.deepEqual([policy.isMuted("bad"), policy.isMuted("ok"), policy.isMuted("empty")], [true, false, false], "no tab this time is no miss");
    asked.length = 0;
    await ask();
    assert.deepEqual(asked.sort(), ["empty", "ok"], "neither the hidden nor the muted one is asked");
    // A good answer in between starts the count again.
    const flaky = fresh();
    let n = 0;
    for (let i = 0; i < MUTE_AFTER * 2; i++) await askNewSessionTabs([ext("f")], { policy: flaky, warn: () => {}, fetch: async () => answer(n++ % MUTE_AFTER === MUTE_AFTER - 1 ? { tab: { label: "F" } } : "nope") });
    assert.equal(flaky.isMuted("f"), false);
  });

  test("once the dialog closes (abort), nothing more is told and nothing counts against an extension", async () => {
    const policy = fresh();
    // MUTE_AFTER closings in a row: had any of them counted a miss, it would be muted now.
    for (let i = 0; i < MUTE_AFTER; i++) {
      const ac = new AbortController();
      const held: (() => void)[] = [];
      const told: string[] = [];
      const asking = askNewSessionTabs([ext("a"), ext("b")], {
        policy,
        signal: ac.signal,
        warn: () => {},
        onTab: (t) => told.push(t.extension),
        fetch: (url) => new Promise<Response>((r) => held.push(() => r(url.includes("/a/") ? answer({ tab: { label: "A" } }) : answer("not json")))),
      });
      await until(() => held.length === 2);
      ac.abort();
      for (const r of held) r();
      assert.deepEqual(await asking, []);
      assert.deepEqual(told, []);
    }
    assert.deepEqual([policy.isMuted("a"), policy.isMuted("b")], [false, false]);
  });
});

describe("extTabBlocked", () => {
  const peers = [{ id: "office" }, { id: "down" }];
  const unavailable = (p: { id: string }) => (p.id === "down" ? "down isn't answering." : null);
  test("a tab with no host works anywhere; a named host must be linked and able to take a session", () => {
    assert.equal(extTabBlocked({ host: null }, [], unavailable), null);
    assert.equal(extTabBlocked({ host: "office" }, peers, unavailable), null);
    assert.equal(extTabBlocked({ host: "down" }, peers, unavailable), "down isn't answering.");
    assert.equal(extTabBlocked({ host: "elsewhere" }, peers, unavailable), "elsewhere isn't linked to this computer.");
    assert.equal(extTabBlocked({ host: "office" }, [], unavailable), "office isn't linked to this computer.", "mesh off");
    assert.equal(extTabBlocked({ host: "me" }, [], () => "x", "me"), null, "this computer's own id");
  });
});

describe("parseTabMessage", () => {
  const frameA = { name: "a" };
  const frameB = { name: "b" };
  const origin = "http://127.0.0.1:4810";
  const frames = new Map<unknown, `ext:${string}`>([
    [frameA, "ext:a"],
    [frameB, "ext:b"],
  ]);
  const parse = (data: unknown, over: { origin?: string; source?: unknown } = {}) => parseTabMessage({ origin: over.origin ?? origin, source: "source" in over ? over.source : frameA, data }, { origin, frames });

  test("only a mounted tab's own frame on this origin is heard, and each message names its tab", () => {
    assert.deepEqual(parse({ type: NS_SIZE, height: 300 }), { tab: "ext:a", message: { kind: "size", height: 300 } });
    assert.deepEqual(parse({ type: NS_SIZE, height: 300 }, { source: frameB })?.tab, "ext:b");
    assert.equal(parse({ type: NS_SIZE, height: 300 }, { origin: "http://evil.test" }), null);
    assert.equal(parse({ type: NS_SIZE, height: 300 }, { source: { name: "page" } }), null);
    assert.equal(parse({ type: NS_SIZE, height: 300 }, { source: null }), null);
    for (const data of [null, "sova:size", [], { type: "sova:route", hash: "#/" }, { type: "sova:open-session" }]) assert.equal(parse(data), null, JSON.stringify(data));
  });

  test("the main button: a plain label of at most 24 characters, enabled and busy as said, off until then", () => {
    assert.deepEqual(parse({ type: NS_PRIMARY, label: "Start", enabled: true })?.message, { kind: "primary", state: { label: "Start", enabled: true, busy: false } });
    assert.deepEqual(parse({ type: NS_PRIMARY })?.message, { kind: "primary", state: { label: null, enabled: false, busy: false } });
    assert.deepEqual(parse({ type: NS_PRIMARY, label: "Starting…", busy: true })?.message, { kind: "primary", state: { label: "Starting…", enabled: false, busy: true } });
    for (const data of [{ label: "x".repeat(25) }, { label: "<b>" }, { label: "" }, { enabled: "yes" }, { busy: 1 }]) {
      const m = parse({ type: NS_PRIMARY, ...data })?.message;
      assert.ok(m && "error" in m, JSON.stringify(data));
    }
  });

  test("a size must be a number; the frame gets it within the least and the room it has", () => {
    for (const height of ["300", -1, Number.NaN, Number.POSITIVE_INFINITY, null]) {
      const m = parse({ type: NS_SIZE, height })?.message;
      assert.ok(m && "error" in m, String(height));
    }
    assert.equal(clampFrameHeight(10, 600), NS_FRAME_HEIGHT_MIN);
    assert.equal(clampFrameHeight(300, 600), 300);
    assert.equal(clampFrameHeight(5000, 600), 600);
    assert.equal(clampFrameHeight(5000, 50), NS_FRAME_HEIGHT_MIN, "no room still leaves the least");
  });

  test("an ack names its tab and the request it answers; a bad id is a fault", () => {
    assert.deepEqual(parse({ type: START_SESSION_ACK, id: "r1" }), { tab: "ext:a", message: { kind: "ack", id: "r1" } });
    assert.deepEqual(parse({ type: START_SESSION_ACK }, { source: frameB }), { tab: "ext:b", message: { kind: "ack", id: undefined } });
    const m = parse({ type: START_SESSION_ACK, id: 7 })?.message;
    assert.ok(m && "error" in m);
  });

  test("a start is checked as POST /api/sessions would take it", () => {
    assert.deepEqual(parse({ type: START_SESSION, target: "box-1", remoteCwd: "/home/u/repo" })?.message, { kind: "start", request: { host: undefined, where: { target: "box-1", remoteCwd: "/home/u/repo" } } });
    const m = parse({ type: START_SESSION })?.message;
    assert.ok(m && "error" in m);
  });
});

describe("tabHolds", () => {
  test("a tab holds the Host at the host it names; at this computer when that is this computer's own id; nowhere when it names none", () => {
    assert.equal(tabHolds({ host: null }, "me"), undefined);
    assert.equal(tabHolds({ host: "me" }, "me"), null);
    assert.equal(tabHolds({ host: "office" }, "me"), "office");
    assert.equal(tabHolds({ host: "office" }, null), "office", "mesh off: no own id");
  });
});

describe("startFallbackHost", () => {
  test("a start naming no host goes to the tab's own host, whatever Host the dialog shows; else the dialog's", () => {
    assert.equal(startFallbackHost({ host: "host-a" }, "host-b"), "host-a", "a hidden tab naming A, the dialog on B: A");
    assert.equal(startFallbackHost({ host: "host-a" }, null), "host-a");
    assert.equal(startFallbackHost({ host: null }, "host-b"), "host-b", "a tab naming no host works on the dialog's Host");
    assert.equal(startFallbackHost(undefined, null), null);
  });
});
