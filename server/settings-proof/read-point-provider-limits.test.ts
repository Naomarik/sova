// Settings → Models' "At once" limits (`provider-limits` store, <agent dir>/provider-limits.json), one read point (rule
// R3, the template of read-point-session-titles.test.ts): models.request-limits' value in force comes from
// pi-config/extensions/provider-limits/gate.ts providerLimitsInForce, read afresh at every call, and the gate's own
// readers (limitsInEffect, effectiveLimit, acquireSlot) and the row's GET (providerLimitsInfo) answer through it. The
// owner is the extension's file, self-contained (node builtins only); the server imports it. Generated over sample
// limits: save A through the owner's writer (writeProviderLimits), read; save B, read; rewrite the file by hand, in
// place, keeping its time, size and inode, read. A limit cached anywhere on the path fails at the second save or the
// hand edit. Then what is stored and why: missing, unreadable and malformed files hold the gate's defaults; a valid file,
// an empty limits map included, is stored; each directory's file is its own. Then the scans over every form of import:
// only the owner opens provider-limits.json, and every caller of the read point is a place a declaration names or a
// show-only module, each setting it reads being one it is a place of.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import {
  DEFAULT_PROVIDER_LIMITS,
  effectiveLimit,
  limitsInEffect,
  providerLimitsInForce,
  providerLimitsPath,
  readProviderLimits,
  writeProviderLimits,
  type ProviderLimitsInForce,
} from "../../pi-config/extensions/provider-limits/gate.ts";
import { providerLimitsInfo } from "../provider-limits";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof ProviderLimitsInForce;
const ID = "models.request-limits";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "provider-limits");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-pl-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

const A = { zai: 1 };
const B = { zai: 3, "ollama-cloud": 4 };
const C = {};
const VALUES = [A, B, C];

/** Save the whole file through the owner's writer. */
function save(dir: string, limits: Record<string, number>): void {
  writeProviderLimits(dir, { version: 1, limits });
}

/** Each way the limits are read: the read point, the gate's readers and the row's GET. */
function reads(dir: string) {
  const p = providerLimitsInForce(dir)[ID];
  return {
    providerLimitsInForce: { value: p.value, why: p.why, stored: p.stored },
    limitsInEffect: limitsInEffect(dir),
    "effectiveLimit (the gate)": effectiveLimit(dir, "zai"),
    "providerLimitsInfo (the row's GET)": providerLimitsInfo(dir).limits,
  };
}
const all = (limits: Record<string, number>) => ({
  providerLimitsInForce: { value: limits, why: "stored", stored: limits },
  limitsInEffect: limits,
  "effectiveLimit (the gate)": limits.zai === undefined ? null : { limit: limits.zai, settings: limits.zai },
  "providerLimitsInfo (the row's GET)": limits,
});

