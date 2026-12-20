// Run: pnpm test -- server/mesh/damaged-settings.test.ts
// B2 (user's choice (a), q16 for Search): a peers.json that becomes unusable while Sova runs — damaged, deleted,
// or a valid file belonging to another computer (M3) — never reads as the declaration defaults beside the peer
// list the runtime still holds (a credentials path: sync sends logins from mesh.settings() over mesh.peers()).
// Keep the last good settings until the runtime reloads; then the mesh is off. "Last good" is the document at
// every good read, not only the last runtime load (M1). The Settings screen's own read follows the runtime's
// in-force values, so a damaged or deleted file shows the last good settings, never defaults (M2); a refused
// Save says Sova's own words, never the file's path or the parser's text (M2).
// Each of the eight kinds of damage is done mid-run, then the hand-outs and the screen's read are asked without a
// reload (last good settings), a real sync round is run (syncAll sends no login: no /api/peer/credentials request
// reaches the peer wire while the Logins switch is off), and the runtime is allowed to reload (mesh off, no peers).
// A file whose home is another machine or folder is elsewhere whatever it lists: an empty peer list changes
// nothing (M5), and the same folder on another machine (a copied home folder) is another computer's file too.
// With no machine id (M9), a no-peers file from another folder keeps the last good settings until Sova notices
// the file, then reads as this host's own; a file with peers and no machine id keeps the folder rule.
// With a machine id too (M10), ANY file from another folder keeps the last good settings until Sova notices it:
// before the notice a sync round sends no logins; after it a no-peers file reads as this host's own.
// Every test fixes this host's machine id itself (present or absent), so it passes on any OS.
// Test-side only; scratch agent dir and in-process peer wire.
// Time (R6): fresh, about 1-2 s; most of it is importing server/sync/index.ts and server/mesh/index.ts.
import { scratchAgentDir, dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { Hono } from "hono";
import { applyMeshSettings, homeDeps, meshApi, meshCardState, meshSelf, meshSettingsRead, readMeshConfig, readMeshSettings, reloadMesh } from "./index";
import { defaultSelfId, peersFile, readPeers } from "./peers";
import { fakeWire } from "./peer-wire-test-fixtures";
import { ownProtocol } from "./hello";
import { mountSync } from "../sync/index";

// This host's machine id is fixed for the suite, so no test depends on the computer's own /etc/machine-id (M9).
const realMachine = homeDeps.machine;
const TEST_MACHINE = "test-computer-machine";
homeDeps.machine = () => TEST_MACHINE;

const B_URL = "http://127.0.0.1:47033";
const B_PEER = { id: "b", label: "B", nodeId: "nB", dnsName: "127.0.0.1", url: B_URL };
const GOOD = { hostLabel: "Stored Name", sync: { settings: false, themes: false, extensions: false, logins: false }, frontDoor: "https://door-a.example", loginKinds: "api-keys" } as const;
const DEFAULTS = { hostLabel: defaultSelfId(), sync: { settings: true, themes: true, extensions: true, logins: true }, frontDoor: null, loginKinds: "all" } as const;
const home = () => ({ path: realpathSync(dirname(peersFile())), ...(homeDeps.machine() ? { machine: homeDeps.machine() } : {}) });
const goodDoc = () => ({
  version: 1,
  self: { id: "box", label: GOOD.hostLabel, home: home() },
  peers: [B_PEER],
  sync: GOOD.sync,
  frontDoor: GOOD.frontDoor,
  loginKinds: "api-keys",
});
/** A valid peers.json belonging to another computer: its own home, name, front door and Logins on. */
const otherMachineDoc = () => {
  const d: Record<string, unknown> = {
    ...goodDoc(),
    self: { id: "box2", label: "Other Name", home: { path: "/another/computer/sova", machine: "another-computer-machine" } },
    sync: { settings: true, themes: true, extensions: true, logins: true },
    frontDoor: "https://other.example",
  };
  delete d.loginKinds;
  return d;
};
const OTHER = "another computer's valid file";
/** The same valid file for another computer, listing no peers at all (M5). */
const OTHER_EMPTY = "another computer's valid file with no peers";
/** A home folder copied to another computer: the same folder path, another machine id. */
const OTHER_MACHINE_SAME_FOLDER = "the same folder on another machine";
const sameFolderOtherMachineDoc = () => ({
  ...otherMachineDoc(),
  self: { id: "box2", label: "Other Name", home: { ...home(), machine: "another-computer-machine" } },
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
  [OTHER]: (file) => writeFileSync(file, JSON.stringify(otherMachineDoc())),
  [OTHER_EMPTY]: (file) => writeFileSync(file, JSON.stringify({ ...otherMachineDoc(), peers: [] })),
  [OTHER_MACHINE_SAME_FOLDER]: (file) => writeFileSync(file, JSON.stringify(sameFolderOtherMachineDoc())),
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

/** Let already-queued promise work and the next macrotask run; it starts no sync round. */
async function drainQueuedWork(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((r) => setImmediate(r));
}

after(() => {
  // The mesh off stops the sync runtime (its timer and watchers) before the scratch dir goes.
  writeFileSync(peersFile(), JSON.stringify({ version: 1, self: { id: "box", label: "Box", home: home() }, peers: [], sync: {}, frontDoor: null }));
  reloadMesh();
  homeDeps.machine = realMachine;
  wire.restore();
  dropScratchAgentDir();
});

test("a damaged peers.json mid-run (eight kinds): the runtime and Settings read keep the last good settings beside the held peer list, send no logins, and never read defaults; after reload the mesh is off", async () => {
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
    if (!isDeepStrictEqual(settingsOf(meshApi.settings()), GOOD)) fail(`meshApi.settings reads defaults instead of the last good settings: ${JSON.stringify(settingsOf(meshApi.settings()))}`);
    if (!isDeepStrictEqual(settingsOf(readMeshSettings()), GOOD)) fail("readMeshSettings reads defaults instead of the last good settings");
    if (!isDeepStrictEqual(settingsOf(meshSettingsRead()), GOOD)) fail(`the Settings screen's read (meshSettingsRead) reads defaults instead of the last good settings: ${JSON.stringify(settingsOf(meshSettingsRead()))}`);
    if (meshSelf().label !== GOOD.hostLabel) fail(`meshSelf reads ${meshSelf().label} instead of the last good name`);
    const c = readMeshConfig();
    if (!c) fail("readMeshConfig stops answering while the peer list is held");
    else if (!isDeepStrictEqual({ sync: c.sync, frontDoor: c.frontDoor, loginKinds: c.loginKinds ?? "all" }, { sync: GOOD.sync, frontDoor: GOOD.frontDoor, loginKinds: GOOD.loginKinds })) fail("readMeshConfig reads defaults instead of the last good settings");
    // A sync round from here to b: with the Logins switch off it sends no login and asks b for none.
    if (!sync.credentials) fail("the sync runtime started with the mesh");
    else {
      await sync.credentials.syncAll();
      const sent = credentialRequests();
      if (sent.length) fail(`a sync round sent logins while the Logins switch is off: ${sent.join(", ")}`);
    }
    // The runtime notices the file: the mesh goes off, as today.
    reloadMesh();
    if (meshApi.enabled()) fail("the mesh is off after the reload");
    if (meshApi.peers().length) fail("no peer list is held after the reload");
    if (how === OTHER || how === OTHER_MACHINE_SAME_FOLDER || how === OTHER_EMPTY) {
      // A foreign file turns the mesh off and reads today's defaults for a file that belongs elsewhere, never
      // the other machine's values (its name, front door, Logins), whatever peers it lists.
      if (!isDeepStrictEqual(settingsOf(meshApi.settings()), DEFAULTS)) fail("a foreign file after reload reads today's defaults");
      if (meshSelf().label === "Other Name") fail("the other machine's name is read after the reload");
      if (meshSettingsRead().frontDoor === "https://other.example") fail("the other machine's front door is read after the reload");
      if (meshSelf().label !== defaultSelfId()) fail("the host's default name is not the one read");
    } else {
      if (!isDeepStrictEqual(settingsOf(meshApi.settings()), GOOD)) fail("a damaged file reads defaults after the reload");
      if (!isDeepStrictEqual(settingsOf(meshSettingsRead()), GOOD)) fail("the Settings screen's read reads defaults after the reload");
      if (meshSelf().label !== GOOD.hostLabel) fail("the last good name does not hold after the reload");
      const card = await meshCardState();
      if (card.enabled) fail("meshCardState says the mesh is still on after the reload");
      if (!isDeepStrictEqual({ sync: card.sync, frontDoor: card.frontDoor }, { sync: GOOD.sync, frontDoor: GOOD.frontDoor })) fail("meshCardState reads defaults after the reload");
    }
  }
  assert.deepEqual(problems, [], "a damaged peers.json must keep the last good settings and send no logins");
});

test("M1: last good is the document at every good read, not only the last runtime load; a hand-edited Logins off stands when the file is then damaged", async () => {
  const file = peersFile();
  const onDoc = { ...goodDoc(), sync: { settings: true, themes: true, extensions: true, logins: true }, frontDoor: null as string | null };
  delete (onDoc as Record<string, unknown>).loginKinds;
  writeFileSync(file, JSON.stringify(onDoc, null, 2));
  reloadMesh();
  assert.deepEqual(settingsOf(meshApi.settings()), { hostLabel: GOOD.hostLabel, sync: DEFAULTS.sync, frontDoor: null, loginKinds: "all" }, "loaded with Logins on");
  wire.sent.length = 0;
  await sync.credentials!.syncAll();
  assert.ok(credentialRequests().length > 0, "with Logins on, a sync round asks the peer for logins");
  // A hand edit turns Logins off and subscriptions to API keys only; no reload. The runtime reads it and keeps it.
  writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
  assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "the hand edit is a good read and is handed out");
  wire.sent.length = 0;
  await sync.credentials!.syncAll();
  assert.deepEqual(credentialRequests(), [], "with the hand-edited Logins off, no sync round asks for logins");
  // The file is then damaged, without a reload: the document at the last good read stands, not the last loaded one.
  writeFileSync(file, "not json");
  assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "the last good read (hand-edited Logins off) stands after damage");
  assert.deepEqual(settingsOf(meshSettingsRead()), GOOD, "the Settings read also stands on the hand-edited Logins off");
  assert.equal(meshSelf().label, GOOD.hostLabel);
  wire.sent.length = 0;
  await sync.credentials!.syncAll();
  assert.deepEqual(credentialRequests(), [], "no credentials ask after damage: the last good Logins off stands");
  reloadMesh();
  assert.equal(meshApi.enabled(), false, "mesh off after the reload");
  assert.deepEqual(meshApi.peers(), [], "no peers after the reload");
  assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "the last good read still stands after the reload");
});

