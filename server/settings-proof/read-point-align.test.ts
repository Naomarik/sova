// Settings → Alignment's file, one read point (rule R3; template in the settings rebuild's shared notes): each of its
// settings' value in force comes from server/align-settings.ts alignInForce, which the row's GET and every declared
// consumer call. Generated from the declarations (every setting kept in the `align` store, every pair of its values):
// save A through the owner's writer, read; save B, read; rewrite the file by hand, in place, keeping its time, size and
// inode, read. Each step reads the read point (alignInForce), the row's GET (alignSettingsInfo) and the read point over
// a chat's pick (alignInForcePick): an answer the read point caches, even one keyed on the file's stat, fails at the
// second save or the hand edit. A consumer's own cache is not this test's: the align mode's turn read
// (server/modes/engine.ts) is covered by its place proof (server/settings-proof/bindings/alignment.test.helper.ts,
// open-chats). Then a profile's override (stored kept, the profile's value in force, why), a document the strict
// parse refuses (every field its default), and a scan over every form of import: only the owner reaches the
// extension's readers, and only the row's GET, a show-only card or a module a declaration names calls the read point,
// and each setting a caller reads through it (the part of each reader's answer it takes,
// read-point-picks.test.helper.ts) is one it is a place of, or one it only shows.
// This replaces the store's rows in server/settings-readers.test.ts (READ_POINTS there).
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { importsOf } from "./imports.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit, type HandEdited } from "./read-point.test.helper";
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

/**
 * By hand (the shared handEdit: it reads, rewrites in place keeping the inode, byte length and time, and reads again),
 * the field written out even when it is the default. When the field adds more than the owner's indentation frees, the other fields take their shortest
 * values, which this test never reads.
 */
function handEditField<R>(field: string, v: unknown, read: () => R): HandEdited<R> {
  const file = alignSettingsFile();
  const size = statSync(file).size;
  return handEdit(
    file,
    (doc) => {
      const next = { ...doc, [field]: v };
      return JSON.stringify(next).length <= size ? next : { ...doc, style: "pm", visuals: true, [field]: v };
    },
    read,
  );
}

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
        // The other fields at their longest, so the hand edit has room to keep the file's length.
        assert.ok(!("error" in saveAlignSettingsBody({ version: 1, style: "simplified", visuals: false })));
        assert.ok(!("error" in saveAlignSettingsBody(body(field, a))));
        assert.deepEqual(reads(id), all(a), "after the first save");
        assert.ok(!("error" in saveAlignSettingsBody(body(field, b))));
        const edited = handEditField(field, a, () => reads(id));
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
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
/**
 * Every module that imports the extension's module beside the owner, the names it may take, and why. Any other
 * importer, any other name, and any import that takes the whole module (`import * as`, `export * from`, a default,
 * a bare or dynamic `import("…")`) fails: only the owner may reach the file's readers.
 */
const EXTENSION_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/sync/docs.ts": { names: ["ALIGN_SETTINGS_FILE", "parseAlignSettingsText"], why: "the mesh's document list: it names the file to sync its bytes and checks a copy before writing it, never acts on a value" },
  "server/modes/engine.ts": { names: ["AlignEagerness", "AlignStyle"], why: "types only" },
  "server/sova-settings.ts": { names: ["parseAlignSettings"], why: "the Create chat card checks a body before the owner saves it" },
  "pi-config/extensions/mode/minor.ts": { names: ["AlignEagerness", "AlignStyle"], why: "types only" },
  "pi-config/extensions/mode/prompt.ts": { names: ["ALIGN_EAGERNESS_LABELS", "ALIGN_STYLE_LABELS", "AlignEagerness", "AlignStyle"], why: "the notes' labels and types" },
  "pi-config/extensions/mode/state.ts": { names: ["isAlignEagerness", "isAlignStyle", "AlignEagerness", "AlignStyle"], why: "a chat's own pick, checked by the guards" },
  "pi-config/extensions/subagents/subagent-profiles.ts": { names: ["parseAlignOverride", "AlignOverride"], why: "a profile's own override, parsed from the profile, never the file" },
};
/** The read point's functions. */
const READ_POINT = ["alignInForce", "alignInForcePick", "alignSettingsInfo"];
/** Callers that only show or save the settings, the settings they show, and why. */
const SHOW_ONLY: Record<string, { shows: "all"; why: string }> = {
  "server/app.ts": { shows: "all", why: "the row's own GET /api/settings/align" },
  "server/sova-settings.ts": { shows: "all", why: "a Create chat's settings card reads and writes the file as the screen does" },
};
/**
 * Each function of the read point and the settings one use of its answer reads (read-point-picks.test.helper.ts
 * usesOf): alignInForce and alignInForcePick by id (whole, all three), the row's read by its settings.
 */
