// Settings → Voice (`voice-settings` store, <state root>/voice/settings.json), one read point (rule R3, the template of
// read-point-session-titles.test.ts): each of its two settings' value in force comes from server/voice/settings.ts
// voiceSettingsInForce, read afresh at every call, and the host's consumers (activeModelId, the service's status and
// dictation, the calibrator, the model catalog's self-test records) read through it; readSettings is rebuilt on the
// same whole-document parse. Generated per setting: save A through the owner's writer (updateSettings), read; save B,
// read; rewrite the file by hand, in place, keeping its time, size and inode, read. A cached answer anywhere on the
// path fails at the second save or the hand edit. Then what is stored and why: a missing, unreadable, other-version
// or non-object file holds nothing (the defaults); each invalid device id or model is dropped by the owner's parse; a
// custom file is read as the argument. Then the scans: only the owner names the store's file as its owner (the
// installer's voicePaths names the same name, as today), every other module imports the read point (plus the owner's
// writer and pure helpers named below with why), never a reader copy.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { activeModelId, parseSettings, readSettings, updateSettings, voiceSettingsFile, voiceSettingsInForce, type VoiceSettingsFile } from "../voice/settings";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "voice-settings");
const IDS = ["voice.model", "voice.device-settings"] as const;
type Id = (typeof IDS)[number];
const KEY: Record<Id, string> = { "voice.model": "activeModel", "voice.device-settings": "devices" };
const DEFAULT_MODEL = "ggml-large-v3-turbo-q5_0";
const MODEL = "ggml-large-v3-turbo-q8_0";

type Devices = VoiceSettingsFile["devices"];
const devices = (label: string, app: boolean, lastSeenAt: number): Devices => ({
  "0123abcd-ef": { label, app, lastSeenAt, perModel: {} },
});
const VALUES: Record<Id, unknown[]> = {
  "voice.model": [MODEL, "ggml-large-v3-q5_0"],
  "voice.device-settings": [devices("Phone", true, 5), devices("Laptop", false, 9)],
};

const file = () => voiceSettingsFile();
/** Save through the owner's writer: the whole document with one field changed. */
function save(id: Id, v: unknown): void {
  updateSettings(file(), (s) => {
    if (id === "voice.model") s.activeModel = v as string;
    else s.devices = v as Devices;
  });
}

/** Each way the setting is read: the read point and the owner's whole read (and the model's in-force helper). */
function reads(id: Id) {
  const p = voiceSettingsInForce()[id];
  const whole = readSettings(file());
  return id === "voice.model"
    ? { readPoint: { value: p.value, why: p.why, stored: p.stored }, activeModelId: activeModelId(file()), whole: whole.activeModel ?? DEFAULT_MODEL }
    : { readPoint: { value: p.value, why: p.why, stored: p.stored }, whole: whole.devices };
}

