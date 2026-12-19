// Settings → Notifications' settings (`push` store, <state root>/push.json), one read point (rule R3, the template of
// read-point-align.test.ts): each of the file's eleven settings' value in force comes from server/push-store.ts
// pushInForce, which readPushSettings (the row's read and every send), writePushSettings's re-read and the Create chat
// card answer through, read afresh at every call. Generated from the declarations: for every setting, for every pair
// of its values, save A through the owner's writer (writePushSettings, strict), read; save B, read; rewrite the file by
// hand, in place, keeping its time, size and inode, read. Each step reads the read point and readPushSettings: an
// answer cached anywhere on the path fails at the second save or the hand edit. Then what is stored and why: no file,
// unreadable text and another shape hold nothing (every default); an older file's kinds.asks-you counts while
// kinds.open-questions is absent and the new key wins beside it; each field's parse refuses a bad value to its
// default; a stored null contact and a stored value equal to the default are stored; the file as the argument. Then
// the scans over every form of import: only the owner opens push.json, and only a place a declaration names, the row's
// routes or a show-only module calls the read point.
import { scratchAgentDir } from "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, valueAt, type Setting, type Store } from "../../shared/settings";
import { defaultPushSettings, pushInForce, pushSettingsFile, readPushSettings, writePushSettings, type PushInForce } from "../push-store";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond, setAt } from "./read-point.test.helper";

type Id = keyof PushInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "push");
/** Each setting's key in the file. */
const KEY: Record<Id, string> = {
  "notifications.enabled": "enabled",
  "notifications.contact": "contact",
  "notifications.needs-input": "kinds.needs-input",
  "notifications.open-questions": "kinds.open-questions",
  "notifications.error": "kinds.error",
  "notifications.baton": "kinds.baton-needs-you",
  "notifications.worker-error": "kinds.worker-error",
  "notifications.playbook-review": "kinds.playbook-review",
  "notifications.whatsapp-down": "kinds.whatsapp-down",
  "notifications.owner-outage": "kinds.owner-outage",
  "notifications.quiet-hours": "quietHours",
};
/** Two values of each setting that its own parse takes (contact: none, and two valid addresses). */
const VALUES: Record<Id, unknown[]> = {
  "notifications.enabled": [false, true],
  "notifications.contact": [null, "mailto:read-point-a@example.com", "mailto:read-point-b@example.com"],
  "notifications.needs-input": [false, true],
  "notifications.open-questions": [false, true],
  "notifications.error": [false, true],
  "notifications.baton": [false, true],
  "notifications.worker-error": [false, true],
  "notifications.playbook-review": [false, true],
  "notifications.whatsapp-down": [false, true],
  "notifications.owner-outage": [false, true],
  "notifications.quiet-hours": [
    { enabled: true, start: "23:00", end: "06:30" },
    { enabled: false, start: "22:00", end: "07:00" },
  ],
};

/** Save through the owner's writer: the whole settings with one field changed, strict. */
function save(id: Id, v: unknown): void {
  const body = setAt(defaultPushSettings() as unknown as Record<string, unknown>, KEY[id], v);
  const saved = writePushSettings(body);
  assert.ok(!("error" in saved), `saving ${id}: ${"error" in saved ? saved.error : ""}`);
}

/** Each way the setting is read: the read point and readPushSettings (the row's read and every send). */
function reads(id: Id) {
  const p = pushInForce()[id];
  return {
    pushInForce: { value: p.value, why: p.why, stored: p.stored },
    "readPushSettings (the row's read and every send)": valueAt(readPushSettings(), KEY[id]),
  };
}
const all = (v: unknown) => ({
  pushInForce: { value: v, why: "stored", stored: v },
  "readPushSettings (the row's read and every send)": v,
});

