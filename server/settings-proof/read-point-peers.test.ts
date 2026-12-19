// Run: pnpm test -- server/settings-proof/read-point-peers.test.ts
// Settings → Mesh's file (the `peers` store), one read point (rule R3): each of its seven settings' value in force
// comes from server/mesh/peers.ts meshInForce, which the row's GET (server/mesh/index.ts meshSettingsRead) calls.
// Generated from the declarations (every setting kept in `peers`, every pair of its values): save A through the
// owner's writer (writePeers over validatePeers), read; save B, read; rewrite the file by hand in place, keeping its
// time, size and inode, read. A cached answer, even one keyed on the file's stat, fails at the second save or the hand
// edit. Then SOVA_SYNC_LOGIN_KINDS overriding subscriptions (stored kept), a missing or unreadable file (defaults, the
// name inherited), and the row's GET through the same read point. Then the mesh runtime's hand-outs (meshSelf,
// readMeshSettings, meshApi.settings/config, readMeshConfig, meshCardState) follow a hand edit its cached copy can't see,
// and keep today's defaults while peers.json belongs to another machine. Then a scan: only the owner names the file,
// no module but the owner's runtime reads a setting off readPeers' config, and every module that reaches the read point
// (a hand-out by import, or a setting read off the mesh's API object or config handed in) is a declared place, show-only,
// or takes the peer list only.
// Time (R6): about 1-2 s fresh; most of it is importing server/mesh/index.ts for the row's GET (meshSettingsRead) and
// reading the sources for the scan; meshInForce itself is a JSON parse and one validatePeers over the file.
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { defaultSelfId, peersFile, meshInForce, readPeers, validatePeers, writePeers, type PeersConfig } from "../mesh/peers";
import { homeDeps, meshApi, meshCardState, meshSelf, meshSettingsRead, readMeshConfig, readMeshSettings, reloadMesh } from "../mesh/index";
import { importsOf } from "./imports.test.helper";

type Id = "mesh.host-name" | "mesh.sync-settings" | "mesh.sync-themes" | "mesh.sync-extensions" | "mesh.sync-logins" | "mesh.subscriptions" | "mesh.front-door";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "peers");
const valuesOf = (d: Setting): unknown[] => (d.kind === "switch" ? [false, true] : d.kind === "choice" ? [...(d.choices ?? [])] : d.id === "mesh.front-door" ? ["https://door-a.example", "https://door-b.example"] : ["proof-host-a", "proof-host-b"]);
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));

const baseDoc = (): Record<string, unknown> => ({ version: 1, self: { id: "box", label: "Box" }, peers: [], sync: {}, frontDoor: null });
const FIELD: Record<Id, string> = {
  "mesh.host-name": "self.label",
  "mesh.sync-settings": "sync.settings",
  "mesh.sync-themes": "sync.themes",
  "mesh.sync-extensions": "sync.extensions",
  "mesh.sync-logins": "sync.logins",
  "mesh.subscriptions": "loginKinds",
  "mesh.front-door": "frontDoor",
};
/** The document with `id` set to `v`, as the screen's own PUT builds it before the owner validates it. */
function withValue(id: Id, v: unknown, from = baseDoc()): Record<string, unknown> {
  const doc = JSON.parse(JSON.stringify(from)) as Record<string, unknown>;
  const field = FIELD[id];
  if (field === "self.label") (doc.self as Record<string, unknown>).label = v;
  else if (field.startsWith("sync.")) (doc.sync as Record<string, unknown>)[field.slice(5)] = v;
  else if (field === "loginKinds") {
    if (v === "all") delete doc.loginKinds;
    else doc.loginKinds = v;
  } else doc[field] = v;
  return doc;
}
/** Save through the owner's writer: validate the whole document as the route does, then write it. */
function save(id: Id, v: unknown): void {
  const cur = readPeers(peersFile());
  const from = cur.ok ? JSON.parse(readFileSync(peersFile(), "utf8")) as Record<string, unknown> : baseDoc();
  const check = validatePeers(withValue(id, v, from));
  assert.ok(!("error" in check), `${id} = ${String(v)}: ${"error" in check ? check.error : ""}`);
  writePeers(check.config as PeersConfig, peersFile());
}

