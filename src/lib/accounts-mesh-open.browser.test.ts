// Run: pnpm test -- src/lib/accounts-mesh-open.browser.test.ts
// Rule R4's client binding proof for an already-open Settings → Accounts page and the Mesh settings that reach
// it: mesh.host-name (device label, pool device label), mesh.sync-logins (ChatGPT row, Keys Remove question) and
// mesh.subscriptions (ChatGPT row, account setup) × accounts × opened. Solid's reactive (browser) build, a fake
// server behind global fetch, no DOM. The page's own reads are live before a save: getClaudeAccounts (Claude
// device and pool label), getOpenAiAccount (ChatGPT row), getProviderKeys (Keys Remove) and account setup
// (accountSetup over GET /api/settings/accounts/setup), each followed with the mesh state's follows
// (followMeshHostName, followMeshLogins, followMeshSubscriptions, followAccountSetupSubscriptions). A render effect
// takes what the open page shows before the save, then the same effect records it after a save through Settings
// → Mesh's own form (src/lib/mesh-draft.ts) — no reload, no timer. A page that keeps its first read fails here.
// Time (R6): under a second; Solid's browser build and the Mesh form's modules are the whole import.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { bootUniversal, rewriteDynamicImports } from "./universal-mount.test.helper";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const server = {
  hostLabel: "old-box",
  sync: { settings: true, themes: true, extensions: true, logins: true } as Record<string, boolean>,
  loginKinds: "all" as "all" | "api-keys",
  accountsReads: 0,
  openaiReads: 0,
  keysReads: 0,
  setupReads: 0,
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const keysOnly = () => server.loginKinds === "api-keys";
const stored = (v: unknown) => ({ value: v, why: "stored", stored: v });

/** The fake server: Mesh's settings route, GET /api/mesh, and Accounts' own reads, each from one state. */
globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
  const url = typeof input === "string" ? input : (input as { url: string }).url;
  const path = url.split("?")[0]!;
  if (path === "/api/mesh/settings") {
    if (init?.method === "PUT") {
      const b = JSON.parse(String(init.body)) as { hostLabel?: string; sync?: Record<string, boolean>; loginKinds?: "all" | "api-keys" };
      if (b.hostLabel !== undefined) server.hostLabel = b.hostLabel;
      if (b.sync) Object.assign(server.sync, b.sync);
      if (b.loginKinds !== undefined) server.loginKinds = b.loginKinds;
    }
    return json({
      hostLabel: server.hostLabel,
      sync: server.sync,
      frontDoor: null,
      ...(keysOnly() ? { loginKinds: "api-keys" as const } : {}),
      inForce: {
        "mesh.host-name": stored(server.hostLabel),
        "mesh.sync-settings": stored(server.sync.settings),
        "mesh.sync-themes": stored(server.sync.themes),
        "mesh.sync-extensions": stored(server.sync.extensions),
        "mesh.sync-logins": stored(server.sync.logins),
        "mesh.subscriptions": keysOnly() ? stored("api-keys") : { value: "all", why: "default", stored: undefined },
        "mesh.front-door": { value: null, why: "default", stored: undefined },
      },
    });
  }
  if (path === "/api/mesh") {
    const line = (category: string, enabled: boolean) => ({ category, enabled, state: enabled ? "ok" : "off", lastAt: null });
    return json({
      enabled: true,
      self: { id: "box", label: server.hostLabel, hostname: "box" },
      peers: [],
      sync: [line("settings", server.sync.settings!), line("themes", server.sync.themes!), line("extensions", server.sync.extensions!), line("logins", server.sync.logins!)],
      frontDoor: null,
      ...(keysOnly() ? { loginKinds: "api-keys" } : {}),
    });
  }
  if (path === "/api/claude/accounts") {
    server.accountsReads++;
    return json({
      device: { id: "box", label: server.hostLabel },
      logins: [],
      elsewhere: [],
      flow: null,
      pool: {
        self: "box",
        keeper: { id: "box", label: server.hostLabel, up: true },
        devices: [{ id: "box", label: server.hostLabel, self: true }],
        logins: [],
        ...(keysOnly() ? { apiKeysOnly: true } : {}),
      },
    });
  }
  if (path === "/api/settings/accounts/openai") {
    server.openaiReads++;
    return json({ signedIn: false, codexAppSignedIn: false, meshSharesLogins: server.sync.logins && !keysOnly(), apiKeysOnly: keysOnly(), flow: null });
  }
  if (path === "/api/settings/accounts/keys") {
    server.keysReads++;
    return json({ rows: [], others: [], revealAllowed: true, meshSharesLogins: server.sync.logins, signIns: { claude: false, openai: false } });
  }
  if (path === "/api/settings/accounts/setup") {
    server.setupReads++;
    return json({ connected: keysOnly() ? "no" : "yes", claude: { program: true, signedIn: !keysOnly() } });
  }
  if (path === "/api/settings/accounts/antigravity") return json({ enabled: true, status: null, usage: null, checking: false });
  if (path === "/api/settings/claude-status") return json({});
  return new Response("no route", { status: 404 });
}) as typeof fetch;

