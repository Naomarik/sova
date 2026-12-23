// Run: pnpm test -- src/lib/extensions-live.browser.test.ts
// Settings → Extensions' live wiring under Solid's reactive build, DOM-free: the four behaviours the screen
// component once held (a landed switch refreshes the list and tells the app; turning an extension on announces
// "{title} is on."; a standing read elsewhere reaches the switches; a program's state change tells the app), and
// the tested assembly (createExtensionsScreen: reads on open, the Restart Sova link, the timer stopped on leaving).
// Time (R6): about 0.5-2 s fresh (bun + Solid's browser build + a fake host; no browser, no DOM).
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { ExtensionRow, ExtensionsInstalled } from "../../shared/extension-loader";
import type { Transport } from "../../shared/settings-kit";
import type { Cells } from "./settings-kit/cells";
import type { ExtensionsDeps, ExtensionsLive, ExtensionsScreenOptions } from "./extensions-screen";

const solid = await import("solid-js");
const { createExtensionsLive, createExtensionsScreen, EXTENSIONS_POLL_MS } = await import("./extensions-screen");
const { onToast } = await import("./extensions-settings");

/** Solid's signals as the form's cells (the page's side, src/lib/settings-kit/solid.ts, without the API graph). */
const cells: Cells = {
  cell<T>(initial: T) {
    const [get, set] = solid.createSignal<T>(initial);
    return { get, set: (v: T) => void set(() => v) };
  },
  untracked: solid.untrack,
};

const row = (over: Partial<ExtensionRow> & { key: string; state: ExtensionRow["state"] }): ExtensionRow => ({
  id: over.key,
  title: over.key[0]!.toUpperCase() + over.key.slice(1),
  folder: `/home/me/extensions/${over.key}`,
  ...over,
});

interface Fail {
  match: string;
  status: number;
  error: string;
}

/** A fake host: the installed list and the two switches' routes, changing only the flag asked for. */
function makeHost(rows: ExtensionRow[]) {
  const h = {
    rows,
    calls: [] as string[],
    fail: null as Fail | null,
    info: (): ExtensionsInstalled => ({ rows: h.rows, others: [], has: "1.22", home: "/home/me" }),
    transport: null as unknown as Transport,
  };
  const transport: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    h.calls.push(`${method} ${path} ${JSON.stringify(body)}`);
    if (h.fail && path.includes(h.fail.match)) return Response.json({ error: h.fail.error }, { status: h.fail.status });
    if (method === "GET" && path === "/api/extensions/installed") return Response.json(h.info());
    if (method === "POST" && /\/on$/.test(path)) {
      h.rows = h.rows.map((r) => (path.includes(`/${r.key}/on`) ? { ...r, on: true } : r));
      return Response.json({ ok: true });
    }
    if (method === "POST" && /\/off$/.test(path)) {
      h.rows = h.rows.map((r) => (path.includes(`/${r.key}/off`) ? { ...r, on: false } : r));
      return Response.json({ ok: true });
    }
    if (method === "POST" && /\/link-trust$/.test(path)) {
      h.rows = h.rows.map((r) => (path.includes(`/${r.key}/link-trust`) ? { ...r, linkTrust: body.on === true } : r));
      return Response.json({ ok: true });
    }
    if (method === "POST" && /\/dev$/.test(path)) {
      h.rows = h.rows.map((r) => (path.includes(`/${r.key}/dev`) ? { ...r, dev: { on: body.on === true } } : r));
      return Response.json({ ok: true });
    }
    return new Response("no route", { status: 404 });
  };
  h.transport = transport;
  return h;
}

function manualTimer() {
  const ticks: { ms: number; fn: () => void }[] = [];
  let stops = 0;
  const every = (ms: number, fn: () => void): (() => void) => {
    ticks.push({ ms, fn });
    return () => {
      stops++;
    };
  };
  return { every, ticks, stops: () => stops };
}

const flush = async () => {
  for (let i = 0; i < 16; i++) await Promise.resolve();
  await new Promise<void>((r) => setImmediate(r));
  for (let i = 0; i < 16; i++) await Promise.resolve();
};