/** The row's GET, as Settings → Mesh reads it: the setting's value out of meshSettingsRead. */
function rowRead(id: Id): unknown {
  const r = meshSettingsRead();
  switch (id) {
    case "mesh.host-name":
      return r.hostLabel;
    case "mesh.sync-settings":
      return r.sync.settings;
    case "mesh.sync-themes":
      return r.sync.themes;
    case "mesh.sync-extensions":
      return r.sync.extensions;
    case "mesh.sync-logins":
      return r.sync.logins;
    case "mesh.subscriptions":
      return r.loginKinds === "api-keys" ? "api-keys" : "all";
    case "mesh.front-door":
      return r.frontDoor;
  }
}
/** Each way the value is read: the read point and the row's GET. */
const reads = (id: Id) => ({ meshInForce: meshInForce()[id].value, "GET /api/mesh/settings": rowRead(id) });
const all = (v: unknown) => ({ meshInForce: v, "GET /api/mesh/settings": v });

const STILL = 1_700_000_000;
const stamp = (file: string) => {
  const s = statSync(file);
  return { mtimeMs: s.mtimeMs, size: s.size, ino: s.ino };
};
/** By hand: rewrite the file in place, compact JSON padded to its old size, time set back, inode kept. */
function handEdit(id: Id, v: unknown): void {
  const file = peersFile();
  utimesSync(file, STILL, STILL);
  const before = stamp(file);
  const doc = withValue(id, v, JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>);
  const text = JSON.stringify(doc);
  assert.ok(text.length <= before.size, `the hand edit fits the file's ${before.size} bytes: ${text}`);
  writeFileSync(file, text.padEnd(before.size, " "));
  utimesSync(file, STILL, STILL);
  assert.deepEqual(stamp(file), before, "the hand edit leaves the file's time, size and inode as they were");
}

describe("peers' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.peers as Store).owner, "server/mesh/peers.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(FIELD).sort(), "a new peers setting needs its field in meshInForce");
    assert.equal(SETTINGS.length, 7);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
        const id = d.id as Id;
        writeFileSync(peersFile(), `${JSON.stringify(baseDoc(), null, 2)}\n`);
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        assert.deepEqual(reads(id), all(b), "after the second save");
        handEdit(id, a);
        assert.deepEqual(reads(id), all(a), "after the hand edit");
        if (id !== "mesh.subscriptions" || a === "api-keys") assert.equal(meshInForce()[id].why, "stored");
      });
});

