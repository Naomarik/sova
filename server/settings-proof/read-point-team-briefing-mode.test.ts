// Settings → General's How the coordinator briefs (the `team-briefing-mode` store, <agent dir>/team-briefing-mode.json),
// one read point (rule R3, the template of server/settings-proof/read-point-align.test.ts). The file's owner is
// pi-config's subagents extension (pi-config/extensions/subagents/briefing.ts), which imports nothing of Sova's: its
// read point, briefingModeInForce, answers the setting's value in force, what is stored and why in the kit's shape,
// read afresh at every call; the team tools (teamBriefingMode) and the row's GET (server/briefing-mode.ts) answer
// through it. For every ordered pair of its values, save A through the extension's writer, read; save B, read; rewrite
// the file by hand, in place, keeping its time, size and inode, read. Then the old Experimental file's carry-over and
// the read point against the shared in-force rule over the owner's parse, document by document, and a scan over every
// form of import: only the owner opens either file, and only a place a declaration names, or the row's GET, calls the
// read point.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { inForce, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { agentRoot } from "../state-root";
import { teamBriefingModeInfo } from "../briefing-mode";
import {
  BRIEFING_FILE_NAME,
  BRIEFING_MODE_FILE_NAME,
  briefingModeInForce,
  briefingModePath,
  parseTeamBriefingMode,
  teamBriefingMode,
  writeTeamBriefingMode,
  type TeamBriefingModeInForce,
} from "../../pi-config/extensions/subagents/briefing.ts";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";

type Id = keyof TeamBriefingModeInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "team-briefing-mode");
const FILE = () => briefingModePath(agentRoot());
const OLD = () => `${agentRoot()}/${BRIEFING_FILE_NAME}`;
const ID = "general.briefing-mode" as Id;
const valuesOf = (d: Setting): unknown[] => [...(d.choices ?? [])];

function reads(): Record<string, unknown> {
  return {
    briefingModeInForce: briefingModeInForce(agentRoot())[ID].value,
    teamBriefingMode: teamBriefingMode(agentRoot()),
    "GET /api/settings/team-briefing-mode": teamBriefingModeInfo().mode,
  };
}
const all = (v: unknown) => Object.fromEntries(Object.keys(reads()).map((k) => [k, v]));

describe("the coordinator's briefing mode read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES["team-briefing-mode"] as Store).owner, "pi-config/extensions/subagents/briefing.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID], "a new setting of the file needs its field in briefingModeInForce");
    assert.equal((STORES["team-briefing-mode"] as Store).file, `~a/${BRIEFING_MODE_FILE_NAME}`);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
        rmSync(OLD(), { force: true });
        assert.equal(writeTeamBriefingMode(agentRoot(), a), null);
        assert.deepEqual(reads(), all(a), "after the first save");
        assert.equal(writeTeamBriefingMode(agentRoot(), b), null);
        const edited = handEdit(FILE(), (doc) => ({ ...doc, mode: a }), () => reads());
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
        assert.deepEqual(briefingModeInForce(agentRoot())[ID], { value: a, why: "stored", stored: a });
      });
});

