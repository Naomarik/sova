// Settings → Experimental's Hand a chat's plan to its workers (the `align-worker-card` store, <agent dir>/
// align-worker-card.json), one read point (rule R3, the template of server/settings-proof/read-point-align.test.ts).
// The file's owner is pi-config's mode extension (pi-config/extensions/mode/align-worker-card.ts), which imports
// nothing of Sova's: its read point, alignWorkerCardInForce, answers the switch's value in force, what is stored and
// why in the kit's shape, read afresh at every call, and the mode engine (alignWorkerCardOn, at each worker start and
// turn) and the row's GET (readWebSettings) answer through it. Generated from the declaration: for every ordered pair
// of its values, save A through the extension's writer, read; save B, read; rewrite the file by hand, in place, keeping
// its time, size and inode, read. Then the read point against the shared in-force rule over the owner's strict parse,
// document by document, and a scan over every form of import: only the owner opens the file, and only a place the
// declaration names, or the row's GET, calls the read point.
import "../testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { describe, test } from "node:test";
import { inForce, isSetting, placesOf, settingsList, STORES, type Setting, type Store } from "../../shared/settings";
import { agentRoot } from "../state-root";
import { readWebSettings } from "../web-settings";
import {
  alignWorkerCardInForce,
  alignWorkerCardOn,
  alignWorkerCardPath,
  parseAlignWorkerCard,
  readAlignWorkerCard,
  writeAlignWorkerCard,
} from "../../pi-config/extensions/mode/align-worker-card.ts";
import { handEdit, importersOf, pairs, productSources, reachBeyond } from "./read-point.test.helper";

const ID = "experimental.plan-to-workers";
const SETTINGS = settingsList().filter((d): d is Setting => isSetting(d) && d.store === "align-worker-card");
const FILE = () => alignWorkerCardPath(agentRoot());

const reads = () => ({
  alignWorkerCardInForce: alignWorkerCardInForce(agentRoot())[ID].value,
  readAlignWorkerCard: readAlignWorkerCard(agentRoot()).value.on,
  "GET /api/settings": readWebSettings().experimental.alignWorkerCard,
  "the mode engine (a worker's start, a turn)": alignWorkerCardOn(agentRoot()),
});
const all = (v: unknown) => Object.fromEntries(Object.keys(reads()).map((k) => [k, v]));

describe("the plan hand-off's read point follows every write", () => {
  test("the store is the one the declarations name, its owner the read point's module", () => {
    assert.equal((STORES["align-worker-card"] as Store).owner, "pi-config/extensions/mode/align-worker-card.ts");
    assert.deepEqual(SETTINGS.map((d) => d.id), [ID], "a new setting of the file needs its field in alignWorkerCardInForce");
  });

  for (const [a, b] of pairs([false, true]))
    test(`save ${a}, save ${b}, edit by hand back to ${a}`, () => {
      assert.equal(writeAlignWorkerCard(agentRoot(), a), null);
      assert.deepEqual(reads(), all(a), "after the first save");
      assert.equal(writeAlignWorkerCard(agentRoot(), b), null);
      const edited = handEdit(FILE(), (doc) => ({ ...doc, on: a }), reads);
      assert.deepEqual(edited.before, all(b), "after the second save");
      assert.deepEqual(edited.after, all(a), "after the hand edit");
      assert.deepEqual(alignWorkerCardInForce(agentRoot())[ID], { value: a, why: "stored", stored: a });
    });
});

describe("the plan hand-off's read point is the shared in-force rule over the owner's strict parse", () => {
  const docs: unknown[] = [{ version: 1, on: true }, { version: 1, on: false }, { version: 1 }, { version: 1, on: "yes" }, { version: 1, on: true, extra: 1 }, { version: 2, on: true }, "not json", "no file"];
  for (const doc of docs)
    test(JSON.stringify(doc), () => {
      if (doc === "no file") rmSync(FILE(), { force: true });
      else writeFileSync(FILE(), doc === "not json" ? doc : JSON.stringify(doc));
      const parsed = doc === "no file" || doc === "not json" ? undefined : doc;
      const want = inForce(SETTINGS[0] as Setting<unknown>, {
        doc: parsed,
        parse: (_raw, whole) => {
          const r = parseAlignWorkerCard(whole);
          return "error" in r ? undefined : r.on;
        },
      });
      assert.deepEqual(alignWorkerCardInForce(agentRoot())[ID], want);
    });
});

// ── The scan ────────────────────────────────────────────────────────────────

const sources = productSources();
const OWNER = "pi-config/extensions/mode/align-worker-card.ts";
const MODULE = OWNER.replace(/\.ts$/, "");
const READ_POINT = ["alignWorkerCardInForce", "readAlignWorkerCard", "alignWorkerCardOn"];
const ANY = ["ALIGN_WORKER_CARD_FILE_NAME", "alignWorkerCardPath", "alignWorkerCardText", "defaultAlignWorkerCard", "parseAlignWorkerCard", "AlignWorkerCardSetting", "AlignWorkerCardInForce"];
const OWNER_ALLOWED: Record<string, { names: string[]; why: string }> = {
  "server/web-settings.ts": { names: ["writeAlignWorkerCard"], why: "the row's own PUT" },
};
const SHOW_ONLY: Record<string, string> = { "server/web-settings.ts": "the row's own GET (readWebSettings), which shows the switch" };
const NAMES_FILE: Record<string, string> = {
  "shared/settings/stores.ts": "the store's declaration",
  "server/web-settings.ts": "the row's comments name it; it reads the file through alignWorkerCardOn",
  "shared/protocol.ts": "the wire type's comments",
};

describe("the plan hand-off has one read point", () => {
  test("only the owner reaches the owner's readers and opens its file", () => {
    assert.deepEqual(reachBeyond(sources, OWNER, { readPoint: READ_POINT, any: ANY, per: OWNER_ALLOWED }), [], "read the plan hand-off's file through alignWorkerCardInForce");
    const naming = sources.filter((f) => f.path !== OWNER && /align-worker-card\.json/.test(f.text)).map((f) => f.path);
    assert.deepEqual(naming.filter((m) => !NAMES_FILE[m]), [], "only the owner opens align-worker-card.json");
    for (const m of Object.keys(NAMES_FILE)) assert.ok(naming.includes(m), `${m} still names the file`);
  });

  test("every caller of the read point is a place the declaration names, or the row's GET", () => {
    const named = new Set(SETTINGS.flatMap((d) => placesOf(d).flatMap((p) => p.by ?? [])));
    const callers = importersOf(sources, MODULE, READ_POINT).filter((m) => m !== OWNER);
    assert.deepEqual(callers.filter((m) => !named.has(m) && !SHOW_ONLY[m]), [], "a module that follows the plan hand-off is one of its places: add it to the follower's by");
    for (const m of ["server/modes/engine.ts", ...Object.keys(SHOW_ONLY)]) assert.ok(callers.includes(m), `${m} calls the read point`);
  });
});
