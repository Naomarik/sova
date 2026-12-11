// Run: pnpm test -- src/lib/socket.browser.test.ts (Solid's reactive build, a stand-in WebSocket).
// A chat socket's first connect can wait for the file's rows (§chat.transcript/instant-open), and
// every connect reads its URL again, so it names the rows the view holds by then. Coming back to the
// page (lib/page-back) tries a dropped socket again at once, one dial at a time.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const g = globalThis as Record<string, unknown>;
const made: { url: string; sock: FakeSocket }[] = [];
/** Sockets open or still connecting, right now. */
const live = () => made.filter((m) => m.sock.readyState < 2).length;
/** The most sockets open or connecting at one moment, counted as each one is made. */
let mostLive = 0;
class FakeSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  closedWith: number | null = null;
  constructor(url: string) {
    made.push({ url, sock: this });
    mostLive = Math.max(mostLive, live());
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  /** The connection ends without the client asking (1006: dropped; before open, a refused upgrade looks the same). */
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  send() {}
  close(code?: number) {
    this.readyState = 3;
    this.closedWith = code ?? null;
  }
}
g.WebSocket = FakeSocket;

// The page the hub (lib/page-back) binds to, set before the first socket subscribes to it.
class FakeTarget {
  listeners = new Map<string, Set<() => void>>();
  addEventListener = (type: string, fn: () => void) => {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  };
  removeEventListener = (type: string, fn: () => void) => void this.listeners.get(type)?.delete(fn);
  fire(type: string) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn();
  }
}
const win = new FakeTarget();
const doc = Object.assign(new FakeTarget(), { hidden: false });
g.addEventListener = win.addEventListener;
g.removeEventListener = win.removeEventListener;
g.document = doc;
const hide = () => {
  doc.hidden = true;
  doc.fire("visibilitychange");
};
const show = () => {
  doc.hidden = false;
  doc.fire("visibilitychange");
};
/** Each way the reader comes back to the page. */
const RETURNS: [string, () => void][] = [
  ["visible", show],
  ["focus", () => win.fire("focus")],
  ["online", () => win.fire("online")],
  ["pageshow", () => win.fire("pageshow")],
];
const allReturns = () => {
  for (const [, back] of RETURNS) back();
};

// The token gate's probe (lib/auth checkAccess) after a close that may be a refusal: each one waits
// here until the test answers it.
const probes: ((status: number) => void)[] = [];
g.fetch = () => new Promise((resolve) => probes.push((status) => resolve({ status, json: async () => ({}) })));

const solid = await import("solid-js");
const { createReconnectingSocket, AWAY_RECONNECT_MS } = await import("./socket");
const { onUnauthorized, resetAuthForTest } = await import("./auth");

test("after: no socket until the promise settles, status connecting meanwhile; then one connect", async () => {
  made.length = 0;
  let release!: () => void;
  const after = new Promise<void>((r) => (release = r));
  const { status, dispose } = solid.createRoot((dispose) => ({ status: createReconnectingSocket("ws://h/a", { onMessage() {}, after }).status, dispose }));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(made.length, 0);
  assert.equal(status(), "connecting");
  release();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(made.length, 1);
  dispose();
});