const solid = await import("solid-js");
const { fetchMesh, getClaudeAccounts, getOpenAiAccount, getProviderKeys } = await import("./api");
const { followMeshHostName, followMeshLogins, followMeshSubscriptions, setMeshState } = await import("./mesh");
const { accountSetup, followAccountSetupSubscriptions, readAccountSetup } = await import("./account-setup");
const { meshForm } = await import("./mesh-draft");

/** Let Solid's effects and the awaited refetches land. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};

interface Snapshot {
  device: string | null;
  poolSelf: string | null;
  openaiShares: boolean | null;
  openaiKeysOnly: boolean | null;
  keysShares: boolean | null;
  setupConnected: string | null;
}

/** The Accounts page as it opens: its four own reads, each followed by the mesh state's event, and what they show. */
function openAccounts(): { seen: Snapshot[]; dispose: () => void } {
  const seen: Snapshot[] = [];
  const dispose = solid.createRoot((dispose) => {
    const [accounts, { refetch: refetchAccounts }] = solid.createResource(getClaudeAccounts);
    followMeshHostName(refetchAccounts);
    followMeshSubscriptions(refetchAccounts);
    const [openai, { refetch: refetchOpenai }] = solid.createResource(getOpenAiAccount);
    followMeshLogins(refetchOpenai);
    followMeshSubscriptions(refetchOpenai);
    const [keys, { refetch: refetchKeys }] = solid.createResource(getProviderKeys);
    followMeshLogins(refetchKeys);
    followAccountSetupSubscriptions();
    void readAccountSetup();
    solid.createRenderEffect(() => {
      seen.push({
        device: accounts.latest?.device?.label ?? null,
        poolSelf: accounts.latest?.pool?.devices.find((d) => d.self)?.label ?? null,
        openaiShares: openai.latest?.meshSharesLogins ?? null,
        openaiKeysOnly: openai.latest?.apiKeysOnly ?? null,
        keysShares: keys.latest?.meshSharesLogins ?? null,
        setupConnected: accountSetup()?.connected ?? null,
      });
    });
    return dispose;
  });
  return { seen, dispose };
}

const OLD: Snapshot = { device: "old-box", poolSelf: "old-box", openaiShares: true, openaiKeysOnly: false, keysShares: true, setupConnected: "yes" };
const counts = () => ({ accounts: server.accountsReads, openai: server.openaiReads, keys: server.keysReads, setup: server.setupReads });

/** Reset the fake server to the old settings and load Mesh's form from them. */
async function reset() {
  server.hostLabel = "old-box";
  server.sync = { settings: true, themes: true, extensions: true, logins: true };
  server.loginKinds = "all";
  setMeshState((await fetchMesh()) as never);
  await meshForm.load();
}