test("M2: a damaged or deleted file shows the last good settings on the Settings screen; a refused Save says Sova's own words, never the path or parser text", () => {
  const file = peersFile();
  writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
  reloadMesh();
  for (const how of ["damaged", "deleted"] as const) {
    writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
    reloadMesh();
    if (how === "damaged") writeFileSync(file, "not json");
    else rmSync(file, { force: true });
    const row = meshSettingsRead();
    assert.deepEqual(settingsOf(row), GOOD, `${how}: the Settings screen shows the last good settings`);
    const f = row.inForce;
    assert.deepEqual(
      { host: f["mesh.host-name"].value, sync: [f["mesh.sync-settings"].value, f["mesh.sync-themes"].value, f["mesh.sync-extensions"].value, f["mesh.sync-logins"].value], door: f["mesh.front-door"].value, kinds: f["mesh.subscriptions"].value },
      { host: GOOD.hostLabel, sync: [false, false, false, false], door: GOOD.frontDoor, kinds: "api-keys" },
      `${how}: the read point's in-force values are the last good ones`,
    );
    reloadMesh();
    assert.deepEqual(settingsOf(meshSettingsRead()), GOOD, `${how}: after reload the Settings screen still shows the last good settings, never defaults`);
  }
  // A Save on the damaged file is refused in Sova's own words, without the file's path or the parser's text.
  writeFileSync(file, "not json");
  const rejected = applyMeshSettings({ hostLabel: "New Name" });
  assert.equal(rejected.status, 409);
  const error = (rejected.body as { error: string }).error;
  assert.equal(error, "The mesh settings file can't be read; fix or remove it first.");
  assert.ok(!error.includes("peers.json") && !/JSON|Parse|Unexpected|\//.test(error), `no path or parser text: ${error}`);
});

test("M6: a save on a deleted file keeps the switches, subscriptions and front door; changing only the name changes only the name", () => {
  const file = peersFile();
  writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
  reloadMesh();
  rmSync(file, { force: true });
  // The screen shows the last good settings (M2).
  assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "before the save the screen shows the last good settings");
  const saved = applyMeshSettings({ hostLabel: "Renamed Box" });
  assert.equal(saved.status, 200, `the save is accepted: ${JSON.stringify(saved.body)}`);
  const expected = { ...GOOD, hostLabel: "Renamed Box" };
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after the save, only the name changed: the four switches, subscriptions and front door do not reset");
  assert.deepEqual(settingsOf(meshSettingsRead()), expected, "the screen reads the saved settings");
  const onDisk = readPeers(file);
  assert.ok(onDisk.ok, "the saved file is valid");
  if (onDisk.ok) {
    assert.deepEqual(
      { sync: onDisk.config.sync, frontDoor: onDisk.config.frontDoor, loginKinds: onDisk.config.loginKinds ?? "all" },
      { sync: GOOD.sync, frontDoor: GOOD.frontDoor, loginKinds: GOOD.loginKinds },
      "the new file stores the switches, subscriptions and front door from the last good settings",
    );
    assert.equal(onDisk.config.self.label, "Renamed Box", "the new file stores the new name");
  }
  reloadMesh();
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after a reload the saved settings still hold");
});

