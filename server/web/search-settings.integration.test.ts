// A test server never runs the machine's docker or podman (§app.web-search/local-service): the runner's
// SOVA_SEARCH_ENGINES="" reaches a hermetic server (server/testing/hermetic-server.ts), so Settings → Search reads
// no engine, off or on, and the local search service can't start there. A podman run once wrote
// ~/.local/share/containers into a browser test's sentinel home.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { SearchSettingsInfo } from "../../shared/protocol";
import { startHermeticServer, type HermeticServer } from "../testing/hermetic-server";

let server: HermeticServer;
before(async () => {
  server = await startHermeticServer();
});
after(async () => {
  await server?.stop();
});

const call = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(server.base + path, { method, headers: { "x-sova-token": server.token, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: (await res.json()) as SearchSettingsInfo };
};

test("a hermetic server has no container engine: off reads none, and on can't start, saying so", async () => {
  const off = await call("GET", "/api/settings/search");
  assert.equal(off.status, 200);
  assert.equal(off.body.local.phase, "off");
  assert.deepEqual(off.body.local.engines, []);
  assert.equal(off.body.local.engine, null);

  const on = await call("PUT", "/api/settings/search", { localService: true });
  assert.equal(on.status, 200);
  let local = on.body.local;
  for (let i = 0; i < 50 && local.phase !== "cant-start"; i++) {
    await new Promise((r) => setTimeout(r, 100));
    local = (await call("GET", "/api/settings/search")).body.local;
  }
  assert.equal(local.phase, "cant-start");
  assert.equal(local.why, "no container engine found: install Docker or podman");
  assert.deepEqual(local.engines, []);
  await call("PUT", "/api/settings/search", { localService: false });
});
