// Settings → Voice (`voice-settings` store, <voice dir>/settings.json), one read point (rule R3, the template of
// read-point-session-titles.test.ts): voice.model and voice.device-settings in force come from
// server/voice/settings.ts voiceSettingsInForce, read afresh at every call, and the owner's readers
// (readSettings, activeModelId, decodeFor, updateSettings) answer through the same whole-file read.
// Time (R6): 1-3 s fresh; the generated cases import the server voice owner (server/voice/settings.ts and its module
// graph) and write/read the settings file per case; the assertions are a small part. Generated per
// setting: save A through the owner's writer (writeSettings), read; save B, read; rewrite the file by hand, in place,
// keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the hand
// edit. Then what is stored and why: a missing or malformed file holds the defaults (the default model, no device
// settings); a valid file stores the catalog model it names and a devices key as its normalized map; each file as the
// argument. Then the scans: only the owner opens <voice dir>/settings.json, callers are declared places or named
// non-readers, and each setting a caller reads is one it is a place of.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { VOICE_MODEL_IDS } from "../../shared/settings/voice";
import {
  activeModelId,
  decodeFor,
  normalizeDecode,
  readSettings,
  voiceSettingsInForce,
  writeSettings,
  type DeviceRecord,
  type VoiceSettingsFile,
  type VoiceSettingsInForce,
} from "../voice/settings";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof VoiceSettingsInForce;
const ID_MODEL = "voice.model";
const ID_DEVICES = "voice.device-settings";
const IDS = [ID_MODEL, ID_DEVICES] as const;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "voice-settings");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-voice-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileOf = (dir: string) => join(dir, "voice", "settings.json");
const MODEL_A = VOICE_MODEL_IDS[0];
const MODEL_B = VOICE_MODEL_IDS[1];
const DEVICE_A: Record<string, DeviceRecord> = {
  "0123abcd-ef": {
    label: "Phone",
    app: true,
    lastSeenAt: 5,
    perModel: {
      [MODEL_A]: { settings: normalizeDecode({ beamSize: 4, prompt: "none" }), source: "chosen", updatedAt: 1, previous: null },
    },
  },
};
const MODEL_VALUES = [MODEL_A, MODEL_B];
const DEVICE_VALUES: Record<string, DeviceRecord>[] = [{}, DEVICE_A];

/** Save the whole file through the owner's writer (writeSettings). */
function save(dir: string, doc: VoiceSettingsFile): void {
  writeSettings(fileOf(dir), doc);
}

/** Each way a setting is read: the read point and the owner's readers. */
function reads(dir: string, id: Id) {
  const p = voiceSettingsInForce(fileOf(dir))[id];
  const file = readSettings(fileOf(dir));
  return id === ID_MODEL
    ? {
        voiceSettingsInForce: { value: p.value, why: p.why, stored: p.stored },
        activeModelId: activeModelId(fileOf(dir)),
        "readSettings (the owner's read)": file.activeModel ?? null,
      }
    : {
        voiceSettingsInForce: { value: p.value, why: p.why, stored: p.stored },
        "readSettings (the owner's read)": file.devices,
        "decodeFor (a device's decoding)": decodeFor(file, "0123abcd-ef", MODEL_A).settings,
      };
}
const all = (id: Id, v: unknown) =>
  id === ID_MODEL
    ? { voiceSettingsInForce: { value: v, why: "stored", stored: v }, activeModelId: v, "readSettings (the owner's read)": v }
    : { voiceSettingsInForce: { value: v, why: "stored", stored: v }, "readSettings (the owner's read)": v, "decodeFor (a device's decoding)": decodeFor({ version: 1, models: {}, devices: v as Record<string, DeviceRecord> }, "0123abcd-ef", MODEL_A).settings };

const docOf = (id: Id, v: unknown): VoiceSettingsFile =>
  id === ID_MODEL ? { version: 1, activeModel: v as string, models: {}, devices: {} } : { version: 1, activeModel: MODEL_A, models: {}, devices: v as Record<string, DeviceRecord> };

