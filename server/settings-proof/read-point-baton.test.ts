// Settings → Hand-off defaults' file (the `baton` store, baton-settings.json) has one read point (rule R3):
// server/baton-settings.ts batonInForce, which every consumer and the row's GET (readBatonSettings) read through.
// Generated from the declarations kept in the store (every ordered pair of each setting's values): save A through the
// owner's writer, read; save B, read; write the file by hand (same file, not through the owner), read. An answer cached
// anywhere on the path fails at the second step or the hand edit. Then each field on its own (one bad value is that
// field's default, the rest stay stored), a file that isn't JSON, and a scan: only the owner names the file, and every
// caller of the read point is a module a declaration names, or the row's read or a show-only module.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { MB } from "../../shared/baton";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { valueAt } from "../../shared/settings/in-force";
import { batonInForce, readBatonSettings, writeAssistantDefault, writeBatonSettings, type BatonInForce } from "../baton-settings";
import { stateRoot } from "../state-root";
import { importsOf } from "./imports.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "baton");
const FILE = () => join(stateRoot(), "baton-settings.json");
type Id = keyof BatonInForce;

/** Each setting's sample values, in stored units: a number's rule edges (sizes in bytes), a switch's two, the model's picks. */
function samples(d: Setting): unknown[] {
  if (d.kind === "switch") return [false, true];
  if (d.kind === "number" && d.rule?.kind === "whole") return [d.rule.min * (d.scale ?? 1), d.rule.max * (d.scale ?? 1)];
  if (d.kind === "model") return [null, { model: "zai/glm-5.3" }, { model: "zai/glm-5.3", thinking: "high" }];
  throw new Error(`${d.id}: no samples for a ${d.kind}`);
}
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => b !== a).map((b) => [a, b] as const));

/** The settings as the GET answers them, by id. */
function fromGet(): Record<Id, unknown> {
  const s = readBatonSettings();
  return {
    "organizations.messages-max": s.messagesMax,
    "organizations.photos": s.photos.enabled,
    "organizations.photos-per-message": s.photos.perMessage,
    "organizations.photo-mb": s.photos.maxBytes,
    "organizations.photos-per-conversation": s.photos.perConversation,
    "organizations.file-mb": s.files.maxBytes,
    "organizations.assistant-model": s.assistant ?? null,
  };
}
/** Each way the value is read: the read point and the row's GET. */
const reads = (id: Id) => ({ batonInForce: batonInForce()[id].value, "GET /api/baton/settings": fromGet()[id] });
const all = (v: unknown) => ({ batonInForce: v, "GET /api/baton/settings": v });

/** Save one setting as Settings → Hand-off defaults' Save does: the limits whole through their route, the default through its own. */
function save(id: Id, v: unknown): void {
  if (id === "organizations.assistant-model") {
    assert.ok(!("error" in writeAssistantDefault({ assistant: v })));
    return;
  }
  const now = { ...fromGet(), [id]: v };
  const r = writeBatonSettings({
    messagesMax: now["organizations.messages-max"],
    photos: {
      enabled: now["organizations.photos"],
      perMessage: now["organizations.photos-per-message"],
      maxBytes: now["organizations.photo-mb"],
      perConversation: now["organizations.photos-per-conversation"],
    },
    files: { maxBytes: now["organizations.file-mb"] },
  });
  assert.ok(!("error" in r), JSON.stringify(r));
}

/** Write the file by hand: the document as it is, `key` (dotted) set to `v`. */
function byHand(key: string, v: unknown): void {
  const doc = JSON.parse(readFileSync(FILE(), "utf8")) as Record<string, unknown>;
  const parts = key.split(".");
  let at: Record<string, unknown> = doc;
  for (const p of parts.slice(0, -1)) at = (at[p] ??= {}) as Record<string, unknown>;
  at[parts[parts.length - 1]!] = v;
  writeFileSync(FILE(), JSON.stringify(doc));
}

