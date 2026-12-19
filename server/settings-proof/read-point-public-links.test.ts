// Settings → Public links' file (the `public-links` store, public-links.json) has one read point (rule R3):
// server/public-links.ts publicLinksNow, one fresh read answered both as each declared setting in force
// (publicLinksInForce) and as the effective file the link code acts on (readPublicLinksSetting, readPublicLinks; the
// row's GET /api/public-links answers from it). Generated from the declarations kept in the store (every ordered pair
// of each setting's sample values): save A through the owner's writer (patchPublicLinks, what the page's PUT calls),
// read; save B, read; write the file by hand (not through the owner), read. An answer cached anywhere on the path
// fails at the second step or the hand edit. Then what is stored and why (missing, a pre-Free Off, a file that can't
// be parsed, the SOVA_* pins), and a scan: only the owner names the file, and every caller of the read point (or of a
// reader the share code hands on) is a module a declaration names, or the row's read or a show-only module.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { SHARE_PORT_DEFAULT } from "../../shared/public-links";
import { patchPublicLinks, publicLinksInForce, recordLastKnownUrl, readPublicLinks, readPublicLinksSetting, type PublicLinksInForce } from "../public-links";
import { stateRoot } from "../state-root";
import { importsOf } from "./imports.test.helper";
import { handEdit, type HandEdited } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "public-links");
const FILE = () => join(stateRoot(), "public-links.json");
type Id = keyof PublicLinksInForce;
/** No SOVA_* variable: the setting alone decides (the runner's SOVA_QUICK_TUNNEL=off is its own case below). */
const NO_ENV: NodeJS.ProcessEnv = {};

const GATEWAY_A = { publicUrl: "https://a.example.com", front: "vhost", sharePort: 4802, acceptFrom: "all" };
const GATEWAY_B = { publicUrl: "https://b.example.com", front: "caddy", sharePort: 9000, acceptFrom: ["nPeer1"], previewUrl: "https://*.b.example.com" };
const ACCOUNT_A = { publicUrl: "https://acc.example.com" };
const ACCOUNT_B = { publicUrl: "https://acc2.example.com", previewUrl: "https://*.acc2.example.com" };

/** Each setting's sample values, as stored. */
const SAMPLES: Record<Id, unknown[]> = {
  "public-links.route": ["quick", "self", "account", { via: { nodeId: "nGateway1" } }, "off"],
  "public-links.gateway": [GATEWAY_A, GATEWAY_B],
  "public-links.account": [ACCOUNT_A, ACCOUNT_B],
  "public-links.ingress-port": [1, 65535],
};
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => b !== a).map((b) => [a, b] as const));

/** The setting as the effective file says it (what the link code and the row's GET read). */
function fromFile(id: Id): unknown {
  const f = readPublicLinks(NO_ENV);
  if (id === "public-links.route") return f.route;
  if (id === "public-links.gateway") return f.gateway ?? null;
  if (id === "public-links.account") return f.account ?? null;
  return f.ingressPort ?? SHARE_PORT_DEFAULT;
}
/** Each way the value is read: the read point and the effective file. */
const reads = (id: Id) => ({ publicLinksInForce: publicLinksInForce(NO_ENV)[id].value, readPublicLinks: fromFile(id) });
const all = (v: unknown) => ({ publicLinksInForce: v, readPublicLinks: v });

/** Save one setting as the page's PUT does (patchPublicLinks), with a gateway and an Account in place so every route saves (a self file keeps no Account). */
function save(id: Id, v: unknown): void {
  const key = SETTINGS.find((d) => d.id === id)!.key;
  const r = patchPublicLinks({ gateway: GATEWAY_A, account: ACCOUNT_A, ...(id === "public-links.route" ? {} : { route: id === "public-links.account" ? "account" : "self" }), [key]: v });
  assert.ok(!("error" in r), JSON.stringify(r));
}

/**
 * By hand (Process's handEdit: the file's time set back, `read()`, the file rewritten in place keeping its inode, byte
 * length and time, `read()` again): the document as it is, `key` set to `v` (an Off by hand says it was chosen, as a
 * PUT's does; Account has its address). The owner's indentation leaves the compact rewrite its room.
 */
function byHand<R>(key: string, v: unknown, read: () => R): HandEdited<R> {
  return handEdit(
    FILE(),
    (doc) => {
      // The room the second save left (a long lastKnownUrl the step doesn't read) is given back for the edit.
      const { lastKnownUrl: _room, ...rest } = doc;
      const next: Record<string, unknown> = { ...rest, [key]: v };
      if (key === "route") {
        if (v === "off") next.offChosenAt = 1;
        else delete next.offChosenAt;
        // A self or via file is written without the Account (patchPublicLinks): the hand edit to Account adds it back.
        if (v === "account") next.account ??= ACCOUNT_A;
      }
      return next;
    },
    read,
  );
}

