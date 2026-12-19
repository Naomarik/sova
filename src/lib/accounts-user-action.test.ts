// Run: pnpm test -- src/lib/accounts-user-action.test.ts
// The user-action import proofs (scripts/user-action-imports.json): opening Accounts loads none of the click-only
// modules — the form's ../accounts-write, the Claude actions' ./accounts-claude-actions, the key actions'
// ./accounts-key-actions, the lazy flow's ./accounts-claude-flow and the lazy rename's ./accounts-rename-box — and
// each loads only after its named click. The screen's real editor shell (src/lib/accounts-shell.tsx) is rendered
// through Solid's SSR build with the screen's own factory context: opening the screen draws Claude's part without
// any click-only module; Save, Add Login (whose flow step renders its lazy panel), Show and Rename each load theirs
// through the product's own imports and drawing, never by importing a module here.
// Time (R6): under a second (SSR compile of the shell and factory is cached by content).
import assert from "node:assert/strict";
import { after, afterEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ClaudeAccountsInfo, ClaudeLoginRow } from "../../shared/protocol";
import type { EditorProps, Transport } from "../../shared/settings-kit";
import { createAccountsLive, makeAccountsForm } from "./settings-forms/accounts";
import { plainCells } from "./settings-kit/cells";
import { compileSsr } from "./settings-kit/r1.test.helper";
import { TEST_SLICES } from "./accounts-slices.test.helper";
import { loadedNames } from "./accounts-loaded";
import type { AccountsEditorCtx, AccountsScreen } from "./accounts-screen";
import type { PartSlice } from "./accounts-runtime";
import type { AccountPart } from "./settings-forms/accounts";

const NOW = 1_760_000_000_000;
const { renderToStringAsync } = await import("solid-js/web");
// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const shell = (await importSsr(new URL("./accounts-shell.tsx", import.meta.url), (s: string) => import.meta.resolve(s))) as {
  drawAccountsShell: (props: EditorProps<any>, ctx: AccountsEditorCtx) => unknown;
  loadPartSlice: (part: AccountPart) => Promise<PartSlice>;
};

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
    { id: "l-1", label: "Work", identity: { accountUuid: "u-l1", email: "work@example.com", orgName: "Acme", planLabel: "Max 20x" }, enabled: true, standing: { state: "ready" }, signedIn: true, addedAt: NOW - 86_400_000 },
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
      rows: [{ provider: "anthropic", name: "Anthropic", tab: "claude", saved: true, last4: "abcd", source: "saved", envSet: false, status: "connected", checkable: true, providerEnabled: true, lastCheck: { at: NOW, result: "accepted" } }],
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
  if (p === "/api/settings/accounts/openai") return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
  if (p === "/api/insights/usage") return json({ providers: [] });
  if (p === "/api/settings/accounts/keys/anthropic/reveal" && method === "POST") return json({ key: "sk-anthropic-secret" });
  return json({});
};

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
});
const tick = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));

const IDS = ["accounts.tab", "accounts.claude-logins", "accounts.claude-order", "accounts.pool-keeper", "accounts.pool-order", "accounts.pool-logins", "accounts.api-keys"] as const;

