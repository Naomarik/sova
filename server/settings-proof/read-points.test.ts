/**
 * The read points' rule (rule R3; shared/settings-kit/read-point.ts `ReadPoints`, the registry in
 * read-points.test.helper.ts). For every store the declarations name:
 *  - a store that keeps a setting, a secret included, has a registered read point, or waits with a reason; one that
 *    keeps none needs neither, and a pending reason for it is stale;
 *  - a registered read point is its store's owner's export (`by` names STORES[store].owner and a function it exports),
 *    and it answers exactly that store's declared settings, no more and no fewer, but those waiting with a reason; each
 *    answer is an InForce (value, stored, why);
 *  - nothing waits that its read point already answers, or that isn't its store's;
 *  - a registered read point's test (read-point-*.test.ts, the one that calls it) rewrites the file by hand through
 *    read-point.test.helper.ts handEdit, which owns the order (set the time, read, rewrite keeping size, mtime and inode,
 *    read again) and asserts the stat held: a cache keyed on them comes back stale there, where a hand edit that changes
 *    either, or a read primed before the time is set, is no test of it.
 * A setting's store isn't in its type, so only this test holds a read point to its store. And every kind of hand-off
 * (HANDOFF_KINDS) has its record tests: the start (the kit's handOffProblems, the build-twice check, each obliged
 * follower) in the unit tier, and the sweep over every other setting in the integration tier.
 */
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { HANDOFF_KINDS } from "../../shared/settings-kit/read-point";
import { isSetting, settingsList, STORES, type Setting, type StoreId } from "../../shared/settings";
import { PENDING_SETTINGS, PENDING_STORES, READ_POINTS } from "./read-points.test.helper";

// Every setting, secrets too: a store that keeps only a secret has one owner, and a read point or a reason to wait.
const declared = settingsList().filter((d): d is Setting => isSetting(d));
const settingsOf = (store: string) => declared.filter((d) => d.store === store).map((d) => d.id).sort();
const stores = Object.keys(STORES) as StoreId[];

describe("every store has its one read point, or waits with a reason", () => {
  test("a store that keeps a setting is registered or pending; one that keeps none is neither", () => {
    const missing = stores.filter((s) => settingsOf(s).length > 0 && !READ_POINTS[s] && !PENDING_STORES[s]);
    assert.deepEqual(missing, [], "register its read point in read-points.test.helper.ts READ_POINTS, or say why it waits (PENDING_STORES)");
    const stale = stores.filter((s) => (READ_POINTS[s] || PENDING_STORES[s]) && settingsOf(s).length === 0);
    assert.deepEqual(stale, [], "a store that keeps no setting needs no read point");
    assert.deepEqual(stores.filter((s) => READ_POINTS[s] && PENDING_STORES[s]), [], "a registered store doesn't wait");
    assert.deepEqual(Object.keys(PENDING_STORES).filter((s) => !(s in STORES)), [], "pending stores are declared stores");
  });

  for (const store of stores) {
    const point = READ_POINTS[store];
    if (!point) continue;
    test(`${store}: ${point.by} answers exactly its store's settings`, async () => {
      const [file, name] = point.by.split("#") as [string, string];
      assert.equal(file, (STORES[store] as { owner: string }).owner, "the read point is the store's owner's");
      const mod = (await import(`../../${file}`)) as Record<string, unknown>;
      assert.equal(typeof mod[name], "function", `${file} exports the function ${name}`);
      const answer = (await point.read()) as Record<string, { value?: unknown; why?: unknown }>;
      const want = settingsOf(store).filter((id) => !PENDING_SETTINGS[id as keyof typeof PENDING_SETTINGS]);
      assert.deepEqual(Object.keys(answer).sort(), want);
      for (const [id, a] of Object.entries(answer)) assert.ok(a && "value" in a && typeof a.why === "string", `${id}: an InForce (value, stored, why)`);
    });
  }

  test("a pending setting is its registered store's, and its read point doesn't answer it", async () => {
    for (const id of Object.keys(PENDING_SETTINGS)) {
      const d = declared.find((x) => x.id === id);
      assert.ok(d, `${id} is a declared setting`);
      const point = READ_POINTS[d.store as StoreId];
      assert.ok(point, `${id}: its store ${d.store} has a read point (else the whole store waits)`);
      assert.ok(!(id in ((await point.read()) as object)), `${id}: ${point.by} answers it now: take it out of PENDING_SETTINGS`);
    }
  });
});

describe("every read point's test edits its file by hand, keeping its size and time", () => {
  const dir = import.meta.dirname;
  const tests = readdirSync(dir)
    .filter((f) => /^read-point-.+\.test\.ts$/.test(f))
    .map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8") }));
  /** The test imports the shared handEdit (its own copy could drop the stat check) and calls it. */
  const editsKeepingStat = (text: string) =>
    /import\s*\{[^}]*\bhandEdit\b[^}]*\}\s*from\s*"\.\/read-point\.test\.helper"/.test(text) && /\bhandEdit\(/.test(text);

  for (const store of stores) {
    const point = READ_POINTS[store];
    if (!point) continue;
    const name = point.by.split("#")[1]!;
    test(`${store}: the test that calls ${name} edits the file by hand through the shared handEdit`, () => {
      const mine = tests.filter((t) => new RegExp(`\\b${name}\\(`).test(t.text));
      assert.ok(mine.length > 0, `a read-point-*.test.ts calls ${name}`);
      assert.deepEqual(
        mine.filter((t) => !editsKeepingStat(t.text)).map((t) => t.file),
        [],
        `rewrite the file by hand with read-point.test.helper.ts handEdit (it reads, rewrites keeping size, mtime and inode, and reads again): a cache keyed on size and mtime is missed otherwise`,
      );
    });
  }
});

describe("every kind of hand-off has its record test", () => {
  test("each kind's helper declares its HandOff, and its two files register the generated test's start and sweep", () => {
    const read = (f: string) => (existsSync(join(import.meta.dirname, f)) ? readFileSync(join(import.meta.dirname, f), "utf8") : "");
    const missing = HANDOFF_KINDS.filter((k) => {
      const calls = (f: string, part: string) => new RegExp(`\\bhandOffTests\\([^)]*"${part}"\\)`).test(read(f));
      return !new RegExp(`kind:\\s*"${k}"`).test(read(`handoff-${k}.test.helper.ts`)) || !calls(`handoff-${k}.test.ts`, "start") || !calls(`handoff-${k}.integration.test.ts`, "sweep");
    });
    assert.deepEqual(missing, [], "handoff-<kind>.test.helper.ts declares the kind's HandOff; handoff-<kind>.test.ts calls handOffTests(…, \"start\") and handoff-<kind>.integration.test.ts handOffTests(…, \"sweep\")");
  });
});
