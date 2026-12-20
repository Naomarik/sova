// Run: pnpm test -- src/lib/search-live.browser.test.ts (Solid's reactive build).
// Settings → Search's whole wiring (src/lib/search-screen.ts createSearchScreen: poll, form over the standing
// transport, createSearchLive, Try Again, views' source) under Solid's reactive build, DOM-free: a saved switch
// change announces once through the app's live region and its PUT answer becomes the standing; a failed change does
// neither; a change made elsewhere reaches the switch; the standing is read again at 5 s and at 1.5 s while the
// service is settling; Try Again's answer becomes the standing; a failed first form read heals from the poll; the
// default announce is the app's own live region. This file is the proof of SRC-006's announcement, which goes
// through the app's live region and is not drawn in the page.
// Time (R6): about 0.2-0.8 s fresh (bun + Solid's browser build + mock timers; no browser, no DOM).
import assert from "node:assert/strict";
import { mock, test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { LocalSearchState, SearchSettingsInfo, SearchSourceInfo, WebHelperInfo } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import type { SearchScreen } from "./search-screen";
import type { Cells } from "./settings-kit/cells";

// createPoll listens for visibility changes; a bare stand-in is enough here.
(globalThis as { document?: unknown }).document ??= { hidden: false, addEventListener() {}, removeEventListener() {} };

const solid = await import("solid-js");
const { createSearchScreen, SEARCH_POLL_MS, SEARCH_SETTLING_MS } = await import("./search-screen");
const { announcement, unannounce } = await import("./ui-state");

/** Solid's signals as the form's cells (the page's side, src/lib/settings-kit/solid.ts, without the API graph). */
const cells: Cells = {
  cell<T>(initial: T) {
    const [get, set] = solid.createSignal<T>(initial);
    return { get, set: (v: T) => void set(() => v) };
  },
  untracked: solid.untrack,
};

const local = (over: Partial<LocalSearchState>): LocalSearchState => ({
  on: false,
  phase: "off",
  engine: null,
  engines: null,
  container: "sova-sharp-search",
  busy: false,
  since: 0,
  ...over,
});

const HELPERS: WebHelperInfo[] = [{ name: "pdftotext", reads: "PDFs", found: true }];

function sources(local: boolean): SearchSourceInfo[] {
  return [
    { id: "exa", label: "Exa", role: "search, by default", available: true },
    { id: "local", label: "Local search service", role: "search when Exa can't, and reading pages", available: local, ...(local ? {} : { why: "turned off" }) },
  ];
}

function info(on: boolean, over: Partial<LocalSearchState> = {}, extra: Partial<SearchSettingsInfo> = {}): SearchSettingsInfo {
  return {
    settings: { version: 1, localService: on },
    local: local({ on, phase: on ? "ready" : "off", ...over }),
    sources: sources(on),
    helpers: HELPERS,
    file: "/tmp/search-settings.json",
    ...extra,
  };
}

// A bounded number of microtask turns, never a macrotask wait: a break that leaves the follow effect reloading
// (a plain transport feeding a stale poll) keeps the microtask queue busy forever, so a setImmediate here would
// never fire and the test would hang instead of reaching its failing assertion.
const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};

interface MountOptions {
  initial: () => SearchSettingsInfo;
  /** Fail this many of the form's own GET reads (the poll still answers). */
  failFormGets?: number;
  /** What Try Again's POST answers, or null for a 409 refusal. */
  startInfo?: SearchSettingsInfo | null;
  /** Use the screen's default announce (the app's own live region, ui-state `announcement()`) instead of a spy. */
  defaultAnnounce?: boolean;
}

function mount(opts: MountOptions) {
  const calls = { poll: 0, get: 0, put: 0, start: 0 };
  const announces: string[] = [];
  let server = opts.initial();
  let failFormGets = opts.failFormGets ?? 0;
  let putFails = false;
  let failPoll = false;
  const startInfo = opts.startInfo ?? null;

  const transport: Transport = async (path, init) => {
    if (path === "/api/settings/search") {
      if ((init?.method ?? "GET") === "PUT") {
        calls.put++;
        if (putFails) return Response.json({ error: "The settings file is locked." }, { status: 409 });
        const body = JSON.parse(String(init?.body)) as { localService: boolean };
        server = info(body.localService);
        return Response.json(server);
      }
      calls.get++;
      if (failFormGets > 0) {
        failFormGets--;
        throw new Error("The server isn't reachable.");
      }
      return Response.json(server);
    }
    if (path === "/api/settings/search/local/start" && init?.method === "POST") {
      calls.start++;
      if (!startInfo) return Response.json({ error: "The engine isn't ready." }, { status: 409 });
      server = startInfo;
      return Response.json(server);
    }
    return new Response("no route", { status: 404 });
  };

  let screen!: SearchScreen;
  const dispose = solid.createRoot((d) => {
    screen = createSearchScreen({
      fetcher: async () => {
        calls.poll++;
        if (failPoll) throw new Error("The server isn't reachable.");
        return server;
      },
      transport,
      cells,
      copy: async () => true,
      ...(opts.defaultAnnounce ? {} : { announce: (words: string) => announces.push(words) }),
      hidden: () => false,
    });
    return d;
  });

  return {
    screen,
    poll: screen.poll,
    form: screen.form,
    field: () => screen.field,
    live: screen.live,
    action: screen.action,
    announces,
    calls,
    transport,
    setServer: (next: SearchSettingsInfo) => void (server = next),
    setPutFails: (v: boolean) => void (putFails = v),
    setFailPoll: (v: boolean) => void (failPoll = v),
    dispose,
  };
}

