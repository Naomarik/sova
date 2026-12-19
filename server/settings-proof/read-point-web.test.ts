// Sova's own settings file (the `web` store, <state root>/settings.json), one read point (rule R3, the template of
// server/settings-proof/read-point-align.test.ts): each of its settings' value in force (Adversarial review,
// Antigravity (Google), Chat homes) comes from server/web-settings.ts webInForce, and the screen's GET
// (readWebSettings), reviewInForce, antigravityOn and chatHomesOn answer through it. Generated from the declarations
// (every setting kept in the store, every ordered pair of its values): save A through the owner's writer, read; save B,
// read; rewrite the file by hand, in place, keeping its time, size and inode, read. Each step reads the read point, the
// GET, the setting's own reader that its places call and, for Chat homes, the place a new chat is made in: an answer
// cached anywhere on those paths fails at the second save or the hand edit. Then what is stored and why (the old key,
// another version, no JSON), and a scan over every form of import: only the owner opens the file (each other module
// that names it, with why), only the row's GET calls the whole store's read, and every caller of the read point, or of
// the chat homes place that hands the switch on, is a place a declaration names or show-only, and each setting a
// caller reads through the read point (each reader it calls, by the setting that reader answers;
// read-point-picks.test.helper.ts) is one it is a place of, or one it only shows. This replaces the
// store's rows in server/settings-readers.test.ts (READ_POINTS there).
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { stateRoot } from "../state-root";
import { antigravityOn, chatHomesOn, readWebSettings, reviewInForce, webInForce, writeWebSettings, type WebInForce } from "../web-settings";
import { newChatPlacer } from "../chat-homes/place";
import { importsOf } from "./imports.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";
import { readsThrough, usesOf, type Use } from "./read-point-picks.test.helper";

type Id = keyof WebInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "web");
const FILE = () => join(stateRoot(), "settings.json");
/** Each setting: the body its row saves, and how the GET and the setting's own reader answer it. */
const ROW: Record<Id, { body: (v: boolean) => unknown; get: () => unknown; own: Record<string, () => unknown> }> = {
  "alignment.review": { body: (v) => ({ alignment: { review: v } }), get: () => readWebSettings().alignment.review, own: { reviewInForce: () => reviewInForce().value } },
  "experimental.antigravity": { body: (v) => ({ experimental: { antigravity: v } }), get: () => readWebSettings().experimental.antigravity, own: { antigravityOn } },
  "general.chat-homes": {
    body: (v) => ({ storage: { chatHomes: v } }),
    get: () => readWebSettings().storage.chatHomes,
    // A new chat (a fork) is given a home of its own while the switch is on.
    own: { chatHomesOn, "a new chat's place": () => newChatPlacer() !== undefined },
  },
};
const KEY = Object.fromEntries(SETTINGS.map((d) => [d.id, d.key])) as Record<Id, string>;

function reads(id: Id): Record<string, unknown> {
  return { webInForce: webInForce()[id].value, "GET /api/settings": ROW[id].get(), ...Object.fromEntries(Object.entries(ROW[id].own).map(([k, f]) => [k, f()])) };
}
const all = (id: Id, v: unknown) => Object.fromEntries(Object.keys(reads(id)).map((k) => [k, v]));
const save = (id: Id, v: boolean) => assert.ok(!("error" in writeWebSettings(ROW[id].body(v))), `${id}: save ${v}`);

