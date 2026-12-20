// Settings → Merge Queue's landing override (`merge-queue-strategy` store, <state root>/merge-queue/<project key>/
// strategy.json), one read point (rule R3): merge-queue.land-here in force comes from server/merge-queue/strategy.ts
// strategyInForce(dir), read afresh at every call, and readOverride, effectiveHow and landHowSetting answer through the
// same file read. Generated over choices: save A through the owner's writer (writeOverride), read; save B, read;
// rewrite the file by hand, in place, keeping its time, size and inode, read. A cached answer anywhere fails at the
// second save or the hand edit. Then what is stored and why: missing, unreadable and refused files hold the default
// null; cleared and valid choices; each folder its own. Then the scans: only the owner opens strategy.json, callers
// are declared places or show-only, and each setting a caller reads is one it is a place of.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { LAND_HOWS } from "../../shared/merge-queue";
import { effectiveHow, readOverride, strategyInForce, writeOverride, type MergeQueueStrategyInForce } from "../merge-queue/strategy";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof MergeQueueStrategyInForce;
const ID = "merge-queue.land-here";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "merge-queue-strategy");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-mqs-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const fileOf = (dir: string) => join(dir, "strategy.json");
const VALUES = [LAND_HOWS[0], LAND_HOWS[1]];

function reads(dir: string) {
  const p = strategyInForce(dir)[ID];
  return {
    strategyInForce: { value: p.value, why: p.why, stored: p.stored },
    "readOverride (the row's read)": readOverride(dir)?.how ?? null,
    "effectiveHow (a landing's choice)": effectiveHow(undefined, dir).effective,
  };
}
const all = (v: unknown) => ({ strategyInForce: { value: v, why: "stored", stored: v }, "readOverride (the row's read)": v, "effectiveHow (a landing's choice)": v });

describe("the landing override's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the choice", () => {
    assert.equal((STORES["merge-queue-strategy"] as Store).owner, "server/merge-queue/strategy.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES) as [string, string][])
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      const dir = freshDir();
      writeOverride(dir, a as never);
      assert.deepEqual(reads(dir), all(a), "after the first save");
      writeOverride(dir, b as never);
      writeFileSync(fileOf(dir), `${readFileSync(fileOf(dir), "utf8")}${" ".repeat(256)}`);
      const edited = handEdit(fileOf(dir), (doc) => ({ ...doc, how: a }), () => reads(dir));
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
    });

  test("clearing removes the choice: the default null is in force and the project's choice stands", () => {
    const dir = freshDir();
    writeOverride(dir, "github-pr");
    assert.deepEqual(reads(dir), all("github-pr"));
    writeOverride(dir, null);
    assert.deepEqual(strategyInForce(dir)[ID], { value: null, why: "default", stored: undefined });
    assert.equal(effectiveHow("gitlab-mr", dir).effective, "gitlab-mr", "with no override the project's choice is effective");
  });
});

describe("the landing override's read point says what is stored and why", () => {
  test("missing, unreadable and refused files hold the default null; a valid choice is stored", () => {
    const dir = freshDir();
    const defaults = { value: null, why: "default", stored: undefined };
    assert.deepEqual(strategyInForce(dir)[ID], defaults);
    for (const text of ["not json", "{", "null", "[]", JSON.stringify({ how: "nope" }), JSON.stringify({ how: 3 }), JSON.stringify({ how: null }), JSON.stringify({ at: "x" })]) {
      writeFileSync(fileOf(dir), text);
      assert.deepEqual(strategyInForce(dir)[ID], defaults, text);
      assert.equal(readOverride(dir), null, text);
    }
    writeFileSync(fileOf(dir), JSON.stringify({ how: "gitlab-mr" }));
    assert.deepEqual(strategyInForce(dir)[ID], { value: "gitlab-mr", why: "stored", stored: "gitlab-mr" });
    assert.deepEqual(effectiveHow(undefined, dir), { effective: "gitlab-mr", from: "computer", computer: "gitlab-mr" });
  });

  test("each queue folder's file is its own and the read point reads it afresh", () => {
    const one = freshDir();
    const two = freshDir();
    writeOverride(one, "github-pr");
    assert.equal(strategyInForce(one)[ID].value, "github-pr");
    assert.deepEqual(strategyInForce(two)[ID], { value: null, why: "default", stored: undefined });
    writeOverride(two, "gitlab-mr");
    assert.equal(strategyInForce(two)[ID].value, "gitlab-mr");
    assert.equal(strategyInForce(one)[ID].value, "github-pr", "another folder's choice is its own");
    writeFileSync(fileOf(one), JSON.stringify({ how: "push-branch" }));
    assert.equal(strategyInForce(one)[ID].value, "push-branch", "read afresh on every call");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/merge-queue/strategy.ts";
const OWNER_MODULE = "server/merge-queue/strategy";
/** The read point and the owner's readers. */
const READ_POINT = ["strategyInForce", "readOverride", "effectiveHow", "landHowSetting"];
/** What any module may take from the owner beside the read point: types, pure helpers, constants and the writer. */
const ANY = ["LandHow", "RequestHow", "STRATEGY_FILE", "StrategyOverride", "EffectiveHow", "approvalHow", "isLandHow", "opensRequest", "publishes", "writeOverride"];
/** Modules that may take more from the owner: none. */
const PER: Record<string, { names: string[]; why: string }> = {};
/** Product modules that name strategy.json outside the owner, and why none of them opens it behind the read point. */
const NAMES_FILE: Record<string, string> = { "shared/settings/stores.ts": "the store's declaration" };
/** Callers that only show or save the landing choice, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/merge-queue/settings.ts": { shows: "all", why: "the Merge Queue screen's settings read: how a branch lands, the project's choice and this computer's" },
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "merge-queue-strategy");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER);
/** Every read of the read point is the one setting the store keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("the landing override has one read point", () => {
  test("only the owner reaches the owner's readers or opens strategy.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read this computer's landing choice through server/merge-queue/strategy.ts strategyInForce or its readers");
    const name = /["'`](?:[^"'`\n]*\/)?strategy\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens strategy.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the landing override is one of its places: add it to the follower's by");
    for (const m of ["server/merge-queue/queue.ts", "server/merge-queue/settings.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = callers()
      .filter((m) => !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = sources.find((f) => f.path === m)!;
        const taken = src.found.filter((i) => i.from === OWNER_MODULE).flatMap((i) => i.names);
        return readsThrough(src.text, READERS, taken)
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads the landing override is one of its places");
  });
});
