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
import { mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { defaultSelfId, peersFile, meshInForce, readPeers, validatePeers, writePeers, type PeersConfig } from "../mesh/peers";
import { homeDeps, meshApi, meshCardState, meshSelf, meshSettingsRead, readMeshConfig, readMeshSettings, reloadMesh } from "../mesh/index";
import { importsOf } from "./imports.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit } from "./read-point.test.helper";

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
        const edited = handEdit(peersFile(), (doc) => withValue(id, a, doc), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save, with the file's time set back before the read");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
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
      const edited = await handEdit(peersFile(), (doc) => withValue(id, b, doc), () => handedOut(id));
      assert.deepEqual(edited.before, everywhere(edited.before, a), "after the save, reloaded, with the file's time set back before the read");
      assert.deepEqual(edited.after, everywhere(edited.after, b), "after a hand edit the runtime's stat can't see");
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
/** Modules that reach the read point but only show settings (never follow or save them), the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: "all" | readonly Id[]; why: string }> = {
  "server/auth-hosts-wiring.ts": {
    shows: ["mesh.front-door"],
    why: "hands the mesh's names, the front door among them, to the auth gate (server/auth.ts setAuthHosts, a place), which reads them at each request",
  },
  "server/sova-mesh-settings.ts": { shows: "all", why: "a Create chat's mesh settings card reads and writes the file as Settings → Mesh does" },
  "shared/mesh-access.ts": {
    shows: ["mesh.host-name"],
    why: "the shared mesh view types and the pure selfNameOf reader (its own `.self?.label` is naming a host, not reading a Mesh setting); the client's mesh state and the server's resync card both use it",
  },
  "shared/settings/mesh.ts": { shows: "all", why: "the declarations themselves: a key's name is no read" },
  "src/lib/settings-forms/mesh.ts": { shows: "all", why: "Settings → Mesh's own form: reads the row's GET and saves the seven settings" },
  "src/lib/mesh.ts": {
    shows: ["mesh.subscriptions"],
    why: "the client mesh source's meshKeysOnly() reads the login mode from GET /api/mesh so the Accounts pool banner (src/lib/claude-pool.ts keysOnlyNote) can show it",
  },
  "src/lib/settings/find-facts.ts": {
    shows: "all",
    why: "the find box's fact readers: reads whether the mesh is on and whether Logins syncs only to decide which settings and sections the find box lists (find-world conditionsNamed), never a follower of the settings",
  },
  "src/lib/mesh-details.ts": {
    shows: ["mesh.front-door"],
    why: "the Mesh page's host details: each host's row shows its front door address from the details payload (frontDoorLine), never a follower of mesh.front-door (the Front door card's address is MeshView.tsx/mesh-front-door.ts's place)",
  },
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

// ── Which of the seven settings a module reads (rule R3's per-setting rule, W2) ──
// Each reader's answer, and each use of it (read-point-picks.test.helper.ts: property chains deep, ids by bracket,
// destructuring with defaults and quoted keys, handed-on names beside a call): one use maps to the Mesh settings it
// reads. Plus the field patterns read off a config or the mesh's API object handed in (ACCESS), so a module declared
// for one setting that starts reading another is caught by name.
const ALL = (): Id[] => SETTINGS.map((d) => d.id as Id);
const SYNC: readonly Id[] = ["mesh.sync-settings", "mesh.sync-themes", "mesh.sync-extensions", "mesh.sync-logins"];
const CARD: readonly Id[] = ["mesh.host-name", ...SYNC, "mesh.front-door"];
const SYNC_SET = new Set<string>(SYNC);
const syncOf = (field: string): Id[] => {
  if (field.startsWith("sync.")) {
    const id = `mesh.sync-${field.slice(5)}`;
    if (SYNC_SET.has(id)) return [id as Id];
  }
  return [...SYNC];
};
/** meshInForce's answer is keyed by setting id; a field that is no id is read whole (loud, never nothing). */
const byId = (u: Use): Id[] => ("whole" in u ? ALL() : ALL().includes(u.field as Id) ? [u.field as Id] : ALL());
const settingsFields = (u: Use, inForce: boolean): Id[] => {
  if ("whole" in u) return ALL();
  const f = u.field;
  if (f === "hostLabel") return ["mesh.host-name"];
  if (f === "frontDoor") return ["mesh.front-door"];
  if (f === "loginKinds" || f === "loginKindsPinned") return ["mesh.subscriptions"];
  if (f === "sync" || f.startsWith("sync.")) return syncOf(f);
  if (f === "inForce" || f.startsWith("inForce.")) return inForce ? ALL() : [];
  if (["serveUrl", "frontDoorOrder", "frontDoorExclude"].includes(f)) return [];
  return ALL();
};
const selfFields = (u: Use): Id[] => ("whole" in u || u.field === "label" ? ["mesh.host-name"] : []);
const cardFields = (u: Use): Id[] => {
  if ("whole" in u) return [...CARD];
  const f = u.field;
  if (f === "self.label") return ["mesh.host-name"];
  if (f === "sync" || f.startsWith("sync.")) return syncOf(f);
  if (f === "frontDoor") return ["mesh.front-door"];
  if (f === "self" || f.startsWith("self.") || f === "enabled" || f === "peers" || f.startsWith("peers") || f === "relay" || f.startsWith("relay.")) return [];
  return [...CARD];
};
/** A PeersConfig answer: assigned or handed on it is the peer list (its setting fields are found by ACCESS where read). */
const configFields = (u: Use): Id[] => {
  if ("whole" in u) return [];
  const f = u.field;
  if (f === "frontDoor") return ["mesh.front-door"];
  if (f === "loginKinds") return ["mesh.subscriptions"];
  if (f === "sync" || f.startsWith("sync.")) return syncOf(f);
  if (f === "self.label") return ["mesh.host-name"];
  return [];
};
const READER_NAMES = ["meshInForce", "meshSelf", "readMeshSettings", "meshSettingsRead", "meshCardState", "readMeshConfig", "defaultMeshSharesLogins"] as const;
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  meshInForce: byId,
  meshSelf: selfFields,
  readMeshSettings: (u) => settingsFields(u, false),
  meshSettingsRead: (u) => settingsFields(u, true),
  meshCardState: cardFields,
  readMeshConfig: configFields,
  defaultMeshSharesLogins: () => ["mesh.sync-logins"],
  // A MeshApi object handed in (or meshApi imported): its methods answer the same shapes readMeshSettings, meshSelf and
  // readMeshConfig do; the text is rewritten so the same uses scan maps them.
  __meshApiSettings: (u) => settingsFields(u, false),
  __meshApiSelf: selfFields,
  __meshApiConfig: configFields,
};
const METHOD_READERS = ["__meshApiSettings", "__meshApiSelf", "__meshApiConfig"] as const;
/** MeshApi's three methods, rewritten under names the uses scan can read (any receiver named mesh or meshApi). */
const methodText = (code: string): string =>
  code
    .replace(/(?:\bmeshApi\b|\b(?:[A-Za-z_$][\w$]*\.)*mesh\b)\s*\.\s*settings\s*\(/g, "__meshApiSettings(")
    .replace(/(?:\bmeshApi\b|\b(?:[A-Za-z_$][\w$]*\.)*mesh\b)\s*\.\s*self\s*\(/g, "__meshApiSelf(")
    .replace(/(?:\bmeshApi\b|\b(?:[A-Za-z_$][\w$]*\.)*mesh\b)\s*\.\s*config\s*\(/g, "__meshApiConfig(");
/** The settings named by the setting-field patterns read anywhere in a module's code (off a config or API object). */
const fieldReads = (code: string): Id[] => {
  const ids = new Set<Id>();
  if (/\.frontDoor\b/.test(code)) ids.add("mesh.front-door");
  if (/\bself(?:\(\))?\??\.label\b/.test(code)) ids.add("mesh.host-name");
  if (/\.loginKinds\b/.test(code)) ids.add("mesh.subscriptions");
  for (const m of code.matchAll(/\.sync\??\.(settings|themes|extensions|logins)\b/g)) ids.add(`mesh.sync-${m[1]}` as Id);
  return [...ids];
};
/** The Mesh settings a module reads: through the readers it imports, the MeshApi methods it calls, and field reads. */
const readsOf = (src: (typeof sources)[number]): Id[] => {
  const out = new Set<Id>();
  const taken = src.found
    .filter((i) => i.from in READ_POINT)
    .flatMap((i) => i.names.flatMap((n) => (n === "*" ? READER_NAMES.filter((r) => new RegExp(`\\b${r}\\b`).test(src.code)) : [n])));
  for (const id of readsThrough(src.code, READERS, taken, { deep: true })) out.add(id);
  const methods = methodText(src.code);
  for (const id of readsThrough(methods, READERS, METHOD_READERS.filter((n) => methods.includes(n)), { deep: true })) out.add(id);
  for (const id of fieldReads(src.code)) out.add(id);
  return [...out].sort();
};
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

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const places = (id: Id) => new Set(placesOf(SETTINGS.find((d) => d.id === id)!).flatMap((p) => p.by ?? []));
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      if (shows === "all") return [];
      const src = sources.find((f) => f.path === m)!;
      return readsOf(src)
        .filter((id) => !shows?.includes(id) && !places(id).has(m))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module declared for one Mesh setting reads another: add it to that setting's places, or SHOW_ONLY with why");
  });

  test("the reads scan sees each form it must", () => {
    const r = (code: string) => {
      const out = new Set<Id>(readsThrough(code, READERS, Object.keys(READERS).filter((n) => !METHOD_READERS.includes(n as never) && code.includes(n)), { deep: true }));
      const methods = methodText(code);
      for (const id of readsThrough(methods, READERS, METHOD_READERS.filter((n) => methods.includes(n)), { deep: true })) out.add(id);
      for (const id of fieldReads(code)) out.add(id);
      return [...out].sort();
    };
    assert.deepEqual(r('import { readMeshSettings } from "./mesh";\nreadMeshSettings().sync.logins;'), ["mesh.sync-logins"], "only the category read, not its three siblings");
    assert.deepEqual(r('import { readMeshSettings } from "./mesh";\nreadMeshSettings().loginKinds;'), ["mesh.subscriptions"]);
    assert.deepEqual(r('import { meshInForce } from "./mesh/peers";\nconst { "mesh.host-name": n } = meshInForce();'), ["mesh.host-name"], "quoted id destructuring");
    assert.deepEqual(r('import { readMeshSettings } from "./mesh";\nconst { sync = {} } = readMeshSettings();'), [...SYNC].sort(), "destructuring default");
    assert.deepEqual(r('import { readMeshSettings } from "./mesh";\nconst d = readMeshSettings;\nd().sync.logins;'), ALL().sort(), "handed on beside a call: whole");
    assert.deepEqual(r('const { "mesh.unknown": x } = meshInForce();'), ALL().sort(), "an unknown by-id field is read whole, not nothing");
    assert.deepEqual(r("mesh.settings().frontDoor;"), ["mesh.front-door"]);
    assert.deepEqual(r("mesh.settings().sync.logins;"), ["mesh.sync-logins"]);
    assert.deepEqual(r("this.d.mesh.self().label;"), ["mesh.host-name"]);
    assert.deepEqual(r("mesh.self().id;"), []);
    assert.deepEqual(r("meshApi.config()?.frontDoor;"), ["mesh.front-door"]);
    assert.deepEqual(r("const c = mesh.config();\nc.frontDoor;"), ["mesh.front-door"], "a field read off a config held in a variable");
    assert.deepEqual(r("meshCardState();"), [...CARD].sort(), "the card state's six settings, subscriptions not among them");
  });

  test("a peers-only module reads no setting: no key off a config or API object, no settings hand-out", () => {
    for (const m of Object.keys(PEERS_ONLY)) {
      const f = sources.find((x) => x.path === m);
      assert.ok(f, `${m} is still a module`);
      assert.ok(callers().includes(m), `${m} still reaches the mesh's API: drop it from PEERS_ONLY`);
      assert.ok(!ACCESS.some((re) => re.test(f.code)), `${m} reads a Mesh setting: it is a place, not peers-only`);
      assert.doesNotMatch(f.code, /\b(?:meshInForce|readMeshSettings|meshSettingsRead|meshCardState|readMeshConfig|defaultMeshSharesLogins)\b|\.settings\(\)/, `${m} takes a settings hand-out: it is a place, not peers-only`);
      assert.deepEqual(readsOf(f), [], `${m} reads a Mesh setting: it is a place, not peers-only`);
    }
  });

  test("the scan tells a setting's key from another beginning the same", () => {
    assert.ok(!ACCESS.some((re) => re.test("config.frontDoorOrder ?? []; c.self.labelAt; p.label")));
    assert.ok(ACCESS.some((re) => re.test("mesh.self().label")) && ACCESS.some((re) => re.test("config?.frontDoor")) && ACCESS.some((re) => re.test("mesh.settings().sync.logins")));
  });
});