describe("the baton store's read point follows every write", () => {
  test("the store's settings are the read point's, its owner the read point's module", () => {
    assert.equal((STORES.baton as Store).owner, "server/baton-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(batonInForce()).sort());
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(samples(d)))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        assert.deepEqual(reads(id), all(b), "after the second save");
        byHand(d.key, a);
        assert.deepEqual(reads(id), all(a), "after the hand edit");
        assert.deepEqual(batonInForce()[id], { value: a, why: "stored", stored: a });
      });
});

describe("the baton store's read point says what is stored and why", () => {
  test("each field on its own: a bad value is that field's default, the others stay stored", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, messagesMax: 45, photos: { enabled: false, perMessage: 9, maxBytes: 3 * MB + 1, perConversation: 7 }, files: { maxBytes: 2 * MB }, assistant: { model: "no slash" } }));
    const b = batonInForce();
    const say = (id: Id) => [b[id].why, b[id].value];
    assert.deepEqual(say("organizations.messages-max"), ["stored", 45]);
    assert.deepEqual(say("organizations.photos"), ["stored", false]);
    assert.deepEqual(say("organizations.photos-per-message"), ["default", 4], "9 is past its rule");
    assert.deepEqual(say("organizations.photo-mb"), ["default", 5 * MB], "not a whole number of MB");
    assert.deepEqual(say("organizations.photos-per-conversation"), ["stored", 7]);
    assert.deepEqual(say("organizations.file-mb"), ["stored", 2 * MB]);
    assert.deepEqual(b["organizations.assistant-model"], { value: null, why: "stored", stored: null }, "a pick not written as provider/model reads as none, as before");
  });

  test("a file that isn't JSON, or none, is every default", () => {
    for (const write of [() => writeFileSync(FILE(), "not json"), () => rmSync(FILE(), { force: true })]) {
      write();
      for (const d of SETTINGS) assert.deepEqual(batonInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
      assert.deepEqual(fromGet(), Object.fromEntries(SETTINGS.map((d) => [d.id, d.default])));
    }
  });

  test("the hand edit goes where the declaration keeps it", () => {
    save("organizations.photo-mb", 7 * MB);
    assert.equal(valueAt(JSON.parse(readFileSync(FILE(), "utf8")), "photos.maxBytes"), 7 * MB);
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/baton-settings.ts";
/** The read point's functions. */
const READ_POINT = ["batonInForce", "batonValues", "readBatonSettings"];
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/project-assistant-routes.ts": "the row's own GET /api/baton/settings, the owner card's view of the default, and the default's save route (it compares the old one to adopt picks once)",
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the default as the screen does",
};
/** Only the row's read takes the whole file's shape. */
const GET_ONLY = ["server/project-assistant-routes.ts"];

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

describe("the baton store has one read point", () => {
  test("only the owner names the file (and the store's declaration, which says where it is kept)", () => {
    const naming = sources.filter((f) => f.path !== OWNER && f.path !== "shared/settings/stores.ts" && /baton-settings\.json/.test(f.text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, ""))).map((f) => f.path);
    assert.deepEqual(naming, [], "read Settings → Hand-off defaults' file through server/baton-settings.ts batonInForce");
  });

  test("every caller of the read point is a place a declaration names, the row's read, or show-only", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf("server/baton-settings", READ_POINT);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows a hand-off default is one of its places: add it to the follower's by");
    // The scan finds what it should: every consumer moved onto it, and both show-only modules still call it.
    for (const m of ["server/baton.ts", "server/baton-files.ts", "server/baton-images.ts", "server/baton-loadout.ts", "server/org-routes.ts", "server/project-assistant.ts", "server/project-assistant-loadout.ts", "server/project-assistant-store.ts", ...Object.keys(SHOW_ONLY)])
      assert.ok(callers.includes(m), `${m} calls the read point`);
  });

  test("the file's whole shape (readBatonSettings) is the row's read alone", () => {
    assert.deepEqual(importersOf("server/baton-settings", ["readBatonSettings"]), GET_ONLY);
  });
});
