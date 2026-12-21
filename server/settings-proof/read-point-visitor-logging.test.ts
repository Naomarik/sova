// Settings → Public links' visitor switches (the `visitor-logging` store, visitor-logging.json) have one read point
// (rule R3): server/visitor-logging.ts visitorLoggingInForce, which readVisitorLogging (every consumer and the row's GET)
// is the values of. Generated from the declarations kept in the store: for each switch, save A through the owner's
// writer, read; save B, read; write the file by hand (not through the owner), read. An answer cached anywhere on the
// path fails at the second step or the hand edit. Then the file read whole (missing, not JSON, one bad value, an extra
// key: both off), and a scan: only the owner names the file, and every caller of the read point is a module a
// declaration names, or the row's read.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { stateRoot } from "../state-root";
import { readVisitorLogging, visitorLoggingInForce, writeVisitorLogging, type VisitorLoggingInForce } from "../visitor-logging";
import { importsOf } from "./imports.test.helper";
import { handEdit, type HandEdited } from "./read-point.test.helper";

const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "visitor-logging");
const FILE = () => join(stateRoot(), "visitor-logging.json");
type Id = keyof VisitorLoggingInForce;
const KEY: Record<Id, "logVisitors" | "forwardIp"> = { "public-links.log-visitors": "logVisitors", "public-links.forward-ip": "forwardIp" };

/** Each way the value is read: the read point and the values every consumer and the GET take. */
const reads = (id: Id) => ({ visitorLoggingInForce: visitorLoggingInForce()[id].value, readVisitorLogging: readVisitorLogging()[KEY[id]] });
const all = (v: boolean) => ({ visitorLoggingInForce: v, readVisitorLogging: v });
/** Save one switch as the page's PUT does: both, the other as it is. */
const save = (id: Id, v: boolean) => writeVisitorLogging({ ...readVisitorLogging(), [KEY[id]]: v });
/**
 * By hand (Process's handEdit: the file's time set back, `read()`, the file rewritten in place keeping its inode, byte
 * length and time, `read()` again): the document as it is, `key` set to `v`.
 */
const byHand = <R,>(key: string, v: boolean, read: () => R): HandEdited<R> => handEdit(FILE(), (doc) => ({ ...doc, [key]: v }), read);

describe("the visitor-logging store's read point follows every write", () => {
  test("the store's settings are the read point's, its owner the read point's module", () => {
    assert.equal((STORES["visitor-logging"] as Store).owner, "server/visitor-logging.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(visitorLoggingInForce()).sort());
  });

  for (const d of SETTINGS)
    for (const [a, b] of [[false, true], [true, false]] as const)
      test(`${d.id}: save ${a}, save ${b}, edit by hand back to ${a}`, () => {
        const id = d.id as Id;
        save(id, a);
        assert.deepEqual(reads(id), all(a), "after the first save");
        save(id, b);
        const edited = byHand(d.key, a, () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit (same size, same time, same inode)");
        assert.deepEqual(visitorLoggingInForce()[id], { value: a, why: "stored", stored: a });
      });
});

describe("the visitor-logging store is read whole", () => {
  test("no file: both off by default", () => {
    rmSync(FILE(), { force: true });
    for (const id of Object.keys(KEY) as Id[]) assert.deepEqual(visitorLoggingInForce()[id], { value: false, why: "default", stored: undefined });
  });

  test("a file not exactly the shape holds neither switch: both off", () => {
    for (const text of ["not json", JSON.stringify({ version: 1, logVisitors: true, forwardIp: "yes" }), JSON.stringify({ version: 1, logVisitors: true, forwardIp: true, extra: 1 }), JSON.stringify({ version: 2, logVisitors: true, forwardIp: true })]) {
      writeFileSync(FILE(), text);
      for (const id of Object.keys(KEY) as Id[]) assert.deepEqual(visitorLoggingInForce()[id], { value: false, why: "default", stored: undefined }, `${id}: ${text}`);
      assert.deepEqual(readVisitorLogging(), { logVisitors: false, forwardIp: false }, text);
    }
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/visitor-logging.ts";
const READ_POINT = ["visitorLoggingInForce", "readVisitorLogging"];
/** Callers that only show or save the switches, and why. */
const SHOW_ONLY: Record<string, string> = { "server/public-links-routes.ts": "Settings → Public links' visitor switches: their own GET and PUT (the row's read and save)" };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
const sources = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const text = readFileSync(p, "utf8");
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
const importersOf = (module: string, names: string[]) =>
  sources.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();

describe("the visitor-logging store has one read point", () => {
  test("only the owner names the file (and the store's declaration, which says where it is kept)", () => {
    const naming = sources
      .filter((f) => f.path !== OWNER && f.path !== "shared/settings/stores.ts" && /visitor-logging\.json/.test(f.text.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "")))
      .map((f) => f.path);
    assert.deepEqual(naming, [], "read the visitor switches through server/visitor-logging.ts visitorLoggingInForce");
  });

  test("every caller of the read point is a place a declaration names, or the row's read", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf("server/visitor-logging", READ_POINT);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows a visitor switch is one of its places: add it to the follower's by");
    for (const m of ["server/visitor-identity.ts", "server/share/tour-routes.ts", "server/share/preview-proxy.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
  });
});
