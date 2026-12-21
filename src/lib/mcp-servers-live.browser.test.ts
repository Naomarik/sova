// Run: pnpm test -- src/lib/mcp-servers-live.browser.test.ts (Solid's reactive build).
// Settings → MCP Servers' whole assembly (src/lib/mcp-servers-screen.ts createMcpServersScreen) under Solid's
// reactive build, DOM-free: the one read on open, the standing read reaching the rows, a switch save's PATCH answer
// reaching the standing rows with no list read after it (Desk 3 P3), the sign-in poll's start and stop through the
// injected tab opener, timers stopped on leave (root dispose), the wanted row's open/clear/scroll, and the paste
// effect filling Name. The component calls this same assembly with Sova's transport, cells, list read, setInterval,
// window.open, wanted-row signal and scroll; this test calls it with stand-ins and proves each real call is reached
// through them. Time (R6): about 0.2-0.6 s fresh (bun + Solid's browser build; no browser, no DOM).
// Time (R6): about 0.2-0.6 s fresh (bun + Solid's browser build; no browser, no DOM).
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { McpServerRow, McpServers } from "../../shared/mcp";
import type { Transport } from "../../shared/settings-kit";
import type { Cells } from "./settings-kit/cells";
import type { McpServersLive } from "./mcp-servers-screen";

const solid = await import("solid-js");
const { createMcpServersScreen, MCP_POLL_MS, SIGN_IN_POLL_MS } = await import("./mcp-servers-screen");
const { ADD_NAME_PART, ADD_PASTE_PART, newChatsPart } = await import("./mcp-servers-parts");
const { addressRow, sampleRow, serversOf } = await import("./mcp-servers-states.test.helper");

/** Solid's signals as the form's cells (the page's side, src/lib/settings-kit/solid.ts, without the API graph). */
const cells: Cells = {
  cell<T>(initial: T) {
    const [get, set] = solid.createSignal<T>(initial);
    return { get, set: (v: T) => void set(() => v) };
  },
  untracked: solid.untrack,
};

const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise<void>((r) => setTimeout(r, 0));
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

interface Timer {
  ms: number;
  fn: () => void;
  stopped: boolean;
}

function mount(opts: { servers?: McpServerRow[]; wanted?: string | null } = {}) {
  let serverRows = [...(opts.servers ?? [sampleRow({ id: "alpha", name: "alpha", newChats: true })])];
  const calls: { method: string; path: string }[] = [];
  let fetchCalls = 0;
  let openBlankCalls = 0;
  const navigated: string[] = [];
  const closedTabs: number[] = [];
  const timers: Timer[] = [];
  let clearedWanted = 0;
  const scrolled: string[] = [];
  const [wanted, setWanted] = solid.createSignal<string | null>(opts.wanted ?? null);
  const transport: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, path });
    if (method === "GET" && path === "/api/mcp/servers") return Response.json(serversOf(serverRows));
    if (method === "PATCH" && path === "/api/mcp/rows/alpha") {
      const body = JSON.parse(String(init?.body)) as { newChats?: boolean };
      if (typeof body.newChats === "boolean") serverRows = serverRows.map((r) => (r.id === "alpha" ? { ...r, newChats: body.newChats! } : r));
      return Response.json(serverRows.find((r) => r.id === "alpha"));
    }
    if (method === "POST" && path === "/api/mcp/rows/sentry/sign-in") return Response.json({ state: "waiting", url: "https://signin.example/authorize" });
    if (method === "DELETE" && path.endsWith("/sign-in")) return new Response(null, { status: 204 });
    return new Response("no route", { status: 404 });
  };
  let live!: McpServersLive;
  const seen: string[] = [];
  let disposeRoot!: () => void;
  disposeRoot = solid.createRoot((dispose) => {
    live = createMcpServersScreen({
      transport,
      cells,
      fetchServers: async () => {
        fetchCalls++;
        return serversOf(serverRows);
      },
      every: (ms, fn) => {
        const timer: Timer = { ms, fn, stopped: false };
        timers.push(timer);
        return () => {
          timer.stopped = true;
        };
      },
      openBlank: () => {
        openBlankCalls++;
        return { navigate: (url) => void navigated.push(url), close: () => void closedTabs.push(1) };
      },
      wantedRow: wanted,
      clearWantedRow: () => {
        clearedWanted++;
        setWanted(null);
      },
      scrollToRow: (id) => void scrolled.push(id),
    });
    solid.createEffect(() => {
      seen.push(live.source.servers().map((r) => r.name).join(","));
    });
    return dispose;
  });
  return {
    live,
    calls,
    timers,
    navigated,
    closedTabs,
    scrolled,
    seen,
    setWanted,
    setServers: (rows: McpServerRow[]) => void (serverRows = [...rows]),
    fetchCalls: () => fetchCalls,
    openBlankCalls: () => openBlankCalls,
    clearedWanted: () => clearedWanted,
    dispose: () => disposeRoot(),
  };
}

