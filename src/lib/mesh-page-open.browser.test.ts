// Run: pnpm test -- src/lib/mesh-page-open.browser.test.ts
// Rule R4's client binding proof for Settings → Mesh's already-open page (the page × opened places on mesh.host-name
// and mesh.front-door): Solid's reactive (browser) build, a fake server behind global fetch, no DOM. The page's mesh
// state (src/lib/mesh.ts meshState, filled by fetchMesh over GET /api/mesh) and the Mesh settings form's row
// (src/lib/mesh-draft.ts meshForm over GET/PUT /api/mesh/settings) are live before the save. A reactive read stands
// for the already-open page: its render effect records what selfLabel (the host menu), selfName over meshState (the
// Mesh page and App) and yourFrontDoor over meshState (the Front door card) show, and the same effect is read again
// after a save through the screen's own form — it shows the saved host name and front door with no reload, and the
// test never fetches or re-reads the page itself. A page that keeps its first read fails here.
import assert from "node:assert/strict";
import { test } from "node:test";
if (!import.meta.resolve("solid-js").endsWith("/dist/solid.js")) throw new Error("run with --conditions=browser (the *.browser.test.ts invocation)");

const state = {
  hostLabel: "old-box",
  sync: { settings: true, themes: true, extensions: true, logins: true } as Record<string, boolean>,
  frontDoor: null as string | null,
  loginKinds: "all" as "all" | "api-keys",
};
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** The fake server: the settings route (as the read point answers it) and GET /api/mesh. */
globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
  const url = typeof input === "string" ? input : (input as { url: string }).url;
  const path = url.split("?")[0]!;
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
  return new Response("no route", { status: 404 });
}) as typeof fetch;

const solid = await import("solid-js");
const { fetchMesh } = await import("./api");
const { meshState, selfLabel, selfName, setMeshState } = await import("./mesh");
const { yourFrontDoor } = await import("./mesh-front-door");
const { meshForm } = await import("./mesh-draft");

/** Let Solid's effects and the awaited refresh land. */
const settle = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

/** What an already-open page shows: a reactive read over the client state, held before the save and read again after. */
function openPage<T>(read: () => T): { seen: T[]; dispose: () => void } {
  const seen: T[] = [];
  const dispose = solid.createRoot((dispose) => {
    solid.createRenderEffect(() => {
      seen.push(read());
    });
    return dispose;
  });
  return { seen, dispose };
}

test("an already-open page's host name takes the saved name without a reload", async () => {
  setMeshState((await fetchMesh()) as never);
  // The page is open on the old name: its own reactive read already holds it.
  const menu = openPage(() => selfLabel());
  const page = openPage(() => selfName(meshState()));
  try {
    assert.equal(menu.seen.at(-1), "old-box");
    assert.equal(page.seen.at(-1), "old-box");
    await meshForm.load();
    meshForm.field("mesh.host-name").input("new-box");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.equal(menu.seen.at(-1), "new-box", "the already-open host menu shows the saved name");
    assert.equal(page.seen.at(-1), "new-box", "the already-open page's mesh state shows the saved name");
    assert.ok(menu.seen.includes("old-box") && page.seen.includes("old-box"), "the same read held the old name before the save");
  } finally {
    menu.dispose();
    page.dispose();
  }
});

test("an already-open Mesh page takes the saved front door without a reload", async () => {
  const card = openPage(() => yourFrontDoor(meshState()));
  try {
    await meshForm.load();
    meshForm.field("mesh.front-door").input("https://door.example");
    assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
    await settle();
    assert.equal(card.seen.at(-1), "https://door.example", "the already-open Front door card takes the saved address");
  } finally {
    card.dispose();
  }
});

test("the open settings row takes the saved login mode after its save", async () => {
  await meshForm.load();
  meshForm.field("mesh.subscriptions").pick("api-keys");
  assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
  await settle();
  const f = meshForm.field("mesh.subscriptions");
  assert.equal(f.saved(), "api-keys", "the open settings row keeps the saved mode, not its first read");
  assert.equal(f.value(), "api-keys");
  assert.equal(f.inForce()?.value, "api-keys");
  meshForm.field("mesh.subscriptions").pick("all");
  assert.deepEqual(await meshForm.save(), { status: "saved", notes: [] });
  await settle();
  const after = meshForm.field("mesh.subscriptions");
  assert.equal(after.saved(), "all");
  assert.equal(after.value(), "all");
});
