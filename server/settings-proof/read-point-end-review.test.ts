// Settings → General's End review (the `end-review` store, <agent dir>/end-review.json), one read point (rule R3).
// The file's owner is the mode extension (pi-config/extensions/mode/end-review.ts), which imports nothing of Sova's: its
// read point, endReviewInForce, answers the setting's value in force, what is stored and why, read afresh at every call;
// the engine, its prompt and done mark (endReviewOn) and the row's GET (server/end-review.ts) answer through it. Save
// false, read; save true, read; rewrite the file by hand, in place, keeping its time, size and inode, read. Then a
// missing, old, unreadable or unknown-version file reads as on, only a stored off turns it off, and a scan over every
// form of import: only the owner opens end-review.json, and only a place a declaration names, or the row's GET, calls
// the read point.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { inForce, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { agentRoot } from "../state-root";
import { endReviewInfo } from "../end-review";
import {
  END_REVIEW_FILE_NAME,
  endReviewInForce,
  endReviewOn,
  endReviewPath,
  parseEndReview,
  writeEndReview,
  type EndReviewInForce,
} from "../../pi-config/extensions/mode/end-review.ts";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";

type Id = keyof EndReviewInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "end-review");
const FILE = () => endReviewPath(agentRoot());
const ID = "general.end-review" as Id;
const valuesOf = (d: Setting): unknown[] => [true, false];

function reads(): Record<string, unknown> {
  return {
    endReviewInForce: endReviewInForce(agentRoot())[ID].value,
    endReviewOn: endReviewOn(agentRoot()),
    "GET /api/settings/end-review": endReviewInfo().on,
  };
}
const all = (v: unknown) => Object.fromEntries(Object.keys(reads()).map((k) => [k, v]));

describe("End review's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES["end-review"] as Store).owner, "pi-config/extensions/mode/end-review.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID], "a new setting of the file needs its field in endReviewInForce");
    assert.equal((STORES["end-review"] as Store).file, `~a/${END_REVIEW_FILE_NAME}`);
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
        assert.equal(writeEndReview(agentRoot(), a), null);
        assert.deepEqual(reads(), all(a), "after the first save");
        assert.equal(writeEndReview(agentRoot(), b), null);
        const edited = handEdit(FILE(), (doc) => ({ ...doc, on: a }), () => reads());
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
        assert.deepEqual(endReviewInForce(agentRoot())[ID], { value: a, why: "stored", stored: a });
      });
});