test("after: a failed read connects too; a view closed meanwhile never connects", async () => {
  made.length = 0;
  const failed = solid.createRoot((dispose) => {
    createReconnectingSocket("ws://h/b", { onMessage() {}, after: Promise.reject(new Error("no file")) });
    return dispose;
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(made.length, 1);
  failed();
  made.length = 0;
  let release!: () => void;
  const closed = solid.createRoot((dispose) => {
    createReconnectingSocket("ws://h/c", { onMessage() {}, after: new Promise<void>((r) => (release = r)) });
    return dispose;
  });
  closed();
  release();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(made.length, 0);
});

test("a URL function is read at every connect", async () => {
  made.length = 0;
  let last = "r1";
  const s = solid.createRoot((dispose) => ({ socket: createReconnectingSocket(() => `ws://h/d?have=${last}`, { onMessage() {} }), dispose }));
  assert.equal(made[0]!.url, "ws://h/d?have=r1");
  last = "r2";
  s.socket.reconnect();
  assert.equal(made.at(-1)!.url, "ws://h/d?have=r2");
  s.dispose();
});

test("afterMs: a first-connect wait that never settles connects once the time is up, once", async () => {
  made.length = 0;
  let last: string | undefined;
  const s = solid.createRoot((dispose) => ({
    socket: createReconnectingSocket(() => `ws://h/e${last ? `?have=${last}` : ""}`, { onMessage() {}, after: new Promise<void>(() => {}), afterMs: 20 }),
    dispose,
  }));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(made.length, 0, "not before the time is up");
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(made.length, 1);
  assert.equal(made[0]!.url, "ws://h/e", "nothing painted: no row named");
  s.dispose();
});

test("afterMs: a read that lands first connects at once, and the timer adds no second socket", async () => {
  made.length = 0;
  let release!: () => void;
  const s = solid.createRoot((dispose) => {
    createReconnectingSocket("ws://h/f", { onMessage() {}, after: new Promise<void>((r) => (release = r)), afterMs: 30 });
    return dispose;
  });
  release();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(made.length, 1);
  s();
});

// A chat closed while quiet (§chat.transcript/instant-open, §app.chat-processes/idle-stop).

test("an older bundle, which doesn't know `closed`: the chat's quiet close comes with a code its socket never retries", async () => {
  const { CHAT_CLOSED_CLOSE_CODE } = await import("../../shared/protocol");
  made.length = 0;
  const seen: unknown[] = [];
  // As an old ChatView: every message ignored but the ones it knows; reconnects are the socket's.
  const s = solid.createRoot((dispose) => ({ socket: createReconnectingSocket("ws://h/i", { onMessage: (m) => void seen.push(m) }), dispose }));
  const sock = made[0]!.sock;
  sock.readyState = 1;
  sock.onopen?.();
  sock.onmessage?.({ data: JSON.stringify({ type: "closed", reason: "idle" }) });
  sock.onclose?.({ code: CHAT_CLOSED_CLOSE_CODE });
  await new Promise((r) => setTimeout(r, 1_200)); // past the first retry's 1 s
  assert.equal(made.length, 1, "never reconnected, so the chat is never reopened");
  assert.equal(s.socket.status(), "closed");
  s.dispose();
});

test("a start that failed only for being slow: the socket never starts it again, while 4500 still reconnects", async () => {
  const { CHAT_SLOW_START_CLOSE_CODE } = await import("../../shared/protocol");
  made.length = 0;
  const slow = solid.createRoot((dispose) => ({ socket: createReconnectingSocket("ws://h/s", { onMessage() {} }), dispose }));
  const first = made[0]!.sock;
  first.readyState = 1;
  first.onopen?.();
  first.onclose?.({ code: CHAT_SLOW_START_CLOSE_CODE });
  await new Promise((r) => setTimeout(r, 1_200)); // past the first retry's 1 s
  assert.equal(made.length, 1, "no second 60 s start on its own");
  assert.equal(slow.socket.status(), "closed", "the person's next send, or Reconnect, tries again");
  slow.dispose();
  // The control: an internal close is the retry it always was.
  made.length = 0;
  const transient = solid.createRoot((dispose) => ({ socket: createReconnectingSocket("ws://h/t", { onMessage() {} }), dispose }));
  const a = made[0]!.sock;
  a.readyState = 1;
  a.onopen?.();
  a.onclose?.({ code: 4500 });
  await new Promise((r) => setTimeout(r, 1_200));
  assert.equal(made.length, 2, "4500 is transient: the socket dials again");
  transient.dispose();
});

// ---- Coming back to the page --------------------------------------------------------------------

const BACKOFF = [1000, 2000, 5000, 5000, 5000];
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const newest = () => made.at(-1)!.sock;
/** A socket under fake timers; `last` is what its URL names at each connect. */
const start = () => {
  made.length = 0;
  mostLive = 0;
  const opens: boolean[] = [];
  let last = "r1";
  const r = solid.createRoot((dispose) => ({
    socket: createReconnectingSocket(() => `ws://h/p?have=${last}`, { onMessage() {}, onOpen: (again) => void opens.push(again) }),
    dispose,
  }));
  return { ...r, opens, have: (id: string) => void (last = id) };
};
/** Dropped by accident (1001: never a refusal) until its tries run out: "failed". */
const toFailed = (s: ReturnType<typeof start>) => {
  newest().drop(1001);
  for (const ms of BACKOFF) {
    mock.timers.tick(ms);
    newest().drop(1001);
  }
  assert.equal(s.socket.status(), "failed");
};
const timed = async (body: () => Promise<void> | void) => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  try {
    await body();
  } finally {
    // The page shown again and no lock left over, whatever the case did.
    doc.hidden = false;
    resetAuthForTest();
    mock.timers.reset();
  }
};

test("given up: each way back dials once at once, with a fresh set of tries", () =>
  timed(() => {
    for (const [name, back] of RETURNS) {
      const s = start();
      toFailed(s);
      const n = made.length;
      back();
      assert.equal(made.length, n + 1, `${name}: one dial`);
      assert.equal(s.socket.status(), "connecting", `${name}: as a retry reads`);
      newest().drop(1001);
      assert.equal(s.socket.status(), "reconnecting", `${name}: a drop now backs off again rather than giving up`);
      assert.equal(s.socket.attempt(), 1, `${name}: from the first try`);
      assert.equal(mostLive, 1);
      s.dispose();
    }
  }));

test("several signals at once are one dial; none beside a dial in flight, none within a second of the last", () =>
  timed(() => {
    const s = start();
    toFailed(s);
    const n = made.length;
    allReturns();
    assert.equal(made.length, n + 1, "visible, focus, online and pageshow together: one dial");
    mock.timers.tick(200);
    newest().drop(1001); // failed fast: backing off from here, its retry in 1 s
    allReturns();
    assert.equal(made.length, n + 1, "the last return's dial was less than a second ago");
    mock.timers.tick(1000);
    assert.equal(made.length, n + 2, "the backoff's own retry still comes");
    mock.timers.tick(5_000);
    allReturns();
    assert.equal(made.length, n + 2, "a dial in flight: no second one, however long since the last return");
    assert.equal(mostLive, 1);
    s.dispose();
  }));

test("backing off: a return dials at once, restarts the tries and keeps saying reconnecting; the old retry never comes", () =>
  timed(() => {
    const s = start();
    newest().open();
    newest().drop(); // opened, so a plain drop: retry in 1 s
    mock.timers.tick(1000);
    newest().drop(1001); // retry 2 in 2 s
    mock.timers.tick(2000);
    newest().drop(1001); // retry 3 in 5 s
    assert.equal(s.socket.attempt(), 3);
    const n = made.length;
    win.fire("focus");
    assert.equal(made.length, n + 1, "at once");
    assert.equal(s.socket.status(), "reconnecting", "no blink to connecting");
    assert.equal(s.socket.attempt(), 0, "fresh tries");
    mock.timers.tick(10_000);
    assert.equal(made.length, n + 1, "the retry that was due adds no socket");
    newest().open();
    assert.equal(s.socket.status(), "open");
    assert.deepEqual(s.opens, [false, true]);
    assert.equal(mostLive, 1);
    s.dispose();
  }));

test("a socket closed on purpose, or a page hidden or locked, never dials", () =>
  timed(async () => {
    const cases: [string, (s: ReturnType<typeof start>) => Promise<void> | void, () => void][] = [
      ["disposed", (s) => s.dispose(), allReturns],
      ["closed by its view (asleep, archived)", (s) => s.socket.close(), allReturns],
      ["released to a courier", (s) => void s.socket.release(), allReturns],
      [
        "a close no reconnect fixes (4422)",
        (s) => {
          newest().open();
          newest().drop(4422);
          assert.equal(s.socket.status(), "closed");
        },
        allReturns,
      ],
      [
        "a refused token",
        async (s) => {
          newest().drop(1006); // before it opened: the gate is asked
          probes.shift()!(401);
          await flush();
          assert.equal(s.socket.status(), "closed");
          resetAuthForTest(); // the socket stays down on its own, the page unlocked or not
        },
        allReturns,
      ],
      [
        "asleep, hidden 10 minutes",
        (s) => {
          s.socket.close();
          hide();
          mock.timers.tick(10 * 60_000);
        },
        allReturns,
      ],
      ["given up, page hidden", toFailed, () => {
        doc.hidden = true;
        for (const type of ["focus", "online", "pageshow", "visibilitychange"]) win.fire(type), doc.fire(type);
      }],
      ["given up, page locked", (s) => {
        toFailed(s);
        onUnauthorized({}, { storage: null, reload() {} });
      }, allReturns],
    ];
    for (const [name, put, back] of cases) {
      const s = start();
      await put(s);
      const n = made.length;
      back();
      mock.timers.tick(60_000);
      await flush();
      assert.equal(made.length, n, name);
      assert.equal(probes.length, 0, `${name}: no probe either`);
      s.dispose();
      doc.hidden = false;
      show();
      resetAuthForTest();
    }
  }));

test("hidden 5 minutes or more, a socket that looks open reconnects once on the way back; less, it is left alone", () =>
  timed(() => {
    for (const [away, again] of [
      [AWAY_RECONNECT_MS - 60_000, false],
      [AWAY_RECONNECT_MS - 1, false],
      [AWAY_RECONNECT_MS, true],
      [2 * AWAY_RECONNECT_MS, true],
    ] as const) {
      const s = start();
      const first = newest();
      first.open();
      s.have("r2");
      hide();
      mock.timers.tick(away);
      allReturns(); // shown, then focused, …: one return
      mock.timers.tick(1_500);
      win.fire("focus"); // and focused again later: never away, an open socket stays
      const label = `${away} ms away`;
      if (!again) {
        assert.equal(made.length, 1, label);
        assert.equal(s.socket.status(), "open", label);
        s.dispose();
        continue;
      }
      assert.equal(made.length, 2, `${label}: exactly one new socket`);
      assert.equal(first.closedWith, 1000, `${label}: the old one closed as a client close`);
      assert.equal(s.socket.status(), "connecting", `${label}: reads as a reconnect`);
      assert.equal(made[1]!.url, "ws://h/p?have=r2", `${label}: resumes after the last row held`);
      newest().open();
      assert.deepEqual(s.opens, [false, true], label);
      assert.equal(mostLive, 1, label);
      s.dispose();
    }
  }));

// The trap: a close that may be a refusal asks the gate first, and its answer once scheduled a
// retry of its own beside the chain a return had started. Broken by dropping the generation checks
// (in onclose's checkAccess().then and in the retry's timer): two sockets at the first step.
test("a gate check answered after a return's dial schedules nothing: one chain, one socket per backoff step", () =>
  timed(async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const s = start();
      newest().drop(1006); // before it opened: probe 1, held
      assert.equal(probes.length, 1);
      show();
      assert.equal(made.length, 2, "the return dials while the probe waits");
      newest().drop(1006); // that dial fails the same way: probe 2, held
      assert.equal(probes.length, 2);
      const held = probes.splice(0);
      for (const i of order) held[i]!(200);
      await flush();
      for (const [step, ms] of BACKOFF.entries()) {
        const n: number = made.length;
        mock.timers.tick(ms);
        assert.equal(made.length, n + 1, `order ${order}: one socket at step ${step + 1}`);
        assert.equal(live(), 1);
        newest().drop(1001);
      }
      assert.equal(s.socket.status(), "failed");
      assert.equal(mostLive, 1, `order ${order}: never two open or connecting`);
      s.dispose();
    }
  }));

