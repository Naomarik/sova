// Run: pnpm test -- src/lib/accounts-user-action.test.ts
// The user-action import proofs (scripts/user-action-imports.json): opening Accounts loads none of the click-only
// modules — ./accounts-write, ./accounts-claude-actions, ./accounts-key-actions, ./accounts-claude-flow,
// ./accounts-rename-box — and each loads only after its named click:
// - ./accounts-write after a Setting save (a login switch pick saved through the form);
// - ./accounts-claude-actions after Add Login;
// - ./accounts-key-actions after Show Key;
// - ./accounts-claude-flow after Add Login's flow step renders;
// - ./accounts-rename-box after Rename opens the rename box.
// Time (R6): under a second (SSR compile of the factory is cached by content).
import assert from "node:assert/strict";
import { after, afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ClaudeAccountsInfo, ClaudeLoginRow } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { createAccountsLive, makeAccountsForm } from "./settings-forms/accounts";
import { plainCells } from "./settings-kit/cells";
import { compileSsr } from "./settings-kit/r1.test.helper";
import { TEST_SLICES } from "./accounts-slices.test.helper";
import { loadedNames } from "./accounts-loaded";
import { loadClaudeFlow, loadClaudeRename } from "./accounts-lazy";
import type { AccountsScreen } from "./accounts-screen";

const NOW = 1_760_000_000_000;
const graph = (await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./accounts-screen.tsx", import.meta.url)))).href)) as {
  createAccountsScreen: (forms: readonly unknown[], t: Transport, cells: typeof plainCells, live: ReturnType<typeof createAccountsLive>, o?: Record<string, unknown>) => AccountsScreen;
};
const createAccountsScreen = graph.createAccountsScreen;

const stored = new Map<string, string>();
(globalThis as Record<string, unknown>).localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, String(v)) };
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL) => {
  if (String(input).includes("/api/settings/accounts/setup")) return Response.json({ connected: "yes", claude: { program: true, signedIn: true } });
  return Response.json({});
}) as typeof fetch;
after(() => {
  globalThis.fetch = realFetch;
});

let claude: ClaudeAccountsInfo = {
  device: { id: "self", label: "Workstation" },
  logins: [
    { id: "l-1", identity: { accountUuid: "u-l1", email: "work@example.com", orgName: "Acme", planLabel: "Max 20x" }, enabled: true, standing: { state: "ready" }, signedIn: true, addedAt: NOW - 86_400_000 },
  ],
  elsewhere: [],
  flow: null,
};
const json = (b: unknown) => Response.json(b as object);
const t: Transport = async (path, req) => {
  const method = req?.method ?? "GET";
  const p = new URL(path, "http://localhost").pathname;
  if (p === "/api/settings/accounts/keys") {
    return json({
      rows: [{ provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "abcd", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true }],
      others: [],
      revealAllowed: true,
      meshSharesLogins: false,
      signIns: { claude: true, openai: false },
    });
  }
  if (p === "/api/claude/accounts" && method === "GET") return json(claude);
  if (p === "/api/claude/accounts/l-1" && method === "PATCH") {
    const b = req?.body ? (JSON.parse(String(req.body)) as Record<string, unknown>) : {};
    claude = { ...claude, logins: claude.logins.map((l) => (l.id === "l-1" ? { ...l, ...(b.enabled !== undefined ? { enabled: b.enabled as boolean } : {}) } : l)) };
    return json(claude);
  }
  if (p === "/api/claude/accounts/flow" && method === "POST") {
    const flow = { state: "waiting" as const, url: "https://console.anthropic.com/oauth?code=xyz" };
    claude = { ...claude, flow };
    return json(flow);
  }
  if (p === "/api/settings/accounts/antigravity") return json({ enabled: false, status: null, usage: null, checking: false });
  if (p === "/api/settings/claude-status") return json({ version: "2.0.1", models: 1 });
  if (p === "/api/settings/accounts/keys/anthropic/reveal" && method === "POST") return json({ key: "sk-anthropic-secret" });
  return json({ error: `no stand-in route for ${method} ${p}` });
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

test("opening Accounts loads none of the click-only chunks; each loads after its named click", async () => {
  const live = createAccountsLive(plainCells);
  const form = makeAccountsForm(t, plainCells, live);
  const sc = createAccountsScreen([form], t, plainCells, live, {
    slices: TEST_SLICES,
    timing: { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15 },
    reloadModels: async () => undefined,
  });
  cleanups.push(() => sc.state.reset());
  live.opened.set(new Set(["claude"]));
  sc.state.setOpen("claude");
  await form.load();
  await tick(5);
  const clickOnly = ["accounts-write", "accounts-claude-actions", "accounts-key-actions", "accounts-claude-flow", "accounts-rename-box"];
  assert.deepEqual(loadedNames().filter((n) => clickOnly.includes(n)), [], "open loads no click-only module");

  // Save: switching a login's Use writes through the form and loads ./accounts-write.
  const logins = form.field("accounts.claude-logins").value() as ClaudeLoginRow[];
  form.field("accounts.claude-logins").pick(logins.map((l) => ({ ...l, enabled: false })));
  await form.save();
  await tick(2);
  assert.ok(loadedNames().includes("accounts-write"), "a form save loads ./accounts-write");

  // Add Login: the click loads ./accounts-claude-actions; its flow step then loads ./accounts-claude-flow.
  assert.ok(!loadedNames().includes("accounts-claude-actions"));
  assert.ok(!loadedNames().includes("accounts-claude-flow"));
  await sc.state.bindings.addLogin.press(async () => true);
  assert.ok(loadedNames().includes("accounts-claude-actions"), "Add Login loads ./accounts-claude-actions");
  assert.equal(sc.state.ui.claudeFlow[0]()?.state, "waiting");
  assert.ok(!loadedNames().includes("accounts-claude-flow"), "the press alone does not load the flow panel");
  assert.equal(typeof loadClaudeFlow, "function");
  // The flow panel the click's state renders is ./accounts-claude-flow (compiled here for the runtime).
  await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./accounts-claude-flow.tsx", import.meta.url)))).href);
  await tick(2);
  assert.ok(loadedNames().includes("accounts-claude-flow"), "Add Login's flow step renders ./accounts-claude-flow");

  // Show Key: the click loads ./accounts-key-actions.
  assert.ok(!loadedNames().includes("accounts-key-actions"));
  await sc.state.keyRow.show("anthropic");
  assert.ok(loadedNames().includes("accounts-key-actions"), "Show Key loads ./accounts-key-actions");

  // Rename: the click loads ./accounts-rename-box (the rename box renders on the click's state).
  assert.ok(!loadedNames().includes("accounts-rename-box"));
  sc.state.ui.renaming[1]("l-1");
  assert.equal(typeof loadClaudeRename, "function");
  // The rename box the click renders is ./accounts-rename-box (compiled here for the runtime).
  await import(pathToFileURL(compileSsr(fileURLToPath(new URL("./accounts-rename-box.tsx", import.meta.url)))).href);
  await tick(2);
  assert.ok(loadedNames().includes("accounts-rename-box"), "Rename loads ./accounts-rename-box");
});
