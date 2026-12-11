// `sova:start-session` (ext-contract-v1.23): what a start may ask for and what reaches the server, how it runs,
// the answer and its ack, and the page's one start at a time that every session start shares.
import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import type { SessionSummary } from "../../shared/protocol";
import {
  BUSY,
  BUSY_RESULT,
  createStartGuard,
  createStartLock,
  parseStartAck,
  parseStartSession,
  runStartSession,
  START_SESSION_ACK,
  START_SESSION_RESULT,
  startResultMessage,
  waitForStartAck,
  type StartApi,
} from "./start-session";
import { sovaStartApi } from "./start-session-sova";

const session = (path: string) => ({ path, cwd: "/w", id: "s1", title: "", createdAt: "", lastActiveAt: "", model: null, live: null, busy: false, archived: false, origin: "web" }) as SessionSummary;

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
    for (const b of bad) {
      const r = parseStartSession(b);
      assert.ok("error" in r && r.start === true, `refused, and still answered: ${JSON.stringify(b)}`);
    }
  });
});

describe("a start asks for a place and nothing more", () => {
  // The page's request carries no /ext/ Referer, so the server's guards for an extension's own calls never see it:
  // anything beyond the place must never reach the body (review S2).
  const extra = { prompt: "rm -rf /", model: "x/y", profile: "p", scratch: true, link: "l", byOverseer: true, title: "t", tools: ["bash"], sandbox: "off", helpers: [] };
  const fetched: { url: string; body: unknown }[] = [];
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    fetched.length = 0;
  });

  test("whatever else the message holds, the POST body is the folder, or the target and its folder", async () => {
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      fetched.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(session("/s.jsonl")), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const cases: [Record<string, unknown>, unknown][] = [
      [{ cwd: "/w" }, { cwd: "/w" }],
      [{ target: "box-1", remoteCwd: "/r" }, { target: "box-1", remoteCwd: "/r" }],
    ];
    for (const [place, body] of cases) {
      for (const [k, v] of Object.entries(extra)) {
        const req = parseStartSession({ type: "sova:start-session", ...place, host: null, id: "r", [k]: v });
        assert.ok(!("error" in req), k);
        assert.deepEqual(Object.keys(req).sort(), ["host", "id", "where"], `${k} isn't part of the request`);
        fetched.length = 0;
        assert.equal((await runStartSession(req, null, sovaStartApi)).ok, true);
        assert.deepEqual(fetched, [{ url: "/api/sessions", body }], `${k} never reaches the server`);
      }
    }
  });
});