describe("peers' read point says what is stored, what is in force and why", () => {
  test("SOVA_SYNC_LOGIN_KINDS overrides subscriptions; the stored value is kept and returns when the pin goes", () => {
    const prior = process.env.SOVA_SYNC_LOGIN_KINDS;
    try {
      writeFileSync(peersFile(), `${JSON.stringify(baseDoc(), null, 2)}\n`);
      delete process.env.SOVA_SYNC_LOGIN_KINDS;
      assert.deepEqual(meshInForce()["mesh.subscriptions"], { value: "all", why: "default", stored: undefined });
      const before = readFileSync(peersFile(), "utf8");
      process.env.SOVA_SYNC_LOGIN_KINDS = "api-keys";
      assert.deepEqual(meshInForce()["mesh.subscriptions"], { value: "api-keys", why: "overridden", stored: undefined, from: "Set by SOVA_SYNC_LOGIN_KINDS on this host." });
      assert.equal(meshSettingsRead().loginKinds, "api-keys");
      assert.equal(meshSettingsRead().loginKindsPinned, true);
      assert.equal(readFileSync(peersFile(), "utf8"), before, "the pin never writes the stored value");
      save("mesh.subscriptions", "all");
      save("mesh.host-name", "Proof Box");
      assert.equal(readFileSync(peersFile(), "utf8").includes('"loginKinds"'), false, "the pin never overwrites the stored value");
      delete process.env.SOVA_SYNC_LOGIN_KINDS;
      assert.deepEqual(meshInForce()["mesh.subscriptions"], { value: "all", why: "default", stored: undefined });
      writeFileSync(peersFile(), JSON.stringify({ ...baseDoc(), loginKinds: "api-keys" }));
      process.env.SOVA_SYNC_LOGIN_KINDS = "all";
      assert.deepEqual(meshInForce()["mesh.subscriptions"], { value: "all", why: "overridden", stored: "api-keys", from: "Set by SOVA_SYNC_LOGIN_KINDS on this host." });
    } finally {
      if (prior === undefined) delete process.env.SOVA_SYNC_LOGIN_KINDS;
      else process.env.SOVA_SYNC_LOGIN_KINDS = prior;
    }
  });

  test("no file, a refused file or not JSON: every setting its default, the name inherited", () => {
    rmSync(peersFile(), { force: true });
    let f = meshInForce();
    assert.deepEqual(f["mesh.host-name"], { value: defaultSelfId(), why: "inherited", stored: undefined, from: "this host's id, else this computer's host name" });
    assert.equal(f["mesh.sync-settings"].value, true);
    assert.equal(f["mesh.sync-logins"].value, true);
    assert.equal(f["mesh.subscriptions"].value, "all");
    assert.equal(f["mesh.front-door"].value, null);
    for (const bad of ["not json", JSON.stringify({ version: 2, self: { id: "box", label: "Box" } }), JSON.stringify({ version: 1, self: { label: "" } })]) {
      writeFileSync(peersFile(), bad);
      f = meshInForce();
      assert.equal(f["mesh.front-door"].value, null);
      assert.equal(f["mesh.sync-settings"].value, true);
      assert.equal(f["mesh.subscriptions"].value, "all");
      assert.equal(f["mesh.host-name"].value, defaultSelfId(), "a file the owner refuses leaves the name inherited");
      assert.equal(f["mesh.host-name"].why, "inherited");
    }
    writeFileSync(peersFile(), JSON.stringify({ ...baseDoc(), self: { id: "box" } }));
    f = meshInForce();
    assert.deepEqual(f["mesh.host-name"], { value: "box", why: "inherited", stored: undefined, from: "this host's id, else this computer's host name" });
  });

  test("a stored name is stored, not inherited; the row read uses the same read point", () => {
    writeFileSync(peersFile(), `${JSON.stringify(baseDoc(), null, 2)}\n`);
    save("mesh.host-name", "Desk Box");
    assert.deepEqual(meshInForce()["mesh.host-name"], { value: "Desk Box", why: "stored", stored: "Desk Box" });
    assert.equal(meshSettingsRead().hostLabel, "Desk Box");
    assert.ok("inForce" in meshSettingsRead());
  });
});

// ── The runtime's reads ─────────────────────────────────────────────────────
// The mesh runtime keeps a copy of peers.json (its peer list, reloaded when the file's stat changes). Each way it
// hands a setting out reads the read point at the call, never that copy: a hand edit that keeps the file's stat shows.

/** Each setting as each of the runtime's hand-outs has it now. */
async function handedOut(id: Id): Promise<Record<string, unknown>> {
  const s = readMeshSettings();
  const api = meshApi.settings();
  const config = meshApi.config();
  const card = readMeshConfig();
  const state = await meshCardState();
  const fromSettings = (m: typeof s): unknown => {
    switch (id) {
      case "mesh.host-name":
        return m.hostLabel;
      case "mesh.subscriptions":
        return m.loginKinds ?? "all";
      case "mesh.front-door":
        return m.frontDoor;
      default:
        return m.sync[id.slice("mesh.sync-".length) as keyof typeof m.sync];
    }
  };
  const fromConfig = (c: PeersConfig | null): unknown => {
    if (!c) return "no config";
    switch (id) {
      case "mesh.host-name":
        return c.self.label;
      case "mesh.subscriptions":
        return c.loginKinds ?? "all";
      case "mesh.front-door":
        return c.frontDoor;
      default:
        return c.sync[id.slice("mesh.sync-".length) as keyof typeof c.sync] ?? true;
    }
  };
  return {
    readMeshSettings: fromSettings(s),
    "meshApi.settings": fromSettings(api),
    "meshApi.config": fromConfig(config),
    readMeshConfig: fromConfig(card),
    meshCardState: id === "mesh.host-name" ? state.self.label : id === "mesh.front-door" ? state.frontDoor : id === "mesh.subscriptions" ? "n/a" : state.sync[id.slice("mesh.sync-".length) as keyof typeof state.sync],
    ...(id === "mesh.host-name" ? { meshSelf: meshSelf().label } : {}),
  };
}
const everywhere = (got: Record<string, unknown>, v: unknown) => Object.fromEntries(Object.keys(got).map((k) => [k, k === "meshCardState" && v !== undefined && got[k] === "n/a" ? "n/a" : v]));

