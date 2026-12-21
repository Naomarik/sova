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
// Time (R6): 0.7-1.1 s fresh at load 21-30; four settings' pairs with hand edits and the source scan are the work.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { stateRoot } from "../state-root";
import { antigravityOn, chatHomesOn, readWebSettings, reviewInForce, webInForce, writeWebSettings, writeWorkerNice, type WebInForce } from "../web-settings";
import { installWorkerNice, readWorkerNice } from "../process-priority";
import { parseNice, workerNice } from "../../pi-config/extensions/subagents/priority.ts";
import { newChatPlacer } from "../chat-homes/place";
import { importsOf } from "./imports.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";
import { readsThrough, usesOf, type Use } from "./read-point-picks.test.helper";

type Id = keyof WebInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "web");
const FILE = () => join(stateRoot(), "settings.json");
/** Each setting: its values, the body its row saves (a switch), the GET where the wire carries it, and the setting's own readers. */
const ROW: Record<Id, { values: unknown[]; body?: (v: boolean) => unknown; get?: () => unknown; own: Record<string, () => unknown> }> = {
  "alignment.review": { values: [false, true], body: (v) => ({ alignment: { review: v } }), get: () => readWebSettings().alignment.review, own: { reviewInForce: () => reviewInForce().value } },
  "experimental.antigravity": { values: [false, true], body: (v) => ({ experimental: { antigravity: v } }), get: () => readWebSettings().experimental.antigravity, own: { antigravityOn } },
  "general.chat-homes": {
    values: [false, true],
    body: (v) => ({ storage: { chatHomes: v } }),
    get: () => readWebSettings().storage.chatHomes,
    // A new chat (a fork) is given a home of its own while the switch is on.
    own: { chatHomesOn, "a new chat's place": () => newChatPlacer() !== undefined },
  },
  "general.worker-priority": {
    values: [0, 19],
    // The workers' own reads: the niceness a worker's start takes (the subagents extension's hook) and the tool commands' line.
    own: { readWorkerNice: () => readWorkerNice({}), "the hook a worker starts at": () => (installWorkerNice(), workerNice()) },
  },
};
const KEY = Object.fromEntries(SETTINGS.map((d) => [d.id, d.key])) as Record<Id, string>;

function reads(id: Id): Record<string, unknown> {
  return {
    webInForce: webInForce()[id].value,
    ...(ROW[id].get ? { "GET /api/settings": ROW[id].get!() } : {}),
    ...Object.fromEntries(Object.entries(ROW[id].own).map(([k, f]) => [k, f()])),
  };
}
const all = (id: Id, v: unknown) => Object.fromEntries(Object.keys(reads(id)).map((k) => [k, v]));
const save = (id: Id, v: unknown) => {
  if (id === "general.worker-priority") return writeWorkerNice(v as number);
  assert.ok(!("error" in writeWebSettings(ROW[id].body!(v as boolean))), `${id}: save ${String(v)}`);
};

describe("the web store's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.web as Store).owner, "server/web-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(ROW).sort(), "a new setting of this file needs its field in webInForce and ROW here");
    for (const d of SETTINGS) assert.equal(d.kind, d.id === "general.worker-priority" ? "number" : "switch", d.id);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(ROW[d.id as Id].values))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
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

  test("Worker priority: SOVA_WORKER_NICE overrides the file while it is usable, the stored value kept; the worker's hook reads it", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, workerNice: 7 }));
    assert.deepEqual(webInForce()["general.worker-priority"], { value: 7, why: "stored", stored: 7 });
    assert.equal(readWorkerNice({}), 7);
    assert.deepEqual(webInForce({ SOVA_WORKER_NICE: "3" })["general.worker-priority"], { value: 3, why: "overridden", stored: 7, from: "SOVA_WORKER_NICE" });
    assert.deepEqual(webInForce({ SOVA_WORKER_NICE: "0" })["general.worker-priority"], { value: 0, why: "overridden", stored: 7, from: "SOVA_WORKER_NICE" }, "0 turns the lowering off and is still a usable value");
    for (const bad of ["99", "-1", "2.5", "nope", "", "  "]) assert.deepEqual(webInForce({ SOVA_WORKER_NICE: bad })["general.worker-priority"], { value: 7, why: "stored", stored: 7 }, `an unusable variable (${JSON.stringify(bad)}) overrides nothing`);
    const saved = process.env.SOVA_WORKER_NICE;
    process.env.SOVA_WORKER_NICE = "4";
    try {
      installWorkerNice();
      assert.equal(workerNice(), 4, "the worker's start reads the variable in force");
      assert.equal(readWorkerNice(), 4);
    } finally {
      if (saved === undefined) delete process.env.SOVA_WORKER_NICE;
      else process.env.SOVA_WORKER_NICE = saved;
    }
    assert.equal(workerNice(), 7, "without the variable the stored value stands");
    writeFileSync(FILE(), JSON.stringify({ version: 1, workerNice: 20 }));
    assert.deepEqual(webInForce()["general.worker-priority"], { value: 10, why: "default", stored: undefined }, "a stored value the parse refuses is the default");
  });
});