describe("the provider limits' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the limits", () => {
    assert.equal((STORES["provider-limits"] as Store).owner, "pi-config/extensions/provider-limits/gate.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES))
    test(`save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
      const dir = freshDir();
      save(dir, a);
      assert.deepEqual(reads(dir), all(a), "after the first save");
      save(dir, b);
      writeFileSync(providerLimitsPath(dir), `${readFileSync(providerLimitsPath(dir), "utf8")}${" ".repeat(64)}`);
      const edited = handEdit(providerLimitsPath(dir), (doc) => ({ ...doc, limits: a }), () => reads(dir));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });

  test("the read point drives the gate: a saved limit bounds effectiveLimit and changes on the next read", () => {
    const dir = freshDir();
    assert.equal(effectiveLimit(dir, "zai")?.limit, DEFAULT_PROVIDER_LIMITS.zai, "no file: the defaults");
    save(dir, { zai: 1 });
    assert.deepEqual(effectiveLimit(dir, "zai"), { limit: 1, settings: 1 });
    save(dir, { zai: 999 });
    assert.deepEqual(effectiveLimit(dir, "zai"), { limit: 999, settings: 999 }, "the next read follows the file");
    save(dir, { fireworks: 2 });
    assert.equal(effectiveLimit(dir, "zai"), null, "a provider the file doesn't name has no limit");
    assert.deepEqual(effectiveLimit(dir, "fireworks"), { limit: 2, settings: 2 });
  });
});

describe("the provider limits' read point says what is stored and why", () => {
  test("missing, unreadable and malformed files hold the defaults; a valid file, empty limits included, is stored", () => {
    const dir = freshDir();
    const defaults = { value: DEFAULT_PROVIDER_LIMITS, why: "default", stored: undefined };
    assert.deepEqual(providerLimitsInForce(dir)[ID], defaults);
    assert.equal(providerLimitsInForce(dir)[ID].from, undefined, "nothing refused when there is no file");
    assert.deepEqual(limitsInEffect(dir), DEFAULT_PROVIDER_LIMITS);
    assert.equal(providerLimitsInfo(dir).stored, false);
    assert.deepEqual(providerLimitsInfo(dir).limits, DEFAULT_PROVIDER_LIMITS);
    for (const text of [
      "not json",
      "{",
      "null",
      "[]",
      "3",
      JSON.stringify({ version: 2, limits: {} }),
      JSON.stringify({ version: 1, limits: { zai: 0 } }),
      JSON.stringify({ version: 1, limits: { zai: 5 }, extra: 1 }),
      JSON.stringify({ version: 1, limits: "x" }),
      JSON.stringify({ version: 1, limits: { "bad id!": 2 } }),
    ]) {
      writeFileSync(providerLimitsPath(dir), text);
      const point = providerLimitsInForce(dir)[ID];
      assert.deepEqual({ value: point.value, why: point.why, stored: point.stored }, defaults, text);
      const read = readProviderLimits(dir);
      assert.ok(read.state === "malformed" && read.errors!.length > 0, text);
      assert.equal(point.from, read.errors!.join("; "), `the read point carries the refusal's why for ${text}`);
      assert.deepEqual(limitsInEffect(dir), DEFAULT_PROVIDER_LIMITS, text);
      const info = providerLimitsInfo(dir);
      assert.equal(info.stored, true, text);
      assert.equal(info.error, read.errors!.join("; "), `the row says why for ${text}`);
      assert.deepEqual(info.limits, DEFAULT_PROVIDER_LIMITS, text);
    }
    writeFileSync(providerLimitsPath(dir), JSON.stringify({ version: 1, limits: {} }));
    assert.deepEqual(providerLimitsInForce(dir)[ID], { value: {}, why: "stored", stored: {} });
    assert.deepEqual(limitsInEffect(dir), {});
    assert.equal(effectiveLimit(dir, "zai"), null);
    const info = providerLimitsInfo(dir);
    assert.deepEqual([info.limits, info.stored, info.error], [{}, true, undefined], "a valid empty file is stored, no error");
    writeFileSync(providerLimitsPath(dir), JSON.stringify({ version: 1, limits: A }));
    assert.deepEqual(providerLimitsInForce(dir)[ID], { value: A, why: "stored", stored: A });
    assert.deepEqual(readProviderLimits(dir).state, "ok");
  });

  test("each directory's file is its own, and the read point takes the agent dir as its argument", () => {
    const one = freshDir();
    const two = freshDir();
    save(one, A);
    assert.deepEqual(providerLimitsInForce(one)[ID].value, A);
    assert.deepEqual(providerLimitsInForce(two)[ID], { value: DEFAULT_PROVIDER_LIMITS, why: "default", stored: undefined });
    save(two, B);
    assert.deepEqual(providerLimitsInForce(two)[ID].value, B);
    assert.deepEqual(providerLimitsInForce(one)[ID].value, A, "another directory doesn't change the first");
    writeFileSync(providerLimitsPath(one), JSON.stringify({ version: 1, limits: C }));
    assert.deepEqual(providerLimitsInForce(one)[ID].value, {}, "read afresh on every call");
  });
});

