// Settings → Outreach (`outreach` store, <state root>/outreach.json), one read point (rule R3, the template of
// read-point-session-titles.test.ts): outreach.sender, outreach.numbers, outreach.labels, outreach.accept-from,
// outreach.paused and outreach.org-senders in force come from server/outreach/settings.ts outreachInForce, read afresh at
// every call through the shared in-force rule over the owner's strict whole-file parse, and readOutreachState/readOutreach
// answer through the same parse. Generated per setting: save A through the owner's writer (saveOutreach), read; save B,
// read; rewrite the file by hand, in place, keeping its time, size and inode, read. A cached answer anywhere on the path
// fails at the second save or the hand edit. Then what is stored and why: no file, an unreadable or refused file holds
// every default (off, no numbers, no labels, accepts no hosts, not paused, no organization senders); a valid file stores
// each field it holds; an absent field is its default. Then the scans: only the owner opens outreach.json, callers are
// declared places or show-only, and each setting a caller reads is one it is a place of.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isAction, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import type { OutreachFile } from "../../shared/outreach";
import { outreachFile, outreachInForce, readOutreach, readOutreachState, saveOutreach, type OutreachInForce } from "../outreach/settings";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof OutreachInForce;
const ID_SENDER = "outreach.sender";
const ID_NUMBERS = "outreach.numbers";
const ID_LABELS = "outreach.labels";
const ID_ACCEPT = "outreach.accept-from";
const ID_PAUSED = "outreach.paused";
const ID_ORGS = "outreach.org-senders";
const IDS = [ID_SENDER, ID_NUMBERS, ID_LABELS, ID_ACCEPT, ID_PAUSED, ID_ORGS] as const;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "outreach");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-outreach-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

type S = {
  sender: OutreachFile["sender"];
  numbers: NonNullable<OutreachFile["numbers"]>;
  labels: NonNullable<OutreachFile["labels"]>;
  acceptFrom: OutreachFile["acceptFrom"];
  paused: boolean;
  orgs: NonNullable<OutreachFile["orgs"]>;
};
type Field = keyof S;
const DEFAULTS: S = { sender: "off", numbers: [], labels: {}, acceptFrom: [], paused: false, orgs: {} };
const FIELD_ID: Record<Field, Id> = {
  sender: ID_SENDER,
  numbers: ID_NUMBERS,
  labels: ID_LABELS,
  acceptFrom: ID_ACCEPT,
  paused: ID_PAUSED,
  orgs: ID_ORGS,
};
const FILE_KEY: Record<Field, string> = { sender: "sender", numbers: "numbers", labels: "labels", acceptFrom: "acceptFrom", paused: "paused", orgs: "orgs" };
const ALL_FIELDS: Field[] = ["sender", "numbers", "labels", "acceptFrom", "paused", "orgs"];
const withField = (field: Field, v: unknown): S => ({ ...DEFAULTS, [field]: v }) as S;

/** What every reader should answer for `s`, with `stored` naming the fields stored in the file (the rest default). */
function answersOf(s: S, stored: readonly Field[]) {
  const one = (field: Field) => (stored.includes(field) ? { value: s[field], why: "stored", stored: s[field] } : { value: DEFAULTS[field], why: "default", stored: undefined });
  return {
    [ID_SENDER]: one("sender"),
    [ID_NUMBERS]: one("numbers"),
    [ID_LABELS]: one("labels"),
    [ID_ACCEPT]: one("acceptFrom"),
    [ID_PAUSED]: one("paused"),
    [ID_ORGS]: one("orgs"),
    "readOutreach (the senders' read)": {
      sender: s.sender,
      numbers: s.numbers ?? [],
      labels: s.labels ?? {},
      acceptFrom: s.acceptFrom,
      paused: s.paused,
      orgs: s.orgs ?? {},
    },
  };
}

