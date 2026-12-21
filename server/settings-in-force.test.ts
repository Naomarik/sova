// The value-in-force rule (shared/settings/in-force.ts) against each owner's own reader: for every declared
// setting, over edges generated from its kind (missing, both switch states, rule edges and one past them,
// every choice, wrong types, an old key alone and beside the new one, a document of the wrong version),
// `inForce(decl, {doc}).value` equals what the owner reads from the same file. Where they disagree, the row
// would say one thing and Sova do another. An owner that reads through the rule itself (Adversarial review's
// reviewInForce) would only be compared with itself: such a setting carries its value written out by hand
// (`expect`), and the rule and the owner are each held to that.
import "./testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { inForce, isSetting, oldKeyPath, settingsList, type Setting, type SettingId } from "../shared/settings";
import { OWNERS, STORE_OWNERS, cleanupOwners, setAt, without, type Owner } from "./settings-owners.test.helper";

after(cleanupOwners);

/** The values to try for a setting: its kind's edges and its owner's samples. */
function edges(d: Setting, o: Owner): unknown[] {
  const wrong = ["", "yes", 1, 0, null, [], {}, 2.5];
  const scale = d.scale ?? 1;
  switch (d.kind) {
    case "switch":
      return [true, false, ...(o.samples ?? []), ...wrong];
    case "number": {
      const r = d.rule?.kind === "whole" ? d.rule : null;
      const nums = r ? [r.min, r.max, r.min - 1, r.max + 1, Math.floor((r.min + r.max) / 2)] : [0, 1];
      return [...nums.map((v) => v * scale), ...nums.map((v) => v * scale + (scale > 1 ? 1 : 0.5)), String(nums[0]! * scale), ...wrong];
    }
    case "choice":
      return [...(d.choices ?? []), "not-a-choice", ...wrong];
    case "text":
      return ["x", "  padded  ", "a".repeat(5000), ...wrong];
    default:
      return [...(o.samples ?? []), "x", ["x"], [1], { model: 5 }, { model: "no-slash" }, ...wrong];
  }
}

const declared = settingsList().filter((d): d is Setting => isSetting(d) && !d.secret);

test("every declared setting has its owner's reader here", () => {
  assert.deepEqual(declared.map((d) => d.id).filter((id) => !OWNERS[id as SettingId] || !STORE_OWNERS[OWNERS[id as SettingId]!.store]), []);
});

describe("the value in force is what the owner reads", () => {
  for (const d of declared) {
    const o = OWNERS[d.id as SettingId];
    const store = o && STORE_OWNERS[o.store];
    if (!o || !store) continue;
    const base = store.base;
    test(d.id, () => {
      // A store of one value (key "") is a raw file: the document is the value itself, written as text.
      const docs: unknown[] =
        d.key === "" ? [undefined, ...edges(d, o).filter((v) => typeof v === "string")] : [undefined, {}, without(base, d.key), ...edges(d, o).map((v) => setAt(base, d.key, v))];
      for (const old of d.oldKeys ?? [])
        for (const v of edges(d, o)) {
          const at = oldKeyPath(old);
          docs.push(setAt(without(base, d.key), at, v), setAt(setAt(base, at, v), d.key, "not-a-value"));
          // A conditional old key: with its condition, without it, and beside a key that holds nothing usable.
          if (typeof old !== "string" && old.while) {
            const cond = old.while;
            const met = (doc: Record<string, unknown>) => setAt(doc, cond.key, cond.equals);
            docs.push(met(setAt(without(base, d.key), at, v)), met(setAt(setAt(base, at, v), d.key, "not-a-value")), setAt(setAt(without(base, d.key), at, v), cond.key, "another"));
          }
        }
      if ("version" in base) docs.push(setAt(setAt(base, d.key, edges(d, o)[0]), "version", 2));
      docs.push(...(o.docs ?? []));
      const parse = o.parse as ((raw: unknown, doc: unknown) => unknown) | undefined;
      const adjust = o.adjust as ((value: unknown, doc: unknown) => unknown) | undefined;
      for (const doc of docs) {
        const inherited: { value: unknown; from: string } | undefined = o.inherited?.(doc);
        const at = `${d.id} over ${JSON.stringify(doc)?.slice(0, 200)}`;
        const owner: unknown = o.pick(store.read(doc));
        const want: unknown = o.expect ? o.expect(doc) : owner;
        assert.deepEqual(inForce(d, { doc, parse, adjust, ...(inherited ? { inherited } : {}) }).value, want, at);
        if (o.expect) assert.deepEqual(owner, want, `the owner, ${at}`);
      }
    });
  }
});
