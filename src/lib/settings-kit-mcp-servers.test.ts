// Run: pnpm test -- src/lib/settings-kit-mcp-servers.test.ts
// Settings → MCP Servers' hand-written proof (rule R2/R4 for the parts the generator exempts): the Add/Edit form's
// own immediate write (POST /api/mcp/servers) and the cards form's own immediate write (PATCH /api/mcp/rows/<id>,
// PUT/DELETE /api/mcp/rows/<id>/secrets/<name>) over the real MCP routes and the scratch stores, driven through the
// same DOM-free live factory the component uses. The owner re-read is from the stores themselves (mcp.json, the row
// file, the saved secret), never the GET route. Then the live factory's actions (Edit, Check, Approve's changed
// refusal, Remove's inline confirm, Remove secret), the sign-in dialog (1.5 s poll, Open Sign-in Page, Finish Sign-In,
// Cancel), keyboard submission/Escape, paste's auto-name (MCP-071), the 30 s list refresh and the network-failure
// sentence (UNREACHABLE).
// Time (R6): about 1-2 s fresh; most of it importing the MCP route handlers, the auth token and the Hono app.
import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import type { McpServerRow, McpServers } from "../../shared/mcp";
import type { Transport } from "../../shared/settings-kit";
import { rowStatusLine } from "./mcp";
import {
  ADD_ADDRESS_PART,
  ADD_COMMAND_PART,
  ADD_NAME_PART,
  ADD_PASTE_PART,
  ADD_SECRET_NAME_PART,
  ADD_SECRET_PART,
  newChatsPart,
  secretPart,
  signInAddressPart,
  toolPart,
} from "./mcp-servers-parts";
import { formKeyAction, createMcpServersLive, MCP_POLL_MS, SIGN_IN_POLL_MS, type McpDeps, type McpServersLive } from "./mcp-servers-screen";
import { addressRow, sampleRow, serversOf } from "./mcp-servers-states.test.helper";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { UNREACHABLE } from "./settings-kit/http";
import { MCP_ROWS_FORM, MCP_SERVERS_FORM, mcpApi, rowValuesOf } from "./settings-forms/mcp-servers";

const flush = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise<void>((r) => setTimeout(r, 0));
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

// ---- the real routes and scratch stores (agent dir set before any server module loads) ---------------------------------
const { scratchRoot } = await import("../../server/test-scratch");
const agentDir = scratchRoot("sova-settings-kit-mcp-");
process.env.PI_CODING_AGENT_DIR = agentDir;
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const { Hono } = await import("hono");
const { registerMcpRoutes } = await import("../../server/mcp/routes");
const { setMcpCheckerForTests } = await import("../../server/mcp/check");
const { computerListPath, readComputerList } = await import("../../server/mcp/config");
const { readRow } = await import("../../server/mcp/store");
const { hasSecret, readSecret } = await import("../../server/mcp/saved-values");
const auth = await import("../../server/auth");

const TOOLS = ["read_notes", "write_notes"];
let runs: string[] = [];
setMcpCheckerForTests(async (ready) => {
  runs.push(`${ready.entry.name}: ${[ready.entry.command, ...(ready.entry.args ?? [])].join(" ")}`);
  return { ok: true, record: { protocolVersion: "2025-06-18", serverInfo: { name: ready.entry.name, version: "1" }, tools: TOOLS.map((name) => ({ name, inputSchema: { type: "object" as const } })) } };
});
const app = new Hono();
registerMcpRoutes(app);
const port = 47_931;
auth.initAuthToken();
auth.setAuthPort(port);
const self = `127.0.0.1:${port}`;
const transport: Transport = async (path, init) => {
  const headers = new Headers(init?.headers);
  for (const [k, v] of Object.entries({ Host: self, Origin: `http://${self}`, "Sec-Fetch-Site": "same-origin", Cookie: `${auth.AUTH_COOKIE}=${auth.sovaToken()}` })) headers.set(k, v);
  if (init?.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
  const lower: Record<string, string> = {};
  headers.forEach((v, k) => (lower[k] = v));
  const incoming = { headers: lower, socket: { remoteAddress: "127.0.0.1" }, url: path, method: init?.method ?? "GET" };
  return app.fetch(new Request(`http://${self}${path}`, { ...init, headers }), { incoming } as never);
};
const listed = (): string[] => readComputerList().entries.map((e) => e.name);
const computer = { kind: "computer" } as const;

beforeEach(() => {
  // Each test starts with an empty scratch world (the same agent dir path, its files removed).
  rmSync(agentDir, { recursive: true, force: true });
  mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
});
after(() => {
  setMcpCheckerForTests(undefined);
  rmSync(agentDir, { recursive: true, force: true });
});

// ---- helpers ---------------------------------------------------------------------------------------------------------

interface Wired {
  live: McpServersLive;
  timers: { ms: number; fn: () => void; stopped: boolean }[];
  opened: string[];
  closed: number[];
}

function wire(over: Partial<McpDeps> = {}): Wired {
  const timers: Wired["timers"] = [];
  const opened: string[] = [];
  const closed: number[] = [];
  const t = over.transport ?? transport;
  const fetchServers = over.fetchServers ?? (async (): Promise<McpServers> => {
    const a = await mcpApi.list(t);
    if (!a.ok) throw new Error(a.message);
    return a.body;
  });
  const live = createMcpServersLive({
    transport: t,
    cells: plainCells,
    fetchServers,
    every: (ms, fn) => {
      const timer = { ms, fn, stopped: false };
      timers.push(timer);
      return () => {
        timer.stopped = true;
      };
    },
    openBlank: () => ({ navigate: (url) => void opened.push(url), close: () => void closed.push(1) }),
    ...over,
  });
  return { live, timers, opened, closed };
}

/** Kit's confirm ask held open (item 65): the test answers it, as pressing the confirm's Remove or Keep would. */
function heldAsk(): { ask: () => Promise<boolean>; answer: (yes: boolean) => void } {
  let answer!: (v: boolean) => void;
  return { ask: () => new Promise<boolean>((r) => (answer = r)), answer: (yes) => answer(yes) };
}

const partOf = (live: McpServersLive, spec: Parameters<McpServersLive["formServers"]["part"]>[1]) => live.formServers.part("mcp-servers.servers", spec as never);

/** A transport that records every request it carries, so request counts can be held (Desk 3 P3). */
function counting(base: Transport = transport) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const t: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    calls.push({ method, path, ...(init?.body !== undefined ? { body: JSON.parse(String(init.body)) } : {}) });
    return base(path, init);
  };
  const since = (n: number): string[] => calls.slice(n).map((c) => `${c.method} ${c.path}`);
  return { t, calls, since };
}

async function addServer(live: McpServersLive, name: string, opts: { command?: string; address?: string; secret?: string; secretName?: string } = {}): Promise<McpServerRow> {
  live.source.pressAddServer();
  partOf(live, ADD_NAME_PART).input(name);
  if (opts.address) {
    live.source.setWay("address");
    partOf(live, ADD_ADDRESS_PART).input(opts.address);
  } else {
    live.source.setWay("command");
    partOf(live, ADD_COMMAND_PART).input(opts.command ?? `node ${name}.js`);
  }
  if (opts.secret) {
    partOf(live, ADD_SECRET_NAME_PART).input(opts.secretName ?? "API_TOKEN");
    partOf(live, ADD_SECRET_PART).input(opts.secret);
  }
  assert.equal(live.source.canSend(), true, `${name}: the form is complete`);
  const added = await live.source.addAction().press(() => Promise.resolve(true));
  assert.equal(added.status, "saved", `${name}: Add and Check saved`);
  assert.equal(live.source.add().step, "result", `${name}: the result row shows`);
  const row = live.source.servers().find((r) => r.name === name);
  assert.ok(row, `${name}: the refreshed list has it`);
  live.source.pressCloseResult();
  return row!;
}