describe("the web store's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.web as Store).owner, "server/web-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(ROW).sort(), "a new setting of this file needs its field in webInForce and ROW here");
    for (const d of SETTINGS) assert.equal(d.kind, "switch", d.id);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs([false, true]))
      test(`${d.id}: save ${a}, save ${b}, edit by hand back to ${a}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(id, a), "after the first save");
        save(id, b);
        const edited = handEdit(FILE(), (doc) => setAt(doc, KEY[id], a), () => reads(id));
        assert.deepEqual(edited.before, all(id, b), "after the second save");
        assert.deepEqual(edited.after, all(id, a), "after the hand edit");
        assert.deepEqual(webInForce()[id], { value: a, why: "stored", stored: a });
      });
});

describe("the web store's read point says what is stored and why", () => {
  test("Adversarial review's older key counts until the new one is there", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { adversarialReview: true } }));
    assert.deepEqual(webInForce()["alignment.review"], { value: true, why: "stored", stored: true });
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { adversarialReview: true }, alignment: { review: false } }));
    assert.deepEqual(webInForce()["alignment.review"], { value: false, why: "stored", stored: false });
  });

  test("a value of the wrong type, a document of another version, or none, is each setting's default", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { antigravity: "yes" }, storage: { chatHomes: 0 } }));
    assert.deepEqual(webInForce()["experimental.antigravity"], { value: false, why: "default", stored: undefined });
    assert.deepEqual(webInForce()["general.chat-homes"], { value: true, why: "default", stored: undefined });
    writeFileSync(FILE(), JSON.stringify({ version: 2, alignment: { review: true }, experimental: { antigravity: true }, storage: { chatHomes: false } }));
    for (const d of SETTINGS) assert.deepEqual(webInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    writeFileSync(FILE(), "not json");
    for (const d of SETTINGS) assert.deepEqual(webInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    const got = readWebSettings();
    assert.deepEqual([got.alignment.review, got.experimental.antigravity, got.storage.chatHomes], [false, false, true], "the GET answers the defaults");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const OWNER = "server/web-settings.ts";
/** The read point's functions. readWebSettings is the row's GET, held to it below. */
const READ_POINT = ["webInForce", "readWebSettings", "reviewInForce", "antigravityOn", "chatHomesOn"];
const ANY = ["WebInForce"];
/** Modules that may take more from the owner, the names, and why. */
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/app.ts": { names: ["writeWebSettings"], why: "the row's own PUT" },
  "server/sova-settings.ts": { names: ["writeWebSettings"], why: "a Create chat's settings card saves a switch through the row's PUT" },
};
/**
 * Product modules that take Sova's state root and name a settings.json outside the owner, and why. Neither reads a
 * declared setting of this file: process-priority and the Create card read `workerNice` (Worker priority, a Create chat
 * card's setting with no screen), which no declaration names yet.
 */
const OPENS_FILE: Record<string, string> = {
  "server/process-priority.ts": "readWorkerNice reads workerNice, an undeclared key of this file (reported)",
  "server/sova-settings.ts": "the Create chat card's Worker priority reads and merges workerNice, an undeclared key of this file (reported)",
  "server/voice/install.ts": "names <state root>/voice/settings.json, the voice store's own file, not this one",
};
/** Callers that only show or save the settings, the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[]; why: string }> = {
  "server/sova-settings.ts": { shows: ["alignment.review"], why: "a Create chat's settings card reads and writes the switch as the screen does" },
};
/**
 * Each function of the read point and the settings one use of its answer reads (read-point-picks.test.helper.ts
 * usesOf): webInForce by id (whole, every setting); each setting's own reader its setting, whatever it takes off the
 * answer. readWebSettings is the row's GET, held to its one call there by its own test below.
 */
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  webInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field)),
  readWebSettings: () => [],
  reviewInForce: () => ["alignment.review"],
  antigravityOn: () => ["experimental.antigravity"],
  chatHomesOn: () => ["general.chat-homes"],
};
/** A module that hands one switch on through readers of its own, the setting, and the readers. */
const RELAYS = [{ module: "server/chat-homes/place", setting: "general.chat-homes", names: ["newChatPlace", "createNewChatFile", "newChatPlacer"] }] as const;

const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const placesOfId = (id: string) => new Set(placesOf(SETTINGS.find((d) => d.id === id)!).flatMap((p) => p.by ?? []));

describe("the web store has one read point", () => {
  test("only the owner reaches the owner's readers; every other name taken is the row's PUT or a type", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: OWNER_ALLOWED }), [], "read Sova's settings file through server/web-settings.ts webInForce");
    for (const m of Object.keys(OWNER_ALLOWED)) assert.ok(importersOf(sources, "server/web-settings", OWNER_ALLOWED[m]!.names).includes(m), `${m} still takes them`);
  });

  test("only the owner opens the file", () => {
    // A module that takes Sova's state root (by any name) and names a settings.json: this file, unless it says otherwise.
    const opens = sources
      .filter((f) => f.path !== OWNER && f.found.some((i) => /(^|\/)state-root$/.test(i.from) && i.names.some((n) => n === "stateRoot" || n === "*")) && /["'`/]settings\.json["'`]/.test(f.text))
      .map((f) => f.path)
      .sort();
    assert.deepEqual(opens.filter((m) => !OPENS_FILE[m]), [], "only server/web-settings.ts opens Sova's settings.json");
    for (const m of Object.keys(OPENS_FILE)) assert.ok(opens.includes(m), `${m} still opens it`);
  });

  test("the store's whole read is the row's GET only", () => {
    assert.deepEqual(importersOf(sources, "server/web-settings", ["readWebSettings"]), ["server/app.ts"], "read one setting through webInForce or its own reader, never the screen's whole read");
    const app = sources.find((f) => f.path === "server/app.ts")!.text;
    assert.equal((app.match(/\breadWebSettings\(/g) ?? []).length, 1, "server/app.ts calls readWebSettings once, in GET /api/settings");
    assert.match(app, /app\.get\("\/api\/settings", \(c\) => c\.json\(readWebSettings\(\)\)\)/);
  });

  test("every caller of the read point is a place a declaration names, or show-only; a relay's callers are its setting's places", () => {
    const callers = importersOf(sources, "server/web-settings", READ_POINT.filter((n) => n !== "readWebSettings")).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows a setting of this file is one of its places: add it to the follower's by");
    for (const m of ["server/chat-manager.ts", "server/models.ts", "server/harness/pi/antigravity.ts", "server/antigravity/status.ts", "server/chat-homes/place.ts", "server/app.ts", ...Object.keys(SHOW_ONLY)])
      assert.ok(callers.includes(m), `${m} calls the read point`);
    for (const r of RELAYS) {
      const places = placesOfId(r.setting);
      assert.ok(places.has(`${r.module}.ts`), `${r.module} is a place of ${r.setting}`);
      const relayed = importersOf(sources, r.module, r.names);
      assert.deepEqual(relayed.filter((m) => !places.has(m)), [], `a module that makes a chat through ${r.module} follows ${r.setting}: add it to its places`);
      assert.ok(relayed.length >= 3, `the scan finds the relay's callers: ${relayed.join(", ")}`);
    }
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const callers = importersOf(sources, "server/web-settings", READ_POINT).filter((m) => m !== OWNER);
    const stray = callers.flatMap((m) => {
      const src = sources.find((f) => f.path === m)!;
      return readsThrough(src.text, READERS, src.found.filter((i) => i.from === "server/web-settings").flatMap((i) => i.names))
        .filter((id) => !SHOW_ONLY[m]?.shows.includes(id) && !placesOfId(id).has(m))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads a setting of this file is one of that setting's places (or shows it, SHOW_ONLY)");
  });

  test("the reads scan sees each form", () => {
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
    // A snippet takes the readers it names.
    const r = (text: string) => readsThrough(text, READERS, READ_POINT.filter((n) => text.includes(n)));
    assert.deepEqual(r("if (antigravityOn()) x();"), ["experimental.antigravity"]);
    assert.deepEqual(r("const on = chatHomesOn() && antigravityOn();"), ["experimental.antigravity", "general.chat-homes"]);
    assert.deepEqual(r('const v = webInForce()["general.chat-homes"].value;'), ["general.chat-homes"]);
    assert.deepEqual(r("const all = webInForce();"), ALL().sort());
    assert.deepEqual(r("const r = reviewInForce().value;"), ["alignment.review"]);
    assert.deepEqual(readsThrough("if (homes()) x();", READERS, ["chatHomesOn"]), ["general.chat-homes"], "renamed on import (homes): its setting");
    assert.deepEqual(usesOf("x.chatHomesOn()", "chatHomesOn"), [], "another object's method is not the owner's");
  });

  test("the scan reads a destructured dynamic import as taking the whole module", () => {
    assert.deepEqual(importsOf('const { antigravityOn } = await import("./web-settings");'), [{ spec: "./web-settings", names: ["*"] }]);
  });
});