/** The live factory under a Solid owner, over a fake host and stand-in outside calls. */
async function mountLive(rows: ExtensionRow[], extra: Partial<ExtensionsDeps> = {}) {
  const h = makeHost(rows);
  const said: string[] = [];
  const timer = manualTimer();
  let changed = 0;
  let reads = 0;
  let live!: ExtensionsLive;
  const dispose = solid.createRoot((d) => {
    live = createExtensionsLive({
      transport: h.transport,
      cells,
      fetchInstalled: async () => {
        reads++;
        return h.info();
      },
      updates: async () => null,
      every: timer.every,
      announce: (text) => said.push(text),
      openGeneralServer: () => {},
      listChanged: () => changed++,
      ...extra,
    });
    return d;
  });
  await live.open();
  await flush();
  return { h, live, said, timer, changed: () => changed, reads: () => reads, dispose };
}

test("(1) a saved switch refreshes the list and tells the app's extensions", async () => {
  const w = await mountLive([
    row({ key: "notes", title: "Notes", state: "running", on: true }),
    row({ key: "tasks", title: "Tasks", state: "running", on: true }),
  ]);
  assert.equal(w.reads(), 1, "the open read the list once");
  assert.equal(w.changed(), 0, "the open read told the app nothing");
  const field = w.live.form.field("extensions.installed");
  field.pick([{ id: "notes", off: true }, { id: "tasks", off: false }]);
  assert.equal((await w.live.form.save()).status, "saved");
  await flush();
  assert.equal(w.h.rows.find((r) => r.key === "notes")?.on, false, "the switch landed on the host");
  assert.equal(w.reads(), 2, "a landed switch reads the list again");
  assert.equal(w.changed(), 1, "a landed switch tells the app its extensions may have changed");
  assert.deepEqual(field.saved(), [{ id: "notes", off: true }, { id: "tasks", off: false }]);
  w.dispose();
});

test("(2) turning an extension on announces it is on, with the cards note when it has cards", async () => {
  const w = await mountLive([
    row({ key: "notes", title: "Notes", state: "off", on: false, hasCards: false }),
    row({ key: "tasks", title: "Tasks", state: "off", on: false, hasCards: true }),
  ]);
  const field = w.live.form.field("extensions.installed");
  field.pick([{ id: "notes", off: false }, { id: "tasks", off: true }]);
  assert.equal((await w.live.form.save()).status, "saved");
  await flush();
  assert.deepEqual(w.said, [onToast("Notes", false)], "turning Notes on says it is on");
  assert.equal(w.said[0], "Notes is on.");

  field.pick([{ id: "notes", off: false }, { id: "tasks", off: false }]);
  assert.equal((await w.live.form.save()).status, "saved");
  await flush();
  assert.deepEqual(w.said, [onToast("Notes", false), onToast("Tasks", true)], "turning Tasks on adds the cards note");
  w.dispose();
});

test("(3) a standing read made elsewhere reaches the switches and trusts", async () => {
  const w = await mountLive([
    row({ key: "notes", title: "Notes", state: "running", on: true }),
    row({ key: "tasks", title: "Tasks", state: "running", on: true }),
  ]);
  const installed = w.live.form.field("extensions.installed");
  const trust = w.live.form.field("extensions.link-trust");
  assert.deepEqual(installed.saved(), [{ id: "notes", off: false }, { id: "tasks", off: false }]);
  assert.deepEqual(trust.saved(), {});
  assert.equal(w.timer.ticks.length, 1);

  w.h.rows = w.h.rows.map((r) => (r.key === "notes" ? { ...r, on: false, state: "off" } : r));
  w.timer.ticks[0]!.fn();
  await flush();
  assert.equal(w.live.source.answer()?.rows.find((r) => r.key === "notes")?.on, false, "the poll read the standing");
  assert.deepEqual(installed.saved(), [{ id: "notes", off: true }, { id: "tasks", off: false }], "the standing reached the installed switches");

  w.h.rows = w.h.rows.map((r) => (r.key === "tasks" ? { ...r, linkTrust: true } : r));
  w.timer.ticks[0]!.fn();
  await flush();
  assert.deepEqual(trust.saved(), { tasks: true }, "the standing reached the link-trust switches");
  w.dispose();
});

test("(3b) Development mode set here or elsewhere reaches its switch and tells the app at once", async () => {
  const on = (rows: ExtensionRow[], is: boolean) => rows.map((r) => ({ ...r, dev: { on: is } }));
  const w = await mountLive(on([row({ key: "notes", title: "Notes", state: "running", on: true })], false));
  const dev = w.live.form.field("extensions.dev-mode");
  w.h.rows = on(w.h.rows, true);
  w.timer.ticks[0]!.fn();
  await flush();
  assert.deepEqual(dev.saved(), { notes: true });
  const [changed, reads] = [w.changed(), w.reads()];
  dev.pick({});
  assert.equal((await w.live.form.save()).status, "saved");
  await flush();
  assert.deepEqual([w.h.rows[0]!.dev?.on, dev.saved()], [false, {}]);
  assert.deepEqual([w.changed() > changed, w.reads() > reads], [true, true]);
  w.dispose();
});