describe("phone notifications' settings read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those in KEY", () => {
    assert.equal((STORES.push as Store).owner, "server/push-store.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(KEY).sort(), "a new notifications setting needs its field in pushInForce and KEY here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(VALUES[d.id as Id]))
      test(`${d.id}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back to ${JSON.stringify(a)}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        const edited = handEdit(pushSettingsFile(), (doc) => setAt(doc, KEY[id], a), () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
      });
});

describe("phone notifications' read point says what is stored and why", () => {
  test("no file, unreadable text and another shape hold nothing; each field's parse refuses a bad value to its default", () => {
    rmSync(pushSettingsFile(), { force: true });
    for (const d of SETTINGS) assert.deepEqual(pushInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    assert.deepEqual(readPushSettings(), defaultPushSettings());
    writeFileSync(pushSettingsFile(), "not json");
    assert.deepEqual(readPushSettings(), defaultPushSettings());
    for (const doc of ["null", "[]", '"x"']) {
      writeFileSync(pushSettingsFile(), doc);
      assert.deepEqual(readPushSettings(), defaultPushSettings(), doc);
      assert.deepEqual(pushInForce()["notifications.enabled"], { value: true, why: "default", stored: undefined });
    }
    writeFileSync(pushSettingsFile(), JSON.stringify({ version: 1, enabled: "yes", contact: "bad", kinds: { "worker-error": "yes" }, quietHours: { enabled: true, start: "07:00", end: "07:00" } }));
    const p = pushInForce();
    assert.deepEqual(p["notifications.enabled"], { value: true, why: "default", stored: undefined });
    assert.deepEqual(p["notifications.contact"], { value: null, why: "default", stored: undefined });
    assert.deepEqual(p["notifications.worker-error"], { value: false, why: "default", stored: undefined });
    assert.deepEqual(p["notifications.quiet-hours"], { value: { enabled: false, start: "22:00", end: "07:00" }, why: "default", stored: undefined });
    assert.deepEqual(readPushSettings().quietHours, { enabled: false, start: "22:00", end: "07:00" });
  });

  test("an older file's kinds.asks-you counts while kinds.open-questions is absent, and the new key wins beside it", () => {
    writeFileSync(pushSettingsFile(), JSON.stringify({ version: 1, kinds: { "asks-you": false } }));
    assert.deepEqual(pushInForce()["notifications.open-questions"], { value: false, why: "stored", stored: false });
    assert.equal(readPushSettings().kinds["open-questions"], false);
    writeFileSync(pushSettingsFile(), JSON.stringify({ version: 1, kinds: { "open-questions": true, "asks-you": false } }));
    assert.deepEqual(pushInForce()["notifications.open-questions"], { value: true, why: "stored", stored: true });
    assert.equal(readPushSettings().kinds["open-questions"], true);
  });

  test("a stored null contact and a stored value equal to the default are both stored", () => {
    writeFileSync(pushSettingsFile(), JSON.stringify({ version: 1, contact: null, enabled: true }));
    assert.deepEqual(pushInForce()["notifications.contact"], { value: null, why: "stored", stored: null });
    assert.deepEqual(pushInForce()["notifications.enabled"], { value: true, why: "stored", stored: true });
    assert.equal(readPushSettings().contact, null);
  });

  test("the read point takes its file as an argument and reads it afresh", () => {
    const other = join(scratchAgentDir, "sova", "push-read-point-other.json");
    writeFileSync(other, JSON.stringify({ version: 1, enabled: false, kinds: { error: false } }));
    const p = pushInForce(other);
    assert.deepEqual(p["notifications.enabled"], { value: false, why: "stored", stored: false });
    assert.deepEqual(p["notifications.error"], { value: false, why: "stored", stored: false });
    writeFileSync(other, JSON.stringify({ version: 1, enabled: true }));
    assert.deepEqual(pushInForce(other)["notifications.enabled"], { value: true, why: "stored", stored: true });
    rmSync(other, { force: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/push-store.ts";
const OWNER_MODULE = "server/push-store";
/** The read point and the reader built on it (the row's read and every send). */
const READ_POINT = ["pushInForce", "readPushSettings"];
/**
 * What any module may take from the owner beside the read point: types, rules over a value given, the VAPID keys and
 * the device store (`push-devices` keeps no setting; its readers and writers are not a Settings read point).
 */
const ANY = [
  "PushInForce",
  "DEFAULT_KINDS",
  "defaultPushSettings",
  "parsePushSettings",
  "inQuietHours",
  "vapidFile",
  "readOrCreateVapid",
  "pushDevicesFile",
  "LABEL_MAX",
  "deviceId",
  "subscriptionProblem",
  "readDevices",
  "wireDevice",
  "upsertDevice",
  "removeDevice",
  "noteDelivery",
  "StoredDevice",
  "UpsertResult",
];
/** Modules that may take more from the owner, the names, and why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/push-routes.ts": { names: ["pushSettingsFile", "writePushSettings"], why: "the row's own GET and PUT (the file's path and the save)" },
  "server/sova-settings.ts": { names: ["pushSettingsFile", "writePushSettings"], why: "a Create chat's settings card names the file and saves through the row's writer" },
};
/** Product modules that name the file outside the owner, and why none of them reads a value from it. */
const NAMES_FILE: Record<string, string> = {
  "shared/protocol.ts": "the wire type's comments",
  "shared/settings/notifications.ts": "the screen's declarations, in their header",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/push-routes.ts": { shows: "all", why: "Settings → Notifications' own GET and PUT, and its device routes" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes the file as the screen does" },
};

const sources = productSources();
const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
const ALL = () => Object.keys(KEY) as Id[];
/** What each reader of the read point reads: pushInForce by id (whole, all eleven), readPushSettings whole. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  pushInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field).length ? ALL().filter((id) => id === u.field) : ALL()),
  readPushSettings: () => ALL(),
};

describe("phone notifications have one read point", () => {
  test("only the owner reaches the owner's readers or opens push.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read phone notifications' settings through server/push-store.ts pushInForce or readPushSettings");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const file = /["'`](?:[^"'`\n]*\/)?push\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && file.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens push.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(file.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, the row's routes, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows a notifications setting is one of its places: add it to the follower's by");
    for (const m of ["server/push.ts", "server/push-routes.ts", "server/sova-settings.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers().flatMap((m) => {
      const shows = SHOW_ONLY[m]?.shows;
      const src = sources.find((f) => f.path === m)!;
      const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
      return readsThrough(src.text, READERS, taken)
        .filter((id) => shows !== "all" && !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
        .map((id) => `${m}: ${id}`);
    });
    assert.deepEqual(stray, [], "a module that reads a notifications setting is one of its places");
  });
});