test("M7: a save on a deleted file starts from the last good settings only, on an empty peer list: the mesh stays off and no sync round sends logins", async () => {
  const file = peersFile();
  const settings = { hostLabel: "Stored Name", sync: { settings: true, themes: true, extensions: true, logins: true }, frontDoor: "https://door-a.example", loginKinds: "all" };
  const doc = { ...goodDoc(), sync: settings.sync, frontDoor: settings.frontDoor };
  delete (doc as Record<string, unknown>).loginKinds;
  writeFileSync(file, JSON.stringify(doc, null, 2));
  reloadMesh();
  // Step 1 — loaded with one peer and Logins on: a real sync round asks the peer for logins.
  assert.deepEqual(meshApi.peers().map((p) => p.id), ["b"], "loaded with one peer");
  assert.equal(meshApi.enabled(), true, "the mesh is on");
  assert.ok(sync.credentials, "the sync runtime started with the mesh");
  wire.sent.length = 0;
  await sync.credentials!.syncAll();
  assert.ok(credentialRequests().some((r) => r === "GET /api/peer/credentials/manifest"), "with Logins on, a sync round asks the peer for logins");
  // Step 2 — peers.json deleted and Sova has noticed: no peers, mesh off, no sync runtime, no file.
  rmSync(file, { force: true });
  reloadMesh();
  assert.deepEqual(meshApi.peers(), [], "deleted: no peers");
  assert.equal(meshApi.enabled(), false, "deleted: the mesh is off");
  assert.equal(sync.credentials, null, "deleted: the sync runtime stopped with the mesh");
  assert.equal(readPeers(file).ok, false, "deleted: no file");
  wire.sent.length = 0;
  // Step 3 — the name alone saved in Settings.
  const saved = applyMeshSettings({ hostLabel: "Renamed Box" });
  assert.equal(saved.status, 200, `the save is accepted: ${JSON.stringify(saved.body)}`);
  assert.deepEqual(meshApi.peers(), [], "after the save no peers come back");
  assert.equal(meshApi.enabled(), false, "after the save the mesh stays off");
  assert.equal(sync.credentials, null, "after the save the sync runtime stays stopped");
  const expected = { ...settings, hostLabel: "Renamed Box" };
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after the save the screen keeps the last good settings and the new name");
  assert.deepEqual(settingsOf(meshSettingsRead()), expected, "the Settings screen reads the saved settings");
  const onDisk = readPeers(file);
  assert.ok(onDisk.ok, "the new file is valid");
  if (onDisk.ok) {
    assert.deepEqual(onDisk.config.peers, [], "the new file lists no peers");
    assert.deepEqual(
      { sync: onDisk.config.sync, frontDoor: onDisk.config.frontDoor, loginKinds: onDisk.config.loginKinds ?? "all" },
      { sync: settings.sync, frontDoor: settings.frontDoor, loginKinds: settings.loginKinds },
      "the new file stores the switches, subscriptions and front door from the last good settings",
    );
    assert.equal(onDisk.config.self.label, "Renamed Box", "the new file stores the new name");
  }
  // No sync runtime exists or runs after the save (all three stopped); already-queued work sends no logins.
  assert.equal(sync.credentials, null, "after the save the sync runtime stays stopped");
  assert.equal(sync.docs, null, "after the save no document sync runtime is running");
  assert.equal(sync.extensions, null, "after the save no extension sync runtime is running");
  await drainQueuedWork();
  assert.deepEqual(credentialRequests(), [], "no sync round asks for logins after the save");
  reloadMesh();
  assert.equal(meshApi.enabled(), false, "after a reload the mesh is still off");
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after a reload the saved settings hold");
});