test("an already-open Accounts page follows a changed host name alone, without a reload", async () => {
  await reset();
  const page = openAccounts();
  try {
    await settle();
    const before = page.seen.at(-1)!;
    assert.deepEqual(before, OLD, "the page opened on the old settings");
    const reads = counts();
    meshForm.field("mesh.host-name").input("new-box");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(page.seen.at(-1), { ...OLD, device: "new-box", poolSelf: "new-box" }, "only the device and pool labels follow the saved host name");
    assert.deepEqual(counts(), { accounts: reads.accounts + 1, openai: reads.openai, keys: reads.keys, setup: reads.setup }, "only the Claude accounts read is read again");
    assert.ok(page.seen.includes(before), "the same open read held the old values before the save");
  } finally {
    page.dispose();
  }
});

test("an already-open Accounts page follows a changed Logins switch alone, without a reload", async () => {
  await reset();
  const page = openAccounts();
  try {
    await settle();
    const before = page.seen.at(-1)!;
    assert.deepEqual(before, OLD, "the page opened on the old settings");
    const reads = counts();
    meshForm.field("mesh.sync-logins").pick(false);
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(page.seen.at(-1), { ...OLD, openaiShares: false, keysShares: false }, "only the ChatGPT row and the Keys Remove question follow the Logins switch");
    assert.deepEqual(counts(), { accounts: reads.accounts, openai: reads.openai + 1, keys: reads.keys + 1, setup: reads.setup }, "only the ChatGPT row and Keys reads are read again");
    assert.ok(page.seen.includes(before), "the same open read held the old values before the save");
  } finally {
    page.dispose();
  }
});

test("an already-open Accounts page follows changed subscriptions alone, without a reload", async () => {
  await reset();
  const page = openAccounts();
  try {
    await settle();
    const before = page.seen.at(-1)!;
    assert.deepEqual(before, OLD, "the page opened on the old settings");
    const reads = counts();
    meshForm.field("mesh.subscriptions").pick("api-keys");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(page.seen.at(-1), { ...OLD, openaiShares: false, openaiKeysOnly: true, setupConnected: "no" }, "only the ChatGPT row's keys-only words and the account setup follow subscriptions");
    assert.deepEqual(counts(), { accounts: reads.accounts + 1, openai: reads.openai + 1, keys: reads.keys, setup: reads.setup + 1 }, "the Claude accounts read follows for the pool banner; Keys is not read again");
    assert.ok(page.seen.includes(before), "the same open read held the old values before the save");
  } finally {
    page.dispose();
  }
});

test("the mounted AccountsSettings follows mesh host name, logins and subscriptions with the screen's own reads", async () => {
  await reset();
  const savedStorage = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const env = await bootUniversal();
  try {
    // The screen's lazy provider chunks load through its own import()s (rewritten to the compiler's modules).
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
    const dispose = env.mount(accounts, "AccountsSettings");
    await env.until("the mounted Accounts screen reads its accounts and keys", () => server.accountsReads >= 1 && server.keysReads >= 1);
    await settle();
    // Host name: followMeshHostName(refetchClaude) reads the Claude accounts again only.
    let before = counts();
    meshForm.field("mesh.host-name").input("new-box");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(counts(), { accounts: before.accounts + 1, openai: before.openai, keys: before.keys, setup: before.setup }, "host name: the accounts read follows alone");
    // Logins switch: followMeshLogins(refetchKeys) reads the keys again only.
    before = counts();
    meshForm.field("mesh.sync-logins").pick(false);
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(counts(), { accounts: before.accounts, openai: before.openai, keys: before.keys + 1, setup: before.setup }, "logins switch: the keys read follows alone");
    // Subscriptions: followMeshSubscriptions(refetchClaude/refetchOpenai) and followAccountSetupSubscriptions read accounts and setup.
    before = counts();
    meshForm.field("mesh.subscriptions").pick("api-keys");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.deepEqual(counts(), { accounts: before.accounts + 1, openai: before.openai, keys: before.keys, setup: before.setup + 1 }, "subscriptions: the accounts and account setup reads follow");
    // A change to another part (the mesh state saved elsewhere) with no setting change reads nothing again.
    before = counts();
    setMeshState((await fetchMesh()) as never);
    await settle();
    assert.deepEqual(counts(), before, "a mesh read that changes no followed setting reads nothing again");
    dispose();
  } finally {
    env.cleanup();
    if (savedStorage === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = savedStorage;
  }
});