describe("the Add/Edit form's own write", () => {
  test("MCP_SERVERS_FORM writes a new server through the Add and Check route; the owner reads mcp.json", async () => {
    const form = createForm(MCP_SERVERS_FORM, transport, plainCells);
    await form.load();
    assert.equal(form.loadError(), null);
    form.part("mcp-servers.servers", ADD_NAME_PART).input("gamma");
    form.part("mcp-servers.servers", ADD_ADDRESS_PART).input("https://gamma.example/mcp");
    const out = await form.save();
    assert.equal(out.status, "saved");
    assert.ok(listed().includes("gamma"));
    const entry = readComputerList().entries.find((e) => e.name === "gamma")!;
    assert.equal(entry.url, "https://gamma.example/mcp");
    // A taken name is refused in the server's own words, without writing.
    form.part("mcp-servers.servers", ADD_NAME_PART).input("gamma");
    form.part("mcp-servers.servers", ADD_ADDRESS_PART).input("https://gamma2.example/mcp");
    const again = await form.save();
    assert.equal(again.status, "refused");
    assert.equal(again.status === "refused" ? again.message : "", "There's already a server named gamma.");
    assert.deepEqual(listed().filter((n) => n === "gamma").length, 1);
  });
});

describe("the cards form saves per-row switches and secrets through its own write", () => {
  test("New Chats and Use {tool} switches, Save Secret and Remove secret reach the row's own routes", async () => {
    const w = wire();
    await w.live.open();
    const alpha = await addServer(w.live, "alpha", { secret: "s3cret", secretName: "API_TOKEN" });
    assert.equal(readRow(computer, "alpha").settings.newChats, true);
    assert.equal(readSecret(computer, "alpha", "API_TOKEN"), "s3cret");
    assert.equal(alpha.tools.length, 2);
    assert.ok(alpha.tools.every((t) => t.on));

    // New Chats: picking false saves at once through the form and patches the row.
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart(alpha.id)).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.equal(readRow(computer, "alpha").settings.newChats, false);
    assert.equal(w.live.formRows.field("mcp-servers.new-chats").atOnce()?.state, "saved");
    assert.equal(w.live.source.servers().find((r) => r.name === "alpha")!.newChats, false, "the standing list followed the save");

    // Use {tool}: switching write_notes off adds it to offTools.
    w.live.formRows.part("mcp-servers.tools", toolPart(alpha.id, "write_notes")).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.deepEqual(readRow(computer, "alpha").settings.offTools, ["write_notes"]);
    assert.equal(w.live.source.servers().find((r) => r.name === "alpha")!.tools.find((t) => t.name === "write_notes")!.on, false, "the standing list followed the save");

    // Save Secret: a replacement saved only to this computer, never read back into the box.
    const secret = w.live.formRows.part("mcp-servers.secrets", secretPart(alpha.id, "API_TOKEN"));
    secret.input("new-value");
    assert.equal(w.live.formRows.field("mcp-servers.secrets").value() !== undefined, true);
    await w.live.source.saveSecretAction(w.live.source.servers().find((r) => r.name === "alpha")!, "API_TOKEN").press(() => Promise.resolve(true));
    await flush();
    assert.equal(readSecret(computer, "alpha", "API_TOKEN"), "new-value");
    assert.equal(secret.text(), "", "the box clears after saving");

    // Remove secret: DELETE clears the saved value at once (the component's own removeSecretAction binding).
    const removed = await w.live.source.removeSecretAction(w.live.source.servers().find((r) => r.name === "alpha")!, "API_TOKEN").press(() => Promise.resolve(true));
    assert.equal(removed.status, "saved");
    await flush();
    assert.equal(hasSecret(computer, "alpha", "API_TOKEN"), false);
    w.live.dispose();
  });

  test("a write landing one switch and refused the next is partial, naming the setting; a refusal goes back", async () => {
    const rows = serversOf([
      sampleRow({ id: "one", name: "one", newChats: true }),
      sampleRow({ id: "two", name: "two", newChats: true }),
    ]);
    const calls: { path: string; body: unknown }[] = [];
    let patched = 0;
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "PATCH") {
        calls.push({ path, body: JSON.parse(String(init?.body)) });
        patched++;
        if (path.endsWith("/two")) return Response.json({ error: "That row is locked." }, { status: 409 });
        return Response.json(rows.servers[0]);
      }
      return new Response("no route", { status: 404 });
    };
    const fresh = { values: { "mcp-servers.new-chats": { one: true, two: true }, "mcp-servers.tools": {}, "mcp-servers.secrets": "", "mcp-servers.sign-ins": "" } } as unknown as Parameters<typeof MCP_ROWS_FORM.write>[2];
    const next = { ...(fresh.values as unknown as Record<string, unknown>), "mcp-servers.new-chats": { one: false, two: false } } as unknown as Parameters<typeof MCP_ROWS_FORM.write>[1];
    const out = await MCP_ROWS_FORM.write(fake, next, fresh);
    assert.equal(out.ok, false);
    assert.equal(out.ok === false ? out.outcome : null, "refused");
    assert.equal(out.ok === false ? out.partial : null, true);
    assert.equal(out.ok === false ? out.setting : null, "mcp-servers.new-chats");
    assert.equal(out.ok === false ? out.message : null, "That row is locked.");
    assert.deepEqual(calls, [
      { path: "/api/mcp/rows/one", body: { newChats: false } },
      { path: "/api/mcp/rows/two", body: { newChats: false } },
    ]);
    assert.equal(patched, 2);
  });

  test("two servers: a failed New Chats save must not show on the other server's row", async () => {
    const rows = serversOf([
      sampleRow({ id: "one", name: "one", newChats: true }),
      sampleRow({ id: "two", name: "two", newChats: true }),
    ]);
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && path === "/api/mcp/servers") return Response.json(rows);
      if (method === "PATCH" && path === "/api/mcp/rows/one") return Response.json({ error: "That row is locked." }, { status: 409 });
      if (method === "PATCH" && path === "/api/mcp/rows/two") return Response.json(rows.servers[1]);
      return new Response("no route", { status: 404 });
    };
    const form = createForm(MCP_ROWS_FORM, fake, plainCells);
    await form.load();
    const one = form.part("mcp-servers.new-chats", newChatsPart("one"));
    const two = form.part("mcp-servers.new-chats", newChatsPart("two"));
    one.pick(false);
    const out = await form.save();
    assert.equal(out.status, "refused");
    assert.equal(one.atOnce()?.state, "failed", "the acted-on server's row says the failure");
    assert.equal(two.atOnce(), null, "the other server's row must not show one server's switch result");
  });

  test("two servers: a landed New Chats save must not show Saved. on the other server's row", async () => {
    let oneOn = true;
    const rowOf = (id: string, on: boolean) => sampleRow({ id, name: id, newChats: on });
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && path === "/api/mcp/servers") return Response.json(serversOf([rowOf("one", oneOn), rowOf("two", true)]));
      if (method === "PATCH" && path === "/api/mcp/rows/one") {
        oneOn = false;
        return Response.json(rowOf("one", false));
      }
      return new Response("no route", { status: 404 });
    };
    const form = createForm(MCP_ROWS_FORM, fake, plainCells);
    await form.load();
    const one = form.part("mcp-servers.new-chats", newChatsPart("one"));
    const two = form.part("mcp-servers.new-chats", newChatsPart("two"));
    one.pick(false);
    const out = await form.save();
    assert.equal(out.status, "saved");
    assert.equal(one.atOnce()?.state, "saved", "the acted-on server's row says it saved");
    assert.equal(two.atOnce(), null, "the other server's row must not show one server's switch result");
  });

  test("the form's failed write goes back to the saved value; a network failure says UNREACHABLE", async () => {
    const rows = serversOf([sampleRow({ id: "one", name: "one", newChats: true })]);
    const fake: Transport = async (path, init) => {
      if ((init?.method ?? "GET") === "GET" && path === "/api/mcp/servers") return Response.json(rows);
      throw new TypeError("Failed to fetch");
    };
    const form = createForm(MCP_ROWS_FORM, fake, plainCells);
    await form.load();
    const part = form.part("mcp-servers.new-chats", newChatsPart("one"));
    part.pick(false);
    const out = await form.save();
    assert.equal(out.status, "failed");
    assert.equal(out.status === "failed" ? out.message : "", UNREACHABLE);
    assert.equal(part.value(), true, "back to the saved value");
    assert.equal(form.field("mcp-servers.new-chats").atOnce()?.state, "failed");
    const read = createForm(MCP_ROWS_FORM, async () => Promise.reject(new TypeError("Failed to fetch")), plainCells);
    await read.load();
    assert.equal(read.loadError(), UNREACHABLE);
  });
});

