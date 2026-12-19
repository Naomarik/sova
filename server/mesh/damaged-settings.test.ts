// Run: pnpm test -- server/mesh/damaged-settings.test.ts
// B2: a peers.json that becomes unusable while Sova runs never reads as the declaration defaults beside the peer
// list the runtime still holds (a credentials path: sync sends logins from mesh.settings() over mesh.peers()).
// The user's choice (a), q16 for Search: keep the last good settings beside the held peer list until the runtime
// reloads; then the mesh is off, as today. A damaged file never reads as defaults, before or after that reload.
// Each of the five kinds of damage is done mid-run, then the hand-outs are asked without a reload (last good
// settings), a real sync round is run (syncAll sends no login: no /api/peer/credentials request reaches the peer
// wire while the Logins switch is off), and the runtime is allowed to reload (mesh off, no peers, still not
// defaults). Test-side only; scratch agent dir and in-process peer wire.
// Time (R6): fresh, about 1-2 s; most of it is importing server/sync/index.ts and server/mesh/index.ts.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { Hono } from "hono";
import { homeDeps, meshApi, meshCardState, meshSelf, readMeshConfig, readMeshSettings, reloadMesh } from "./index";
import { peersFile } from "./peers";
import { fakeWire } from "./peer-wire-test-fixtures";
import { ownProtocol } from "./hello";
import { mountSync } from "../sync/index";

const B_URL = "http://127.0.0.1:47033";
const B_PEER = { id: "b", label: "B", nodeId: "nB", dnsName: "127.0.0.1", url: B_URL };
const GOOD = { hostLabel: "Stored Name", sync: { settings: false, themes: false, extensions: false, logins: false }, frontDoor: "https://door-a.example", loginKinds: "api-keys" } as const;
const home = () => ({ path: realpathSync(dirname(peersFile())), ...(homeDeps.machine() ? { machine: homeDeps.machine() } : {}) });
const goodDoc = () => ({
  version: 1,
  self: { id: "box", label: GOOD.hostLabel, home: home() },
  peers: [B_PEER],
  sync: GOOD.sync,
  frontDoor: GOOD.frontDoor,
  loginKinds: "api-keys",
});
const settingsOf = (s: { hostLabel: string; sync: Record<string, boolean>; frontDoor: string | null; loginKinds?: string | null }) => ({
  hostLabel: s.hostLabel,
  sync: s.sync,
  frontDoor: s.frontDoor,
  loginKinds: s.loginKinds ?? "all",
});
const damage: Record<string, (file: string) => void> = {
  "not JSON": (file) => writeFileSync(file, "not json"),
  "one value of the wrong type": (file) => writeFileSync(file, JSON.stringify({ ...goodDoc(), sync: { logins: "no" } })),
  "a peer entry the owner refuses": (file) => writeFileSync(file, JSON.stringify({ ...goodDoc(), peers: [{ ...B_PEER, nodeId: "" }] })),
  "an empty file": (file) => writeFileSync(file, ""),
  "a deleted file": (file) => rmSync(file, { force: true }),
};

// This host's own logins (so a sync round that runs has something it would send), and a peer wire that answers b's
// hello and records every request b receives.
mkdirSync(join(scratchAgentDir, "sova"), { recursive: true });
writeFileSync(
  join(scratchAgentDir, "auth.json"),
  JSON.stringify({
    proofkey: { type: "api_key", key: "ka-secret" },
    proofsub: { type: "oauth", access: "sa-access", refresh: "sa-refresh", expires: Date.now() + 365 * 86_400_000 },
  }),
);
const wire = fakeWire();
wire.serve(B_URL, (req) => {
  const path = new URL(req.url).pathname;
  if (path === "/api/peer/hello") {
    return Response.json({ mesh: 1, id: "b", label: "B", hostname: "b", version: "0", protocol: ownProtocol(), pi: "x", now: Date.now() });
  }
  if (path === "/api/peer/credentials/manifest") return Response.json({ hostId: "b", now: Date.now(), entries: {}, stores: ["pi"] });
  if (path === "/api/peer/credentials/push") return Response.json({ hostId: "b", now: Date.now(), accepted: [], rejected: [] });
  return Response.json({ error: "Not found" }, { status: 404 });
});
const sync = mountSync(new Hono(), meshApi, { agentDir: () => scratchAgentDir, stateDir: () => dirname(peersFile()), claudeDir: () => null });
const credentialRequests = () => wire.sent.filter((r) => new URL(r.url).pathname.startsWith("/api/peer/credentials/")).map((r) => `${r.method} ${new URL(r.url).pathname}`);