describe("Worker priority keeps its old reading and writing (desk W1, W2)", () => {
  test("W1: a saved workerNice reads as before whatever the file's version: {workerNice:5} reads 5; zero combinations differ", () => {
    /** The old readWorkerNice: SOVA_WORKER_NICE first, else parseNice of the object's workerNice whatever else the file held, else 10. */
    const before = (text: string, env: NodeJS.ProcessEnv): number => {
      const fromEnv = parseNice(env.SOVA_WORKER_NICE);
      if (fromEnv !== undefined) return fromEnv;
      try {
        const data = JSON.parse(text) as Record<string, unknown> | null;
        return parseNice(data?.workerNice) ?? 10;
      } catch {
        return 10;
      }
    };
    const niceValues: unknown[] = [undefined, 0, 5, 10, 19, "0", "5", " 7 ", "19", "99", "-1", "2.5", "nope", "", "  ", 20, -1, 2.5, null, true, [5], { a: 1 }];
    const files: string[] = [];
    for (const version of [undefined, 1, 2, "1", null])
      for (const nice of niceValues) {
        const doc: Record<string, unknown> = { experimental: { antigravity: false } };
        if (version !== undefined) doc.version = version;
        if (nice !== undefined) doc.workerNice = nice;
        files.push(JSON.stringify(doc));
      }
    files.push(JSON.stringify({ workerNice: 5 }), "not json", "null", "[]", "3", '"x"', "");
    const envs: NodeJS.ProcessEnv[] = [{}, ...["0", "4", "5", "19", " 7 ", "99", "-1", "2.5", "x", ""].map((v) => ({ SOVA_WORKER_NICE: v }))];
    let checked = 0;
    for (const text of files) {
      writeFileSync(FILE(), text);
      for (const env of envs) {
        const want = before(text, env);
        const got = webInForce(env)["general.worker-priority"].value;
        assert.equal(got, want, `webInForce over ${text} env ${JSON.stringify(env)}`);
        assert.equal(readWorkerNice(env), want, `readWorkerNice over ${text} env ${JSON.stringify(env)}`);
        checked++;
      }
    }
    assert.ok(checked >= 500, `checked ${checked} combinations`);
    writeFileSync(FILE(), JSON.stringify({ workerNice: 5 }));
    assert.deepEqual(webInForce()["general.worker-priority"], { value: 5, why: "stored", stored: 5 }, "a version-less saved workerNice reads 5");
  });

  test("W2: writeWorkerNice writes only workerNice and keeps the file's shape: no version stamped, no other key switched on", () => {
    writeFileSync(FILE(), JSON.stringify({ experimental: { antigravity: true }, workerNice: 5, extra: { keep: 1 } }));
    assert.equal(webInForce()["experimental.antigravity"].value, false, "without version 1 the other key does not count yet");
    assert.deepEqual(webInForce()["general.worker-priority"], { value: 5, why: "stored", stored: 5 });
    writeWorkerNice(7);
    const after = JSON.parse(readFileSync(FILE(), "utf8")) as Record<string, unknown>;
    assert.deepEqual(after, { experimental: { antigravity: true }, workerNice: 7, extra: { keep: 1 } }, "only workerNice changes; no version is added");
    assert.equal("version" in after, false, "a version-less file stays version-less");
    assert.equal(webInForce()["experimental.antigravity"].value, false, "the other key is still not switched on by the save");
    assert.deepEqual(webInForce()["general.worker-priority"], { value: 7, why: "stored", stored: 7 });
    writeFileSync(FILE(), JSON.stringify({ version: 1, workerNice: 5, other: true }));
    writeWorkerNice(6);
    assert.deepEqual(JSON.parse(readFileSync(FILE(), "utf8")), { version: 1, workerNice: 6, other: true }, "a version 1 file keeps its version and keys");
    writeFileSync(FILE(), JSON.stringify({ version: 2, workerNice: 5 }));
    writeWorkerNice(4);
    assert.deepEqual(JSON.parse(readFileSync(FILE(), "utf8")), { version: 2, workerNice: 4 }, "another version is kept as it was, never restamped");
    rmSync(FILE(), { force: true });
    writeWorkerNice(9);
    assert.deepEqual(JSON.parse(readFileSync(FILE(), "utf8")), { workerNice: 9 }, "a new file holds only the key, no version");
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
  "server/sova-settings.ts": { names: ["writeWebSettings", "writeWorkerNice"], why: "a Create chat's settings card saves a switch through the row's PUT, and Worker priority through the owner's writer (the workers.priority card)" },
};
/**
 * Product modules that take Sova's state root and name a settings.json outside the owner, and why. Neither reads a
 * declared setting of this file: process-priority and the Create card read `workerNice` (Worker priority, a Create chat
 * card's setting with no screen), which no declaration names yet.
 */
const OPENS_FILE: Record<string, string> = {
  "server/sova-settings.ts": "the Create chat's other cards name and merge settings.json (its model defaults); Worker priority's read and write go through the owner's read point and writer",
  "server/voice/install.ts": "names <state root>/voice/settings.json, the voice store's own file, not this one",
};
/** Callers that only show or save the settings, the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: Id[]; why: string }> = {
  "server/sova-settings.ts": { shows: ["alignment.review", "general.worker-priority"], why: "a Create chat's settings card reads and writes these as the screen does (Worker priority through the owner writer)" },
};
/**
 * Each function of the read point and the settings one use of its answer reads (read-point-picks.test.helper.ts
 * usesOf): webInForce by id (whole, every setting); each setting's own reader its setting, whatever it takes off the
 * answer. readWebSettings is the row's GET, held to its one call there by its own test below.
 */
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  webInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field).length ? ALL().filter((id) => id === u.field) : ALL()),
  readWebSettings: () => [],
  reviewInForce: () => ["alignment.review"],
  antigravityOn: () => ["experimental.antigravity"],
  chatHomesOn: () => ["general.chat-homes"],
};
/** A module that hands one setting on through readers of its own, the setting, the readers, and how many callers it has. */
const RELAYS = [
  { module: "server/chat-homes/place", setting: "general.chat-homes", names: ["newChatPlace", "createNewChatFile", "newChatPlacer"], min: 3 },
  { module: "server/process-priority", setting: "general.worker-priority", names: ["readWorkerNice"], min: 2 },
] as const;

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
      assert.ok(relayed.length >= r.min, `the scan finds the relay's callers: ${relayed.join(", ")}`);
    }
    // The four places Worker priority declares: its own reader and hook, the two callers that hand it a worker, and the extension's hook reader.
    const workerPlaces = placesOfId("general.worker-priority");
    for (const m of ["server/process-priority.ts", "server/chat-host.ts", "server/chat-handle.ts", "pi-config/extensions/subagents/priority.ts"]) assert.ok(workerPlaces.has(m), `${m} is a place of general.worker-priority`);
    assert.ok(callers.includes("server/process-priority.ts"), "server/process-priority.ts reads webInForce");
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
    assert.deepEqual(r('const { "general.chat-homes": homes = false } = webInForce();'), ["general.chat-homes"], "a destructuring with a quoted id and a default reads that setting");
    assert.deepEqual(r('const { "general.chat-homes": homes } = webInForce();'), ["general.chat-homes"], "a destructuring with a quoted id reads that setting");
    assert.deepEqual(r("const a = webInForce; const b = webInForce();"), ALL().sort(), "an alias made in the module beside a real call reads the whole answer");
    assert.deepEqual(r("const all = webInForce();"), ALL().sort());
    assert.deepEqual(r("const r = reviewInForce().value;"), ["alignment.review"]);
    assert.deepEqual(readsThrough("if (homes()) x();", READERS, ["chatHomesOn"]), ["general.chat-homes"], "renamed on import (homes): its setting");
    assert.deepEqual(usesOf("x.chatHomesOn()", "chatHomesOn"), [], "another object's method is not the owner's");
  });

  test("the scan reads a destructured dynamic import as taking the whole module", () => {
    assert.deepEqual(importsOf('const { antigravityOn } = await import("./web-settings");'), [{ spec: "./web-settings", names: ["*"] }]);
  });
});