test("(4) a program's state change tells the app its extensions may have changed", async () => {
  const w = await mountLive([row({ key: "notes", title: "Notes", state: "stopped", on: true, hasProgram: true })]);
  assert.equal(w.changed(), 0, "the first answer told the app nothing");
  w.h.rows = [row({ key: "notes", title: "Notes", state: "running", on: true, hasProgram: true })];
  w.timer.ticks[0]!.fn();
  await flush();
  assert.equal(w.live.source.answer()?.rows[0]?.state, "running", "the poll read the new state");
  assert.equal(w.changed(), 1, "the state change told the app's extensions");
  w.dispose();
});

/** The screen assembly under a Solid owner, over a fake host and stand-in outside calls. */
async function mountScreen(rows: ExtensionRow[], extra: Partial<ExtensionsScreenOptions> = {}) {
  const h = makeHost(rows);
  const said: string[] = [];
  const timer = manualTimer();
  let changed = 0;
  let reads = 0;
  let homes = 0;
  const servers: number[] = [];
  let screen!: Awaited<ReturnType<typeof createExtensionsScreen>>;
  const dispose = solid.createRoot((d) => {
    screen = createExtensionsScreen({
      transport: h.transport,
      cells,
      fetchInstalled: async () => {
        reads++;
        return h.info();
      },
      updates: async () => null,
      every: timer.every,
      announce: (text) => said.push(text),
      listChanged: () => changed++,
      ensureHome: async () => {
        homes++;
      },
      ...extra,
    });
    return d;
  });
  await flush();
  return {
    h,
    screen,
    said,
    timer,
    servers,
    changed: () => changed,
    reads: () => reads,
    homes: () => homes,
    dispose,
  };
}

test("seam: the screen assembly reads on open (home, form and list) and starts the list timer", async () => {
  const w = await mountScreen([row({ key: "notes", title: "Notes", state: "running", on: true })]);
  assert.equal(w.homes(), 1, "opening learns the home folder");
  assert.equal(w.reads(), 1, "opening reads the installed list");
  assert.equal(w.screen.form.loaded(), true, "opening reads the form");
  assert.equal(w.screen.source.answer()?.rows.length, 1, "the standing is set");
  assert.equal(w.timer.ticks.length, 1, "the list timer is started");
  assert.equal(w.timer.ticks[0]!.ms, EXTENSIONS_POLL_MS);
  w.dispose();
});

test("seam: leaving the screen stops its list timer", async () => {
  const w = await mountScreen([row({ key: "notes", title: "Notes", state: "running", on: true })]);
  assert.equal(w.timer.ticks.length, 1, "the list timer is started");
  assert.equal(w.timer.stops(), 0, "it runs while the screen is open");
  w.dispose();
  assert.equal(w.timer.stops(), 1, "leaving the screen stops its timer");
});

test("seam: the screen assembly's Restart Sova / Open Updates link goes to the frame's General at Server", async () => {
  const servers: number[] = [];
  const w = await mountScreen([row({ key: "old", title: "Old", state: "needs-newer" })], {
    updates: async () => ({ running: { diskAhead: { commits: 1, dirty: false }, canRestart: true } }),
    onOpenServer: () => servers.push(1),
  });
  assert.equal(w.screen.source.restartAvailable(), true, "newer code that can restart offers Restart Sova");
  await w.screen.source.pressUpdates(w.screen.source.answer()!.rows[0]!);
  assert.equal(servers.length, 1, "Restart Sova opens General at Server");
  w.dispose();

  const other: number[] = [];
  const b = await mountScreen([row({ key: "old", title: "Old", state: "needs-newer" })], {
    updates: async () => ({ running: { diskAhead: { commits: 1, dirty: false }, canRestart: false } }),
    onOpenServer: () => other.push(1),
  });
  assert.equal(b.screen.source.restartAvailable(), false, "without a restart it offers Open Updates");
  await b.screen.source.pressUpdates(b.screen.source.answer()!.rows[0]!);
  assert.equal(other.length, 1, "Open Updates opens General at Server");
  b.dispose();
});