describe("the live factory's actions", () => {
  test("Add and Check refuses a taken name on the Name box, and keeps the form open", async () => {
    const w = wire();
    await w.live.open();
    await addServer(w.live, "alpha");
    w.live.source.pressAddServer();
    partOf(w.live, ADD_NAME_PART).input("alpha");
    partOf(w.live, ADD_ADDRESS_PART).input("https://alpha2.example/mcp");
    assert.equal(w.live.source.canSend(), false, "a taken name waits before the press");
    assert.equal(w.live.source.add().step, "form");
    w.live.source.pressCancelForm();
    assert.equal(w.live.source.add().step, "closed");
    // The server's own 409 reaches the Name box when the list didn't know the name yet.
    const seed = wire();
    await seed.live.open();
    await addServer(seed.live, "beta");
    seed.live.dispose();
    const stale = wire({ fetchServers: async () => serversOf([]) });
    await stale.live.open();
    stale.live.source.pressAddServer();
    partOf(stale.live, ADD_NAME_PART).input("beta");
    partOf(stale.live, ADD_ADDRESS_PART).input("https://beta.example/mcp");
    assert.equal(stale.live.source.canSend(), true);
    await stale.live.source.addAction().press(() => Promise.resolve(true));
    await flush();
    assert.equal(stale.live.source.add().step, "form");
    assert.equal(stale.live.source.nameError(), "There's already a server named beta.");
    assert.equal(listed().filter((n) => n === "beta").length, 1);
    w.live.dispose();
    stale.live.dispose();
  });

  test("Edit's filled boxes say Changed only once they differ from the server's own entry; a new form starts from empty", async () => {
    const w = wire();
    await w.live.open();
    const alpha = await addServer(w.live, "alpha", { secret: "s3cret", secretName: "API_TOKEN" });
    const command = partOf(w.live, ADD_COMMAND_PART);
    const secretName = partOf(w.live, ADD_SECRET_NAME_PART);
    w.live.source.pressEdit(alpha);
    assert.deepEqual([command.dirty(), secretName.dirty()], [false, false], "nothing is changed yet");
    command.input("node other.js");
    assert.deepEqual([command.dirty(), secretName.dirty()], [true, false]);
    command.input("node alpha.js");
    assert.equal(command.dirty(), false, "typed back to the entry's own command");
    w.live.source.pressCancelForm();
    w.live.source.pressAddServer();
    assert.deepEqual([command.text(), secretName.text()], ["", ""], "Add Server starts empty after an edit");
    command.input("node alpha.js");
    assert.equal(command.dirty(), true);
    w.live.dispose();
  });

  test("Edit prefills address, command and secret name, and Save and Check writes the edited entry", async () => {
    const w = wire();
    await w.live.open();
    const alpha = await addServer(w.live, "alpha", { secret: "s3cret", secretName: "API_TOKEN" });
    w.live.source.pressEdit(alpha);
    const editing = w.live.source.add();
    assert.equal(editing.step, "form");
    assert.equal(editing.step === "form" ? editing.mode : null, "edit");
    assert.equal(partOf(w.live, ADD_COMMAND_PART).text(), "node alpha.js");
    assert.equal(partOf(w.live, ADD_SECRET_NAME_PART).text(), "API_TOKEN");
    assert.equal(partOf(w.live, ADD_SECRET_PART).text(), "");
    partOf(w.live, ADD_COMMAND_PART).input("node alpha2.js --fast");
    assert.equal(w.live.source.canSend(), true);
    await w.live.source.pressSaveEdit();
    assert.equal(w.live.source.add().step, "result");
    const entry = readComputerList().entries.find((e) => e.name === "alpha")!;
    assert.equal(entry.command, "node");
    assert.deepEqual(entry.args, ["alpha2.js", "--fast"]);
    w.live.dispose();
  });

  test("Check Again runs the check route and records its tools; Remove asks inline and deletes on confirm", async () => {
    const w = wire();
    await w.live.open();
    const alpha = await addServer(w.live, "alpha");
    runs = [];
    const checked = await w.live.source.checkAction(alpha).press(() => Promise.resolve(true));
    assert.equal(checked.status, "saved");
    await flush();
    assert.deepEqual(runs, ["alpha: node alpha.js"]);
    assert.equal(w.live.source.servers().find((r) => r.name === "alpha")!.lastCheck?.ok, true);

    // Keep leaves it there: pressing Remove opens Kit's confirm on the binding; Keep is its cancel answer.
    let held = heldAsk();
    let pending = w.live.source.removeAction(alpha).press(held.ask);
    await flush();
    assert.ok(w.live.source.removeAction(alpha).asking() !== null, "pressing Remove opens Kit's confirm");
    held.answer(false);
    await pending;
    assert.equal(w.live.source.removeAction(alpha).asking(), null, "Keep closes the confirm");
    assert.ok(listed().includes("alpha"));

    // Confirm deletes the server and its row.
    held = heldAsk();
    pending = w.live.source.removeAction(alpha).press(held.ask);
    await flush();
    assert.ok(w.live.source.removeAction(alpha).asking() !== null);
    held.answer(true);
    await pending;
    await flush();
    assert.deepEqual(listed(), []);
    assert.equal(w.live.source.servers().length, 0);
    w.live.dispose();
  });

  test("Approve's changed refusal names APPROVE_CHANGED and takes the row the server answered", async () => {
    const row = sampleRow({ state: "waiting", changed: true, entry: { version: "v1", runs: "node alpha.js", values: [], secrets: [], unpinned: false } });
    const newer = sampleRow({ ...row, changed: true, state: "waiting", tools: [] });
    const fake: Transport = async (path, init) => {
      if (path === "/api/mcp/rows/alpha/approve") return Response.json({ error: "This server changed since you looked. Check what it runs, then approve it again.", code: "changed", row: newer }, { status: 409 });
      if ((init?.method ?? "GET") === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [row] });
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [row] }) });
    await w.live.open();
    await w.live.source.approveAction(w.live.source.servers()[0]!).press(() => Promise.resolve(true));
    await flush();
    assert.equal(w.live.source.rowUi("alpha").error, "This server changed since you looked. Check what it runs, then approve it again.");
    assert.equal(w.live.source.rowUi("alpha").busy, false);
  });
});

