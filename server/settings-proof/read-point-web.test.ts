// Run: pnpm test -- server/settings-proof/read-point-web.test.ts
// Sova's own settings file (the `web` store), one read point (rule R3): each of its three settings' value in force
// comes from server/web-settings.ts webInForce, which every consumer calls and the row's GET (readWebSettings) reads
// the same rule for. Generated from the declarations (every ordered pair of each setting's values): save A through
// the owner's writer, read; save B, read; rewrite the file by hand in place, keeping its time, size and inode, read.
// A cached answer, even one keyed on the file's stat, fails at the second save or the hand edit. Then the old key, a
// document of another version and a corrupt file (the defaults), and a scan: only the owner opens the file, nothing
// outside it picks a setting out of readWebSettings, and every caller of webInForce is a declared place (or show-only).
// Time (R6): under 1 s fresh; the source scan and three settings' pairs are the work.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { stateRoot } from "../state-root";
import { readWebSettings, webInForce, writeWebSettings } from "../web-settings";
import { importsOf } from "./imports.test.helper";
import { readsThrough, type Use } from "./read-point-picks.test.helper";
import { handEdit } from "./read-point.test.helper";

type Id = "alignment.review" | "experimental.antigravity" | "general.chat-homes";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "web");
const FILE = (): string => join(stateRoot(), "settings.json");
const FIELD: Record<Id, { path: string; get(): unknown; body(v: unknown): unknown; set(doc: Record<string, unknown>, v: unknown): Record<string, unknown> }> = {
  "alignment.review": {
    path: "alignment.review",
    get: () => readWebSettings().alignment.review,
    body: (v) => ({ alignment: { review: v } }),
    set: (doc, v) => ({ ...doc, alignment: { ...(doc.alignment as object), review: v } }),
  },
  "experimental.antigravity": {
    path: "experimental.antigravity",
    get: () => readWebSettings().experimental.antigravity,
    body: (v) => ({ experimental: { antigravity: v } }),
    set: (doc, v) => ({ ...doc, experimental: { ...(doc.experimental as object), antigravity: v } }),
  },
  "general.chat-homes": {
    path: "storage.chatHomes",
    get: () => readWebSettings().storage.chatHomes,
    body: (v) => ({ storage: { chatHomes: v } }),
    set: (doc, v) => ({ ...doc, storage: { ...(doc.storage as object), chatHomes: v } }),
  },
};
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));

/** Each way the value is read: the read point and the row's GET. */
function reads(id: Id) {
  return { webInForce: webInForce()[id].value, "GET /api/settings": FIELD[id].get() };
}
const all = (v: unknown) => ({ webInForce: v, "GET /api/settings": v });

describe("the web store's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES.web as Store).owner, "server/web-settings.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id).sort(), Object.keys(FIELD).sort(), "a new web setting needs its field in webInForce");
  });

  for (const d of SETTINGS)
    for (const [a, b] of pairs([false, true]))
      test(`${d.id}: save ${String(a)}, save ${String(b)}, edit by hand back to ${String(a)}`, () => {
        const id = d.id as Id;
        assert.ok(!("error" in writeWebSettings(FIELD[id].body(a))));
        assert.deepEqual(reads(id), all(a), "after the first save");
        assert.ok(!("error" in writeWebSettings(FIELD[id].body(b))));
        const edited = handEdit(
          FILE(),
          (doc) => {
            const next = FIELD[id].set(doc, a);
            // Keep the file no larger than it was: the other switches take their shortest values when needed.
            return JSON.stringify(next).length <= statSync(FILE()).size
              ? next
              : FIELD[id].set({ ...doc, experimental: { antigravity: false }, alignment: { review: false }, storage: { chatHomes: true } }, a);
          },
          () => reads(id),
        );
        assert.deepEqual(edited.before, all(b), "after the second save");
        assert.deepEqual(edited.after, all(a), "after the hand edit");
        assert.equal(webInForce()[id].why, "stored");
      });
});