test("M8: only another computer's file is refused: this host's own file with no peers and another folder's path reads from it and a save binds it here; with peers it is still unusable", () => {
  const file = peersFile();
  const machine = homeDeps.machine();
  const ownOtherFolder = {
    version: 1,
    self: { id: "box", label: "Moved Box", home: { path: "/moved/folder/sova", ...(machine ? { machine } : {}) } },
    peers: [],
    sync: { settings: false, themes: false, extensions: false, logins: false },
    frontDoor: "https://door-a.example",
    loginKinds: "api-keys",
  };
  writeFileSync(file, JSON.stringify(ownOtherFolder, null, 2));
  reloadMesh();
  const read = { hostLabel: "Moved Box", sync: { settings: false, themes: false, extensions: false, logins: false }, frontDoor: "https://door-a.example", loginKinds: "api-keys" };
  assert.deepEqual(settingsOf(meshSettingsRead()), read, "own machine, no peers, another folder: the Settings read takes the file's settings");
  assert.deepEqual(settingsOf(meshApi.settings()), read, "own machine, no peers, another folder: the runtime reads the file's settings");
  const saved = applyMeshSettings({ hostLabel: "Renamed Box" });
  assert.equal(saved.status, 200, `the save takes: ${JSON.stringify(saved.body)}`);
  const expected = { ...read, hostLabel: "Renamed Box" };
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after the save the runtime shows the new name");
  assert.deepEqual(settingsOf(meshSettingsRead()), expected, "the Settings screen shows the saved settings");
  const onDisk = readPeers(file);
  assert.ok(onDisk.ok, "the saved file is valid");
  if (onDisk.ok) {
    assert.deepEqual(
      { sync: onDisk.config.sync, frontDoor: onDisk.config.frontDoor, loginKinds: onDisk.config.loginKinds ?? "all" },
      { sync: read.sync, frontDoor: read.frontDoor, loginKinds: read.loginKinds },
      "the save keeps the other settings",
    );
    assert.equal(onDisk.config.self.label, "Renamed Box", "the save stores the new name");
    assert.deepEqual(onDisk.config.self.home, home(), "the save binds the file here");
  }
  reloadMesh();
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after a reload the settings still show");
  // Same machine, another folder, WITH peers: another mesh, still unusable (M3), before and after reload.
  const withPeers = { ...ownOtherFolder, peers: [B_PEER], self: { ...ownOtherFolder.self, label: "Other Folder Box" } };
  writeFileSync(file, JSON.stringify(withPeers, null, 2));
  assert.deepEqual(settingsOf(meshSettingsRead()), expected, "same machine, another folder with peers: before the reload the last good settings stand");
  assert.notEqual(meshSelf().label, "Other Folder Box", "same machine, another folder with peers: its name is not read");
  reloadMesh();
  assert.equal(meshApi.enabled(), false, "same machine, another folder with peers: the mesh stays off");
  assert.deepEqual(meshApi.peers(), [], "no peers are held for another folder's mesh");
  assert.deepEqual(settingsOf(meshSettingsRead()), DEFAULTS, "same machine, another folder with peers: defaults after reload, never its settings");
});