describe("the sign-in dialog (one DOM-free factory, 1.5 s poll)", () => {
  test("Open Sign-in Page opens a tab, polls every 1.5 s, Finish Sign-In lands a done row and clears the box; Cancel cancels", async () => {
    const sentry = addressRow();
    const calls: { method: string; path: string; body?: unknown }[] = [];
    let releaseStart!: () => void;
    const startGate = new Promise<void>((r) => (releaseStart = r));
    let finished = false;
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push({ method, path, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [sentry] });
      if (path === "/api/mcp/rows/sentry/sign-in" && method === "POST") {
        await startGate;
        return Response.json({ state: "waiting", url: "https://signin.example/authorize" });
      }
      if (path === "/api/mcp/rows/sentry/sign-in" && method === "GET") return Response.json({ state: "waiting", url: "https://signin.example/authorize" });
      if (path === "/api/mcp/rows/sentry/sign-in/address" && method === "POST") {
        finished = true;
        return Response.json({ state: "done", row: { ...sentry, state: "connected", signsIn: true } });
      }
      if (path === "/api/mcp/rows/sentry/sign-in" && method === "DELETE") return new Response(null, { status: 204 });
      return new Response("no route", { status: 404 });
    };
    let listReads = 0;
    const w = wire({
      transport: fake,
      fetchServers: async () => {
        listReads++;
        return { servers: [sentry] };
      },
    });
    await w.live.open();
    assert.equal(w.timers.length, 1);
    assert.equal(w.timers[0]!.ms, MCP_POLL_MS);
    const beforePoll = listReads;
    w.timers[0]!.fn();
    await flush();
    assert.equal(listReads - beforePoll, 1, "the 30 s timer reads the list once through the injected list read");

    w.live.source.openSignIn(sentry);
    assert.equal(w.timers.length, 2);
    assert.equal(w.timers[1]!.ms, SIGN_IN_POLL_MS);
    const opening = w.live.source.openPageAction(sentry).press(() => Promise.resolve(true));
    await flush();
    assert.equal(w.live.source.signIn()?.flow?.state, "starting");
    await w.live.source.openPageAction(sentry).press(() => Promise.resolve(true)); // ignored while starting
    assert.equal(calls.filter((c) => c.method === "POST" && c.path === "/api/mcp/rows/sentry/sign-in").length, 1);
    releaseStart();
    await opening;
    await flush();
    assert.deepEqual(w.opened, ["https://signin.example/authorize"]);
    assert.equal(w.live.source.signIn()?.flow?.state, "waiting");
    // The 1.5 s poll reads the progress.
    const before = calls.filter((c) => c.method === "GET" && c.path === "/api/mcp/rows/sentry/sign-in").length;
    w.timers[1]!.fn();
    await flush();
    assert.equal(calls.filter((c) => c.method === "GET" && c.path === "/api/mcp/rows/sentry/sign-in").length, before + 1);

    const box = w.live.formRows.part("mcp-servers.sign-ins", signInAddressPart("sentry"));
    box.input("https://signin.example/return");
    await w.live.source.finishAction(sentry).press(() => Promise.resolve(true));
    await flush();
    assert.equal(finished, true);
    assert.deepEqual(calls.find((c) => c.path.endsWith("/address"))?.body, { address: "https://signin.example/return" });
    assert.equal(w.live.source.signIn(), null, "the dialog closes on done");
    assert.equal(w.timers[1]!.stopped, true, "the poll stops");
    assert.equal(box.text(), "");
    assert.equal(w.live.source.servers()[0]!.state, "connected");

    // Cancel while waiting cancels the sign-in at the server and stops the poll.
    const again = wire({ transport: fake, fetchServers: async () => ({ servers: [sentry] }) });
    await again.live.open();
    again.live.source.openSignIn(sentry);
    await again.live.source.openPageAction(sentry).press(() => Promise.resolve(true));
    await flush();
    // Starting was released already; the flow is waiting.
    assert.equal(again.live.source.signIn()?.flow?.state, "waiting");
    await again.live.source.cancelSignInAction(sentry).press(() => Promise.resolve(true));
    await flush();
    assert.equal(again.live.source.signIn(), null);
    assert.ok(calls.some((c) => c.method === "DELETE" && c.path === "/api/mcp/rows/sentry/sign-in"));
    assert.equal(again.timers.at(-1)!.stopped, true);
    // Escape leaves the dialog too (MCP-064).
    again.live.source.openSignIn(sentry);
    again.live.source.pressEscapeSignIn();
    assert.equal(again.live.source.signIn(), null);
    w.live.dispose();
    again.live.dispose();
    assert.equal(w.timers[0]!.stopped, true);
  });
});

