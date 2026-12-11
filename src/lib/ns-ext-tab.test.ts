// An extension's New Session tab (ext-contract-v1.23): the answer it gives, how it is asked, the
// messages its frame may post and the start it may ask for.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { ExtensionInfo, SessionSummary } from "../../shared/protocol";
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
  validateTabAnswer,
} from "./ns-ext-tab";
import { BUSY_RESULT, createStartGuard, parseStartSession, runStartSession, START_SESSION, START_SESSION_RESULT, startResultMessage, type StartApi } from "./start-session";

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

  test("asks only running extensions with a page whose offers name the place, once each, in list order", async () => {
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
    const tabs = await askNewSessionTabs(list, {
      fetch: async (url) => {
        asked.push(url);
        // b answers later than a: the strip still follows the list.
        if (url.includes("/b/")) await new Promise((r) => setTimeout(r, 20));
        return answer({ tab: { label: url.includes("/b/") ? "Bee" : "Ay" } });
      },
    });
    assert.deepEqual(asked.sort(), ["/ext/a/api/screens/new-session", "/ext/b/api/screens/new-session"]);
    assert.deepEqual(tabs.map((t) => t.label), ["Bee", "Ay"]);
    assert.deepEqual(await askNewSessionTabs([ext("x", { offers: { screens: ["row"] } })], { fetch: async () => assert.fail("never asked") }), []);
  });

  test("a bad, failed, oversize or late answer is no tab, warned; the others still show", async () => {
    const warned: string[] = [];
    const tabs = await askNewSessionTabs([ext("bad"), ext("http"), ext("big"), ext("late"), ext("good")], {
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

  test("a start is checked as POST /api/sessions would take it", () => {
    assert.deepEqual(parse({ type: START_SESSION, target: "box-1", remoteCwd: "/home/u/repo" })?.message, { kind: "start", request: { host: undefined, where: { target: "box-1", remoteCwd: "/home/u/repo" } } });
    const m = parse({ type: START_SESSION })?.message;
    assert.ok(m && "error" in m);
  });
});

describe("parseStartSession", () => {
  test("exactly one of cwd or target with remoteCwd; absolute paths; a host id or null; an optional id", () => {
    assert.deepEqual(parseStartSession({ cwd: "/w" }), { host: undefined, where: "/w" });
    assert.deepEqual(parseStartSession({ cwd: "/w", host: null, id: "r-1" }), { host: null, where: "/w", id: "r-1" });
    assert.deepEqual(parseStartSession({ host: "office", target: "box-1", remoteCwd: "/home/demo/repo" }), {
      host: "office",
      where: { target: "box-1", remoteCwd: "/home/demo/repo" },
    });
    const bad: Record<string, unknown>[] = [
      {},
      { cwd: "/w", target: "t", remoteCwd: "/r" },
      { cwd: "w" },
      { cwd: "" },
      { cwd: "/w\n" },
      { cwd: "/" + "x".repeat(4096) },
      { target: "t" },
      { remoteCwd: "/r" },
      { target: "..", remoteCwd: "/r" },
      { target: "a b", remoteCwd: "/r" },
      { target: "t", remoteCwd: "r" },
      { cwd: "/w", host: "Office" },
      { cwd: "/w", host: 1 },
      { cwd: "/w", id: "" },
      { cwd: "/w", id: "x".repeat(65) },
    ];
    for (const b of bad) assert.ok("error" in parseStartSession(b), JSON.stringify(b));
  });
});

describe("runStartSession", () => {
  const session = (path: string) => ({ path, cwd: "/w", id: "s1", title: "", createdAt: "", lastActiveAt: "", model: null, live: null, busy: false, archived: false, origin: "web" }) as SessionSummary;
  const fake = (over: Partial<StartApi> = {}) => {
    const calls: unknown[][] = [];
    const noted: unknown[][] = [];
    const api: StartApi = {
      create: async (where, host) => {
        calls.push([where, host]);
        return session(host ? "/peer-home/s.jsonl" : "/home/s.jsonl");
      },
      hostProblem: (h) => (h === "office" || h === "peer-2" ? null : `${h} isn't linked to this computer.`),
      noteHost: (path, host) => noted.push([path, host]),
      ...over,
    };
    return { api, calls, noted };
  };

  test("on this host, a folder: created here, nothing noted", async () => {
    const f = fake();
    const r = await runStartSession({ host: undefined, where: "/w/app" }, null, f.api);
    assert.equal(r.ok, true);
    assert.deepEqual(f.calls, [["/w/app", null]]);
    assert.deepEqual(f.noted, []);
  });

  test("on a linked host, a target and its folder: created there and noted as that host's", async () => {
    const f = fake();
    const where = { target: "box-1", remoteCwd: "/home/u/repo" };
    const r = await runStartSession({ host: undefined, where }, "office", f.api);
    assert.deepEqual(r.ok && r.host, "office", "an absent host is the caller's (the tab's) host");
    assert.deepEqual(f.calls, [[where, "office"]]);
    assert.deepEqual(f.noted, [["/peer-home/s.jsonl", "office"]]);
    const g = fake();
    await runStartSession({ host: "peer-2", where: "/w" }, "office", g.api);
    assert.deepEqual(g.calls, [["/w", "peer-2"]], "a host it names wins: any linked computer");
    const h = fake();
    await runStartSession({ host: null, where: "/w" }, "office", h.api);
    assert.deepEqual(h.calls, [["/w", null]], "null is this computer");
  });

  test("a host that can't take it, or a server error, is an error and nothing more", async () => {
    const f = fake();
    assert.deepEqual(await runStartSession({ host: "gone", where: "/w" }, null, f.api), { ok: false, error: "gone isn't linked to this computer." });
    assert.deepEqual(f.calls, [], "never sent");
    const g = fake({ create: async () => Promise.reject(new Error("That folder doesn't exist.")) });
    assert.deepEqual(await runStartSession({ host: undefined, where: "/nope" }, null, g.api), { ok: false, error: "That folder doesn't exist." });
    assert.deepEqual(g.noted, []);
  });

  test("the result message carries the path and host, or the error, and the request's id", async () => {
    const r = await runStartSession({ host: undefined, where: "/w" }, "office", fake().api);
    assert.deepEqual(startResultMessage(r, "r1"), { type: START_SESSION_RESULT, ok: true, path: "/peer-home/s.jsonl", host: "office", id: "r1" });
    assert.deepEqual(startResultMessage(BUSY_RESULT), { type: START_SESSION_RESULT, ok: false, error: "busy" });
  });
});

describe("one start at a time, and every start answered", () => {
  test("the guard answers busy while a start runs, for any caller, and frees itself after", async () => {
    let release!: () => void;
    const created: unknown[] = [];
    const guard = createStartGuard({
      create: (where) => {
        created.push(where);
        return new Promise((r) => (release = () => r({ path: "/s.jsonl" } as SessionSummary)));
      },
      hostProblem: () => null,
      noteHost: () => {},
    });
    const first = guard.run({ host: undefined, where: "/a" }, null);
    assert.equal(guard.busy(), true);
    assert.deepEqual(await guard.run({ host: undefined, where: "/b" }, null), BUSY_RESULT, "a second caller (the page, another tab) waits its turn");
    release();
    assert.equal((await first).ok, true);
    assert.equal(guard.busy(), false);
    assert.deepEqual(created, ["/a"], "one session, never two");
  });

  test("a bad start is marked so its sender still gets an answer", () => {
    const r = parseStartSession({ cwd: "relative" });
    assert.ok("error" in r && r.start === true);
    assert.equal(startResultMessage({ ok: false, error: (r as { error: string }).error }).ok, false);
  });

  test("this computer's own id is this computer: no peer route, no block", async () => {
    const calls: unknown[][] = [];
    const r = await runStartSession({ host: "me", where: "/w" }, null, {
      create: async (where, host) => {
        calls.push([where, host]);
        return { path: "/s.jsonl" } as SessionSummary;
      },
      hostProblem: () => "never asked",
      noteHost: () => assert.fail("not a peer's"),
      selfId: () => "me",
    });
    assert.deepEqual([r.ok, calls], [true, [["/w", null]]]);
    assert.equal(extTabBlocked({ host: "me" }, [], () => "x", "me"), null);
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
