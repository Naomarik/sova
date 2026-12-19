// Sova's own settings file (the `web` store), one read point per setting that has moved to it (rule R3): today
// Settings → Alignment's Adversarial review, read through server/web-settings.ts reviewInForce, which a chat's first
// start and the settings card call; the screen's GET (readWebSettings) reads the same rule over the same file.
// Generated from the declaration (every ordered pair of its values): save A through the owner's writer, read; save B,
// read; rewrite the file by hand, in place, keeping its time, size and inode, read. An answer cached anywhere on the
// path, even one keyed on the file's stat, fails at the second step or the hand edit. Then the old key and a document of the wrong version, and a scan: only the row's
// GET, a show-only card or a module the declaration names calls the read point, and nothing outside the owner picks
// the value out of the whole store's read. The store's other settings keep their rows in server/settings-readers.test.ts.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { describe, test } from "node:test";
import { placesOf, settingsList, isSetting, STORES, type Setting, type Store } from "../../shared/settings";
import { stateRoot } from "../state-root";
import { readWebSettings, reviewInForce, writeWebSettings } from "../web-settings";
import { importsOf } from "./imports.test.helper";
import { handEdit } from "./read-point.test.helper";

const ID = "alignment.review";
const DECL = settingsList().find((d): d is Setting => isSetting(d) && d.id === ID)!;
const FILE = () => join(stateRoot(), "settings.json");
const pairs = (vs: unknown[]) => vs.flatMap((a) => vs.filter((b) => !Object.is(a, b)).map((b) => [a, b] as const));
/** Each way the value is read: the read point and the row's GET. */
const reads = () => ({ reviewInForce: reviewInForce().value, "GET /api/settings": readWebSettings().alignment.review });
const all = (v: unknown) => ({ reviewInForce: v, "GET /api/settings": v });

describe("alignment.review's read point follows every write", () => {
  test("the setting is kept in the web store, its owner the read point's module", () => {
    assert.equal(DECL.store, "web");
    assert.equal((STORES.web as Store).owner, "server/web-settings.ts");
    assert.equal(DECL.kind, "switch");
  });

  for (const [a, b] of pairs([false, true]))
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      assert.ok(!("error" in writeWebSettings({ alignment: { review: a } })));
      assert.deepEqual(reads(), all(a), "after the first save");
      assert.ok(!("error" in writeWebSettings({ alignment: { review: b } })));
      const edited = handEdit(FILE(), (doc) => ({ ...doc, alignment: { review: a } }), reads);
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
      assert.deepEqual(reviewInForce(), { value: a, why: "stored", stored: a });
    });
});

describe("alignment.review's read point says what is stored and why", () => {
  test("an older build's key counts until the new one is there", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { adversarialReview: true } }));
    assert.deepEqual(reviewInForce(), { value: true, why: "stored", stored: true });
    writeFileSync(FILE(), JSON.stringify({ version: 1, experimental: { adversarialReview: true }, alignment: { review: false } }));
    assert.deepEqual(reviewInForce(), { value: false, why: "stored", stored: false });
  });

  test("a document of another version, or none, is the default", () => {
    writeFileSync(FILE(), JSON.stringify({ version: 2, alignment: { review: true } }));
    assert.deepEqual(reviewInForce(), { value: false, why: "default", stored: undefined });
    assert.equal(readWebSettings().alignment.review, false);
    writeFileSync(FILE(), "not json");
    assert.deepEqual(reviewInForce(), { value: false, why: "default", stored: undefined });
  });
});

// ── The scan ────────────────────────────────────────────────────────────────

const ROOT = join(import.meta.dirname, "..", "..");
const OWNER = "server/web-settings.ts";
/** Callers that only show or save the setting, and why. */
const SHOW_ONLY: Record<string, string> = { "server/sova-settings.ts": "a Create chat's settings card reads and writes the switch as the screen does" };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(name) && !/\.test\.|test\.helper|\.fixture\./.test(name) ? [p] : [];
  });
}
const sources = ["server", "shared", "pi-config/extensions"]
  .flatMap((d) => files(join(ROOT, d)))
  .map((p) => {
    const path = relative(ROOT, p);
    const text = readFileSync(p, "utf8");
    const from = (spec: string) => (spec.startsWith(".") ? normalize(join(dirname(path), spec)) : spec).replace(/\.tsx?$/, "");
    const found = importsOf(text).map((i) => ({ from: from(i.spec), names: i.names }));
    return { path, text, found };
  });

/**
 * A module that calls readWebSettings and takes its `alignment` part, whose one field is the review switch: a property
 * read (`.alignment`, `["alignment"]`) or a destructured one (`{ alignment }`, `{ alignment: { review } }`).
 */
function picksAlignment(text: string): boolean {
  if (!/\breadWebSettings\b/.test(text)) return false;
  return /\.alignment\b|\[\s*["'`]alignment["'`]\s*\]/.test(text) || /\{[^=;]*\balignment\b[^=;]*\}\s*=\s*(?:await\s+)?readWebSettings\s*\(/.test(text);
}

describe("alignment.review has one read point", () => {
  test("every caller of the read point is a place the declaration names, or show-only", () => {
    const named = new Set(placesOf(DECL).flatMap((p) => p.by ?? []));
    const callers = sources.filter((f) => f.found.some((i) => i.from === "server/web-settings" && (i.names.includes("reviewInForce") || i.names.includes("*")))).map((f) => f.path).sort();
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows Adversarial review is one of its places: add it to the follower's by");
    for (const m of ["server/chat-manager.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
  });

  test("the pick scan sees every way of taking alignment out of the store's read", () => {
    const forms = [
      "const on = readWebSettings().alignment.review;",
      "const on = readWebSettings().alignment?.review;",
      "const s = readWebSettings(); use(s.alignment);",
      "const { alignment } = readWebSettings();",
      "const { experimental, alignment: { review } } = readWebSettings();",
      'const on = readWebSettings()["alignment"].review;',
    ];
    assert.deepEqual(forms.filter((t) => !picksAlignment(t)), []);
    assert.equal(picksAlignment("const { experimental } = readWebSettings();"), false);
  });

  test("nothing outside the owner picks the value out of the whole store's read", () => {
    const picks = sources.filter((f) => f.path !== OWNER && picksAlignment(f.text)).map((f) => f.path);
    assert.deepEqual(picks, [], "read Adversarial review through reviewInForce");
  });
});