describe("per-item temporary state resets on switching server, leaving the screen and closing Settings", () => {
  test("switching server resets the open add/edit form, the remove confirm and a sign-in in progress", async () => {
    const alpha = addressRow({ id: "alpha", name: "alpha", edit: { address: "https://alpha.example/mcp" } });
    const beta = addressRow({ id: "beta", name: "beta", edit: { address: "https://beta.example/mcp" } });
    const calls: { method: string; path: string }[] = [];
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push({ method, path });
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [alpha, beta] });
      if (method === "POST" && path === "/api/mcp/rows/alpha/sign-in") return Response.json({ state: "waiting", url: "https://alpha.example/signin" });
      if (method === "POST" && path === "/api/mcp/rows/beta/sign-in") return Response.json({ state: "waiting", url: "https://beta.example/signin" });
      if (method === "DELETE" && path.endsWith("/sign-in")) return new Response(null, { status: 204 });
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [alpha, beta] }) });
    await w.live.open();

    // Add form typed, then Edit on a server: the form switches to that server, its prefill replaces the draft.
    w.live.source.pressAddServer();
    partOf(w.live, ADD_NAME_PART).input("typed");
    partOf(w.live, ADD_ADDRESS_PART).input("https://typed.example/mcp");
    w.live.setAddError("old form error");
    w.live.source.pressEdit(alpha);
    let st = w.live.source.add();
    assert.equal(st.step, "form");
    assert.equal(st.step === "form" ? st.mode : null, "edit");
    assert.equal(partOf(w.live, ADD_ADDRESS_PART).text(), "https://alpha.example/mcp");
    assert.equal(partOf(w.live, ADD_NAME_PART).text(), "");
    assert.equal(w.live.source.addError(), null);
    // Edit A typed, then Edit B: B's prefill replaces A's draft and any name error.
    partOf(w.live, ADD_ADDRESS_PART).input("https://dirty.example/mcp");
    w.live.setNameError("Taken.");
    w.live.source.pressEdit(beta);
    st = w.live.source.add();
    assert.equal(st.step === "form" && st.editing?.id, "beta");
    assert.equal(partOf(w.live, ADD_ADDRESS_PART).text(), "https://beta.example/mcp");
    assert.equal(w.live.source.nameError(), null);

    // Remove confirm on alpha, then Remove on beta: alpha's confirm closes, beta's opens (Kit's confirm on the binding).
    w.live.source.pressCancelForm();
    const heldA = heldAsk();
    const pA = w.live.source.removeAction(alpha).press(heldA.ask);
    await flush();
    assert.ok(w.live.source.removeAction(alpha).asking() !== null, "alpha's remove confirm is open");
    const heldB = heldAsk();
    const pB = w.live.source.removeAction(beta).press(heldB.ask);
    await flush();
    assert.equal(w.live.source.removeAction(alpha).asking(), null, "pressing Remove on another server closes the old confirm");
    assert.ok(w.live.source.removeAction(beta).asking() !== null, "beta's remove confirm is open");
    heldA.answer(false); // the old ask settles declined
    await pA;
    heldB.answer(false);
    await pB;
    assert.equal(w.live.source.removeAction(beta).asking(), null);

    // Sign-in in progress on alpha, then Sign In on beta: alpha's sign-in is cancelled and its address box cleared.
    w.live.source.openSignIn(alpha);
    const alphaTimer = w.timers.at(-1)!;
    await w.live.source.openPageAction(alpha).press(() => Promise.resolve(true));
    await flush();
    const alphaBox = w.live.formRows.part("mcp-servers.sign-ins", signInAddressPart("alpha"));
    alphaBox.input("https://alpha.example/return");
    assert.equal(w.live.source.signIn()?.rowId, "alpha");
    w.live.source.openSignIn(beta);
    await flush();
    assert.equal(w.live.source.signIn()?.rowId, "beta", "the new server's sign-in dialog opens");
    assert.equal(alphaTimer.stopped, true, "the old sign-in poll stops");
    assert.equal(alphaBox.text(), "", "the old server's address box resets");
    assert.ok(calls.some((c) => c.method === "DELETE" && c.path === "/api/mcp/rows/alpha/sign-in"), "the old server's sign-in is cancelled at the server");
    w.live.source.closeSignIn();
    await flush();
    w.live.dispose();
  });

  test("leaving the screen (dispose, or closing Settings) cancels a sign-in in flight, closes a confirm and clears the form; timers stop", async () => {
    const alpha = addressRow({ id: "alpha", name: "alpha" });
    const calls: { method: string; path: string }[] = [];
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push({ method, path });
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [alpha] });
      if (method === "POST" && path === "/api/mcp/rows/alpha/sign-in") return Response.json({ state: "waiting", url: "https://alpha.example/signin" });
      if (method === "DELETE" && path.endsWith("/sign-in")) return new Response(null, { status: 204 });
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [alpha] }) });
    await w.live.open();
    w.live.source.openSignIn(alpha);
    await w.live.source.openPageAction(alpha).press(() => Promise.resolve(true));
    await flush();
    assert.ok(w.timers.length >= 2);
    w.live.dispose();
    await flush();
    assert.equal(w.live.source.signIn(), null);
    assert.ok(calls.some((c) => c.method === "DELETE" && c.path === "/api/mcp/rows/alpha/sign-in"), "a sign-in still in progress is cancelled on leave");
    assert.ok(w.timers.every((t) => t.stopped), "every timer stops on leave");
    assert.equal(w.live.formServers.loaded(), false, "forms reset on leave; a reopened screen starts fresh");

    // A remove confirm open on leave is declined and closed; an open form is closed with its errors cleared.
    const w2 = wire({ transport: fake, fetchServers: async () => ({ servers: [alpha] }) });
    await w2.live.open();
    const removed2 = w2.live.source.removeAction(alpha);
    const held2 = heldAsk();
    const pending = removed2.press(held2.ask);
    await flush();
    assert.ok(removed2.asking() !== null, "the remove confirm is open before leaving");
    w2.live.setAddError("old error");
    w2.live.dispose();
    assert.equal(removed2.asking(), null, "the open confirm is closed on leave");
    held2.answer(false); // the ask settles declined so the press ends
    await pending;
    assert.equal(w2.live.source.add().step, "closed");
    assert.equal(w2.live.source.addError(), null);

    // A new screen (what reopening Settings mounts) starts with nothing open by construction.
    const w3 = wire({ transport: fake, fetchServers: async () => ({ servers: [alpha] }) });
    assert.equal(w3.live.source.add().step, "closed");
    assert.equal(w3.live.source.signIn(), null);
    w3.live.dispose();
  });
});

describe("the form's keyboard, paste, list refresh and words", () => {
  test("Escape dismisses the form and Enter in a one-line box submits it; a Paste box keeps Enter", async () => {
    assert.equal(formKeyAction("Escape", "INPUT"), "cancel");
    assert.equal(formKeyAction("Enter", "INPUT"), "submit");
    assert.equal(formKeyAction("Enter", "TEXTAREA"), null);
    assert.equal(formKeyAction("Enter", "BUTTON"), null);
    assert.equal(formKeyAction("a", "INPUT"), null);
    const w = wire();
    await w.live.open();
    w.live.source.pressAddServer();
    partOf(w.live, ADD_NAME_PART).input("keyed");
    partOf(w.live, ADD_ADDRESS_PART).input("https://keyed.example/mcp");
    const ev = { key: "Enter", target: { tagName: "INPUT" }, prevented: 0, stopped: 0, preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; } };
    w.live.source.onFormKeyDown(ev);
    await flush();
    assert.equal(ev.prevented, 1);
    assert.equal(ev.stopped, 1);
    assert.equal(w.live.source.add().step, "result", "Enter ran Add and Check");
    assert.ok(listed().includes("keyed"));
    w.live.source.pressCloseResult();
    w.live.source.pressAddServer();
    w.live.source.onFormKeyDown({ key: "Escape" });
    assert.equal(w.live.source.add().step, "closed", "Escape dismissed the form");
    w.live.dispose();
  });

  test("Paste from Another Tool fills Name only for one named server and never over a typed Name (MCP-071)", async () => {
    const w = wire();
    await w.live.open();
    w.live.source.pressAddServer();
    w.live.source.setWay("paste");
    const paste = partOf(w.live, ADD_PASTE_PART);
    const name = partOf(w.live, ADD_NAME_PART);
    paste.input(JSON.stringify({ mcpServers: { docs: { command: "npx", args: ["docs"] } } }));
    w.live.source.applyPastedName();
    assert.equal(name.text(), "docs");
    // Several names: no fill.
    paste.input(JSON.stringify({ mcpServers: { one: { command: "a" }, two: { command: "b" } } }));
    name.input("");
    w.live.source.applyPastedName();
    assert.equal(name.text(), "");
    // A typed Name is kept.
    paste.input(JSON.stringify({ mcpServers: { docs: { command: "npx" } } }));
    name.input("mine");
    w.live.source.applyPastedName();
    assert.equal(name.text(), "mine");
  });

  test("a failed later list read keeps the prior data (MCP-003); a failed form read says UNREACHABLE", async () => {
    let fail = false;
    const rows = [{ ...addressRow() }];
    const w = wire({
      fetchServers: async () => {
        if (fail) throw new Error("The Sova server isn't reachable.");
        return { servers: rows };
      },
    });
    await w.live.open();
    assert.equal(w.live.source.servers().length, 1);
    fail = true;
    w.timers[0]!.fn();
    await flush();
    assert.equal(w.live.source.servers().length, 1, "the last good answer stays");
    const bad = createForm(MCP_ROWS_FORM, async () => Promise.reject(new TypeError("Failed to fetch")), plainCells);
    await bad.load();
    assert.equal(bad.loadError(), UNREACHABLE);
    w.live.dispose();
  });

  test("a card's status line says its tools on and the last check's age, or No Check yet", () => {
    const now = 1_700_000_120_000;
    const checked = rowStatusLine(sampleRow({ tools: [{ name: "a", tokens: 1, on: true }, { name: "b", tokens: 1, on: false }, { name: "c", tokens: 1, on: true }], lastCheck: { at: 1_700_000_000_000, ok: true } }), now);
    assert.match(checked, /^Command · 2 of 3 tools on · checked /);
    const never = rowStatusLine(addressRow({ tools: [], lastCheck: undefined }), now);
    assert.equal(never, "Address · 0 of 0 tools on · No Check yet");
  });
});

