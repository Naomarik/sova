// Settings → Experimental's Team briefing file (the `team-briefing` store, <agent dir>/team-briefing.json), one read
// point (rule R3, the template of server/settings-proof/read-point-align.test.ts). The file's owner is pi-config's
// subagents extension (pi-config/extensions/subagents/briefing.ts), which imports nothing of Sova's: its read point,
// teamBriefingInForce, answers each setting's value in force, what is stored and why in the kit's shape, read afresh at
// every call, and the team tools (teamBriefingOf), a Delegate chat's instructions (teamBriefingOn), the screen's mode
// (briefingMode) and the row's GET (readTeamBriefing, through readWebSettings) answer through it. Generated from the
// declarations: for every ordered pair of each setting's values, save A through the extension's writer, read; save B,
// read; rewrite the file by hand, in place, keeping its time, size and inode, read. Then the read point against the
// shared in-force rule over the owner's strict parse, document by document, and a scan over every form of import: only
// the owner opens the file, and only a place a declaration names, or the row's GET, calls the read point, and each
// setting a caller reads through it (read-point-picks.test.helper.ts) is one it is a place of, or one it only shows.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { inForce, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { agentRoot } from "../state-root";
import { readWebSettings } from "../web-settings";
import {
  briefingMode,
  briefingPath,
  parseTeamBriefing,
  readTeamBriefing,
  teamBriefingInForce,
  teamBriefingOf,
  teamBriefingOn,
  writeTeamBriefing,
  type TeamBriefingInForce,
} from "../../pi-config/extensions/subagents/briefing.ts";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";

type Id = keyof TeamBriefingInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "team-briefing");
const FILE = () => briefingPath(agentRoot());
const FIELD: Record<Id, "on" | "mode"> = { "experimental.team-briefing": "on", "experimental.briefing-mode": "mode" };
const valuesOf = (d: Setting): unknown[] => (d.kind === "switch" ? [false, true] : [...(d.choices ?? [])]);

/** Each way the value is read. The mode is read with the switch on, as a team reads it. */
function reads(id: Id): Record<string, unknown> {
  const now = readTeamBriefing(agentRoot()).value;
  const get = readWebSettings().teamBriefing;
  return id === "experimental.team-briefing"
    ? { teamBriefingInForce: teamBriefingInForce(agentRoot())[id].value, readTeamBriefing: now.on, "GET /api/settings": get.on, "a Delegate chat's instructions": teamBriefingOn(agentRoot()), "a team's tools": teamBriefingOf(agentRoot()) !== "off" }
    : { teamBriefingInForce: teamBriefingInForce(agentRoot())[id].value, readTeamBriefing: now.mode, "GET /api/settings": get.mode, "the screen's mode": briefingMode(agentRoot()), "a team's tools": teamBriefingOf(agentRoot()) };
}
const all = (id: Id, v: unknown) => Object.fromEntries(Object.keys(reads(id)).map((k) => [k, v]));

/** The extension's writer, with one field changed and the switch on while the mode is the one changed. */
function save(id: Id, v: unknown): void {
  const now = readTeamBriefing(agentRoot()).value;
  const next = id === "experimental.team-briefing" ? { on: v as boolean, mode: now.mode } : { on: true, mode: v as "all" | "one" };
  assert.equal(writeTeamBriefing(agentRoot(), next), null);
}

describe("team briefing's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES["team-briefing"] as Store).owner, "pi-config/extensions/subagents/briefing.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(FIELD).sort(), "a new setting of the file needs its field in teamBriefingInForce and FIELD here");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(id, a), "after the first save");
        save(id, b);
        const edited = handEdit(FILE(), (doc) => ({ ...doc, [FIELD[id]]: a }), () => reads(id));
        assert.deepEqual(edited.before, all(id, b), "after the second save");
        assert.deepEqual(edited.after, all(id, a), "after the hand edit");
        assert.deepEqual(teamBriefingInForce(agentRoot())[id], { value: a, why: "stored", stored: a });
      });
});