describe("runStartSession", () => {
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

  test("this computer's own id is this computer: no peer route, no block", async () => {
    for (const req of [{ host: "me", fallback: null }, { host: undefined, fallback: "me" }] as const) {
      const f = fake({ hostProblem: () => "never asked", noteHost: () => assert.fail("not a peer's"), selfId: () => "me" });
      const r = await runStartSession({ host: req.host, where: "/w" }, req.fallback, f.api);
      assert.deepEqual([r.ok, r.ok && r.host, f.calls], [true, null, [["/w", null]]], JSON.stringify(req));
    }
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

describe("the ack of a success answer", () => {
  test("an ack names the request it answers, or none", () => {
    assert.deepEqual(parseStartAck({ type: START_SESSION_ACK, id: "r1" }), { id: "r1" });
    assert.deepEqual(parseStartAck({ type: START_SESSION_ACK }), { id: undefined });
    for (const data of [{ type: START_SESSION_RESULT, id: "r1" }, { type: START_SESSION_ACK, id: "" }, { type: START_SESSION_ACK, id: 1 }, { type: START_SESSION_ACK, id: "x".repeat(65) }]) {
      assert.equal(parseStartAck(data), null, JSON.stringify(data));
    }
  });

  /** A frame's acks, sent by hand; `listening` tells whether Sova still listens. */
  const frame = () => {
    let handler: ((id: string | undefined) => void) | null = null;
    return {
      listen: (onAck: (id: string | undefined) => void) => {
        handler = onAck;
        return () => void (handler = null);
      },
      ack: (id: string | undefined) => handler?.(id),
      listening: () => handler !== null,
    };
  };

  test("only the request's own id counts (none for none); then it stops listening", async () => {
    // [the request's id, the acks the frame sends]: true once one matches.
    const cases: [string | undefined, (string | undefined)[], boolean][] = [
      ["r1", ["r1"], true],
      ["r1", ["r2", undefined, "r1"], true],
      [undefined, [undefined], true],
      [undefined, ["r1"], false],
      ["r1", [undefined], false],
    ];
    for (const [id, acks, counted] of cases) {
      const f = frame();
      const ac = new AbortController();
      const waiting = waitForStartAck(f.listen, id, { timeoutMs: 60_000, signal: ac.signal });
      for (const a of acks) f.ack(a);
      // An ack that doesn't count leaves it waiting: the abort (the dialog closed) ends it.
      if (!counted) ac.abort();
      assert.equal(await waiting, counted, JSON.stringify([id, acks]));
      assert.equal(f.listening(), false, "stopped listening");
    }
  });

  test("no ack: false after the time limit; an abort before it starts: false at once", async () => {
    const f = frame();
    assert.equal(await waitForStartAck(f.listen, "r1", { timeoutMs: 10 }), false);
    assert.equal(f.listening(), false);
    const ac = new AbortController();
    ac.abort();
    assert.equal(await waitForStartAck(frame().listen, "r1", { signal: ac.signal }), false);
  });
});

describe("one session start at a time in the whole page", () => {
  /** A start that runs until `finish`. */
  const held = () => {
    let finish!: () => void;
    const done = new Promise<void>((r) => (finish = r));
    return { done, finish };
  };

  test("an extension's start and every other start (scratch, Create Session) refuse each other while one runs", async () => {
    // Each kind of start, run on one lock: the page's tabs and pages through the guard, the rest on the lock itself.
    type Kind = "extension" | "scratch";
    for (const [first, second] of [
      ["extension", "scratch"],
      ["scratch", "extension"],
      ["extension", "extension"],
      ["scratch", "scratch"],
    ] as [Kind, Kind][]) {
      const lock = createStartLock();
      const ran: string[] = [];
      const h = held();
      const guard = createStartGuard(
        {
          create: async (where) => {
            ran.push(`extension ${where}`);
            if (where === "/first") await h.done;
            return session("/s.jsonl");
          },
          hostProblem: () => null,
          noteHost: () => {},
        },
        lock,
      );
      const start = (kind: Kind, which: string) =>
        kind === "extension"
          ? guard.run({ host: undefined, where: `/${which}` }, null)
          : lock.run(async () => {
              ran.push(`scratch /${which}`);
              if (which === "first") await h.done;
              return "made";
            });
      const one = start(first, "first");
      assert.equal(lock.busy(), true);
      const two = await start(second, "second");
      assert.deepEqual(two, second === "extension" ? BUSY_RESULT : BUSY, `${second} refused during ${first}`);
      h.finish();
      await one;
      assert.deepEqual(ran, [`${first} /first`], "only the first ran");
      assert.equal(lock.busy(), false);
      assert.notEqual(await start(second, "third"), second === "extension" ? BUSY_RESULT : BUSY, "free again after");
    }
  });

  test("a start's answer, ack and opening run while it still holds the lock; a failure frees it", async () => {
    const lock = createStartLock();
    const guard = createStartGuard({ create: async () => session("/s.jsonl"), hostProblem: () => null, noteHost: () => {} }, lock);
    let during: unknown;
    const r = await guard.run({ host: undefined, where: "/w" }, null, async () => {
      during = await lock.run(async () => "scratch");
    });
    assert.equal(r.ok, true);
    assert.equal(during, BUSY, "a scratch start while the first is still opening is refused");
    await assert.rejects(lock.run(async () => Promise.reject(new Error("boom"))));
    assert.equal(lock.busy(), false, "a start that threw holds nothing");
  });

  test("the page's buttons hear each change of busy", async () => {
    const lock = createStartLock();
    const seen: boolean[] = [];
    const stop = lock.subscribe(() => seen.push(lock.busy()));
    await lock.run(async () => {});
    stop();
    await lock.run(async () => {});
    assert.deepEqual(seen, [true, false]);
  });
});
