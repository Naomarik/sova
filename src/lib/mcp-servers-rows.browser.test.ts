// Run: pnpm test -- src/lib/mcp-servers-rows.browser.test.ts (Solid's reactive build).
// Settings → MCP Servers' card rows are keyed by row id and reconciled in place (src/lib/mcp-servers-rows.ts
// createKeyedRows, what McpSettings.tsx hands its cards): a switch's save, Check Again and the 30 s list read keep
// every row's object identity (so each card's element, focus and a secret box being typed in survive; Desk 3 P6),
// and a secret box's typed text survives both (Desk 3 P5). DOM-free, Solid's browser build; the Chrome file
// server/forms-mcp-browser.integration.test.ts holds the same in a real browser.
// Time (R6): about 0.1-0.3 s fresh (bun + Solid's browser build; no browser, no DOM).
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");
import type { McpServerRow } from "../../shared/mcp";
import type { Transport } from "../../shared/settings-kit";
import type { Cells } from "./settings-kit/cells";

const solid = await import("solid-js");
const { createMcpServersLive, MCP_POLL_MS } = await import("./mcp-servers-screen");
const { createKeyedRows } = await import("./mcp-servers-rows");
const { newChatsPart, secretPart } = await import("./mcp-servers-parts");
const { sampleRow, serversOf } = await import("./mcp-servers-states.test.helper");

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

function mount(initial: McpServerRow[]) {
  let serverRows = [...initial];
  const timers: Timer[] = [];
  const transport: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    if (method === "PATCH" && path.startsWith("/api/mcp/rows/")) {
      const id = path.slice("/api/mcp/rows/".length);
      const body = JSON.parse(String(init?.body)) as { newChats?: boolean };
      serverRows = serverRows.map((r) => (r.id === id && typeof body.newChats === "boolean" ? { ...r, newChats: body.newChats } : r));
      return Response.json(serverRows.find((r) => r.id === id));
    }
    if (method === "GET" && path === "/api/mcp/servers") return Response.json(serversOf(serverRows));
    return new Response("no route", { status: 404 });
  };
  let live!: ReturnType<typeof createMcpServersLive>;
  let rows!: () => readonly McpServerRow[];
  const dispose = solid.createRoot((d) => {
    live = createMcpServersLive({
      transport,
      cells,
      fetchServers: async () => serversOf(serverRows),
      every: (ms, fn) => {
        const t: Timer = { ms, fn, stopped: false };
        timers.push(t);
        return () => {
          t.stopped = true;
        };
      },
      openBlank: () => null,
    });
    rows = createKeyedRows(() => live.source.servers());
    return d;
  });
  return {
    live,
    rows,
    timers,
    setServers: (next: McpServerRow[]) => void (serverRows = [...next]),
    dispose: () => dispose(),
  };
}

test("a switch save keeps every row's identity, updates the acted-on row in place, and a secret box's typed text survives", async () => {
  const alpha = sampleRow({ id: "alpha", name: "alpha", secrets: [{ name: "API_KEY", saved: false }], tools: [] });
  const beta = sampleRow({ id: "beta", name: "beta", newChats: true });
  const w = mount([alpha, beta]);
  try {
    await w.live.open();
    await flush();
    assert.equal(w.rows().length, 2);
    const before = [w.rows()[0], w.rows()[1]];
    const box = w.live.formRows.part("mcp-servers.secrets", secretPart("alpha", "API_KEY"));
    box.input("half-typed");
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart("beta")).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.equal(w.rows()[0], before[0], "the other server's row object is kept across a switch save");
    assert.equal(w.rows()[1], before[1], "the acted-on server's row object is kept across a switch save (updated in place)");
    assert.equal(w.rows()[1]!.newChats, false, "the acted-on row's field updated in place");
    assert.equal(box.text(), "half-typed", "the secret box's typed text survives the switch save");
  } finally {
    w.dispose();
  }
});

test("a timed list read keeps every row's identity and a secret box's typed text", async () => {
  const alpha = sampleRow({ id: "alpha", name: "alpha", state: "connected", secrets: [{ name: "API_KEY", saved: false }], tools: [] });
  const beta = sampleRow({ id: "beta", name: "beta", newChats: true });
  const w = mount([alpha, beta]);
  try {
    await w.live.open();
    await flush();
    const before = [w.rows()[0], w.rows()[1]];
    const box = w.live.formRows.part("mcp-servers.secrets", secretPart("alpha", "API_KEY"));
    box.input("half-typed");
    // The next 30 s read finds changed rows (the server failed; another server's switch moved).
    w.setServers([sampleRow({ ...alpha, state: "failed", errors: [{ line: "boom: no key" }] }), sampleRow({ ...beta, newChats: false })]);
    const poll = w.timers.find((t) => t.ms === MCP_POLL_MS);
    assert.ok(poll, "the 30 s poll timer started");
    poll.fn();
    await flush();
    assert.equal(w.rows()[0], before[0], "the first row object is kept across a timed read");
    assert.equal(w.rows()[1], before[1], "the second row object is kept across a timed read");
    assert.equal(w.rows()[0]!.state, "failed", "the first row's field updated in place");
    assert.equal(w.rows()[1]!.newChats, false, "the second row's field updated in place");
    assert.equal(box.text(), "half-typed", "the secret box's typed text survives the timed read");
  } finally {
    w.dispose();
  }
});