describe("one reader in the owners (desk S1)", () => {
  const read = (rel: string) => readFileSync(join(import.meta.dirname, "..", "..", rel), "utf8");
  test("limitsInEffect opens no file itself; it answers through providerLimitsInForce", () => {
    const body = functionBody(read("pi-config/extensions/provider-limits/gate.ts"), "limitsInEffect");
    assert.match(body, /providerLimitsInForce\(/, "limitsInEffect calls the read point");
    assert.ok(!/readProviderLimits|readFileSync|JSON\.parse/.test(body), `limitsInEffect opens no file itself:\n${body}`);
  });
  test("providerLimitsInfo opens no file itself; it answers through providerLimitsInForce once", () => {
    const body = functionBody(read("server/provider-limits.ts"), "providerLimitsInfo");
    assert.match(body, /providerLimitsInForce\(/, "providerLimitsInfo calls the read point");
    assert.ok(!/readProviderLimits|readFileSync|JSON\.parse/.test(body), `providerLimitsInfo opens no file itself:\n${body}`);
    assert.equal((body.match(/providerLimitsInForce\(/g) ?? []).length, 1, "one read of the read point");
  });
});

/** The source of one function declaration, braces matched. */
function functionBody(source: string, name: string): string {
  const at = source.search(new RegExp(`\\bfunction\\s+${name}\\s*\\(`));
  assert.ok(at >= 0, `function ${name} is in the source`);
  const open = source.indexOf("{", at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  assert.fail(`function ${name} has no end`);
}

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "pi-config/extensions/provider-limits/gate.ts";
const OWNER_MODULE = "pi-config/extensions/provider-limits/gate";
/** The read point and the gate readers built on it. */
const READ_POINT = ["providerLimitsInForce", "readProviderLimits", "limitsInEffect", "effectiveLimit", "acquireSlot"];
/** What any module may take from the owner beside the read point: types, constants, pure checks, the lease helpers. */
const ANY = [
  "AbortedWhileWaiting",
  "DEFAULT_PROVIDER_LIMITS",
  "MIN_LIMIT",
  "MAX_LIMIT",
  "RATE_LIMIT_RETRIES",
  "cooldownMs",
  "defaultAgentDir",
  "holdsSlot",
  "isRateLimit",
  "kindOf",
  "lowerAfterRateLimit",
  "markBackground",
  "parseProviderLimits",
  "providerLimitsPath",
  "queueSnapshot",
  "readLowered",
  "registerSession",
  "unregisterSession",
  "validProviderId",
  "waitReporter",
  "waitingBySession",
  "waitingText",
  "whileHolding",
  "ProviderLimitsFile",
  "ProviderLimitsState",
  "ProviderLimitsInForce",
  "RequestKind",
  "Slot",
  "EffectiveLimit",
  "Lowered",
  "ProviderQueue",
  "WaitInfo",
];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/provider-limits.ts": { names: ["writeProviderLimits"], why: "the row's own PUT /api/settings/provider-limits saves the file through the gate's writer" },
};
/** Product modules that name provider-limits.json outside the owner, and why none of them opens the file. */
const NAMES_FILE: Record<string, string> = {
  "server/sova-settings.ts": "names the file for the Create chat card; the card reads through the owner's read point and saves through the row's writer",
  "server/sync/docs.ts": "the mesh's document list names the synced file and its key path; it never opens the limits (the sync reads through the gate)",
  "pi-config/extensions/provider-limits/index.ts": "the extension's header comment names the file; its reader is limitsInEffect through the read point",
  "shared/settings/models.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the limits, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/provider-limits.ts": { shows: "all", why: "Settings → Models' At once GET and PUT: the row's own routes" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads the limits and saves through the row's writer" },
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "provider-limits");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the file keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("the provider limits have one read point", () => {
  test("only the owner reaches the owner's readers or opens provider-limits.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the request limits through pi-config/extensions/provider-limits/gate.ts providerLimitsInForce or limitsInEffect");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?provider-limits\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens provider-limits.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or a show-only module", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the request limits is one of its places: add it to the follower's by");
    for (const m of ["pi-config/extensions/provider-limits/index.ts", "pi-config/extensions/provider-limits/stream.ts", "server/decide-llm.ts", "server/provider-limits.ts", "server/sova-settings.ts"])
      assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the request limits is one of its places");
  });
});