test("open reads the list once through the injected list read, starting the 30 s poll; a standing read reaches the rows", async () => {
  const w = mount();
  try {
    await flush();
    assert.equal(w.live.formServers.loaded(), true, "the Add/Edit form read on open");
    assert.equal(w.live.formRows.loaded(), true, "the cards form read on open");
    assert.equal(w.fetchCalls(), 1, "open reads the list once through the injected list read");
    assert.ok(!w.calls.some((c) => c.path === "/api/mcp/servers"), "the cards form took that same read: no second list read");
    assert.equal(w.live.source.servers().map((r) => r.name).join(","), "alpha", "the cards drew from the one read");
    const poll = w.timers.find((t) => t.ms === MCP_POLL_MS);
    assert.ok(poll, "the 30 s poll timer started");
    // A changed standing read reaches the rows (the reactive consumers) and the cards form's switches.
    w.setServers([sampleRow({ id: "alpha", name: "alpha", newChats: false }), sampleRow({ id: "beta", name: "beta", newChats: true })]);
    const before = w.fetchCalls();
    poll!.fn();
    await flush();
    assert.equal(w.fetchCalls() - before, 1, "the 30 s timer sends one list read");
    assert.ok(w.seen.includes("alpha,beta"), `the standing read reached the rows: ${JSON.stringify(w.seen)}`);
    assert.equal(w.live.formRows.part("mcp-servers.new-chats", newChatsPart("alpha")).value(), false, "the switch values followed the list read");
  } finally {
    w.dispose();
  }
});

test("a landed switch save patches the row and the standing list follows the PATCH answer, with no list read", async () => {
  const w = mount();
  try {
    await flush();
    const beforeFetch = w.fetchCalls();
    const beforeCalls = w.calls.length;
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart("alpha")).pick(false);
    const out = await w.live.formRows.save();
    await flush();
    assert.equal(out.status, "saved");
    assert.deepEqual(w.calls.slice(beforeCalls).map((c) => `${c.method} ${c.path}`), ["PATCH /api/mcp/rows/alpha"], "the one switch sent only its PATCH");
    assert.equal(w.fetchCalls(), beforeFetch, "no list read after the write: its answer is the row");
    assert.equal(w.live.source.servers()[0]!.newChats, false, "the standing list shows the saved switch");
  } finally {
    w.dispose();
  }
});

test("the sign-in dialog opens its tab through the injected opener, starts the 1.5 s poll, and stopping it stops the timer and cancels at the server", async () => {
  const sentry = addressRow({ id: "sentry", name: "sentry" });
  const w = mount({ servers: [sentry] });
  try {
    await flush();
    w.live.source.openSignIn(sentry);
    const signInTimer = w.timers.find((t) => t.ms === SIGN_IN_POLL_MS);
    assert.ok(signInTimer, "the 1.5 s sign-in poll started");
    await w.live.source.openPageAction(sentry).press(() => Promise.resolve(true));
    await flush();
    assert.equal(w.openBlankCalls(), 1, "the tab opener was called");
    assert.deepEqual(w.navigated, ["https://signin.example/authorize"]);
    await w.live.source.cancelSignInAction(sentry).press(() => Promise.resolve(true));
    await flush();
    assert.equal(w.live.source.signIn(), null);
    assert.equal(signInTimer!.stopped, true, "Cancel stops the sign-in poll");
    assert.ok(w.calls.some((c) => c.method === "DELETE" && c.path === "/api/mcp/rows/sentry/sign-in"), "Cancel cancels the sign-in at the server");
  } finally {
    w.dispose();
  }
});

test("leaving the screen (root dispose) stops every timer, cancels a sign-in in flight and resets the forms", async () => {
  const sentry = addressRow({ id: "sentry", name: "sentry" });
  const w = mount({ servers: [sentry] });
  await flush();
  w.live.source.openSignIn(sentry);
  await w.live.source.openPageAction(sentry).press(() => Promise.resolve(true));
  await flush();
  assert.ok(w.timers.length >= 2);
  w.dispose();
  await flush();
  assert.ok(w.timers.every((t) => t.stopped), "every timer stopped on leave");
  assert.ok(w.calls.some((c) => c.method === "DELETE" && c.path === "/api/mcp/rows/sentry/sign-in"), "the sign-in in flight was cancelled on leave");
  assert.equal(w.live.source.signIn(), null);
  assert.equal(w.live.formServers.loaded(), false);
  assert.equal(w.live.formRows.loaded(), false);
});

test("the wanted row opens, clears the ask and scrolls through the injected calls", async () => {
  const sentry = addressRow({ id: "sentry", name: "sentry" });
  const w = mount({ servers: [sentry], wanted: "sentry" });
  try {
    await flush();
    assert.equal(w.live.source.opened("sentry"), true, "the asked-for row opened");
    assert.equal(w.clearedWanted(), 1, "the ask was cleared");
    assert.deepEqual(w.scrolled, ["sentry"], "the row was scrolled into view");
  } finally {
    w.dispose();
  }
});

test("pasting one server's definition fills Name through the assembly's effect", async () => {
  const w = mount();
  try {
    await flush();
    w.live.source.pressAddServer();
    w.live.source.setWay("paste");
    w.live.formServers.part("mcp-servers.servers", ADD_PASTE_PART).input(JSON.stringify({ mcpServers: { docs: { command: "npx", args: ["docs"] } } }));
    await flush();
    assert.equal(w.live.formServers.part("mcp-servers.servers", ADD_NAME_PART).text(), "docs");
  } finally {
    w.dispose();
  }
});
