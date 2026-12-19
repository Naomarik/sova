// Settings → Alignment's file, one read point (rule R3; template in the settings rebuild's shared notes): each of its
// settings' value in force comes from server/align-settings.ts alignInForce, which the row's GET and every declared
// consumer call. Generated from the declarations (every setting kept in the `align` store, every pair of its values):
// save A through the owner's writer, read; save B, read; write the file by hand (same file, not through the owner),
// read. Every read is afresh: an answer cached by the read point or by a consumer's path fails at the second step or
// the hand edit. Then a profile's override (stored kept, the profile's value in force, why), a document the strict
// parse refuses (every field its default), and a scan: only the owner opens the file, and only the row's GET, a
// show-only card or a module a declaration names calls the read point. This replaces the store's rows in
// server/settings-readers.test.ts (READ_POINTS there).
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { alignInForce, alignInForcePick, alignSettingsFile, alignSettingsInfo, saveAlignSettingsBody, type AlignInForce } from "../align-settings";

type Id = keyof AlignInForce;
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "align");
const FIELD: Record<Id, "eagerness" | "style" | "visuals"> = { "alignment.eagerness": "eagerness", "alignment.style": "style", "alignment.visuals": "visuals" };

/** The values a setting can hold, from its declaration. */
const valuesOf = (d: Setting): unknown[] => (d.kind === "switch" ? [false, true] : [...(d.choices ?? [])]);
/** Every ordered pair of different values. */
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));

/** The file's settings as the GET answers them, one field set: what the screen's Save sends. */
function body(field: string, v: unknown): Record<string, unknown> {
  const now = alignSettingsInfo().settings as Record<string, unknown>;
  const next: Record<string, unknown> = { ...now, [field]: v };
  if (next.eagerness === "eager") delete next.eagerness;
  return next;
}

/** Each way the value is read: the read point, the row's GET, and a chat's path (no profile set). */
function reads(id: Id): Record<string, unknown> {
  return {
    "alignInForce": alignInForce(null)[id].value,
    "GET /api/settings/align": alignSettingsInfo().settings[FIELD[id]] ?? (id === "alignment.eagerness" ? "eager" : undefined),
    "a chat with no pick": alignInForcePick(undefined)[id].value,
  };
}
const all = (v: unknown) => ({ "alignInForce": v, "GET /api/settings/align": v, "a chat with no pick": v });

describe("align's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.align as Store).owner, "server/align-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(FIELD).sort(), "a new align setting needs its field in alignInForce");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs(valuesOf(d)))
      test(`${d.id}: save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
        const id = d.id as Id;
        const field = FIELD[id];
        assert.ok(!("error" in saveAlignSettingsBody(body(field, a))));
        assert.deepEqual(reads(id), all(a), "after the first save");
        assert.ok(!("error" in saveAlignSettingsBody(body(field, b))));
        assert.deepEqual(reads(id), all(b), "after the second save");
        // By hand: the same file rewritten in place, the field written out even when it is the default.
        const doc = JSON.parse(readFileSync(alignSettingsFile(), "utf8")) as Record<string, unknown>;
        writeFileSync(alignSettingsFile(), JSON.stringify({ ...doc, [field]: a }));
        assert.deepEqual(reads(id), all(a), "after the hand edit");
        assert.equal(alignInForce(null)[id].why, "stored");
      });
});

describe("align's read point says what is stored, what is in force and why", () => {
  test("a profile's field wins over the file, the file's value kept as stored", () => {
    saveAlignSettingsBody({ version: 1, style: "pm", visuals: true, eagerness: "careful" });
    const r = alignInForce({ name: "Writer", alignment: { style: "simplified" } });
    assert.deepEqual(r["alignment.style"], { value: "simplified", why: "overridden", stored: "pm", from: 'profile "Writer"' });
    assert.deepEqual(r["alignment.visuals"], { value: true, why: "stored", stored: true });
    assert.deepEqual(r["alignment.eagerness"], { value: "careful", why: "stored", stored: "careful" });
    const off = alignInForce({ name: "Quiet", alignment: { visuals: false, eagerness: "eager" } });
    assert.deepEqual(off["alignment.visuals"], { value: false, why: "overridden", stored: true, from: 'profile "Quiet"' });
    assert.deepEqual(off["alignment.eagerness"], { value: "eager", why: "overridden", stored: "careful", from: 'profile "Quiet"' });
  });

  test("one field the strict parse refuses makes every field its default; no file is the defaults", () => {
    writeFileSync(alignSettingsFile(), JSON.stringify({ version: 1, style: "simplified", visuals: "yes", eagerness: "careful" }));
    const r = alignInForce(null);
    for (const d of SETTINGS) assert.deepEqual(r[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    writeFileSync(alignSettingsFile(), "not json");
    for (const d of SETTINGS) assert.equal(alignInForce(null)[d.id as Id].why, "default");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/align-settings.ts";
const EXTENSION = "pi-config/extensions/mode/align-settings";
/** The extension's raw reads of the file: only the owner opens it. */
const RAW = ["loadAlignSettings", "alignSettingsReader", "ALIGN_SETTINGS_FILE", "parseAlignSettingsText"];
/** Modules allowed a raw name beside the owner, and why. */
const RAW_ALLOWED: Record<string, string> = { "server/sync/docs.ts": "the mesh's document list: it names the file to sync its bytes and checks a copy before writing it, never acts on a value" };
/** The read point's functions. */
const READ_POINT = ["alignInForce", "alignInForcePick", "alignSettingsInfo"];
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, string> = {
  "server/app.ts": "the row's own GET /api/settings/align",
  "server/sova-settings.ts": "a Create chat's settings card reads and writes the file as the screen does",
};

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
/** Each product module's imports: the repo path each names (no extension) and the names it takes. */
const imports = ["server", "src", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)).replace(/\.tsx?$/, "") : spec);
    const found = [...readFileSync(p, "utf8").matchAll(/import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)].map((m) => ({
      from: from(m[2]!),
      names: m[1]!.split(",").map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!),
    }));
    return { path, found };
  });
const importersOf = (module: string, names: string[]) =>
  imports.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => names.includes(n)))).map((f) => f.path).sort();

describe("align has one read point", () => {
  test("only the owner reads the file (the extension's raw readers and its name)", () => {
    const raw = importersOf(EXTENSION, RAW).filter((m) => m !== OWNER && !RAW_ALLOWED[m]);
    assert.deepEqual(raw, [], "read Settings → Alignment's file through server/align-settings.ts alignInForce");
  });

  test("every caller of the read point is a place a declaration names, the row's read, or show-only", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf("server/align-settings", READ_POINT);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows an align setting is one of its places: add it to the follower's by");
    // The scan finds what it should: both declared consumers, and both show-only modules still call it.
    for (const m of ["server/modes/engine.ts", "server/chat-manager.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
    for (const m of Object.keys(RAW_ALLOWED)) assert.ok(importersOf(EXTENSION, RAW).includes(m), `${m} still names the file`);
  });
});