describe("the mesh runtime hands each setting out through the read point", () => {
  for (const d of SETTINGS) {
    const [a, b] = valuesOf(d);
    test(`${d.id}: the runtime's copy of the file never stands in for it (a hand edit keeping the file's stat shows)`, async () => {
      const id = d.id as Id;
      writeFileSync(peersFile(), `${JSON.stringify(baseDoc(), null, 2)}\n`);
      save(id, a);
      reloadMesh();
      const first = await handedOut(id);
      assert.deepEqual(first, everywhere(first, a), "after the save, reloaded");
      handEdit(id, b);
      const edited = await handedOut(id);
      assert.deepEqual(edited, everywhere(edited, b), "after a hand edit the runtime's stat can't see");
    });
  }

  test("while peers.json belongs to another machine the mesh is off and hands out every default, as before; the read point still reads the file", async () => {
    const realMachine = homeDeps.machine;
    homeDeps.machine = () => "machine-here";
    try {
      const doc = { ...baseDoc(), self: { id: "box", label: "Stored Name", home: { path: dirname(peersFile()), machine: "machine-other" } }, peers: [{ id: "b", label: "B", nodeId: "nB", dnsName: "b.lab.ts.net" }], sync: { logins: false }, frontDoor: "https://door-a.example" };
      writeFileSync(peersFile(), JSON.stringify(doc));
      reloadMesh();
      assert.equal(meshApi.enabled(), false, "the mesh is off");
      assert.equal(meshSelf().label, defaultSelfId());
      assert.deepEqual([readMeshSettings().hostLabel, readMeshSettings().frontDoor, readMeshSettings().sync.logins], [defaultSelfId(), null, true]);
      assert.equal(meshApi.config(), null);
      assert.deepEqual([meshInForce()["mesh.host-name"].value, meshInForce()["mesh.front-door"].value, meshInForce()["mesh.sync-logins"].value], ["Stored Name", "https://door-a.example", false]);
    } finally {
      homeDeps.machine = realMachine;
      writeFileSync(peersFile(), `${JSON.stringify(baseDoc(), null, 2)}\n`);
      reloadMesh();
    }
  });
});