describe("voice settings' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in IDS", () => {
    assert.equal((STORES["voice-settings"] as Store).owner, "server/voice/settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort(), "a new voice-settings setting needs its field in voiceSettingsInForce and IDS here");
  });

  for (const id of IDS)
    for (const [a, b] of pairs((id === ID_MODEL ? MODEL_VALUES : DEVICE_VALUES) as unknown[]))
      test(`${id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back`, () => {
        const dir = freshDir();
        save(dir, docOf(id, a));
        assert.deepEqual(reads(dir, id), all(id, a), "after the first save");
        save(dir, docOf(id, b));
        writeFileSync(fileOf(dir), `${readFileSync(fileOf(dir), "utf8")}${" ".repeat(1024)}`);
        const edited = handEdit(fileOf(dir), (doc) => (id === ID_MODEL ? { ...doc, activeModel: a } : { ...doc, devices: a }), () => reads(dir, id));
        assert.deepEqual(edited.before, all(id, b), "after the second save");
        assert.deepEqual(edited.after, all(id, a), "after the hand edit");
      });
});

describe("voice settings' read point says what is stored and why", () => {
  test("missing and malformed files hold the defaults; a valid file stores its catalog model and its devices map", () => {
    const dir = freshDir();
    const modelDefault = { value: MODEL_A, why: "default", stored: undefined };
    const devicesDefault = { value: {}, why: "default", stored: undefined };
    assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_MODEL], modelDefault);
    assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_DEVICES], devicesDefault);
    assert.equal(activeModelId(fileOf(dir)), MODEL_A);
    assert.deepEqual(readSettings(fileOf(dir)), { version: 1, models: {}, devices: {} });
    mkdirSync(dirname(fileOf(dir)), { recursive: true });
    for (const text of ["not json", "{", "null", "[]", JSON.stringify({ version: 2, activeModel: MODEL_B, devices: {} })]) {
      writeFileSync(fileOf(dir), text);
      assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_MODEL], modelDefault, text);
      assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_DEVICES], devicesDefault, text);
      assert.equal(activeModelId(fileOf(dir)), MODEL_A, text);
    }
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, activeModel: MODEL_B }));
    assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_MODEL], { value: MODEL_B, why: "stored", stored: MODEL_B });
    assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_DEVICES], devicesDefault, "no devices key is the default");
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, activeModel: "not-a-model", devices: {} }));
    assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_MODEL], modelDefault, "a model not in the catalog reads as the default");
    assert.deepEqual(voiceSettingsInForce(fileOf(dir))[ID_DEVICES], { value: {}, why: "stored", stored: {} }, "a devices key is stored, an empty map too");
    writeFileSync(fileOf(dir), JSON.stringify({ version: 1, activeModel: MODEL_B, devices: DEVICE_A }));
    const both = voiceSettingsInForce(fileOf(dir));
    assert.deepEqual(both[ID_MODEL], { value: MODEL_B, why: "stored", stored: MODEL_B });
    assert.deepEqual(both[ID_DEVICES], { value: DEVICE_A, why: "stored", stored: DEVICE_A });
    assert.equal(activeModelId(fileOf(dir)), MODEL_B);
    assert.deepEqual(decodeFor(readSettings(fileOf(dir)), "0123abcd-ef", MODEL_A).settings.beamSize, 4);
  });

  test("each file is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    save(one, { version: 1, activeModel: MODEL_B, models: {}, devices: {} });
    assert.equal(voiceSettingsInForce(fileOf(one))[ID_MODEL].value, MODEL_B);
    assert.deepEqual(voiceSettingsInForce(fileOf(two))[ID_MODEL], { value: MODEL_A, why: "default", stored: undefined });
    save(two, { version: 1, models: {}, devices: DEVICE_A });
    assert.deepEqual(voiceSettingsInForce(fileOf(two))[ID_DEVICES].value, DEVICE_A);
    assert.deepEqual(voiceSettingsInForce(fileOf(one))[ID_DEVICES].value, {}, "another file's settings are its own");
    writeFileSync(fileOf(one), JSON.stringify({ version: 1, activeModel: MODEL_A }));
    assert.equal(voiceSettingsInForce(fileOf(one))[ID_MODEL].why, "stored", "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/voice/settings.ts";
const OWNER_MODULE = "server/voice/settings";
/** The read point and the owner's readers/writers built on the same whole-file read. */
const READ_POINT = ["voiceSettingsInForce", "readSettings", "activeModelId", "decodeFor", "updateSettings"];
/** What any module may take from the owner beside the read point: types, constants and the pure decode helpers. */
const ANY = ["DEFAULT_DECODE", "DeviceModelRecord", "VoiceSettingsFile", "decodeFields", "decodeKey", "validDeviceId", "hasSettingsFile", "writeSettings", "voiceSettingsFile", "VoiceSettingsInForce", "DeviceRecord", "ModelRecord"];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name settings.json outside the owner, and why none of them opens the voice file behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "server/voice/install.ts": "names its own <voice dir>/settings.json for the path helpers and the installer's active model; the active model reads through activeModelId",
  "shared/settings/voice.ts": "the screen's declarations, in their header",
};
/** Callers that take a name of the read side without reading voice settings. */
const NOT_READERS: Record<string, string> = {
  "server/voice/voice-devices-test-fixtures.ts": "the voice tests' fixture module, loaded by integration tests only; never run by Sova",
};
/** A caller whose read the scanner over-counts, and the settings it really reads. */
const READS_ONLY: Record<string, { reads: Id[]; why: string }> = {
  "server/voice/models.ts": { reads: [ID_MODEL], why: "reads the active model and model records and writes model records; it touches no device decoding settings" },
};
/** Helper readers of the voice file beside the owner: modules that hand out the active model through the owner's reader. */
const HELPER_READERS: { module: string; names: string[] }[] = [{ module: "server/voice/install", names: ["activeModel"] }];

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "voice-settings");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => [...new Set([...importersOf(sources, OWNER_MODULE, READ_POINT), ...HELPER_READERS.flatMap((r) => importersOf(sources, r.module, r.names))])].filter((m) => m !== OWNER).sort();
/** What each reader answers: the model reader the model; the whole-file reads both settings; activeModel reads the model. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  voiceSettingsInForce: (u) => ("whole" in u ? [...IDS] : IDS.filter((id) => id === u.field).length ? IDS.filter((id) => id === u.field) : [...IDS]),
  readSettings: () => IDS,
  activeModelId: () => [ID_MODEL],
  decodeFor: () => IDS,
  updateSettings: () => IDS,
  activeModel: () => [ID_MODEL],
};

describe("voice settings have one read point", () => {
  test("only the owner reaches the owner's readers or opens <voice dir>/settings.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read voice settings through server/voice/settings.ts voiceSettingsInForce or its readers");
    const name = /["'`](?:[^"'`\n]*\/)?settings\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && f.path.startsWith("server/voice/") || f.path === "shared/settings/voice.ts").filter((f) => f.path !== OWNER && name.test(f.text) && !f.path.startsWith("server/settings-proof")).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens the voice settings.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or a named non-reader", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !NOT_READERS[m]), [], "a module that follows voice settings is one of its places: add it to the follower's by");
    for (const m of ["server/voice/calibration.ts", "server/voice/install.ts", "server/voice/models.ts", "server/voice/service.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
    for (const r of HELPER_READERS) {
      assert.ok(sources.some((f) => f.path === `${r.module}.ts`), `${r.module} is still a helper reader`);
      assert.ok(importersOf(sources, r.module, r.names).some((m) => found.includes(m)), `${r.module}'s helper readers have callers the scan holds`);
    }
  });

  test("each setting a caller reads through the read point is one it is a place of", () => {
    const stray = callers()
      .filter((m) => !NOT_READERS[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE || HELPER_READERS.some((r) => r.module === i.from)).flatMap((i) => i.names);
        const read = [...new Set(readsThrough(src.text, READERS, taken))];
        const only = READS_ONLY[m];
        if (only) assert.ok(only.reads.every((id) => read.includes(id)), `${m}: its listed reads are among the scan's (${read.join(", ")})`);
        const ids = only ? only.reads : read;
        return ids
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads voice settings is one of its places");
  });
});