/** Save all six fields through the owner's writer (saveOutreach). */
function saveAll(s: S): void {
  const r = saveOutreach({ sender: s.sender, numbers: s.numbers, labels: s.labels, acceptFrom: s.acceptFrom, paused: s.paused, orgs: s.orgs } as never);
  assert.ok("file" in r, JSON.stringify(r));
}

/** Each way the settings are read: the read point and readOutreach. */
function reads(file = outreachFile()) {
  const p = outreachInForce(file);
  const f = readOutreach(file);
  return {
    [ID_SENDER]: { value: p[ID_SENDER].value, why: p[ID_SENDER].why, stored: p[ID_SENDER].stored },
    [ID_NUMBERS]: { value: p[ID_NUMBERS].value, why: p[ID_NUMBERS].why, stored: p[ID_NUMBERS].stored },
    [ID_LABELS]: { value: p[ID_LABELS].value, why: p[ID_LABELS].why, stored: p[ID_LABELS].stored },
    [ID_ACCEPT]: { value: p[ID_ACCEPT].value, why: p[ID_ACCEPT].why, stored: p[ID_ACCEPT].stored },
    [ID_PAUSED]: { value: p[ID_PAUSED].value, why: p[ID_PAUSED].why, stored: p[ID_PAUSED].stored },
    [ID_ORGS]: { value: p[ID_ORGS].value, why: p[ID_ORGS].why, stored: p[ID_ORGS].stored },
    "readOutreach (the senders' read)": {
      sender: f.sender,
      numbers: f.numbers ?? [],
      labels: f.labels ?? {},
      acceptFrom: f.acceptFrom,
      paused: f.paused,
      orgs: f.orgs ?? {},
    },
  };
}

describe("the outreach file's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its settings those six", () => {
    assert.equal((STORES.outreach as Store).owner, "server/outreach/settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), [...IDS].sort());
  });

  const VALUES: Record<Field, unknown[]> = {
    sender: ["off", { local: { socket: "/tmp/sender.sock" } }],
    numbers: [[], [{ id: "work", socket: "/tmp/work.sock" }]],
    labels: [{}, { local: "Home" }],
    acceptFrom: [[], "all"],
    paused: [false, true],
    orgs: [{}, { org1: "local" }],
  };
  for (const field of ALL_FIELDS)
    for (const [a, b] of pairs(VALUES[field]))
      test(`${FIELD_ID[field]}: save ${JSON.stringify(a)}, save ${JSON.stringify(b)}, edit by hand back`, () => {
        const file = outreachFile();
        saveAll(withField(field, a));
        assert.deepEqual(reads(), answersOf(withField(field, a), ALL_FIELDS), "after the first save");
        saveAll(withField(field, b));
        writeFileSync(file, `${readFileSync(file, "utf8")}${" ".repeat(256)}`);
        const edited = handEdit(file, (doc) => ({ ...doc, [FILE_KEY[field]]: a }), () => reads());
        assert.deepEqual(edited.before, answersOf(withField(field, b), ALL_FIELDS), "after the second save");
        assert.deepEqual(edited.after, answersOf(withField(field, a), ALL_FIELDS), "after the hand edit");
      });
});