describe("missing, old, unreadable or unknown-version files read as on; only a stored off turns it off", () => {
  const DOCS: [string, unknown, boolean][] = [
    ["no file", "no file", true],
    ["not json", "not json", true],
    ["empty object", {}, true],
    ["version 2", { version: 2, on: false }, true],
    ["unknown field", { version: 1, on: false, later: true }, true],
    ["on not a boolean", { version: 1, on: "off" }, true],
    ["stored true", { version: 1, on: true }, true],
    ["stored false", { version: 1, on: false }, false],
    ["version 1 without on", { version: 1 }, true],
  ];
  for (const [label, doc, want] of DOCS)
    test(`${label}: reads ${want ? "on" : "off"}`, () => {
      if (doc === "no file") rmSync(FILE(), { force: true });
      else if (doc === "not json") writeFileSync(FILE(), doc);
      else writeFileSync(FILE(), JSON.stringify(doc));
      const got = endReviewInForce(agentRoot())[ID];
      assert.equal(got.value, want, label);
      if (doc === "no file" || doc === "not json" || doc === undefined) assert.deepEqual([got.why, got.stored], ["default", undefined]);
      assert.equal(endReviewOn(agentRoot()), want);
      assert.equal(endReviewInfo().on, want);
    });

  test("a save refuses anything but a boolean and replaces a malformed file with a good save", () => {
    writeFileSync(FILE(), "not json");
    assert.equal(endReviewOn(agentRoot()), true, "malformed reads as on");
    for (const bad of ["off", 0, 1, null, undefined, {}]) assert.ok(writeEndReview(agentRoot(), bad)?.error !== undefined, String(bad));
    assert.equal(writeEndReview(agentRoot(), false), null);
    assert.deepEqual(JSON.parse(readFileSync(FILE(), "utf8")), { version: 1, on: false });
    assert.equal(endReviewOn(agentRoot()), false);
    assert.deepEqual(parseEndReview(JSON.parse(readFileSync(FILE(), "utf8"))), { version: 1, on: false });
    for (const bad of [{ version: 2 }, { version: 1, on: "off" }, { version: 1, extra: 1 }, {}, null, []]) assert.ok("error" in parseEndReview(bad), `${JSON.stringify(bad)} is refused`);
    rmSync(FILE(), { force: true });
    assert.equal(existsSync(FILE()), false);
  });

  test("the read point is the shared in-force rule over the owner's parse, document by document", () => {
    const docs: (unknown | "no file" | "not json")[] = [undefined, {}, { version: 1 }, { version: 1, on: true }, { version: 1, on: false }, { version: 1, on: "off" }, { version: 2, on: false }, { version: 1, on: false, extra: 1 }, "not json", "no file"];
    for (const doc of docs)
      test(JSON.stringify(doc) ?? "undefined", () => {
        if (doc === "no file" || doc === undefined) rmSync(FILE(), { force: true });
        else if (doc === "not json") writeFileSync(FILE(), doc);
        else writeFileSync(FILE(), JSON.stringify(doc));
        const parsed = doc === "no file" || doc === "not json" || doc === undefined ? undefined : doc;
        const strict = (raw: unknown, whole: unknown) => {
          const r = parseEndReview(whole);
          return "error" in r ? undefined : raw === undefined ? undefined : r.on;
        };
        const want = inForce(SETTINGS[0] as Setting<unknown>, { doc: parsed, parse: strict });
        assert.deepEqual(endReviewInForce(agentRoot())[ID], want);
      });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const OWNER = "pi-config/extensions/mode/end-review.ts";
const MODULE = OWNER.replace(/\.ts$/, "");
const READ_POINT = ["endReviewInForce", "endReviewOn"];
const ANY = ["END_REVIEW_FILE_NAME", "endReviewPath", "endReviewText", "defaultAgentDir", "defaultEndReview", "parseEndReview", "EndReviewFile", "EndReviewInForce", "FileSettingInForce"];
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/end-review.ts": { names: ["writeEndReview", "endReviewPath"], why: "the row's own PUT and file footnote" },
};
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = { "server/end-review.ts": { shows: "all", why: "the row's own GET (endReviewInfo)" } };
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  endReviewInForce: () => ALL(),
  endReviewOn: () => ALL(),
};
/** Product modules that name the file outside the owner, and why none of them reads it. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "shared/protocol.ts": "the wire type's comments",
  "server/end-review.ts": "the row's comments name it; it reads through endReviewInForce",
  "server/app.ts": "the row's route comments name it; it calls server/end-review.ts",
  "src/lib/settings-forms/general.ts": "the form's comments name the file its route reads; it sends no file read",
  "shared/settings/general.ts": "the declaration's comments name it; it reads no file",
};

describe("End review has one read point", () => {
  test("only the owner reaches the owner's readers and opens its file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: OWNER_ALLOWED }), [], "read the end-review file through endReviewInForce");
    const naming = sources.filter((f) => f.path !== OWNER && /end-review\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens end-review.json");
  });

  test("every caller of the read point is a place a declaration names, or the row's GET", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf(sources, MODULE, READ_POINT).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows End review is one of its places: add it to the follower's by");
    for (const m of ["server/modes/engine.ts", "server/spec-review-needed.ts", "server/end-review.ts"]) assert.ok(callers.includes(m), `${m} calls the read point`);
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
    assert.deepEqual(stray, [], "a module that reads End review is one of that setting's places");
  });

  test("the reads scan sees each form", () => {
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
    const r = (text: string) => readsThrough(text, READERS, READ_POINT.filter((n) => new RegExp(`\\b${n}\\b`).test(text)));
    assert.deepEqual(r("const on = endReviewOn(agentDir());"), [ID]);
    assert.deepEqual(r("const f = endReviewInForce(dir)[\"general.end-review\"].value;"), ALL());
  });
});