describe("voice settings' read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in KEY", () => {
    assert.equal((STORES["voice-settings"] as Store).owner, "server/voice/settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort(), "a new voice-settings setting needs its field in voiceSettingsInForce and KEY here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(VALUES[d.id as Id]))
      test(`${d.id}: save A, save B, edit by hand back to A`, () => {
        const id = d.id as Id;
        rmSync(file(), { force: true });
        save(id, a);
        const all = (v: unknown) =>
          id === "voice.model"
            ? { readPoint: { value: v, why: "stored", stored: v }, activeModelId: v, whole: v }
            : { readPoint: { value: v, why: "stored", stored: v }, whole: v };
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        // Room for the hand edit: the owner writes indented JSON, the edit is compact.
        writeFileSync(file(), `${readFileSync(file(), "utf8")}${" ".repeat(128)}`);
        const edited = handEdit(file(), (doc) => setAt(doc, KEY[id], a), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
      });

  test("the read point drives a dictation's values: the model and the device's saved settings change on the next read", () => {
    rmSync(file(), { force: true });
    save("voice.model", MODEL);
    save("voice.device-settings", devices("Phone", true, 5));
    const now = voiceSettingsInForce();
    assert.equal(now["voice.model"].value, MODEL);
    assert.deepEqual(Object.keys(now["voice.device-settings"].value as object), ["0123abcd-ef"]);
    save("voice.model", DEFAULT_MODEL);
    assert.equal(voiceSettingsInForce()["voice.model"].value, DEFAULT_MODEL, "the next read sees the new model");
  });
});

describe("voice settings' read point says what is stored and why", () => {
  test("missing, unreadable, non-object and another version hold nothing; the owner's parse drops bad devices and models", () => {
    rmSync(file(), { force: true });
    const empty = { value: {}, why: "default", stored: undefined };
    assert.deepEqual(voiceSettingsInForce(), {
      "voice.model": { value: DEFAULT_MODEL, why: "default", stored: undefined },
      "voice.device-settings": empty,
    });
    assert.equal(activeModelId(file()), DEFAULT_MODEL);
    assert.deepEqual(readSettings(file()), { version: 1, models: {}, devices: {} });
    for (const text of ["not json", "", "null", "[]", '"x"', JSON.stringify({ version: 2, activeModel: MODEL, devices: devices("Phone", true, 5) })]) {
      writeFileSync(file(), text);
      assert.deepEqual(voiceSettingsInForce()["voice.model"], { value: DEFAULT_MODEL, why: "default", stored: undefined }, text);
      assert.deepEqual(voiceSettingsInForce()["voice.device-settings"], empty, text);
    }
    writeFileSync(file(), JSON.stringify({ version: 1, activeModel: "not-a-model", devices: { "bad id!": { label: "x", perModel: {} }, "0123abcd-ef": { label: 5, app: true, lastSeenAt: "x", perModel: {} } } }));
    const odd = voiceSettingsInForce();
    assert.equal(odd["voice.model"].value, DEFAULT_MODEL, "an unknown model reads as the default");
    const parsed = parseSettings(JSON.parse(readFileSync(file(), "utf8")));
    assert.deepEqual(odd["voice.device-settings"].value, parsed.devices);
    assert.deepEqual(Object.keys(parsed.devices), ["0123abcd-ef"], "an invalid device id is dropped");
    assert.equal(parsed.devices["0123abcd-ef"]!.label, "", "a non-string label defaults");
  });

  test("a custom file is read as the argument, and nothing is kept in a cache", () => {
    const other = join(scratchAgentDir, "voice-other.json");
    rmSync(other, { force: true });
    updateSettings(other, (s) => {
      s.activeModel = "ggml-distil-large-v3.5";
    });
    assert.equal(voiceSettingsInForce(other)["voice.model"].value, "ggml-distil-large-v3.5");
    assert.equal(voiceSettingsInForce()["voice.model"].value, DEFAULT_MODEL, "the default file is untouched");
  });
});

describe("voice settings' read point scans its callers", () => {
  test("only the owner names the store's file; consumers take the read point, the writer and pure helpers it allows", () => {
    const sources = productSources();
    const named = sources.filter((f) => /voice\/settings\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(
      named.filter((p) => !["server/voice/settings.ts", "server/voice/install.ts", "server/voice/voice-devices-test-fixtures.ts", "shared/settings/stores.ts"].includes(p) && !p.includes(".test.")),
      [],
      "only the owner and voicePaths name the voice settings file",
    );
    const callersOfReadPoint = importersOf(sources, "server/voice/settings", ["voiceSettingsInForce"]).filter((p) => !p.includes(".test."));
    assert.ok(callersOfReadPoint.length > 0, "something reads through the read point");
    const beyond = reachBeyond(sources, "server/voice/settings.ts", {
      readPoint: ["voiceSettingsInForce"],
      any: ["type VoiceSettingsFile", "VoiceSettingsFile", "DeviceRecord", "DeviceModelRecord", "ModelRecord", "VoiceDecodeSettings", "decodeFields", "decodeKey", "decodeFor", "decodeForDevices", "DEFAULT_DECODE", "normalizeDecode", "validDeviceId", "sameDecode"],
      per: {
        "server/voice/calibration.ts": { names: ["updateSettings", "devicesOf"] },
        "server/voice/service.ts": { names: ["updateSettings"] },
        "server/voice/models.ts": { names: ["updateSettings", "modelRecords"] },
        "server/voice/install.ts": { names: ["activeModelId"] },
        // The voice tests' fixtures module, never run by Sova: it writes the store through the owner's writer.
        "server/voice/voice-devices-test-fixtures.ts": { names: ["updateSettings", "readSettings"] },
      },
    }).filter((p) => !p.includes(".test."));
    assert.deepEqual(beyond, [], "a consumer imports a copy of the store's reading beyond the read point and the named writer/helpers");
  });
});