describe("Desk 3 P1: a secret typed but not saved is not carried by another save", () => {
  test("typing a secret and flipping another server's switch sends no PUT to any secret; Save Secret still sends it", async () => {
    const c = counting();
    const w = wire({ transport: c.t });
    await w.live.open();
    const alpha = await addServer(w.live, "alpha", { secret: "s3cret", secretName: "API_TOKEN" });
    const beta = await addServer(w.live, "beta");

    // Type a replacement secret on alpha and do not press Save Secret.
    const box = w.live.formRows.part("mcp-servers.secrets", secretPart(alpha.id, "API_TOKEN"));
    box.input("half-typed");
    assert.equal(box.text(), "half-typed");

    // Flipping another server's New Chats switch must not carry the typed secret.
    const before = c.calls.length;
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart(beta.id)).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.deepEqual(c.since(before).filter((x) => x.includes("/secrets/") || x.startsWith("PUT ")), [], `a switch save sent the typed secret: ${JSON.stringify(c.since(before))}`);
    assert.equal(readSecret(computer, "alpha", "API_TOKEN"), "s3cret", "the saved secret is untouched");

    // The same with a tool's switch on alpha itself.
    box.input("half-typed");
    const beforeTool = c.calls.length;
    w.live.formRows.part("mcp-servers.tools", toolPart(alpha.id, "write_notes")).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.deepEqual(c.since(beforeTool).filter((x) => x.includes("/secrets/") || x.startsWith("PUT ")), [], "a tool switch save sent the typed secret");
    assert.equal(readSecret(computer, "alpha", "API_TOKEN"), "s3cret");

    // Save Secret still sends the typed value to that server's secret route, and clears the box.
    box.input("new-value");
    const beforeSave = c.calls.length;
    const alphaNow = w.live.source.servers().find((r) => r.name === "alpha")!;
    await w.live.source.saveSecretAction(alphaNow, "API_TOKEN").press(() => Promise.resolve(true));
    await flush();
    assert.deepEqual(c.since(beforeSave), [`PUT /api/mcp/rows/${alpha.id}/secrets/API_TOKEN`], "Save Secret sends only its own PUT");
    assert.deepEqual(c.calls.slice(beforeSave)[0]!.body, { value: "new-value" });
    assert.equal(readSecret(computer, "alpha", "API_TOKEN"), "new-value");
    assert.equal(box.text(), "", "the box clears after saving");
    w.live.dispose();
  });

  test("a secret typed for the first time is not sent by a switch save either", async () => {
    const one = sampleRow({ id: "one", name: "one", secrets: [{ name: "API_KEY", saved: false }], tools: [] });
    const two = sampleRow({ id: "two", name: "two", secrets: [], tools: [] });
    const calls: string[] = [];
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push(`${method} ${path}`);
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [one, two] });
      if (method === "PATCH" && path === "/api/mcp/rows/two") return Response.json({ ...two, newChats: false });
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [one, two] }) });
    await w.live.open();
    const box = w.live.formRows.part("mcp-servers.secrets", secretPart("one", "API_KEY"));
    box.input("first-typed");
    const before = calls.length;
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart("two")).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.deepEqual(calls.slice(before).filter((x) => x.includes("/secrets/") || x.startsWith("PUT ")), [], `a switch save sent the first-time typed secret: ${JSON.stringify(calls.slice(before))}`);
    w.live.dispose();
  });
});

describe("Desk 3 P2: Try Again after a failed open brings the cards at once", () => {
  test("a failed open shows the read banner; Try Again reads the list and the cards are present at once", async () => {
    const rows = [addressRow({ id: "alpha", name: "alpha" })];
    let down = true;
    let listReads = 0;
    const base: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && path === "/api/mcp/servers") {
        listReads++;
        if (down) throw new TypeError("Failed to fetch");
        return Response.json({ servers: rows });
      }
      return new Response("no route", { status: 404 });
    };
    const w = wire({
      transport: base,
      fetchServers: async () => {
        listReads++;
        if (down) throw new Error("The Sova server isn't reachable.");
        return { servers: rows };
      },
    });
    await w.live.open();
    await flush();
    assert.notEqual(w.live.formRows.loadError(), null, "the failed open shows the read-failed banner");
    assert.equal(w.live.source.servers().length, 0);
    down = false;
    const before = listReads;
    await w.live.formRows.load(); // what the banner's Try Again runs (PageView tryAgainFailed -> form.load)
    await flush();
    assert.equal(w.live.formRows.loadError(), null, "Try Again clears the banner");
    assert.equal(w.live.source.servers().map((r) => r.name).join(","), "alpha", "the cards are present at once, not after the 30 s read");
    assert.equal(listReads - before, 1, "Try Again sent one list read");
    w.live.dispose();
  });
});

describe("Desk 3 P3: request counts match today's screen", () => {
  test("open, one switch, Check Again, Add and Check, Remove confirmed and the 30 s read send exactly today's requests", async () => {
    const c = counting();
    const w = wire({ transport: c.t });
    await w.live.open();
    await flush();
    assert.deepEqual(c.since(0), ["GET /api/mcp/servers"], "opening the screen sends one list read");

    // Add and Check: the POST, then one list read.
    w.live.source.pressAddServer();
    partOf(w.live, ADD_NAME_PART).input("alpha");
    partOf(w.live, ADD_ADDRESS_PART).input("https://alpha.example/mcp");
    const beforeAdd = c.calls.length;
    const added = await w.live.source.addAction().press(() => Promise.resolve(true));
    await flush();
    assert.equal(added.status, "saved");
    assert.deepEqual(c.since(beforeAdd), ["POST /api/mcp/servers", "GET /api/mcp/servers"], "Add and Check sends the POST and one list read");
    w.live.source.pressCloseResult();
    await addServer(w.live, "beta");

    const alpha = w.live.source.servers().find((r) => r.name === "alpha")!;
    const beta = w.live.source.servers().find((r) => r.name === "beta")!;

    // One switch: only its PATCH; the row the route answers replaces the standing row.
    const beforeSwitch = c.calls.length;
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart(beta.id)).pick(false);
    const switched = await w.live.formRows.save();
    await flush();
    assert.equal(switched.status, "saved");
    assert.deepEqual(c.since(beforeSwitch), [`PATCH /api/mcp/rows/${beta.id}`], "one switch sends only its PATCH");
    assert.equal(w.live.source.servers().find((r) => r.id === beta.id)!.newChats, false, "the standing list followed the PATCH's answer");

    // Check Again: only the POST; its answer is the row.
    const beforeCheck = c.calls.length;
    const checked = await w.live.source.checkAction(alpha).press(() => Promise.resolve(true));
    await flush();
    assert.equal(checked.status, "saved");
    assert.deepEqual(c.since(beforeCheck), [`POST /api/mcp/rows/${alpha.id}/check`], "Check Again sends only its POST");
    assert.equal(w.live.source.servers().find((r) => r.id === alpha.id)!.lastCheck?.ok, true, "the standing list followed the POST's answer");

    // Remove, confirmed: the DELETE and one list read.
    const beforeRemove = c.calls.length;
    const pending = w.live.source.removeAction(beta).press(() => Promise.resolve(true));
    await pending;
    await flush();
    assert.deepEqual(c.since(beforeRemove), [`DELETE /api/mcp/rows/${beta.id}`, "GET /api/mcp/servers"], "Remove sends the DELETE and one list read");

    // Idle: the 30 s timer sends one list read.
    const beforePoll = c.calls.length;
    w.timers.find((t) => t.ms === MCP_POLL_MS)!.fn();
    await flush();
    assert.deepEqual(c.since(beforePoll), ["GET /api/mcp/servers"], "the 30 s timer sends one list read");
    w.live.dispose();
  });

  test("row-answering writes (Edit, Save Secret, Remove secret, Approve) send no list read", async () => {
    const c = counting();
    const w = wire({ transport: c.t });
    await w.live.open();
    const alpha = await addServer(w.live, "alpha", { secret: "s3cret", secretName: "API_TOKEN" });

    // Edit (Save and Check): the PUT alone.
    w.live.source.pressEdit(alpha);
    partOf(w.live, ADD_COMMAND_PART).input("node alpha2.js");
    const beforeEdit = c.calls.length;
    const edited = await w.live.source.editAction(alpha).press(() => Promise.resolve(true));
    await flush();
    assert.equal(edited.status, "saved");
    assert.deepEqual(c.since(beforeEdit), [`PUT /api/mcp/rows/${alpha.id}`], "Save and Check sends only its PUT");
    w.live.source.pressCloseResult();

    // Save Secret: the PUT alone.
    const box = w.live.formRows.part("mcp-servers.secrets", secretPart(alpha.id, "API_TOKEN"));
    box.input("another");
    const beforeSave = c.calls.length;
    await w.live.source.saveSecretAction(w.live.source.servers().find((r) => r.id === alpha.id)!, "API_TOKEN").press(() => Promise.resolve(true));
    await flush();
    assert.deepEqual(c.since(beforeSave), [`PUT /api/mcp/rows/${alpha.id}/secrets/API_TOKEN`], "Save Secret sends only its PUT");

    // Remove secret: the DELETE alone.
    const beforeRemoveSecret = c.calls.length;
    const removed = await w.live.source.removeSecretAction(w.live.source.servers().find((r) => r.id === alpha.id)!, "API_TOKEN").press(() => Promise.resolve(true));
    await flush();
    assert.equal(removed.status, "saved");
    assert.deepEqual(c.since(beforeRemoveSecret), [`DELETE /api/mcp/rows/${alpha.id}/secrets/API_TOKEN`], "Remove secret sends only its DELETE");

    // Approve of a waiting server: the POST alone.
    writeFileSync(computerListPath(), JSON.stringify({ mcpServers: { ...Object.fromEntries(readComputerList().entries.map((e) => [e.name, { ...(e.command ? { command: e.command, args: e.args ?? [] } : { url: e.url }) }])), pending: { command: "node", args: ["pending.js"] } } }));
    w.live.dispose();

    const c2 = counting();
    const w2 = wire({ transport: c2.t });
    await w2.live.open();
    const waiting = w2.live.source.servers().find((r) => r.name === "pending")!;
    assert.equal(waiting.state, "waiting");
    const beforeApprove = c2.calls.length;
    const approved = await w2.live.source.approveAction(waiting).press(() => Promise.resolve(true));
    await flush();
    assert.equal(approved.status, "saved");
    assert.deepEqual(c2.since(beforeApprove), [`POST /api/mcp/rows/${waiting.id}/approve`], "Approve sends only its POST, no list read");
    assert.notEqual(w2.live.source.servers().find((r) => r.id === waiting.id)!.state, "waiting", "the approved server left waiting");
    w2.live.dispose();
  });
});

