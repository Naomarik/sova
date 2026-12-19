// Run: pnpm test -- server/settings-proof/read-point-peers.test.ts
// Settings → Mesh's file (the `peers` store), one read point (rule R3): each of its seven settings' value in force
// comes from server/mesh/peers.ts meshInForce, which the row's GET (server/mesh/index.ts meshSettingsRead) calls.
// Generated from the declarations (every setting kept in `peers`, every pair of its values): save A through the
// owner's writer (writePeers over validatePeers), read; save B, read; rewrite the file by hand in place, keeping its
// time, size and inode, read. A cached answer, even one keyed on the file's stat, fails at the second save or the hand
// edit. Then SOVA_SYNC_LOGIN_KINDS overriding subscriptions (stored kept), a missing or unreadable file (defaults, the
// name inherited), and the row's GET through the same read point.
// Time (R6): about 1-2 s fresh; most of it is importing server/mesh/index.ts for the row's GET (meshSettingsRead);
// meshInForce itself is a JSON parse and one validatePeers over the file.
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { isSetting, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { defaultSelfId, peersFile, meshInForce, readPeers, validatePeers, writePeers, type PeersConfig } from "../mesh/peers";
import { meshSettingsRead } from "../mesh/index";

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
      assert.deepEqual(meshInForce()["mesh.subscriptions"], { value: "api-keys", why: "overridden", stored: undefined, from: "SOVA_SYNC_LOGIN_KINDS on this host" });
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
      assert.deepEqual(meshInForce()["mesh.subscriptions"], { value: "all", why: "overridden", stored: "api-keys", from: "SOVA_SYNC_LOGIN_KINDS on this host" });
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
