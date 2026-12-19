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
import { readFileSync } from "node:fs";
import { test } from "node:test";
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

test("the Accounts screen's own modules use these follows", () => {
  const settings = readFileSync(new URL("../components/AccountsSettings.tsx", import.meta.url), "utf8");
  const section = settings.slice(settings.indexOf("export function AccountsSettingsSection"));
  assert.match(section, /const \[info, \{ mutate, refetch \}\] = createResource\(getClaudeAccounts\);/);
  assert.match(section, /\n\s*followMeshSubscriptions\(refetch\);/);
  assert.match(section, /\n\s*followMeshHostName\(refetch\);/);
  const openai = readFileSync(new URL("../components/OpenAiAccount.tsx", import.meta.url), "utf8");
  const oa = openai.slice(openai.indexOf("export function OpenAiAccountSection"));
  assert.match(oa, /const \[info, \{ mutate, refetch \}\] = createResource\(getOpenAiAccount\);/);
  assert.match(oa, /\n\s*followMeshLogins\(refetch\);/);
  assert.match(oa, /\n\s*followMeshSubscriptions\(refetch\);/);
  const panel = readFileSync(new URL("../components/ProviderKeys.tsx", import.meta.url), "utf8");
  const p = panel.slice(panel.indexOf("export function AccountsPanel"));
  assert.match(p, /const \[info, \{ mutate, refetch \}\] = createResource\(getProviderKeys\);/);
  assert.match(p, /\n\s*followMeshLogins\(refetch\);/);
  assert.match(p, /\n\s*followAccountSetupSubscriptions\(\);/);
  const setup = readFileSync(new URL("./account-setup.ts", import.meta.url), "utf8");
  assert.match(setup, /followMeshSubscriptions\(\(\) => void readAccountSetup\(\)\)/);
});
