// Settings → General's "New context files and skills start on" (`context-approval` store, <state root>/context-approval.json),
// one read point (rule R3, the template of read-point-session-titles.test.ts): general.context-approval's value in force
// comes from server/context-approval-setting.ts contextApprovalInForce, read afresh at every call through the shared
// in-force rule, and allowWithoutAsking and askingFirst answer through the same read. Generated over the switch's values:
// save A through the owner's writer (setAllowWithoutAsking), read; save B, read; rewrite the file by hand, in place,
// keeping its time, size and inode, read. A cached answer anywhere on the path fails at the second save or the hand edit.
// Then what is stored and why: no file holds the default on (true); a stored boolean is stored; a file that is there and
// unreadable, not JSON, or holding no boolean fails closed (false, asking first) with the owner's warning. Then the scans:
// only the owner opens context-approval.json, callers are declared places or show-only, and each setting a caller reads is
// one it is a place of.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import {
  allowWithoutAsking,
  askingFirst,
  contextApprovalInForce,
  contextApprovalPath,
  setAllowWithoutAsking,
  type ContextApprovalInForce,
} from "../context-approval-setting";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

type Id = keyof ContextApprovalInForce;
const ID = "general.context-approval";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "context-approval");
const dirs: string[] = [];
const freshDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "sova-ca-read-point-"));
  dirs.push(dir);
  return dir;
};
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});
const VALUES = [true, false];

/** Each way the switch is read: the read point and the owner's reader. */
function reads(file = contextApprovalPath()) {
  const p = contextApprovalInForce(file)[ID];
  return { contextApprovalInForce: { value: p.value, why: p.why, stored: p.stored }, "allowWithoutAsking (the reader)": allowWithoutAsking(file) };
}
const all = (v: boolean) => ({ contextApprovalInForce: { value: v, why: "stored", stored: v }, "allowWithoutAsking (the reader)": v });
const defaultOn = { contextApprovalInForce: { value: true, why: "default", stored: undefined }, "allowWithoutAsking (the reader)": true };
const failsClosed = { contextApprovalInForce: { value: false, why: "fails-closed", stored: undefined }, "allowWithoutAsking (the reader)": false };

describe("context approval's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module, its one setting the switch", () => {
    assert.equal((STORES["context-approval"] as Store).owner, "server/context-approval-setting.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID]);
  });

  for (const [a, b] of pairs(VALUES) as [boolean, boolean][])
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      const file = contextApprovalPath();
      setAllowWithoutAsking(a);
      assert.deepEqual(reads(), all(a), "after the first save");
      setAllowWithoutAsking(b);
      const edited = handEdit(file, (doc) => ({ ...doc, allowWithoutAsking: a }), () => reads());
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
      assert.equal(askingFirst(), !a);
    });
});

