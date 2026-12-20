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
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const server = { loginKinds: "all" as "all" | "api-keys", accountsReads: 0 };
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

/** Whether a `.tsx` module calls `name`, or calls it with `argCallee(...)` as its first argument, read from its syntax tree. */
function callsFunction(file: URL, name: string, argCallee?: string): boolean {
  const source = ts.createSourceFile(file.pathname, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let found = false;
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) {
      const arg = node.arguments[0];
      if (argCallee === undefined || (arg && ts.isCallExpression(arg) && ts.isIdentifier(arg.expression) && arg.expression.text === argCallee)) found = true;
    }
    if (!found) ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test("Settings → Accounts follows the setting with these very reads", () => {
  // The rebuilt screen (src/components/AccountsSettings.tsx, src/lib/accounts-part-claude.tsx): the same follow and the
  // same banner drawn from keysOnlyNote over the pool the Claude part read (ACC-017).
  assert.ok(callsFunction(new URL("../components/AccountsSettings.tsx", import.meta.url), "followMeshSubscriptions"), "the page re-reads its accounts when the setting changes");
  assert.ok(callsFunction(new URL("./accounts-part-claude.tsx", import.meta.url), "keysOnlyNote", "pl"), "the banner is keysOnlyNote over the pool the page read");
});