describe("Desk 3 P4: the component's own bindings hold the work", () => {
  test("Approve sends the row's version: a changed version refuses, the row's version approves", async () => {
    writeFileSync(computerListPath(), JSON.stringify({ mcpServers: { pending: { command: "node", args: ["pending.js"] } } }));
    const c = counting();
    const w = wire({ transport: c.t });
    await w.live.open();
    const waiting = w.live.source.servers().find((r) => r.name === "pending")!;
    assert.equal(waiting.state, "waiting", "an unapproved entry reads as waiting");
    const before = c.calls.length;
    const out = await w.live.source.approveAction(waiting).press(() => Promise.resolve(true));
    await flush();
    assert.equal(out.status, "saved");
    assert.deepEqual(c.calls.slice(before).map((x) => `${x.method} ${x.path}`), [`POST /api/mcp/rows/${waiting.id}/approve`]);
    assert.deepEqual(c.calls.slice(before)[0]!.body, { version: waiting.entry.version }, "Approve sends the version the row showed");
    assert.notEqual(w.live.source.servers().find((r) => r.id === waiting.id)!.state, "waiting", "the real approve route took the version and left waiting");
    assert.equal(w.live.source.rowUi(waiting.id).error, null);
    w.live.dispose();
  });

  test("Save and Check writes PUT to the server being edited, not the first server", async () => {
    const c = counting();
    const w = wire({ transport: c.t });
    await w.live.open();
    const alpha = await addServer(w.live, "alpha", { command: "node alpha.js" });
    const beta = await addServer(w.live, "beta", { command: "node beta.js" });
    w.live.source.pressEdit(beta);
    partOf(w.live, ADD_COMMAND_PART).input("node beta2.js --fast");
    const before = c.calls.length;
    const out = await w.live.source.editAction(beta).press(() => Promise.resolve(true));
    await flush();
    assert.equal(out.status, "saved");
    assert.deepEqual(c.since(before), [`PUT /api/mcp/rows/${beta.id}`], "Save and Check sends only the PUT to the server being edited");
    const entries = readComputerList().entries;
    assert.deepEqual(entries.find((e) => e.name === "beta")!.args, ["beta2.js", "--fast"]);
    assert.deepEqual(entries.find((e) => e.name === "alpha")!.args, ["alpha.js"], "the first server is untouched");
    w.live.dispose();
  });

  test("Finish Sign-In posts the address typed in the box, never an empty one", async () => {
    const sentry = addressRow();
    const calls: { method: string; path: string; body?: unknown }[] = [];
    let finished = false;
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push({ method, path, ...(init?.body !== undefined ? { body: JSON.parse(String(init.body)) } : {}) });
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [sentry] });
      if (method === "POST" && path === "/api/mcp/rows/sentry/sign-in") return Response.json({ state: "waiting", url: "https://signin.example/authorize" });
      if (method === "POST" && path === "/api/mcp/rows/sentry/sign-in/address") {
        finished = true;
        return Response.json({ state: "done", row: { ...sentry, state: "connected", signsIn: true } });
      }
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [sentry] }) });
    await w.live.open();
    w.live.source.openSignIn(sentry);
    await w.live.source.openPageAction(sentry).press(() => Promise.resolve(true));
    await flush();
    const box = w.live.formRows.part("mcp-servers.sign-ins", signInAddressPart("sentry"));
    await w.live.source.finishAction(sentry).press(() => Promise.resolve(true));
    assert.equal(calls.filter((c) => c.path.endsWith("/address")).length, 0, "a blank address sends nothing");
    box.input("https://signin.example/return");
    await w.live.source.finishAction(sentry).press(() => Promise.resolve(true));
    await flush();
    assert.equal(finished, true);
    assert.deepEqual(calls.filter((c) => c.path.endsWith("/address")).map((c) => c.body), [{ address: "https://signin.example/return" }], "Finish Sign-In posts the typed address");
    w.live.dispose();
  });

  test("Edit closes another server's remove confirm and a sign-in in flight", async () => {
    const alpha = addressRow({ id: "alpha", name: "alpha", edit: { address: "https://alpha.example/mcp" } });
    const beta = addressRow({ id: "beta", name: "beta", edit: { address: "https://beta.example/mcp" } });
    const calls: { method: string; path: string }[] = [];
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      calls.push({ method, path });
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [alpha, beta] });
      if (method === "POST" && path === "/api/mcp/rows/beta/sign-in") return Response.json({ state: "waiting", url: "https://beta.example/signin" });
      if (method === "DELETE" && path.endsWith("/sign-in")) return new Response(null, { status: 204 });
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [alpha, beta] }) });
    await w.live.open();
    w.live.source.openSignIn(beta);
    await w.live.source.openPageAction(beta).press(() => Promise.resolve(true));
    await flush();
    const heldA = heldAsk();
    const pending = w.live.source.removeAction(alpha).press(heldA.ask);
    await flush();
    assert.ok(w.live.source.removeAction(alpha).asking() !== null, "alpha's remove confirm is open");
    assert.equal(w.live.source.signIn()?.rowId, "beta", "beta's sign-in dialog is open");
    w.live.source.pressEdit(alpha);
    await flush();
    // Assertions first, so a break that leaves the confirm or the dialog open fails at once, never waits.
    assert.equal(w.live.source.removeAction(alpha).asking(), null, "Edit closed the other server's remove confirm");
    assert.equal(w.live.source.signIn(), null, "Edit closed the other server's sign-in dialog");
    assert.ok(calls.some((c) => c.method === "DELETE" && c.path === "/api/mcp/rows/beta/sign-in"), "the sign-in in flight was cancelled at the server");
    const st = w.live.source.add();
    assert.equal(st.step === "form" && st.mode, "edit");
    heldA.answer(false); // a break that left it open still lets the press settle here
    await pending; // Edit cleared the open confirm
    w.live.dispose();
  });

  test("a failed action's reason stays on its own card after the list is read again", async () => {
    const alpha = sampleRow({ id: "alpha", name: "alpha", newChats: true });
    const beta = sampleRow({ id: "beta", name: "beta", newChats: true });
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [alpha, beta] });
      if (method === "POST" && path === "/api/mcp/rows/alpha/check") return Response.json({ error: "The check couldn't run." }, { status: 500 });
      return new Response("no route", { status: 404 });
    };
    let listReads = 0;
    const w = wire({
      transport: fake,
      fetchServers: async () => {
        listReads++;
        return { servers: [alpha, beta] };
      },
    });
    await w.live.open();
    const out = await w.live.source.checkAction(alpha).press(() => Promise.resolve(true));
    await flush();
    assert.notEqual(out.status, "saved");
    assert.equal(w.live.source.rowUi("alpha").error, "The check couldn't run.", "the failed Check Again names its reason on its own card");
    assert.equal(w.live.source.rowUi("beta").error, undefined, "and not on another card");
    const before = listReads;
    w.timers.find((t) => t.ms === MCP_POLL_MS)!.fn();
    await flush();
    assert.ok(listReads > before, "the list was read again");
    assert.equal(w.live.source.rowUi("alpha").error, "The check couldn't run.", "the reason stays after the list is read again");
    assert.equal(w.live.source.rowUi("beta").error, undefined);
    w.live.dispose();
  });
});