describe("context approval's read point says what is stored and why", () => {
  test("no file is the default on; a stored true or false is stored; a file there and unusable fails closed with the owner's warning", () => {
    const file = contextApprovalPath();
    rmSync(file, { force: true });
    assert.deepEqual(reads(), defaultOn);
    assert.equal(askingFirst(), false);
    for (const v of VALUES) {
      writeFileSync(file, JSON.stringify({ allowWithoutAsking: v }));
      assert.deepEqual(reads(), all(v));
    }
    writeFileSync(file, JSON.stringify({ allowWithoutAsking: true, extra: 1 }));
    assert.deepEqual(reads(), all(true), "an extra key doesn't refuse the stored switch");
    const warn = console.warn;
    const warnings: string[] = [];
    console.warn = (...a: unknown[]) => void warnings.push(a.join(" "));
    try {
      for (const bad of ["{", "garbage", "null", "[]", "3", "true", "{}", '{"allowWithoutAsking":"yes"}']) {
        writeFileSync(file, bad);
        assert.deepEqual(reads(), failsClosed, bad);
        assert.equal(askingFirst(), true, bad);
      }
      rmSync(file, { force: true });
      mkdirSync(file);
      assert.deepEqual(reads(), failsClosed, "unreadable (a folder where the file should be)");
      assert.equal(askingFirst(), true);
      rmSync(file, { recursive: true, force: true });
    } finally {
      console.warn = warn;
    }
    assert.ok(warnings.some((w) => /not JSON/.test(w)) && warnings.some((w) => /unreadable/.test(w)), warnings.join("\n"));
    assert.deepEqual(reads(), defaultOn, "removed again: the default");
    assert.equal(askingFirst(), false);
  });

  test("each file is its own and the read point reads it afresh", () => {
    const dir = freshDir();
    const one = join(dir, "one.json");
    const two = join(dir, "two.json");
    writeFileSync(one, JSON.stringify({ allowWithoutAsking: false }));
    assert.equal(contextApprovalInForce(one)[ID].value, false);
    assert.deepEqual(reads(two), defaultOn, "the second file is its own");
    writeFileSync(two, JSON.stringify({ allowWithoutAsking: true }));
    assert.deepEqual(reads(two), all(true));
    assert.equal(contextApprovalInForce(one)[ID].value, false, "another file doesn't change the first");
    writeFileSync(one, JSON.stringify({ allowWithoutAsking: true }));
    assert.equal(contextApprovalInForce(one)[ID].value, true, "read afresh on every call");
    assert.ok(readFileSync(one, "utf8").includes("true"), "reading never rewrites the file");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const OWNER = "server/context-approval-setting.ts";
const OWNER_MODULE = "server/context-approval-setting";
/** The read point and the owner's readers. */
const READ_POINT = ["contextApprovalInForce", "allowWithoutAsking", "askingFirst"];
/** What any module may take from the owner beside the read point: the file name and path, the writer and the type. */
const ANY = ["CONTEXT_APPROVAL_FILE", "ContextApprovalInForce", "contextApprovalPath", "setAllowWithoutAsking"];
/** Modules that may take the whole owner module (a dynamic import): named with why. */
const PER: Record<string, { names: string[]; why: string }> = {
  "server/project-settings.ts": { names: ["*"], why: "dynamically imports askingFirst for the Project Settings tab's context-approval row" },
};
/** Product modules that name context-approval.json outside the owner, and why none of them opens the file behind the read point. */
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
};
/** Callers that only show or save the switch, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/approvals-routes.ts": { shows: "all", why: "Settings → General's own GET and PUT of New context files and skills start on" },
};

const sources = productSources();
const declared = settingsList().filter((d) => isSetting(d) && d.store === "context-approval");
const named = new Set(declared.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
const callers = () => importersOf(sources, OWNER_MODULE, READ_POINT).filter((m) => m !== OWNER).sort();
/** Every read of the read point is the one setting the file keeps. */
const READERS: Record<string, (use: Use) => readonly Id[]> = Object.fromEntries(READ_POINT.map((n) => [n, () => [ID as Id]]));

describe("context approval has one read point", () => {
  test("only the owner reaches the owner's readers or opens context-approval.json", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: PER }), [], "read the context-approval switch through server/context-approval-setting.ts contextApprovalInForce or its readers");
    for (const m of Object.keys(PER)) assert.ok(sources.find((f) => f.path === m)?.found.some((i) => i.from === OWNER_MODULE), `${m} still imports the owner`);
    const name = /["'`](?:[^"'`\n]*\/)?context-approval\.json["'`]/;
    const naming = sources.filter((f) => f.path !== OWNER && name.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens context-approval.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
    assert.ok(name.test(sources.find((f) => f.path === OWNER)!.text), "the file scan finds the owner's own read");
  });

  test("every caller of the read point is a place a declaration names, or show-only", () => {
    const found = callers();
    assert.deepEqual(found.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the context-approval switch is one of its places: add it to the follower's by");
    for (const m of ["server/approvals-routes.ts", "server/approvals.ts", "server/project-settings.ts", "server/projects/folder-rule.ts"]) assert.ok(found.includes(m), `${m} calls the read point`);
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
    assert.deepEqual(stray, [], "a module that reads the context-approval switch is one of its places");
  });
});
