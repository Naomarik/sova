// Run: pnpm test -- src/lib/accounts-banner-open.browser.test.ts
// Rule R4's client binding proof for an already-open Settings → Accounts page and "Sync subscriptions to this host"
// (mesh.subscriptions × page × opened): Solid's reactive (browser) build, a fake server behind global fetch, no DOM.
// The open page is the Accounts screen's own reads: its accounts resource over GET /api/claude/accounts, followed by
// src/lib/mesh.ts followMeshSubscriptions, and the pool's banner as it draws it (src/lib/claude-pool.ts keysOnlyNote
// over the pool). A render effect records the banner; the mesh state then takes the setting from GET /api/mesh, after a
// save through Settings → Mesh's own form (src/lib/mesh-draft.ts) and at the app's poll after a save elsewhere, and the
// same effect shows the new banner with no reload. A page that keeps its first read fails here. The last test holds
// AccountsSettingsSection to these reads.
// Time (R6): well under a second; Solid's browser build and the Mesh form's modules are the whole import.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { bootUniversal, rewriteDynamicImports } from "./universal-mount.test.helper";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const server = { loginKinds: "all" as "all" | "api-keys", accountsReads: 0, keysReads: 0 };
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const stored = (v: unknown) => ({ value: v, why: "stored", stored: v });

/** The fake server: Mesh's settings route, GET /api/mesh and the accounts list, each from the one stored value. */
globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
  const url = typeof input === "string" ? input : (input as { url: string }).url;
  const path = url.split("?")[0]!;
  const keysOnly = server.loginKinds === "api-keys";
  if (path === "/api/mesh/settings") {
    if (init?.method === "PUT") {
      const b = JSON.parse(String(init.body)) as { loginKinds?: "all" | "api-keys" };
      if (b.loginKinds !== undefined) server.loginKinds = b.loginKinds;
    }
    const k = server.loginKinds === "api-keys";
    return json({
      hostLabel: "box",
      sync: { settings: true, themes: true, extensions: true, logins: true },
      frontDoor: null,
      ...(k ? { loginKinds: "api-keys" as const } : {}),
      inForce: {
        "mesh.host-name": stored("box"),
        "mesh.sync-settings": stored(true),
        "mesh.sync-themes": stored(true),
        "mesh.sync-extensions": stored(true),
        "mesh.sync-logins": stored(true),
        "mesh.subscriptions": k ? stored("api-keys") : { value: "all", why: "default", stored: undefined },
        "mesh.front-door": { value: null, why: "default", stored: undefined },
      },
    });
  }
  if (path === "/api/mesh") {
    return json({ enabled: true, self: { id: "box", label: "box", hostname: "box" }, peers: [], sync: [], frontDoor: null, ...(keysOnly ? { loginKinds: "api-keys" } : {}) });
  }
  if (path === "/api/claude/accounts") {
    server.accountsReads++;
    return json({
      logins: [],
      pool: { self: "box", keeper: { id: "box", label: "box", up: true }, devices: [{ id: "box", label: "box" }], logins: [], ...(keysOnly ? { apiKeysOnly: true } : {}) },
    });
  }
  if (path === "/api/settings/accounts/keys") {
    server.keysReads++;
    return json({ rows: [], others: [], revealAllowed: false, meshSharesLogins: false, signIns: { claude: true, openai: false } });
  }
  if (path === "/api/settings/accounts/antigravity") return json({ enabled: true, status: null, usage: null, checking: false });
  if (path === "/api/settings/accounts/setup") return json({ connected: keysOnly ? "no" : "yes", claude: { program: true, signedIn: !keysOnly } });
  if (path === "/api/settings/claude-status") return json({});
  return new Response("no route", { status: 404 });
}) as typeof fetch;

const solid = await import("solid-js");
const { fetchMesh, getClaudeAccounts } = await import("./api");
const { followMeshSubscriptions, setMeshState } = await import("./mesh");
const { keysOnlyNote } = await import("./claude-pool");
const { meshForm } = await import("./mesh-draft");