describe("a damaged peers.json never hands out default settings beside the peer list the runtime holds", () => {
  const B_PEER = { id: "b", label: "B", nodeId: "nB", dnsName: "b.lab.ts.net" };
  const goodDoc = () => ({
    version: 1,
    self: { id: "box", label: "Stored Name", home: { path: realpathSync(dirname(peersFile())), ...(homeDeps.machine() ? { machine: homeDeps.machine() } : {}) } },
    peers: [B_PEER],
    sync: { settings: false, themes: false, extensions: false, logins: false },
    frontDoor: "https://door-a.example",
    loginKinds: "api-keys",
  });
  const GOOD = { hostLabel: "Stored Name", sync: { settings: false, themes: false, extensions: false, logins: false }, frontDoor: "https://door-a.example", loginKinds: "api-keys" } as const;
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

  test("each of the five kinds of damage: keep the last good settings with the held peer list, or turn the mesh off, never defaults", async () => {
    for (const [how, hurt] of Object.entries(damage)) {
      const file = peersFile();
      writeFileSync(file, JSON.stringify(goodDoc(), null, 2));
      reloadMesh();
      assert.deepEqual(meshApi.peers().map((p) => p.id), ["b"], `${how}: loaded with one peer`);
      assert.equal(meshApi.enabled(), true, `${how}: the mesh is on`);
      assert.deepEqual(settingsOf(meshApi.settings()), GOOD, `${how}: before the damage`);
      hurt(file);
      // Asked without a reload: no reloadMesh, no meshApi.config(), no peer call that notices the stat.
      const asked = meshApi.settings();
      const on = meshApi.enabled();
      const held = meshApi.peers().map((p) => p.id);
      if (on && held.length > 0) {
        // The runtime still holds the peer list: every hand-out gives the settings it last loaded, never defaults.
        assert.deepEqual(settingsOf(asked), GOOD, `${how}: meshApi.settings keeps the last good settings while the peer list is held`);
        assert.deepEqual(settingsOf(readMeshSettings()), GOOD, `${how}: readMeshSettings keeps the last good settings`);
        assert.equal(meshSelf().label, GOOD.hostLabel, `${how}: meshSelf keeps the last good name`);
        const c = readMeshConfig();
        assert.ok(c, `${how}: readMeshConfig still answers while the peer list is held`);
        assert.deepEqual({ sync: c.sync, frontDoor: c.frontDoor, loginKinds: c.loginKinds ?? "all" }, { sync: GOOD.sync, frontDoor: GOOD.frontDoor, loginKinds: GOOD.loginKinds }, `${how}: readMeshConfig keeps the last good settings`);
        const card = await meshCardState();
        assert.deepEqual({ sync: card.sync, frontDoor: card.frontDoor }, { sync: GOOD.sync, frontDoor: GOOD.frontDoor }, `${how}: meshCardState keeps the last good settings`);
      } else {
        // Off at once: no peer list is in use beside any setting.
        assert.equal(on, false, `${how}: the mesh is off at once`);
        assert.deepEqual(held, [], `${how}: no peer list is held`);
      }
    }
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/mesh/peers.ts";
/** The mesh's runtime: its peer list is its own; each of the seven settings it hands out is read through the read point (proven above). */
const RUNTIME = "server/mesh/index.ts";
/** The read point, and the runtime's hand-outs of the settings it reads. */
const READ_POINT: Record<string, string[]> = {
  "server/mesh/peers": ["meshInForce"],
  "server/mesh": ["meshSelf", "readMeshSettings", "meshSettingsRead", "meshCardState", "readMeshConfig", "meshApi"],
  "server/mesh/index": ["meshSelf", "readMeshSettings", "meshSettingsRead", "meshCardState", "readMeshConfig", "meshApi"],
  // Whether the mesh shares logins, as the ChatGPT row's service decides it through readMeshSettings.
  "server/openai-login": ["defaultMeshSharesLogins"],
};
/** A setting read off a config or the mesh's API object handed in (mesh.self().label, config.frontDoor, settings().loginKinds). */
const ACCESS = [/\.frontDoor\b/, /\bself(?:\(\))?\??\.label\b/, /\.loginKinds\b/, /\.sync\??\.(?:settings|themes|extensions|logins)\b/];
/** Modules that reach the read point but follow no setting, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/auth-hosts-wiring.ts": "hands the mesh's names, the front door among them, to the auth gate (server/auth.ts setAuthHosts, a place), which reads them at each request",
  "server/sova-mesh-settings.ts": "a Create chat's mesh settings card reads and writes the file as Settings → Mesh does",
  "shared/mesh-access.ts": "the shared mesh view types and the pure selfNameOf reader (its own `.self?.label` is naming a host, not reading a Mesh setting); the client's mesh state and the server's resync card both use it",
  "shared/settings/mesh.ts": "the declarations themselves: a key's name is no read",
  "src/lib/settings-forms/mesh.ts": "Settings → Mesh's own form: reads the row's GET and saves the seven settings",
};
/** Modules that take the mesh's API or config only for its peer list or this node, never one of the seven settings. */
const PEERS_ONLY: Record<string, string> = {
  "server/app.ts": "the composition root: hands the mesh's API to the modules that read it (each a place) and the peer list to the accounts routes",
  "server/index.ts": "whether the mesh is on, the peer list and this host's id, for Tailscale's ask and the update fan-out",
  "server/mesh/click-proof.ts": "peerFetch, to ask a peer whether a click was proven",
  "server/overseer.ts": "the peer list and peerFetch, to reach a peer's chats",
  "server/public-links-routes.ts": "the peer list, for the gateways the peers advertise",
  "server/share/gateway-client.ts": "the peer list, to find a gateway among the peers",
  "server/share/registry-push.ts": "onPeerUp, to push the registry to a peer that comes up",
  "server/share/registry.ts": "the peer list, for the registry's hosts",
  "server/share/router.ts": "the peer list, to route a share to its host",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\.|-fixtures\./.test(name) ? [p] : [];
  });
}
const uncommented = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const text = readFileSync(p, "utf8");
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    return { path, text, code: uncommented(text), found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
/** Every module that calls the read point, takes one of the runtime's hand-outs, or reads a setting off a config or API object it was handed. */
const callers = () =>
  sources
    .filter((f) => f.found.some((i) => READ_POINT[i.from] && i.names.some((n) => n === "*" || READ_POINT[i.from]!.includes(n))) || ACCESS.some((re) => re.test(f.code)))
    .map((f) => f.path)
    .filter((m) => m !== OWNER && m !== RUNTIME)
    .sort();

describe("the peers store has one read point", () => {
  test("only the owner names the file in a path (and the store's declaration, which says where it is kept)", () => {
    // pi-config/extensions/claude-code/accounts.ts and subagents/builtin-profiles.ts open it in the pi process (this
    // device's id, whether the pool is on, a cache stamp): no Mesh setting, and pi-config is never edited from here.
    const FOREIGN = ["pi-config/extensions/claude-code/accounts.ts", "pi-config/extensions/subagents/builtin-profiles.ts"];
    const naming = sources.filter((f) => f.path !== OWNER && f.path !== "shared/settings/stores.ts" && !FOREIGN.includes(f.path) && /["'`/]peers\.json["'`]/.test(f.code)).map((f) => f.path);
    assert.deepEqual(naming, [], "open peers.json through server/mesh/peers.ts (peersFile, peersFileIn): read its settings through meshInForce");
    for (const f of FOREIGN) assert.doesNotMatch(sources.find((s) => s.path === f)!.code, /\.self\??\.label\b|\.frontDoor\b|\.loginKinds\b|\.sync\??\./, `${f} reads a Mesh setting off the file itself`);
  });

  test("no module but the owner and its runtime reads a setting off the file's whole document (readPeers, validatePeers)", () => {
    const whole = sources.filter((f) => f.path !== OWNER && f.path !== RUNTIME && f.found.some((i) => i.from === "server/mesh/peers" && i.names.some((n) => n === "*" || n === "readPeers" || n === "validatePeers")));
    const reading = whole.filter((f) => /\.config\??\.(?:self\??\.label|frontDoor|loginKinds|sync)\b/.test(f.code)).map((f) => f.path);
    assert.deepEqual(reading, [], "a Mesh setting is read through meshInForce, never off readPeers' config");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const all = callers();
    assert.deepEqual(all.filter((m) => !named.has(m) && !SHOW_ONLY[m] && !PEERS_ONLY[m]), [], "a module that follows a Mesh setting is one of its places: add it to the follower's by");
    // The scan finds what it should: a hand-out taken by import, a setting read off the API object or config handed
    // in, the mesh's state as handed to a Create chat, the logins switch through the ChatGPT row's service.
    for (const m of ["server/wire-gate.ts", "server/claude-pool/index.ts", "server/sync/index.ts", "server/transport/routes.ts", "server/mesh/details.ts", "server/mesh/front-door.ts", "server/claude-accounts.ts", "server/create-settings-run.ts", "server/provider-keys.ts", ...Object.keys(SHOW_ONLY)])
      assert.ok(all.includes(m), `${m} reaches the read point`);
  });

  test("a peers-only module reads no setting: no key off a config or API object, no settings hand-out", () => {
    for (const m of Object.keys(PEERS_ONLY)) {
      const f = sources.find((x) => x.path === m);
      assert.ok(f, `${m} is still a module`);
      assert.ok(callers().includes(m), `${m} still reaches the mesh's API: drop it from PEERS_ONLY`);
      assert.ok(!ACCESS.some((re) => re.test(f.code)), `${m} reads a Mesh setting: it is a place, not peers-only`);
      assert.doesNotMatch(f.code, /\b(?:meshInForce|readMeshSettings|meshSettingsRead|meshCardState|readMeshConfig|defaultMeshSharesLogins)\b|\.settings\(\)/, `${m} takes a settings hand-out: it is a place, not peers-only`);
    }
  });

  test("the scan tells a setting's key from another beginning the same", () => {
    assert.ok(!ACCESS.some((re) => re.test("config.frontDoorOrder ?? []; c.self.labelAt; p.label")));
    assert.ok(ACCESS.some((re) => re.test("mesh.self().label")) && ACCESS.some((re) => re.test("config?.frontDoor")) && ACCESS.some((re) => re.test("mesh.settings().sync.logins")));
  });
});