const ALL = () => SETTINGS.map((d) => d.id as Id);
const byId = (u: Use) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field).length ? ALL().filter((id) => id === u.field) : ALL());
const READERS: Record<string, (use: Use) => readonly Id[]> = {
  alignInForce: byId,
  alignInForcePick: byId,
  alignSettingsInfo: (u) => ("whole" in u || u.field === "settings" ? ALL() : []),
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
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    const text = readFileSync(p, "utf8");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
const importersOf = (module: string, names: string[]) =>
  imports.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();

describe("align has one read point", () => {
  test("the scan reads every form of import", () => {
    const forms = [
      'import { loadAlignSettings as l } from "./x";',
      'import type { AlignStyle } from "./x";',
      'import * as align from "./x";',
      'import align, { a } from "./x";',
      'export { alignSettingsReader } from "./x";',
      'export * from "./x";',
      'import "./x";',
      'const m = await import("./x");',
    ];
    assert.deepEqual(
      forms.map((t) => importsOf(t)),
      [["loadAlignSettings"], ["AlignStyle"], ["*"], ["a", "default"], ["alignSettingsReader"], ["*"], ["*"], ["*"]].map((names) => [{ spec: "./x", names }]),
    );
  });

  test("only the owner reaches the extension's module beyond the names allowed (its readers, the file's name)", () => {
    const reach = imports
      .filter((f) => f.path !== OWNER)
      .flatMap((f) => f.found.filter((i) => i.from === EXTENSION).flatMap((i) => i.names.filter((n) => !EXTENSION_ALLOWED[f.path]?.names.includes(n)).map((n) => `${f.path}: ${n}`)));
    assert.deepEqual(reach, [], "read Settings → Alignment's file through server/align-settings.ts alignInForce");
    // Each allowance is still used, so the list can't hold a stale exception.
    for (const m of Object.keys(EXTENSION_ALLOWED)) assert.ok(imports.find((f) => f.path === m)?.found.some((i) => i.from === EXTENSION), `${m} still imports the module`);
  });

  test("every caller of the read point is a place a declaration names, the row's read, or show-only", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf("server/align-settings", READ_POINT);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows an align setting is one of its places: add it to the follower's by");
    // The scan finds what it should: both declared consumers, and both show-only modules still call it.
    for (const m of ["server/modes/engine.ts", "server/chat-manager.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
  });

  test("each setting a caller reads through the read point is one it is a place of, or one it only shows", () => {
    const stray = importersOf("server/align-settings", READ_POINT)
      .filter((m) => m !== OWNER && !SHOW_ONLY[m])
      .flatMap((m) => {
        const src = imports.find((f) => f.path === m)!;
        return readsThrough(src.text, READERS, src.found.filter((i) => i.from === "server/align-settings").flatMap((i) => i.names))
          .filter((id) => !placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m)))
          .map((id) => `${m}: ${id}`);
      });
    assert.deepEqual(stray, [], "a module that reads an align setting is one of that setting's places (or shows it, SHOW_ONLY)");
  });

  test("the reads scan sees each form", () => {
    assert.deepEqual(Object.keys(READERS).sort(), [...READ_POINT].sort(), "each function of the read point says what it reads");
    // A snippet takes the readers it names.
    const r = (text: string) => readsThrough(text, READERS, READ_POINT.filter((n) => new RegExp(`\\b${n}\\b`).test(text)));
    assert.deepEqual(r('const v = alignInForcePick(pick)["alignment.visuals"].value;'), ["alignment.visuals"]);
    assert.deepEqual(r("return alignValues(alignInForce(subs, dir));"), ALL().sort());
    assert.deepEqual(r("const f = alignSettingsInfo().file;"), []);
    assert.deepEqual(r("read: () => alignSettingsInfo().settings,"), ALL().sort());
  });
});
