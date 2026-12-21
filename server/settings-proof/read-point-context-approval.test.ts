// Run: pnpm test -- server/settings-proof/read-point-context-approval.test.ts
// Settings → General's file (the `context-approval` store), one read point (rule R3): New context files and skills
// start on comes from server/context-approval-setting.ts contextApprovalInForce, read afresh on every call, which the
// row's GET/PUT (allowWithoutAsking) and every consumer (askingFirst / allowWithoutAsking) follow. Generated from the
// declaration (both values): save through the owner's writer, read; the other value; rewrite the file by hand in place
// keeping its time, size and inode, read. No file is on (the default); an unreadable, non-JSON or boolean-less file
// fails closed (asking first). Then a scan: only the owner names the file, and every module reading it is a declared
// place or the row's own GET/PUT.
// Time (R6): under 1 s fresh; the scan and three file states are the work.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { allowWithoutAsking, askingFirst, contextApprovalInForce, contextApprovalPath, setAllowWithoutAsking } from "../context-approval-setting";
import { importsOf } from "./imports.test.helper";
import { handEdit } from "./read-point.test.helper";

const ID = "general.context-approval";
const DECL = settingsList().find((d): d is Setting => isSetting(d) && d.id === ID)!;
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));
const reads = () => ({
  contextApprovalInForce: contextApprovalInForce()[ID].value,
  allowWithoutAsking: allowWithoutAsking(),
  askingFirst: askingFirst(),
});
const all = (v: boolean) => ({ contextApprovalInForce: v, allowWithoutAsking: v, askingFirst: !v });

describe("general.context-approval's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal(DECL.store, "context-approval");
    assert.equal((STORES["context-approval"] as Store).owner, "server/context-approval-setting.ts");
    assert.equal(DECL.kind, "switch");
  });

  for (const [a, b] of pairs([true, false]) as [boolean, boolean][])
    test(`save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
      setAllowWithoutAsking(a);
      assert.deepEqual(reads(), all(a), "after the first save");
      setAllowWithoutAsking(b);
      const edited = handEdit(contextApprovalPath(), (doc) => ({ ...doc, allowWithoutAsking: a }), reads);
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
      assert.deepEqual(contextApprovalInForce()[ID], { value: a, why: "stored", stored: a });
    });
});

describe("general.context-approval's read point says what is stored and why", () => {
  test("no file is on; a file without a boolean fails closed (asking first)", () => {
    unlinkSync(contextApprovalPath());
    assert.deepEqual(contextApprovalInForce()[ID], { value: true, why: "default", stored: undefined });
    for (const text of ["not json", "{}", JSON.stringify({ allowWithoutAsking: "yes" }), JSON.stringify({ v: 1 })]) {
      writeFileSync(contextApprovalPath(), text);
      assert.deepEqual(contextApprovalInForce()[ID], { value: false, why: "fails-closed", stored: undefined }, text);
      assert.equal(askingFirst(), true, text);
    }
    setAllowWithoutAsking(true);
    assert.deepEqual(contextApprovalInForce()[ID], { value: true, why: "stored", stored: true });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/context-approval-setting.ts";
const SHOW_ONLY: Record<string, string> = { "server/approvals-routes.ts": "Settings → General's own GET and PUT of the switch" };
const PLACES = ["server/approvals.ts", "server/projects/folder-rule.ts", "server/project-settings.ts"];
const READED = ["contextApprovalInForce", "allowWithoutAsking", "askingFirst"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
const sources = ["server", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    const text = readFileSync(p, "utf8");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });

describe("general.context-approval has one read point", () => {
  test("only the owner opens the file; every module reading the switch is a declared place or the row's GET/PUT", () => {
    const namers = sources.filter((f) => f.path !== OWNER && /context-approval\.json|CONTEXT_APPROVAL_FILE/.test(f.text)).map((f) => f.path);
    assert.deepEqual(namers, [], "only server/context-approval-setting.ts names the file");
    const callers = sources
      .filter((f) => f.path !== OWNER && f.found.some((i) => i.from === "server/context-approval-setting" && i.names.some((n) => n === "*" || READED.includes(n))))
      .map((f) => f.path)
      .sort();
    const named = new Set(placesOf(DECL).flatMap((p) => p.by ?? []));
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the switch is one of its places, or the row's GET/PUT");
    for (const m of [...PLACES, ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} reads the switch`);
    const owner = readFileSync(join(ROOT, OWNER), "utf8");
    assert.match(owner, /allowWithoutAsking\(\)[^}]*contextApprovalInForce\(\)/, "allowWithoutAsking reads the read point");
    assert.match(owner, /askingFirst[^\n]*contextApprovalInForce\(\)/, "askingFirst reads the read point");
  });
});