after(() => {
  // The mesh off stops the sync runtime (its timer and watchers) before the scratch dir goes.
  writeFileSync(peersFile(), JSON.stringify({ version: 1, self: { id: "box", label: "Box", home: home() }, peers: [], sync: {}, frontDoor: null }));
  reloadMesh();
  wire.restore();
  dropScratchAgentDir();
});

test("a damaged peers.json mid-run: the runtime keeps the last good settings beside the held peer list, sends no logins, and never reads defaults; after reload the mesh is off", async () => {
  const problems: string[] = [];
  for (const [how, hurt] of Object.entries(damage)) {
    const file = peersFile();
    writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
    reloadMesh();
    const fail = (msg: string) => problems.push(`${how}: ${msg}`);
    if (!isDeepStrictEqual(meshApi.peers().map((p) => p.id), ["b"])) fail("loaded with one peer");
    if (!meshApi.enabled()) fail("the mesh is on");
    if (!isDeepStrictEqual(settingsOf(meshApi.settings()), GOOD)) fail("before the damage the settings are the stored ones");
    wire.sent.length = 0;
    hurt(file);
    // Asked without a reload: no reloadMesh, no meshApi.config(), no peer call that notices the stat.
    if (!isDeepStrictEqual(meshApi.peers().map((p) => p.id), ["b"])) fail("the runtime still holds the peer list");
    if (!meshApi.enabled()) fail("the mesh is still on");
    if (!isDeepStrictEqual(settingsOf(meshApi.settings()), GOOD)) fail(`meshApi.settings reads the defaults instead of the last good settings: ${JSON.stringify(settingsOf(meshApi.settings()))}`);
    if (!isDeepStrictEqual(settingsOf(readMeshSettings()), GOOD)) fail("readMeshSettings reads the defaults instead of the last good settings");
    if (meshSelf().label !== GOOD.hostLabel) fail(`meshSelf reads ${meshSelf().label} instead of the last good name`);
    const c = readMeshConfig();
    if (!c) fail("readMeshConfig stops answering while the peer list is held");
    else if (!isDeepStrictEqual({ sync: c.sync, frontDoor: c.frontDoor, loginKinds: c.loginKinds ?? "all" }, { sync: GOOD.sync, frontDoor: GOOD.frontDoor, loginKinds: GOOD.loginKinds })) fail("readMeshConfig reads the defaults instead of the last good settings");
    // A sync round from here to b: with the Logins switch off it sends no login and asks b for none.
    if (!sync.credentials) fail("the sync runtime started with the mesh");
    else {
      await sync.credentials.syncAll();
      const sent = credentialRequests();
      if (sent.length) fail(`a sync round sent logins while the Logins switch is off: ${sent.join(", ")}`);
    }
    // The runtime notices the file: the mesh goes off, as today, and the damaged file still reads no defaults.
    reloadMesh();
    if (meshApi.enabled()) fail("the mesh is off after the reload");
    if (meshApi.peers().length) fail("no peer list is held after the reload");
    if (!isDeepStrictEqual(settingsOf(meshApi.settings()), GOOD)) fail("a damaged file reads defaults after the reload");
    if (meshSelf().label !== GOOD.hostLabel) fail("the last good name does not hold after the reload");
    const card = await meshCardState();
    if (card.enabled) fail("meshCardState says the mesh is still on after the reload");
    if (!isDeepStrictEqual({ sync: card.sync, frontDoor: card.frontDoor }, { sync: GOOD.sync, frontDoor: GOOD.frontDoor })) fail("meshCardState reads defaults after the reload");
  }
  assert.deepEqual(problems, [], "a damaged peers.json must keep the last good settings and send no logins");
});