test("M9: with no machine id, a no-peers file from another folder keeps the last good settings until Sova notices it, then reads as this host's own; with peers the folder rule still refuses it", () => {
  homeDeps.machine = () => undefined;
  try {
    const file = peersFile();
    const here = { path: realpathSync(dirname(file)) };
    // Loaded with one peer and the last good settings, on a computer with no machine id.
    writeFileSync(file, JSON.stringify({ ...goodDoc(), self: { id: "box", label: GOOD.hostLabel, home: here } }, null, 2));
    reloadMesh();
    assert.equal(meshApi.enabled(), true, "loaded: the mesh is on");
    assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "loaded: the last good settings");
    // Another folder's no-peers file, no machine id: before Sova notices, the last good settings stand.
    const moved = {
      ...goodDoc(),
      self: { id: "box", label: "Moved Box", home: { path: "/moved/folder/sova" } },
      peers: [],
      sync: { settings: false, themes: true, extensions: false, logins: true },
      frontDoor: "https://door-b.example",
    };
    const MOVED = { hostLabel: "Moved Box", sync: moved.sync, frontDoor: moved.frontDoor, loginKinds: "api-keys" };
    writeFileSync(file, JSON.stringify(moved, null, 2));
    assert.deepEqual(settingsOf(meshSettingsRead()), GOOD, "no machine id, no peers, other folder: before Sova notices, the last good settings stand");
    assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "the runtime hands out the last good settings before the reload");
    assert.deepEqual(meshApi.peers().map((p) => p.id), ["b"], "the held peer list stands before the reload");
    // Sova notices the file: the no-peers file reads as this host's own, mesh off.
    reloadMesh();
    assert.equal(meshApi.enabled(), false, "after the reload the mesh is off");
    assert.deepEqual(meshApi.peers(), [], "no peers after the reload");
    assert.deepEqual(settingsOf(meshApi.settings()), MOVED, "after Sova notices, the no-peers file's own settings are read");
    assert.deepEqual(settingsOf(meshSettingsRead()), MOVED, "the Settings screen reads the no-peers file's own settings");
    // A save takes, binds the file here, and shows after reopening.
    const saved = applyMeshSettings({ hostLabel: "Renamed Box" });
    assert.equal(saved.status, 200, `the save is accepted: ${JSON.stringify(saved.body)}`);
    const expected = { ...MOVED, hostLabel: "Renamed Box" };
    assert.deepEqual(settingsOf(meshApi.settings()), expected, "after the save the runtime shows the new name and the file's settings");
    assert.deepEqual(settingsOf(meshSettingsRead()), expected, "the screen shows the saved settings");
    const onDisk = readPeers(file);
    assert.ok(onDisk.ok, "the saved file is valid");
    if (onDisk.ok) {
      assert.equal(onDisk.config.self.label, "Renamed Box", "the save stores the new name");
      assert.deepEqual(
        { sync: onDisk.config.sync, frontDoor: onDisk.config.frontDoor, loginKinds: onDisk.config.loginKinds ?? "all" },
        { sync: MOVED.sync, frontDoor: MOVED.frontDoor, loginKinds: MOVED.loginKinds },
        "the save keeps the other settings",
      );
      assert.deepEqual(onDisk.config.self.home, here, "the save binds the file here");
    }
    reloadMesh();
    assert.deepEqual(settingsOf(meshSettingsRead()), expected, "after reopening the saved settings show");
    // A file WITH peers and no machine id at another folder keeps the folder rule: unusable.
    const awayWithPeers = {
      ...moved,
      self: { ...moved.self, label: "Away Box" },
      peers: [B_PEER],
      sync: { settings: true, themes: true, extensions: true, logins: true },
      frontDoor: "https://away.example",
    };
    delete (awayWithPeers as Record<string, unknown>).loginKinds;
    writeFileSync(file, JSON.stringify(awayWithPeers, null, 2));
    assert.deepEqual(settingsOf(meshSettingsRead()), expected, "no machine id, with peers, other folder: before the reload the last good settings stand");
    assert.notEqual(meshSelf().label, "Away Box", "its name is not read");
    reloadMesh();
    assert.equal(meshApi.enabled(), false, "with peers and no machine id, another folder's mesh stays off");
    assert.deepEqual(meshApi.peers(), [], "no peers held for another folder's mesh");
    assert.deepEqual(settingsOf(meshSettingsRead()), DEFAULTS, "with peers and no machine id, another folder reads defaults after the reload");
  } finally {
    homeDeps.machine = () => TEST_MACHINE;
  }
});