// ---- A close the server chose (onClose) ---------------------------------------------------------

// A message over the chat's limit (shared/chat-frame): the server closes 1009, the view hands that
// connection's sends back before the status moves, and the socket reconnects once on the usual
// backoff, never at once and never giving up for it (nothing is resent, so nothing repeats it).
test("onClose: told the server's close code before the status moves; never for a close the view made", () =>
  timed(() => {
    made.length = 0;
    const told: { code: number; status: string }[] = [];
    const s = solid.createRoot((dispose) => {
      const socket: ReturnType<typeof createReconnectingSocket> = createReconnectingSocket("ws://h/z", { onMessage() {}, onClose: (code) => void told.push({ code, status: socket.status() }) });
      return { socket, dispose };
    });
    newest().open();
    newest().drop(1009);
    assert.deepEqual(told, [{ code: 1009, status: "open" }], "before reconnecting is said");
    assert.equal(s.socket.status(), "reconnecting", "1009 is not a permanent close");
    assert.equal(made.length, 1, "no dial at once");
    mock.timers.tick(BACKOFF[0]!);
    assert.equal(made.length, 2, "one dial on the first backoff step");
    newest().open();
    s.socket.reconnect();
    s.socket.close();
    assert.deepEqual(told.map((t) => t.code), [1009], "a reconnect or close the view made tells nothing");
    s.dispose();
  }));