describe("the old Experimental file carries only a deliberate One at a time over, and is never touched", () => {
  const OLD_DOCS: [string, unknown, "all" | "one"][] = [
    ["on true, one", { version: 1, on: true, mode: "one" }, "one"],
    ["on false, one", { version: 1, on: false, mode: "one" }, "all"],
    ["on true, all", { version: 1, on: true, mode: "all" }, "all"],
    ["on true, no mode", { version: 1, on: true }, "all"],
    ["version 2", { version: 2, on: true, mode: "one" }, "all"],
    ["foreign key", { version: 1, on: true, mode: "one", later: 1 }, "one"],
    ["not an object", "not json", "all"],
  ];
  for (const [label, doc, want] of OLD_DOCS)
    test(`old file (${label}): reads ${want} with the new file absent; the old file is left byte for byte`, () => {
      rmSync(FILE(), { force: true });
      const text = typeof doc === "string" ? doc : JSON.stringify(doc);
      writeFileSync(OLD(), text);
      const got = briefingModeInForce(agentRoot())[ID];
      assert.equal(got.value, want, label);
      if (want === "one") assert.deepEqual([got.why, got.stored, got.from], ["inherited", undefined, BRIEFING_FILE_NAME]);
      else assert.deepEqual([got.why, got.stored], ["default", undefined]);
      assert.equal(teamBriefingMode(agentRoot()), want);
      assert.equal(teamBriefingModeInfo().mode, want);
      assert.equal(readFileSync(OLD(), "utf8"), text, "the old file is never rewritten");
    });

  test("the normal setting's own saved value wins over the old file, and neither file is rewritten by a save", () => {
    const oldText = JSON.stringify({ version: 1, on: true, mode: "one" });
    writeFileSync(OLD(), oldText);
    rmSync(FILE(), { force: true });
    assert.equal(teamBriefingMode(agentRoot()), "one", "carried over before the setting has a value");
    assert.equal(writeTeamBriefingMode(agentRoot(), "all"), null);
    assert.equal(teamBriefingMode(agentRoot()), "all", "the setting's own saved value wins");
    assert.equal(readFileSync(OLD(), "utf8"), oldText, "the old file is untouched");
    assert.equal(JSON.parse(readFileSync(FILE(), "utf8")).mode, "all");
  });

  test("a present but unknown setting reads as all at once, never the old file", () => {
    writeFileSync(OLD(), JSON.stringify({ version: 1, on: true, mode: "one" }));
    writeFileSync(FILE(), JSON.stringify({ version: 1, mode: "both" }));
    assert.deepEqual(briefingModeInForce(agentRoot())[ID], { value: "all", why: "default", stored: undefined });
    writeFileSync(FILE(), JSON.stringify({ version: 1 }));
    assert.deepEqual(briefingModeInForce(agentRoot())[ID], { value: "all", why: "default", stored: undefined });
    writeFileSync(FILE(), "not json");
    assert.deepEqual(briefingModeInForce(agentRoot())[ID], { value: "all", why: "default", stored: undefined });
    assert.equal(writeTeamBriefingMode(agentRoot(), "both")?.error !== undefined, true, "a save naming another value is refused");
    assert.equal(writeTeamBriefingMode(agentRoot(), "one"), null, "a good save replaces a malformed file");
  });

  test("a writing call leaves no temp file and the canonical shape is what the strict parse takes", () => {
    rmSync(FILE(), { force: true });
    assert.equal(writeTeamBriefingMode(agentRoot(), "one"), null);
    assert.deepEqual(JSON.parse(readFileSync(FILE(), "utf8")), { version: 1, mode: "one" });
    assert.deepEqual(parseTeamBriefingMode(JSON.parse(readFileSync(FILE(), "utf8"))), { version: 1, mode: "one" });
    assert.deepEqual(parseTeamBriefingMode({ version: 1 }), { version: 1, mode: "all" }, "a missing mode reads as all at once");
    for (const bad of [{ version: 2 }, { version: 1, mode: "both" }, { version: 1, extra: 1 }, {}, null, []]) assert.ok("error" in parseTeamBriefingMode(bad), `${JSON.stringify(bad)} is refused`);
    assert.equal(existsSync(FILE()), true);
  });

  test("the read point is the shared in-force rule over the owner's parse, document by document", () => {
    rmSync(OLD(), { force: true });
    const docs: (unknown | "no file" | "not json")[] = [undefined, {}, { version: 1 }, { version: 1, mode: "all" }, { version: 1, mode: "one" }, { version: 1, mode: "both" }, { version: 2, mode: "one" }, { version: 1, mode: "one", extra: 1 }, "not json", "no file"];
    for (const doc of docs)
      test(JSON.stringify(doc) ?? "undefined", () => {
        if (doc === "no file") rmSync(FILE(), { force: true });
        else if (doc === "not json") writeFileSync(FILE(), doc);
        else if (doc === undefined) rmSync(FILE(), { force: true });
        else writeFileSync(FILE(), JSON.stringify(doc));
        const parsed = doc === "no file" || doc === "not json" || doc === undefined ? undefined : doc;
        const strict = (raw: unknown, whole: unknown) => {
          const r = parseTeamBriefingMode(whole);
          return "error" in r ? undefined : raw === undefined ? undefined : r.mode;
        };
        const want = inForce(SETTINGS[0] as Setting<unknown>, { doc: parsed, parse: strict });
        assert.deepEqual(briefingModeInForce(agentRoot())[ID], want);
      });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const OWNER = "pi-config/extensions/subagents/briefing.ts";
const MODULE = OWNER.replace(/\.ts$/, "");
const READ_POINT = ["briefingModeInForce", "teamBriefingMode"];
/** What any module may take: the files' names and paths, defaults, the strict parse of a value it holds, types. */
const ANY = [
  "BRIEFING_FILE_NAME",
  "BRIEFING_MODE_FILE_NAME",
  "BRIEFING_MODES",
  "briefingPath",
  "briefingModePath",
  "briefingModeText",
  "defaultAgentDir",
  "defaultTeamBriefingMode",
  "parseTeamBriefingMode",
  "BriefingMode",
  "TeamBriefingModeFile",
  "TeamBriefingNow",
  "TeamBriefingModeInForce",
  "FileSettingInForce",
];
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/briefing-mode.ts": { names: ["writeTeamBriefingMode"], why: "the row's own PUT" },
};
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = { "server/briefing-mode.ts": { shows: "all", why: "the row's own GET (teamBriefingModeInfo)" } };
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  briefingModeInForce: () => ALL(),
  teamBriefingMode: () => ALL(),
};
/** Product modules that name either file outside the owner, and why none of them reads it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "shared/protocol.ts": "the wire type's comments",
  "server/briefing-mode.ts": "the row's comments name it; it reads through briefingModeInForce",
  "server/web-settings.ts": "its comments name the retired setting's files; it reads no briefing file",
  "server/app.ts": "the row's route comments name it; it calls server/briefing-mode.ts",
  "src/lib/settings-forms/general.ts": "the form's comments name the file its route reads; it sends no file read",
  "shared/settings/general.ts": "the declaration's resolves and comments name the old file; it reads no file",
};

describe("the coordinator's briefing mode has one read point", () => {
  test("only the owner reaches the owner's readers and opens its files", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: OWNER_ALLOWED }), [], "read the briefing mode file through briefingModeInForce");
    const naming = sources.filter((f) => f.path !== OWNER && /team-briefing-mode\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens team-briefing-mode.json");
    const oldNaming = sources.filter((f) => f.path !== OWNER && /team-briefing\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(oldNaming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens the old team-briefing.json");
  });

  test("every caller of the read point is a place a declaration names, or the row's GET", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf(sources, MODULE, READ_POINT).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the briefing mode is one of its places: add it to the follower's by");
    for (const m of ["pi-config/extensions/subagents/index.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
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
    assert.deepEqual(stray, [], "a module that reads the briefing mode is one of that setting's places (or shows it, SHOW_ONLY)");
  });

  test("the reads scan sees each form", () => {
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
    const r = (text: string) => readsThrough(text, READERS, READ_POINT.filter((n) => new RegExp(`\\b${n}\\b`).test(text)));
    assert.deepEqual(r("const mode = teamBriefingMode(agentDir());"), [ID]);
    assert.deepEqual(r("const f = briefingModeInForce(dir)[\"general.briefing-mode\"].value;"), ALL());
  });
});