test("opening Accounts loads none of the click-only chunks; each loads after its named click through the product's own rendering", async () => {
  const live = createAccountsLive(plainCells);
  const form = makeAccountsForm(t, plainCells, live);
  let ctx!: AccountsEditorCtx;
  const sc = createAccountsScreen([form], t, plainCells, live, {
    slices: TEST_SLICES,
    timing: { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15 },
    reloadModels: async () => undefined,
    editor: (_p: EditorProps<any>, c: AccountsEditorCtx) => {
      ctx = c;
      return null!;
    },
  });
  cleanups.push(() => sc.state.reset());
  const props = { fields: Object.fromEntries(IDS.map((id) => [id, form.field(id)])), part: (id: string, spec: unknown) => (form.part as Function)(id, spec), copy: { replace: "Replace", "open-mesh": "Open Mesh", cancel: "Cancel" } } as unknown as EditorProps<any>;
  sc.editors.accounts!(props);
  const render = async () => (await renderToStringAsync((() => shell.drawAccountsShell(props, ctx)) as never)).replace(/<!--[\s\S]*?-->/g, "");
  live.opened.set(new Set(["claude"]));
  sc.state.setOpen("claude");
  await form.load();
  await tick(5);
  const clickOnly = ["accounts-write", "accounts-claude-actions", "accounts-key-actions", "accounts-claude-flow", "accounts-rename-box"];
  assert.deepEqual(loadedNames().filter((n) => clickOnly.includes(n)), [], "open loads no click-only module");
  const opened = await render();
  assert.match(opened, /Claude Logins/, "the shell drew the Claude part through the lazy part loader");

  // Save: switching a login's Use writes through the form and loads ../accounts-write.
  const logins = form.field("accounts.claude-logins").value() as ClaudeLoginRow[];
  form.field("accounts.claude-logins").pick(logins.map((l) => ({ ...l, enabled: false })));
  await form.save();
  await tick(2);
  assert.ok(loadedNames().includes("accounts-write"), "a form save loads ../accounts-write");

  // Add Login: the click loads ./accounts-claude-actions; drawing the flow panel's step loads ./accounts-claude-flow.
  assert.ok(!loadedNames().includes("accounts-claude-actions"));
  assert.ok(!loadedNames().includes("accounts-claude-flow"));
  await sc.state.bindings.addLogin.press(async () => true);
  assert.equal(sc.state.ui.claudeFlow[0]()?.state, "waiting");
  assert.ok(loadedNames().includes("accounts-claude-actions"), "Add Login loads ./accounts-claude-actions");
  assert.ok(!loadedNames().includes("accounts-claude-flow"), "the press alone does not load the flow panel");
  const flowHtml = await render();
  assert.match(flowHtml, /Open this link in any browser, sign in, then paste the code the page shows\./, "the product drew the flow panel");
  assert.ok(loadedNames().includes("accounts-claude-flow"), "the flow step rendering loads ./accounts-claude-flow");

  // Show Key: the click loads ./accounts-key-actions.
  assert.ok(!loadedNames().includes("accounts-key-actions"));
  await sc.state.keyRow.show("anthropic");
  assert.ok(loadedNames().includes("accounts-key-actions"), "Show Key loads ./accounts-key-actions");

  // Rename: the click renders the rename box through the product, loading ./accounts-rename-box.
  assert.ok(!loadedNames().includes("accounts-rename-box"));
  sc.state.ui.renaming[1]("l-1");
  const renameHtml = await render();
  assert.match(renameHtml, /Save Name/, "the product drew the rename box");
  assert.match(renameHtml, /placeholder="Work"/, "the rename box's placeholder is the login's current name");
  assert.ok(loadedNames().includes("accounts-rename-box"), "Rename loads ./accounts-rename-box");
});

test("B1: opening OpenAI first or Antigravity first registers its slice before the body draws (real loadPartSlice)", async () => {
  for (const part of ["openai", "antigravity"] as const) {
    const live = createAccountsLive(plainCells);
    const form = makeAccountsForm(t, plainCells, live);
    let ctx!: AccountsEditorCtx;
    const sc = createAccountsScreen([form], t, plainCells, live, {
      loadSlice: shell.loadPartSlice,
      reloadModels: async () => undefined,
      editor: (_p: EditorProps<any>, c: AccountsEditorCtx) => {
        ctx = c;
        return null!;
      },
    });
    const props = { fields: Object.fromEntries(IDS.map((id) => [id, form.field(id)])), part: (id: string, spec: unknown) => (form.part as Function)(id, spec), copy: { replace: "Replace", "open-mesh": "Open Mesh", cancel: "Cancel" } } as unknown as EditorProps<any>;
    sc.editors.accounts!(props);
    live.opened.set(new Set([part]));
    await form.load();
    live.keys.set({ rows: [], others: [], revealAllowed: false, meshSharesLogins: false, signIns: { claude: false, openai: false } });
    if (part === "openai") live.openai.set({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: false, apiKeysOnly: false, flow: null });
    else live.anti.set({ enabled: true, status: { state: "signed-in", version: "1.2.3", checkedAt: NOW }, usage: null, checking: false });
    sc.state.setOpen(part);
    const html = (await renderToStringAsync((() => shell.drawAccountsShell(props, ctx)) as never)).replace(/<!--[\s\S]*?-->/g, "");
    assert.match(html, part === "openai" ? /data-item="accounts\.openai-sign-in#intro"/ : /data-item="accounts\.antigravity#intro"/, `${part} body drew`);
    sc.state.reset();
  }
});