describe("team briefing's read point is the shared in-force rule over the owner's strict parse", () => {
  // The documents the rule is asked about: each field alone and both, a refused value, an unknown key, another
  // version, no JSON and no file.
  const docs: (unknown | "no file" | "not json")[] = [
    { version: 1, on: true, mode: "one" },
    { version: 1, on: false, mode: "one" },
    { version: 1, on: true },
    { version: 1, mode: "one" },
    { version: 1 },
    { version: 1, on: "yes", mode: "one" },
    { version: 1, on: true, mode: "some" },
    { version: 1, on: true, mode: "one", extra: 1 },
    { version: 2, on: true, mode: "one" },
    "not json",
    "no file",
  ];
  for (const doc of docs)
    test(JSON.stringify(doc), () => {
      if (doc === "no file") rmSync(FILE(), { force: true });
      else writeFileSync(FILE(), doc === "not json" ? doc : JSON.stringify(doc));
      const parsed = doc === "no file" || doc === "not json" ? undefined : doc;
      const strict = (raw: unknown, whole: unknown) => {
        const r = parseTeamBriefing(whole);
        return "error" in r ? undefined : raw === undefined ? undefined : r;
      };
      const got = teamBriefingInForce(agentRoot());
      for (const d of SETTINGS) {
        const id = d.id as Id;
        const want = inForce(d as Setting<unknown>, { doc: parsed, parse: (raw, whole) => strict(raw, whole)?.[FIELD[id]] });
        assert.deepEqual(got[id], want, id);
      }
    });
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const OWNER = "pi-config/extensions/subagents/briefing.ts";
const MODULE = OWNER.replace(/\.ts$/, "");
const READ_POINT = ["teamBriefingInForce", "readTeamBriefing", "teamBriefingOf", "teamBriefingOn", "briefingMode"];
/** What any module may take: the file's name and path, its defaults, the strict parse of a value it holds, types. */
const ANY = [
  "BRIEFING_FILE_NAME",
  "BRIEFING_MODES",
  "briefingPath",
  "briefingText",
  "defaultAgentDir",
  "defaultTeamBriefing",
  "parseTeamBriefing",
  "BriefingMode",
  "TeamBriefing",
  "TeamBriefingNow",
  "TeamBriefingInForce",
  "FileSettingInForce",
];
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/web-settings.ts": { names: ["writeTeamBriefing"], why: "the row's own PUT" },
};
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = { "server/web-settings.ts": { shows: "all", why: "the row's own GET (readWebSettings), which shows the file's switch and mode" } };
/**
 * Each function of the read point and the settings one use of its answer reads (read-point-picks.test.helper.ts
 * usesOf): teamBriefingInForce by id (whole, both), readTeamBriefing by its `.value` (its state, file and errors read
 * none), teamBriefingOf both (the mode while the switch is on), teamBriefingOn the switch, briefingMode the mode.
 */
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  teamBriefingInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field).length ? ALL().filter((id) => id === u.field) : ALL()),
  readTeamBriefing: (u) => ("whole" in u || u.field === "value" ? ALL() : []),
  teamBriefingOf: () => ALL(),
  teamBriefingOn: () => ["experimental.team-briefing"],
  briefingMode: () => ["experimental.briefing-mode"],
};
/** Product modules that name the file outside the owner, and why none of them reads it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "server/web-settings.ts": "the row's comments name it; it reads the file through readTeamBriefing",
  "shared/protocol.ts": "the wire type's comments",
};

describe("team briefing has one read point", () => {
  test("only the owner reaches the owner's readers and opens its file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: OWNER_ALLOWED }), [], "read the team briefing file through teamBriefingInForce");
    const naming = sources.filter((f) => f.path !== OWNER && /team-briefing\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens team-briefing.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
  });

  test("every caller of the read point is a place a declaration names, or the row's GET", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf(sources, MODULE, READ_POINT).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows team briefing is one of its places: add it to the follower's by");
    for (const m of ["pi-config/extensions/subagents/index.ts", "pi-config/extensions/mode/prompt.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = importersOf(sources, MODULE, READ_POINT)
      .filter((m) => m !== OWNER && !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        return readsThrough(src.text, READERS, src.found.filter((i) => i.from === MODULE).flatMap((i) => i.names))
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads a team briefing setting is one of that setting's places (or shows it, SHOW_ONLY)");
  });

  test("the reads scan sees each form", () => {
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
    // A snippet takes the readers it names.
    const r = (text: string) => readsThrough(text, READERS, READ_POINT.filter((n) => new RegExp(`\\b${n}\\b`).test(text)));
    assert.deepEqual(r("function build(teamBriefing = teamBriefingOn()) {}"), ["experimental.team-briefing"]);
    assert.deepEqual(r("const briefing = teamBriefingOf(agentDir());"), ALL().sort());
    assert.deepEqual(r("const read = readTeamBriefing(dir); return read.state;"), ALL().sort(), "kept in a variable: read whole");
    assert.deepEqual(r("const f = readTeamBriefing(dir).file;"), []);
    assert.deepEqual(r('const m = teamBriefingInForce(dir)["experimental.briefing-mode"].value;'), ["experimental.briefing-mode"]);
  });
});