describe("Desk 3 P5: typed secret text survives any form save or re-read", () => {
  test("a secret box keeps what was typed across another server's switch save and across the 30 s list read", async () => {
    const one = sampleRow({ id: "one", name: "one", secrets: [{ name: "API_KEY", saved: true }], tools: [] });
    const two = sampleRow({ id: "two", name: "two", secrets: [], tools: [] });
    let oneOn = true;
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [sampleRow({ ...one, newChats: oneOn }), two] });
      if (method === "PATCH" && path === "/api/mcp/rows/two") return Response.json({ ...two, newChats: false });
      if (method === "PUT" && path === "/api/mcp/rows/one/secrets/API_KEY") return Response.json(one);
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [sampleRow({ ...one, newChats: oneOn }), two] }) });
    await w.live.open();
    const box = w.live.formRows.part("mcp-servers.secrets", secretPart("one", "API_KEY"));
    box.input("half-typed");
    assert.equal(box.text(), "half-typed");
    // Another server's switch saves the form: the typed text stays in the box.
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart("two")).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.equal(box.text(), "half-typed", "a switch save cleared the secret box being typed in");
    assert.equal(w.live.formRows.field("mcp-servers.secrets").dirty(), false, "the typed secret is never a form value");
    // The 30 s list read re-reads the list and the form: the typed text still stays.
    w.timers.find((t) => t.ms === MCP_POLL_MS)!.fn();
    await flush();
    assert.equal(box.text(), "half-typed", "a list re-read cleared the secret box being typed in");
    // Save Secret clears it, and it stays clear after a re-read.
    await w.live.source.saveSecretAction(w.live.source.servers().find((r) => r.id === "one")!, "API_KEY").press(() => Promise.resolve(true));
    await flush();
    assert.equal(box.text(), "", "Save Secret still clears the box");
    w.timers.find((t) => t.ms === MCP_POLL_MS)!.fn();
    await flush();
    assert.equal(box.text(), "", "the cleared box stays clear");
    w.live.dispose();
  });

  test("the sign-in address box keeps what was typed across a switch save and a list re-read", async () => {
    const sentry = addressRow({ id: "sentry", name: "sentry" });
    const other = sampleRow({ id: "other", name: "other" });
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "GET" && path === "/api/mcp/servers") return Response.json({ servers: [sentry, other] });
      if (method === "POST" && path === "/api/mcp/rows/sentry/sign-in") return Response.json({ state: "waiting", url: "https://signin.example/authorize" });
      if (method === "PATCH" && path === "/api/mcp/rows/other") return Response.json({ ...other, newChats: false });
      return new Response("no route", { status: 404 });
    };
    const w = wire({ transport: fake, fetchServers: async () => ({ servers: [sentry, other] }) });
    await w.live.open();
    w.live.source.openSignIn(sentry);
    await w.live.source.openPageAction(sentry).press(() => Promise.resolve(true));
    await flush();
    const box = w.live.formRows.part("mcp-servers.sign-ins", signInAddressPart("sentry"));
    box.input("https://signin.example/return");
    w.live.formRows.part("mcp-servers.new-chats", newChatsPart("other")).pick(false);
    await w.live.formRows.save();
    await flush();
    assert.equal(box.text(), "https://signin.example/return", "a switch save cleared the sign-in address box");
    w.timers.find((t) => t.ms === MCP_POLL_MS)!.fn();
    await flush();
    assert.equal(box.text(), "https://signin.example/return", "a list re-read cleared the sign-in address box");
    w.live.dispose();
  });
});

describe("Desk 3 re-check: smaller holds", () => {
  test("a switch save that lands in part reads the list again so the landed row shows the server's value", async () => {
    const one = sampleRow({ id: "one", name: "one", newChats: true });
    const two = sampleRow({ id: "two", name: "two", newChats: true });
    let oneOn = true;
    let listReads = 0;
    const fake: Transport = async (path, init) => {
      const method = init?.method ?? "GET";
      if (method === "PATCH" && path === "/api/mcp/rows/one") {
        oneOn = false;
        return Response.json({ ...one, newChats: oneOn });
      }
      if (method === "PATCH" && path === "/api/mcp/rows/two") return Response.json({ error: "That row is locked." }, { status: 409 });
      return new Response("no route", { status: 404 });
    };
    const w = wire({
      transport: fake,
      fetchServers: async () => {
        listReads++;
        return { servers: [sampleRow({ ...one, newChats: oneOn }), two] };
      },
    });
    await w.live.open();
    const before = listReads;
    // One write carrying both switches (the screen's form write): the first PATCH lands, the second is refused.
    const fresh = { values: rowValuesOf(serversOf([one, two])) };
    const next = { ...(fresh.values as unknown as Record<string, unknown>), "mcp-servers.new-chats": { one: false, two: false } };
    const out = await w.live.formRows.spec.write(fake, next as never, fresh as never);
    await flush();
    assert.equal(out.ok, false);
    assert.equal(out.ok === false ? out.outcome : null, "refused");
    assert.equal(out.ok === false ? out.partial : null, true);
    assert.ok(listReads > before, "a partial write reads the list again");
    assert.equal(w.live.source.servers().find((r) => r.id === "one")!.newChats, false, "the landed row shows the server's value");
    assert.equal(w.live.source.servers().find((r) => r.id === "two")!.newChats, true, "the refused row kept the server's value");
    w.live.dispose();
  });
});