test("M9b: a home with no machine id in another folder is read as this host's own after Sova notices it even when this host has a machine id", () => {
  const file = peersFile();
  writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
  reloadMesh();
  const moved = {
    ...goodDoc(),
    self: { id: "box", label: "Moved Box", home: { path: "/moved/folder/sova" } },
    peers: [],
    sync: { settings: false, themes: true, extensions: false, logins: true },
    frontDoor: "https://door-b.example",
  };
  const MOVED = { hostLabel: "Moved Box", sync: moved.sync, frontDoor: moved.frontDoor, loginKinds: "api-keys" };
  writeFileSync(file, JSON.stringify(moved, null, 2));
  assert.deepEqual(settingsOf(meshSettingsRead()), GOOD, "before Sova notices, the last good settings stand");
  reloadMesh();
  assert.deepEqual(settingsOf(meshSettingsRead()), MOVED, "after Sova notices, the no-peers file with no machine id reads as this host's own");
  const saved = applyMeshSettings({ hostLabel: "Renamed Box" });
  assert.equal(saved.status, 200, `the save is accepted: ${JSON.stringify(saved.body)}`);
  assert.deepEqual(settingsOf(meshSettingsRead()), { ...MOVED, hostLabel: "Renamed Box" }, "the save takes and shows");
  const onDisk = readPeers(file);
  assert.ok(onDisk.ok);
  if (onDisk.ok) assert.deepEqual(onDisk.config.self.home, home(), "the save binds the file here");
});