test("a saved switch change announces once with the right word and its PUT answer becomes the standing", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let w!: ReturnType<typeof mount>;
  try {
    w = mount({ initial: () => info(false) });
    await flush();
    assert.equal(w.field().saved(), false);
    assert.equal(w.poll.data()?.settings.localService, false);

    w.field().pick(true);
    await w.form.save();
    await flush();
    assert.deepEqual(w.announces, ["Local search service on."], "one announcement, the switch's own words");
    assert.equal(w.field().saved(), true);
    assert.equal(w.poll.data()?.settings.localService, true, "the PUT's answer is the standing the views draw");
    assert.equal(w.poll.data()?.local.on, true);
    assert.equal(w.calls.put, 1);
    assert.equal(w.calls.get, 2, "one initial read and the write's own fresh read; no extra read after the save");
    assert.equal(w.calls.poll, 1, "no extra poll read for the saved change");

    w.field().pick(false);
    await w.form.save();
    await flush();
    assert.deepEqual(w.announces, ["Local search service on.", "Local search service off."], "once per saved change");
    assert.equal(w.poll.data()?.settings.localService, false);
    assert.equal(w.calls.put, 2);
  } finally {
    w?.dispose();
    mock.timers.reset();
  }
});

test("a failed switch change announces nothing and leaves the standing and the switch as they were", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let w!: ReturnType<typeof mount>;
  try {
    w = mount({ initial: () => info(false) });
    await flush();
    w.setPutFails(true);
    w.field().pick(true);
    await w.form.save();
    await flush();
    assert.deepEqual(w.announces, [], "a failed change announces nothing");
    assert.equal(w.poll.data()?.settings.localService, false, "the standing stays off");
    assert.equal(w.field().saved(), false, "the switch reverts");
    assert.equal(w.form.error()?.message, "Couldn't turn the local search service on. The settings file is locked.");
  } finally {
    w?.dispose();
    mock.timers.reset();
  }
});

test("a change made elsewhere reaches the switch on the poll", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let w!: ReturnType<typeof mount>;
  try {
    w = mount({ initial: () => info(false) });
    await flush();
    assert.equal(w.field().saved(), false);
    w.setServer(info(true));
    mock.timers.tick(5000);
    await flush();
    assert.equal(w.calls.poll, 2, "the 5 s poll read again");
    assert.equal(w.poll.data()?.settings.localService, true);
    assert.equal(w.field().saved(), true, "the standing read elsewhere reached the switch");
  } finally {
    w?.dispose();
    mock.timers.reset();
  }
});

test("the standing is read again at 5 s, and at 1.5 s while the service is settling", async () => {
  // The two intervals are pinned: the screen reads again every 5 s, and every 1.5 s while settling.
  assert.equal(SEARCH_POLL_MS, 5000);
  assert.equal(SEARCH_SETTLING_MS, 1500);
  mock.timers.enable({ apis: ["setTimeout"] });
  let moving!: ReturnType<typeof mount>;
  let idle!: ReturnType<typeof mount>;
  try {
    moving = mount({ initial: () => info(true, { phase: "building", busy: true }) });
    await flush();
    assert.equal(moving.calls.poll, 1);
    mock.timers.tick(1500);
    await flush();
    assert.equal(moving.calls.poll, 2, "settling reads again at 1.5 s");

    idle = mount({ initial: () => info(false) });
    await flush();
    assert.equal(idle.calls.poll, 1);
    mock.timers.tick(1500);
    await flush();
    assert.equal(idle.calls.poll, 1, "no settling read while nothing moves");
    mock.timers.tick(5000);
    await flush();
    assert.equal(idle.calls.poll, 2, "the standing is read again at 5 s");
  } finally {
    moving?.dispose();
    idle?.dispose();
    mock.timers.reset();
  }
});

test("Try Again's answer becomes the standing, and its refusal is said in its own words", async () => {
  const running = info(true, { phase: "running" });
  const w = mount({ initial: () => info(true, { phase: "cant-start", why: "no container engine" }), startInfo: running });
  await flush();
  const out = await w.action.press(async () => true);
  assert.equal(out.status, "saved");
  assert.equal(w.calls.start, 1);
  assert.equal(w.poll.data()?.local.phase, "running", "Try Again's answer is the standing");
  assert.equal(w.poll.data()?.local.on, true);
  assert.equal(w.poll.data()?.settings.localService, true);
  w.dispose();

  const refused = mount({ initial: () => info(true, { phase: "cant-start" }), startInfo: null });
  await flush();
  const before = refused.poll.data();
  assert.equal((await refused.action.press(async () => true)).status, "refused");
  assert.equal(refused.action.error()?.message, "Couldn't start the local search service. The engine isn't ready.");
  assert.equal(refused.poll.data(), before, "a refusal leaves the standing");
  refused.dispose();
});

test("a failed first form read heals when the poll brings the standing", async () => {
  const w = mount({ initial: () => info(true), failFormGets: 1 });
  await flush();
  assert.equal(w.form.loadError(), null);
  assert.equal(w.field().saved(), true, "the form recovered from the poll's standing");
  assert.equal(w.calls.get, 2, "the form read again after the failure");
  w.dispose();
});

test("the screen's default announce is the app's own live region", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let w!: ReturnType<typeof mount>;
  try {
    unannounce(announcement());
    w = mount({ initial: () => info(false), defaultAnnounce: true });
    await flush();
    w.field().pick(true);
    await w.form.save();
    await flush();
    assert.equal(announcement(), "Local search service on.", "the save spoke through ui-state's live region");
    w.field().pick(false);
    await w.form.save();
    await flush();
    assert.equal(announcement(), "Local search service off.");
    unannounce(announcement());
  } finally {
    w?.dispose();
    mock.timers.reset();
  }
});