describe("the outreach file's read point says what is stored and why", () => {
  test("no file or a refused file holds every default; a valid file stores the fields it holds, an absent one is its default", () => {
    const file = outreachFile();
    rmSync(file, { force: true });
    assert.deepEqual(reads(), answersOf(DEFAULTS, []), "no file: the defaults");
    for (const text of ["not json", "{", "null", "[]", "3"]) {
      writeFileSync(file, text);
      assert.deepEqual(reads(), answersOf(DEFAULTS, []), text);
      assert.ok(readOutreachState().problem, text);
    }
    writeFileSync(file, "not json");
    assert.equal(readOutreachState().problem, "not JSON");
    writeFileSync(file, JSON.stringify({ version: 1, sender: "off" }));
    assert.deepEqual(reads(), answersOf({ ...DEFAULTS }, ["sender"]), "only sender present: stored off, the rest default");
    writeFileSync(file, JSON.stringify({ version: 1, sender: "off", paused: true, acceptFrom: "all" }));
    assert.deepEqual(reads(), answersOf({ ...DEFAULTS, paused: true, acceptFrom: "all" }, ["sender", "paused", "acceptFrom"]));
    const full: S = { sender: { local: { socket: "/tmp/sender.sock" } }, numbers: [{ id: "work", socket: "/tmp/work.sock" }], labels: { local: "Home" }, acceptFrom: ["node-1"], paused: false, orgs: { org1: "local" } };
    writeFileSync(file, JSON.stringify({ version: 1, ...full }));
    assert.deepEqual(reads(), answersOf(full, ALL_FIELDS));
    // Refused files: wrong version, unknown key, a wrong type, a default naming a number not added, a duplicate number.
    for (const bad of [
      { version: 2, sender: "off" },
      { version: 1, sender: "off", extra: 1 },
      { version: 1, sender: "nope" },
      { version: 1, sender: { number: { id: "work" } } },
      { version: 1, sender: "off", numbers: [{ id: "Bad Name", socket: "/tmp/a.sock" }] },
      { version: 1, sender: "off", numbers: [{ id: "work", socket: "/tmp/a.sock" }, { id: "work", socket: "/tmp/b.sock" }] },
      { version: 1, sender: "off", labels: { local: "  " } },
      { version: 1, sender: "off", acceptFrom: ["a", "a"] },
      { version: 1, sender: "off", paused: "yes" },
      { version: 1, sender: "off", orgs: { org1: "Bad Id" } },
    ]) {
      writeFileSync(file, JSON.stringify(bad));
      assert.deepEqual(reads(), answersOf(DEFAULTS, []), JSON.stringify(bad));
      assert.ok(readOutreachState().problem, JSON.stringify(bad));
    }
    rmSync(file, { force: true });
    mkdirSync(file);
    assert.deepEqual(reads(), answersOf(DEFAULTS, []), "unreadable (a folder where the file should be)");
    assert.equal(readOutreachState().problem, undefined, "unreadable is the defaults, with no problem sentence");
    rmSync(file, { recursive: true, force: true });
  });

  test("each file is its own; the read point reads afresh and never writes", () => {
    const dir = freshDir();
    const one = join(dir, "one.json");
    const two = join(dir, "two.json");
    writeFileSync(one, JSON.stringify({ version: 1, sender: { local: {} }, paused: true }));
    writeFileSync(two, JSON.stringify({ version: 1, sender: "off", acceptFrom: "all" }));
    const r1 = reads(one);
    assert.deepEqual(r1[ID_SENDER], { value: { local: {} }, why: "stored", stored: { local: {} } });
    assert.deepEqual(r1[ID_PAUSED], { value: true, why: "stored", stored: true });
    assert.deepEqual(r1[ID_ACCEPT], { value: [], why: "default", stored: undefined });
    const r2 = reads(two);
    assert.deepEqual(r2[ID_SENDER], { value: "off", why: "stored", stored: "off" });
    assert.deepEqual(r2[ID_ACCEPT], { value: "all", why: "stored", stored: "all" });
    assert.deepEqual(r2[ID_PAUSED], { value: false, why: "default", stored: undefined }, "another file is its own");
    const before = readFileSync(one, "utf8");
    outreachInForce(one);
    readOutreach(one);
    assert.equal(readFileSync(one, "utf8"), before, "reading never writes the file");
    writeFileSync(one, JSON.stringify({ version: 1, sender: "off", numbers: [{ id: "work", socket: "/tmp/work.sock" }] }));
    assert.deepEqual(reads(one)[ID_NUMBERS], { value: [{ id: "work", socket: "/tmp/work.sock" }], why: "stored", stored: [{ id: "work", socket: "/tmp/work.sock" }] }, "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/outreach/settings.ts";
const OWNER_MODULE = "server/outreach/settings";
/** The read point and the owner's readers. */
const READ_POINT = ["outreachInForce", "readOutreach", "readOutreachState", "localSocket"];
/** What any module may take from the owner beside the read point: types, paths, the strict parse and writers. */
const ANY = [
  "OFF", "OutreachInForce", "defaultSenderHome", "noteAuthDir", "outreachFile", "parseOutreach", "piDefaultSenderHome", "saveOutreach",
];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name outreach.json outside the owner, and why none of them opens the file behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "server/outreach/protected-paths.ts": "builds the paths of the file for the Overseer's deny rules; never opens it",
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the file, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/outreach/routes.ts": { shows: "all", why: "Settings → Outreach's own GET and PUT, an organization's sender pick, and the sender's buttons" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes outreach.json as the screen does" },
};
/** Callers that read the whole file, and the settings each really follows. */
const READS_ONLY: Record<string, { reads: Id[]; why: string }> = {
  "server/outreach/core.ts": { reads: [ID_SENDER, ID_NUMBERS, ID_LABELS, ID_PAUSED, ID_ORGS], why: "a send follows the sender, numbers, labels, the pause and an organization's sender; it never reads accept-from" },
  "server/outreach/protected-paths.ts": { reads: [ID_NUMBERS], why: "reads each added number's socket folder to hide it; the other fields are paths or never used here" },
  "server/outreach/relay.ts": { reads: [ID_ACCEPT], why: "a peer's send follows only accept-from" },
  "server/outreach/senders.ts": { reads: [ID_SENDER, ID_NUMBERS, ID_LABELS, ID_ORGS], why: "the sender list follows the sender, numbers, labels and an organization's sender" },
  "server/outreach/targets.ts": { reads: [ID_SENDER, ID_NUMBERS, ID_LABELS, ID_ORGS], why: "the sender targets follow the sender, numbers, labels and an organization's sender" },
  "server/overseer-whatsapp.ts": { reads: [ID_SENDER, ID_NUMBERS, ID_LABELS, ID_PAUSED, ID_ORGS], why: "the overseers' sova_whatsapp follows the sender, numbers, labels, the pause and an organization's sender" },
};

const sources = productSources();
const declared = settingsList().filter((d) => (isSetting(d) || isAction(d)) && d.store === "outreach");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER).sort();
/** What each read of the read side follows: the read point's ids by field, the whole-file readers all six. */
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  outreachInForce: (use) => ("field" in use && (IDS as readonly string[]).includes(use.field) ? [use.field as Id] : IDS),
  readOutreach: () => IDS,
  readOutreachState: () => IDS,
  localSocket: () => IDS,
};

describe("the outreach file has one read point", () => {
  test("only the owner reaches the owner's readers or opens outreach.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read Settings → Outreach's file through server/outreach/settings.ts outreachInForce or its readers");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?outreach\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens outreach.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read side is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the outreach file is one of its places: add it to the follower's by");
    for (const m of [
      "server/outreach/core.ts",
      "server/outreach/protected-paths.ts",
      "server/outreach/relay.ts",
      "server/outreach/routes.ts",
      "server/outreach/senders.ts",
      "server/outreach/targets.ts",
      "server/overseer-whatsapp.ts",
      "server/sova-settings.ts",
    ])
      assert.ok(found.includes(m), `${m} calls the read side`);
  });

  test("each setting a caller reads through the read side is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        const read = [...new Set(readsThrough(src.text, READERS, taken))];
        const only = READS_ONLY[m];
        if (only) assert.ok(only.reads.every((id) => read.includes(id)), `${m}: its listed reads are among the scan's (${read.join(", ")})`);
        const ids = only ? only.reads : read;
        return ids.filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m))).map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the outreach file is one of its places");
  });
});
