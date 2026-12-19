// Run: pnpm test -- src/lib/mesh-page-open.browser.test.ts
// Rule R4's client binding proof for Settings → Mesh's already-open page (the three `page × opened` pending lines):
// Solid's reactive (browser) build, a fake server behind global fetch, no DOM. The page's mesh state
// (src/lib/mesh.ts meshState, filled by fetchMesh over GET /api/mesh) and the Mesh settings form's row
// (src/lib/mesh-draft.ts meshForm over GET/PUT /api/mesh/settings) are live before the save; a save through the screen's
// own form makes the open page take the saved host name and front door with no reload (the Mesh page, host menu and
// New Session read the same state), and the subscription row and the Accounts pool banner source take the saved login
// mode. A page that keeps its first read fails here.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const state = {
  hostLabel: "old-box",
  sync: { settings: true, themes: true, extensions: true, logins: true } as Record<string, boolean>,
  frontDoor: null as string | null,
  loginKinds: "all" as "all" | "api-keys",
};
const log: string[] = [];
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** The fake server: the settings route (as the read point answers it), GET /api/mesh, and the accounts pool banner's read. */
globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
  const url = typeof input === "string" ? input : (input as { url: string }).url;
  const path = url.split("?")[0]!;
  log.push(`${init?.method ?? "GET"} ${path}`);
  if (path === "/api/mesh/settings") {
    if (init?.method === "PUT") {
      const b = JSON.parse(String(init.body)) as { hostLabel?: string; sync?: Record<string, boolean>; frontDoor?: string | null; loginKinds?: "all" | "api-keys" };
      if (b.hostLabel !== undefined) state.hostLabel = b.hostLabel;
      if (b.sync) Object.assign(state.sync, b.sync);
      if (b.frontDoor !== undefined) state.frontDoor = b.frontDoor;
      if (b.loginKinds !== undefined) state.loginKinds = b.loginKinds;
    }
    const f = {
      "mesh.host-name": { value: state.hostLabel, why: "stored", stored: state.hostLabel },
      "mesh.sync-settings": { value: state.sync.settings, why: "stored", stored: state.sync.settings },
      "mesh.sync-themes": { value: state.sync.themes, why: "stored", stored: state.sync.themes },
      "mesh.sync-extensions": { value: state.sync.extensions, why: "stored", stored: state.sync.extensions },
      "mesh.sync-logins": { value: state.sync.logins, why: "stored", stored: state.sync.logins },
      "mesh.subscriptions":
        state.loginKinds === "api-keys"
          ? { value: "api-keys", why: "stored", stored: "api-keys" }
          : { value: "all", why: "default", stored: undefined },
      "mesh.front-door": state.frontDoor === null ? { value: null, why: "default", stored: undefined } : { value: state.frontDoor, why: "stored", stored: state.frontDoor },
    };
    return json({
      hostLabel: state.hostLabel,
      sync: state.sync,
      frontDoor: state.frontDoor,
      ...(state.loginKinds === "api-keys" ? { loginKinds: "api-keys" as const } : {}),
      inForce: f,
    });
  }
  if (path === "/api/mesh") {
    return json({ enabled: true, self: { id: "box", label: state.hostLabel, hostname: "box" }, peers: [], sync: [], frontDoor: state.frontDoor });
  }
  if (path === "/api/claude/accounts") {
    return json({ logins: [], pool: { apiKeysOnly: state.loginKinds === "api-keys", devices: [], self: "box", keeper: {} } });
  }
  return new Response("no route", { status: 404 });
}) as typeof fetch;

const { fetchMesh, getClaudeAccounts } = await import("./api");
const { meshState, selfLabel, setMeshState } = await import("./mesh");
const { yourFrontDoor } = await import("./mesh-front-door");
const { keysOnlyNote } = await import("./claude-pool");
const { meshForm } = await import("./mesh-draft");

/** Let Solid's effects and the awaited refresh land. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

test("an already-open page's mesh state takes the saved host name without a reload", async () => {
  // The page is open on the old name: its state signal already holds it.
  setMeshState((await fetchMesh()) as never);
  assert.equal(selfLabel(), "old-box");
  await meshForm.load();
  meshForm.field("mesh.host-name").input("new-box");
  assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
  await settle();
  assert.ok(log.includes("GET /api/mesh"), "the open page refreshed its mesh state from GET /api/mesh after the save");
  assert.equal(meshState()?.self.label, "new-box", "the already-open page's mesh state shows the saved name");
  assert.equal(selfLabel(), "new-box");
});

test("an already-open Mesh page takes the saved front door without a reload", async () => {
  await meshForm.load();
  meshForm.field("mesh.front-door").input("https://door.example");
  assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
  await settle();
  assert.equal(meshState()?.frontDoor, "https://door.example", "the already-open page's mesh state holds the saved address");
  assert.equal(yourFrontDoor(meshState()), "https://door.example", "the Mesh page's Front door card reads it");
});

test("the open settings row and the Accounts pool banner read the saved login mode without a reload", async () => {
  await meshForm.load();
  meshForm.field("mesh.subscriptions").pick("api-keys");
  assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
  await settle();
  const f = meshForm.field("mesh.subscriptions");
  assert.equal(f.saved(), "api-keys", "the open settings row keeps the saved mode, not its first read");
  assert.equal(f.value(), "api-keys");
  assert.equal(f.inForce()?.value, "api-keys");
  // Accounts' pool banner reads the pool from its own route when the tab opens; same modules, no reload.
  const accounts = await getClaudeAccounts();
  assert.equal(keysOnlyNote(accounts.pool!)?.title, "This device syncs API keys only, so it never borrows or keeps a Claude login.");
  meshForm.field("mesh.subscriptions").pick("all");
  assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
  await settle();
  const after = await getClaudeAccounts();
  assert.equal(keysOnlyNote(after.pool!), null, "and back to all: no banner");
});