describe("the public-links store's read point follows every write", () => {
  test("the store's settings are the read point's, its owner the read point's module", () => {
    assert.equal((STORES["public-links"] as Store).owner, "server/public-links.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(publicLinksInForce(NO_ENV)).sort());
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(SAMPLES[d.id as Id]))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        recordLastKnownUrl(`https://${"room-for-the-hand-edit.".repeat(6)}example.com`);
        const edited = byHand(d.key, a, () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit (same size, same time, same inode)");
        assert.deepEqual(publicLinksInForce(NO_ENV)[id], { value: a, why: "stored", stored: a });
      });
});

describe("the public-links store's read point says what is stored and why", () => {
  test("no file: Cloudflare Free by default, every other setting its default", () => {
    rmSync(FILE(), { force: true });
    const p = publicLinksInForce(NO_ENV);
    assert.deepEqual(p["public-links.route"], { value: "quick", why: "default", stored: undefined });
    assert.deepEqual(p["public-links.gateway"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(p["public-links.account"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(p["public-links.ingress-port"], { value: SHARE_PORT_DEFAULT, why: "default", stored: undefined });
    assert.equal(readPublicLinksSetting(NO_ENV).implicit, true);
  });

  test("SOVA_QUICK_TUNNEL=off keeps an unchosen route off, said as an override", () => {
    rmSync(FILE(), { force: true });
    assert.deepEqual(publicLinksInForce({ SOVA_QUICK_TUNNEL: "off" })["public-links.route"], { value: "off", why: "overridden", stored: undefined, from: "SOVA_QUICK_TUNNEL=off" });
    assert.equal(readPublicLinks({ SOVA_QUICK_TUNNEL: "off" }).route, "off");
  });

  test("an Off saved before the Free default holds no choice: the default is in force", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, route: "off" }));
    assert.deepEqual(publicLinksInForce(NO_ENV)["public-links.route"], { value: "quick", why: "default", stored: undefined });
    assert.equal(readPublicLinks(NO_ENV).route, "quick");
  });

  test("a file that can't be parsed fails closed: the route is off, nothing else is stored", () => {
    for (const text of ["not json", JSON.stringify({ version: 1, route: "self" }), JSON.stringify({ version: 2, route: "quick" })]) {
      writeFileSync(FILE(), text);
      const p = publicLinksInForce(NO_ENV);
      assert.deepEqual(p["public-links.route"], { value: "off", why: "fails-closed", stored: undefined }, text);
      assert.equal(p["public-links.gateway"].why, "default", text);
      assert.equal(readPublicLinksSetting(NO_ENV).broken, true, text);
      assert.equal(readPublicLinks(NO_ENV).route, "off", text);
    }
  });

  test("the SOVA_SHARE_* variables pin the gateway's fields; the stored gateway stays", () => {
    save("public-links.gateway", GATEWAY_B);
    const env = { SOVA_SHARE_PUBLIC_URL: "https://pinned.example.com", SOVA_SHARE_PORT: "7000" };
    const g = publicLinksInForce(env)["public-links.gateway"];
    assert.equal(g.why, "overridden");
    assert.equal(g.from, "SOVA_SHARE_PUBLIC_URL, SOVA_SHARE_PORT");
    assert.deepEqual(g.stored, GATEWAY_B);
    assert.deepEqual(g.value, { ...GATEWAY_B, publicUrl: "https://pinned.example.com", sharePort: 7000 });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/public-links.ts";
/** The read point's functions, and the owner's readers they are made of. */
const READ_POINT = ["publicLinksNow", "publicLinksInForce", "readPublicLinksSetting", "readPublicLinks", "readStoredPublicLinks", "effectivePublicLinks"];
/** Readers the share code hands on, each reading through the read point at every call. */
const HANDED_ON: Record<string, string[]> = { "server/share/registry": ["gatewaySetting"], "server/share/gateway-client": ["routeSetting"] };
/** Callers that only show or save the setting, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/public-links-routes.ts": "Settings → Public links' own GET and PUT (the row's read and save), its Turn On, Verify and Cancel",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const text = readFileSync(p, "utf8");
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
const importersOf = (module: string, names: string[]) =>
  sources.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();

describe("the public-links store has one read point", () => {
  test("only the owner names the file (and the store's declaration, which says where it is kept)", () => {
    const naming = sources
      .filter((f) => f.path !== OWNER && f.path !== "shared/settings/stores.ts" && /public-links\.json/.test(f.text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")))
      .map((f) => f.path);
    assert.deepEqual(naming, [], "read Settings → Public links' file through server/public-links.ts publicLinksNow");
  });

  test("every caller of the read point, or of a reader the share code hands on, is a place a declaration names, the row's read, or show-only", () => {
    const decls = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "public-links");
    const named = new Set(decls.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = [...new Set([...importersOf("server/public-links", READ_POINT), ...Object.entries(HANDED_ON).flatMap(([m, names]) => importersOf(m, names))])]
      .filter((m) => m !== OWNER)
      .sort();
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows Public links is one of its places: add it to the follower's by");
    // The scan finds what it should: the link code's readers, a reader handed on, and the row's read.
    for (const m of ["server/share/share-state.ts", "server/share/listener.ts", "server/share/tunnel/wiring.ts", "server/tour-routes.ts", ...Object.keys(SHOW_ONLY)])
      assert.ok(callers.includes(m), `${m} calls the read point`);
  });
});