const BANNER = "This device syncs API keys only, so it never borrows or keeps a Claude login.";

/** Let Solid's effects, the awaited refetches and the resource's answers land. */
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

/** The Accounts page as it opens: its accounts resource, followed as the page follows it, and the banner it draws. */
function openAccounts(): { seen: (string | null)[]; dispose: () => void } {
  const seen: (string | null)[] = [];
  const dispose = solid.createRoot((dispose) => {
    const [info, { refetch }] = solid.createResource(getClaudeAccounts);
    followMeshSubscriptions(refetch);
    solid.createRenderEffect(() => {
      const pool = info.latest?.pool;
      if (pool) seen.push(keysOnlyNote(pool)?.title ?? null);
    });
    return dispose;
  });
  return { seen, dispose };
}

test("an already-open Accounts page takes the keys-only banner from a save in Settings → Mesh without a reload", async () => {
  setMeshState((await fetchMesh()) as never);
  const page = openAccounts();
  try {
    await settle();
    assert.deepEqual(page.seen, [null], "the page opened with no banner: this host takes every login");
    const reads = server.accountsReads;
    await meshForm.load();
    meshForm.field("mesh.subscriptions").pick("api-keys");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.equal(page.seen.at(-1), BANNER, "the already-open page shows the keys-only banner");
    assert.equal(server.accountsReads, reads + 1, "it read the accounts list again once, not on a timer");
    meshForm.field("mesh.subscriptions").pick("all");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.equal(page.seen.at(-1), null, "and drops it when the host takes subscriptions again");
  } finally {
    page.dispose();
  }
});

test("an already-open Accounts page takes a change saved elsewhere at the app's next read of the mesh", async () => {
  server.loginKinds = "all";
  setMeshState((await fetchMesh()) as never);
  const page = openAccounts();
  try {
    await settle();
    assert.equal(page.seen.at(-1), null);
    // Another tab (or a Create chat's card) saves it; this tab's App poll reads GET /api/mesh again.
    server.loginKinds = "api-keys";
    setMeshState((await fetchMesh()) as never);
    await settle();
    assert.equal(page.seen.at(-1), BANNER);
    // A poll that says the same changes nothing: no read again.
    const reads = server.accountsReads;
    setMeshState((await fetchMesh()) as never);
    await settle();
    assert.equal(server.accountsReads, reads, "a mesh read that leaves the setting as it was reads nothing again");
  } finally {
    page.dispose();
  }
});