test("M10: with a machine id, another folder's no-peers file keeps the last good settings until Sova notices it: no logins manifest or push is sent, then the file reads as this host's own", async () => {
  const file = peersFile();
  // Step 1 — loaded with one peer and the last good settings (Logins off, API keys only).
  writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
  reloadMesh();
  assert.deepEqual(meshApi.peers().map((p) => p.id), ["b"], "loaded with one peer");
  assert.equal(meshApi.enabled(), true, "the mesh is on");
  assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "loaded with the last good settings (Logins off)");
  assert.ok(sync.credentials, "the sync runtime started with the mesh");
  // Step 2 — replaced by another folder's no-peers file on this machine (machine id present, Logins on).
  const otherFolder = {
    version: 1,
    self: { id: "box", label: "Other Folder Box", home: { path: "/other/folder/sova", machine: TEST_MACHINE } },
    peers: [],
    sync: { settings: true, themes: true, extensions: true, logins: true },
    frontDoor: "https://other.example",
  };
  const OWN = { hostLabel: "Other Folder Box", sync: otherFolder.sync, frontDoor: otherFolder.frontDoor, loginKinds: "all" };
  writeFileSync(file, JSON.stringify(otherFolder, null, 2));
  // Step 3 — before Sova notices: a sync round sends no logins at all, and the last good settings stand.
  assert.deepEqual(meshApi.peers().map((p) => p.id), ["b"], "the held peer list stands before the reload");
  wire.sent.length = 0;
  await sync.credentials!.syncAll();
  assert.deepEqual(credentialRequests(), [], "before Sova notices, a sync round sends no logins manifest or push to the held peer");
  assert.deepEqual(settingsOf(meshSettingsRead()), GOOD, "before Sova notices, the last good settings stand on the Settings read");
  assert.deepEqual(settingsOf(meshApi.settings()), GOOD, "before Sova notices, the runtime hands out the last good settings");
  // Step 4 — Sova notices the file: it reads as this host's own, mesh off, and a save binds it here.
  reloadMesh();
  assert.equal(meshApi.enabled(), false, "after the notice the mesh is off");
  assert.deepEqual(meshApi.peers(), [], "no peers after the notice");
  assert.equal(sync.credentials, null, "the sync runtime stops with the mesh");
  assert.deepEqual(settingsOf(meshApi.settings()), OWN, "after Sova notices, the no-peers file's own settings are read");
  assert.deepEqual(settingsOf(meshSettingsRead()), OWN, "the Settings screen reads the no-peers file's own settings");
  const saved = applyMeshSettings({ hostLabel: "Renamed Box" });
  assert.equal(saved.status, 200, `the save is accepted: ${JSON.stringify(saved.body)}`);
  const expected = { ...OWN, hostLabel: "Renamed Box" };
  assert.deepEqual(settingsOf(meshApi.settings()), expected, "after the save the runtime shows the new name and the file's settings");
  assert.deepEqual(settingsOf(meshSettingsRead()), expected, "the screen shows the saved settings");
  const onDisk = readPeers(file);
  assert.ok(onDisk.ok, "the saved file is valid");
  if (onDisk.ok) {
    assert.equal(onDisk.config.self.label, "Renamed Box", "the save stores the new name");
    assert.deepEqual(
      { sync: onDisk.config.sync, frontDoor: onDisk.config.frontDoor, loginKinds: onDisk.config.loginKinds ?? "all" },
      { sync: OWN.sync, frontDoor: OWN.frontDoor, loginKinds: OWN.loginKinds },
      "the save keeps the other settings",
    );
    assert.deepEqual(onDisk.config.self.home, home(), "the save binds the file here");
  }
  reloadMesh();
  assert.deepEqual(settingsOf(meshSettingsRead()), expected, "after reopening the saved settings show");
  // The save kept the mesh off: no sync runtime exists or runs after it (all three stopped), and already-queued
  // work sends no logins.
  assert.equal(sync.credentials, null, "after the save the sync runtime stays stopped");
  assert.equal(sync.docs, null, "after the save no document sync runtime is running");
  assert.equal(sync.extensions, null, "after the save no extension sync runtime is running");
  await drainQueuedWork();
  assert.deepEqual(credentialRequests(), [], "no sync round sent logins after the save either");
});