describe("the web store's read point says what is stored and why", () => {
  test("an older build's key counts until the new one is there (Adversarial review)", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { adversarialReview: true } }));
    assert.deepEqual(webInForce()["alignment.review"], { value: true, why: "stored", stored: true });
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { adversarialReview: true }, alignment: { review: false } }));
    assert.deepEqual(webInForce()["alignment.review"], { value: false, why: "stored", stored: false });
  });

  test("a document of another version, a corrupt file or none is the defaults", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 2, alignment: { review: true }, storage: { chatHomes: false }, experimental: { antigravity: true } }));
    for (const d of SETTINGS) assert.deepEqual(webInForce()[d.id as Id], { value: d.default, why: "default", stored: undefined }, d.id);
    writeFileSync(FILE(), "not json");
    for (const d of SETTINGS) assert.equal(webInForce()[d.id as Id].why, "default");
    writeFileSync(FILE(), "{}");
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/web-settings.ts";
/** Callers that only show or save the settings, and why. */
const SHOW_ONLY: Record<string, string> = { "server/sova-settings.ts": "a Create chat's settings card reads and writes the file as the screen does" };
const READ_POINT = ["webInForce"];
const ALL = () => SETTINGS.map((d) => d.id as Id);
const READERS: Record<string, (u: Use) => readonly Id[]> = {
  webInForce: (u) => ("whole" in u ? ALL() : ALL().filter((id) => id === u.field)),
};
const EXPECTED_CALLERS = ["server/chat-homes/place.ts", "server/antigravity/status.ts", "server/harness/pi/antigravity.ts", "server/models.ts", "server/app.ts", "server/chat-manager.ts", "server/sova-settings.ts"];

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
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    const text = readFileSync(p, "utf8");
    return { path, text, found: importsOf(text).map((i) => ({ from: from(i.spec), names: i.names })) };
  });
const importersOf = (module: string, names: string[]) =>
  sources.filter((f) => f.found.some((i) => i.from === module && i.names.some((n) => n === "*" || names.includes(n)))).map((f) => f.path).sort();

describe("the web store has one read point", () => {
  test("every caller of webInForce is a place a declaration names, or show-only", () => {
    const callers = importersOf("server/web-settings", READ_POINT);
    assert.deepEqual(callers, EXPECTED_CALLERS.filter((m) => callers.includes(m)).sort(), "the scan finds the consumers");
    for (const m of EXPECTED_CALLERS) assert.ok(callers.includes(m), `${m} calls webInForce`);
  });

  test("each setting a caller reads through webInForce is one it is a place of, or one it only shows", () => {
    const stray: string[] = [];
    for (const m of importersOf("server/web-settings", READ_POINT)) {
      if (m === OWNER || SHOW_ONLY[m]) continue;
      const src = sources.find((f) => f.path === m)!;
      for (const id of readsThrough(src.text, READERS, src.found.filter((i) => i.from === "server/web-settings").flatMap((i) => i.names))) {
        if (!placesOf(SETTINGS.find((d) => d.id === id)!).some((p) => p.by?.includes(m))) stray.push(`${m}: ${id}`);
      }
    }
    assert.deepEqual(stray, [], "a module that reads a web setting is one of that setting's places (or shows it, SHOW_ONLY)");
  });

  test("nothing outside the owner picks a setting out of readWebSettings; the helpers read through webInForce", () => {
    const pick = /readWebSettings\s*\(\s*\)\s*(?:\?\.|\.)\s*(?:alignment|experimental|storage)\b/;
    const picks = sources.filter((f) => f.path !== OWNER && pick.test(f.text)).map((f) => f.path);
    assert.deepEqual(picks, [], "read a web setting through webInForce, never out of readWebSettings");
    const owner = readFileSync(join(ROOT, OWNER), "utf8");
    for (const helper of ["reviewInForce", "antigravityOn", "chatHomesOn"]) assert.match(owner, new RegExp(`${helper}[^\\n]*webInForce\\(\\)`), `${helper} reads through webInForce`);
  });
});