test("the mounted AccountsSettings draws the keys-only banner and reads the accounts again when subscriptions change", async () => {
  server.loginKinds = "all";
  setMeshState((await fetchMesh()) as never);
  await meshForm.load();
  const savedStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const env = await bootUniversal();
  try {
    const shellPath = env.compilePath(new URL("./accounts-shell.tsx", import.meta.url));
    rewriteDynamicImports(
      shellPath,
      Object.fromEntries(
        ["claude", "openai", "antigravity", "keys", "fireworks", "other"].map((p) => [
          `./accounts-part-${p}`,
          pathToFileURL(env.compilePath(new URL(`./accounts-part-${p}.tsx`, import.meta.url))).href,
        ]),
      ),
    );
    const accounts = await env.importModule(new URL("../components/AccountsSettings.tsx", import.meta.url));
    env.mount(accounts, "AccountsSettings");
    await env.until("the mounted Accounts screen reads its accounts and keys", () => server.accountsReads >= 1 && server.keysReads >= 1);
    await settle();
    const before = server.accountsReads;
    meshForm.field("mesh.subscriptions").pick("api-keys");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.ok(server.accountsReads > before, "the mounted page read the accounts again when subscriptions changed (followMeshSubscriptions wired)");
  } finally {
    env.cleanup();
    if (savedStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = savedStorage;
  }
});

test("the real Claude part draws the keys-only banner from the pool the page read, and not when this host takes every login", async () => {
  // The real accounts parts and ClaudeBody mounted with the screen's own factory: the banner is keysOnlyNote over the
  // pool the Claude read answered (ACC-017).
  const { createAccountsLive, makeAccountsForm } = await import("./settings-forms/accounts");
  const { plainCells } = await import("./settings-kit/cells");
  const { TEST_SLICES } = await import("./accounts-slices.test.helper");
  const IDS = ["accounts.tab", "accounts.claude-logins", "accounts.claude-order", "accounts.pool-keeper", "accounts.pool-order", "accounts.pool-logins", "accounts.api-keys"] as const;
  const savedStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const env = await bootUniversal();
  try {
    const partsMod = await env.importModule(new URL("./accounts-parts.tsx", import.meta.url));
    const claudeMod = await env.importModule(new URL("./accounts-part-claude.tsx", import.meta.url));
    const screenMod = await env.importModule(new URL("./accounts-screen.tsx", import.meta.url));
    const renderClaude = async (keysOnly: boolean): Promise<() => void> => {
      const t = async (path: string) => {
        const p = path.split("?")[0]!;
        if (p === "/api/settings/accounts/keys") return Response.json({ rows: [], others: [], revealAllowed: false, meshSharesLogins: false, signIns: { claude: true, openai: false } });
        if (p === "/api/claude/accounts") {
          return Response.json({
            device: { id: "box", label: "box" },
            logins: [],
            elsewhere: [],
            flow: null,
            pool: { self: "box", keeper: { id: "box", label: "box", up: true }, devices: [{ id: "box", label: "box" }], logins: [], ...(keysOnly ? { apiKeysOnly: true } : {}) },
          });
        }
        if (p === "/api/settings/accounts/antigravity") return Response.json({ enabled: true, status: null, usage: null, checking: false });
        if (p === "/api/settings/accounts/setup") return Response.json({ connected: keysOnly ? "no" : "yes", claude: { program: true, signedIn: !keysOnly } });
        return Response.json({});
      };
      const live = createAccountsLive(plainCells);
      const form = makeAccountsForm(t as never, plainCells, live);
      let ctx: any;
      const sc = screenMod.createAccountsScreen([form], t, plainCells, live, {
        slices: TEST_SLICES,
        timing: { pollMs: 8, usageTryMs: 6, usageTries: 2, antiRereadMs: 8, revealMs: 25, copyMs: 10, fireworksPollMs: 8, fireworksIdleMs: 15 },
        reloadModels: async () => undefined,
        editor: (_p: unknown, c: unknown) => ((ctx = c), null),
      }) as any;
      const props = { fields: Object.fromEntries(IDS.map((id) => [id, form.field(id as never)])), part: (id: string, spec: unknown) => (form.part as any)(id, spec), copy: { replace: "Replace", "open-mesh": "Open Mesh", cancel: "Cancel" } };
      sc.editors.accounts!(props);
      live.opened.set(new Set(["claude"]));
      sc.state.setOpen("claude");
      await form.load();
      const harness = {
        Parts: (p: Record<string, unknown>) =>
          partsMod.AccountsParts({ ...p, body: (part: string, pr: unknown, cx: unknown) => (part === "claude" ? claudeMod.ClaudeBody(pr, cx) : null) }),
      };
      return env.mount(harness, "Parts", { props, ctx });
    };
    const disposeAll = await renderClaude(false);
    await env.until("the Claude part draws with no keys-only banner while this host takes every login", () => env.mark("accounts.pool-logins#empty").length > 0);
    assert.equal(env.mark("accounts.pool-logins#keys-only").length, 0, "no keys-only banner while this host takes every login");
    disposeAll();
    const disposeOnly = await renderClaude(true);
    await env.until("the Claude part draws the keys-only banner from the pool it read", () => env.mark("accounts.pool-logins#keys-only").length > 0);
    assert.ok(env.text(env.mark("accounts.pool-logins#keys-only")[0]!).includes(BANNER), "the banner says keysOnlyNote's title");
    disposeOnly();
  } finally {
    env.cleanup();
    if (savedStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = savedStorage;
  }
});
