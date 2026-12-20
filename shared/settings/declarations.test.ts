// The declarations of Settings (shared/settings/): each one well formed, each setting followed by at least
// one place, its default a value it can hold, the value-in-force rule over its edges, and the retired values.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig } from "../../pi-config/extensions/topic-outline/config.ts";
import { describe, test } from "node:test";
import {
  CONTEXTS,
  DECLARED_SCREENS,
  MOMENTS,
  RETIRED,
  SCREENS,
  STORES,
  STORE_IDS,
  action,
  declOf,
  fact,
  inForce,
  isAction,
  isSetting,
  oldKeyPath,
  placesOf,
  screen,
  searchLabelOf,
  setting,
  settingsList,
  storedValue,
  valueAt,
  type Decl,
  type Setting,
  type Store,
  whereKept,
} from "./index";
import { check } from "../form-rules";

const all = settingsList();

describe("every declaration", () => {
  test("is listed once, under its own id and its own screen, with a label", () => {
    const ids = all.map((d) => d.id);
    assert.equal(new Set(ids).size, ids.length, "an id is declared twice");
    for (const d of all) {
      assert.equal(declOf(d.id), d, d.id);
      assert.ok((SCREENS as readonly string[]).includes(d.id.split(".")[0]!), d.id);
      assert.ok(d.label.trim(), d.id);
    }
  });

  test("a setting or an action names at least one place that follows it, from the fixed words", () => {
    for (const d of all.filter((d) => d.kind !== "fact")) {
      const places = placesOf(d);
      assert.ok(places.length > 0, `${d.id} names no place`);
      for (const p of places) {
        assert.ok(p.context in CONTEXTS, `${d.id}: ${p.context}`);
        assert.ok(p.when in MOMENTS, `${d.id}: ${p.when}`);
      }
    }
  });

  test("every module a place names (by), and every module that writes a value set elsewhere, exists", () => {
    const root = join(import.meta.dirname, "../..");
    const missing = all.flatMap((d) => {
      const mods = [...placesOf(d).flatMap((p) => p.by), ...(isSetting(d) && d.setElsewhere ? d.setElsewhere.by : [])];
      return mods.filter((m) => !existsSync(join(root, m))).map((m) => `${d.id}: ${m}`);
    });
    assert.deepEqual(missing, []);
  });

  test("names a store that exists, and a setting's default is a value it can hold", () => {
    for (const d of all) {
      const store = isSetting(d) ? d.store : isAction(d) ? d.store : d.source === "probe" ? undefined : d.source;
      if (store !== undefined) assert.ok(store in STORES, `${d.id}: ${store}`);
      if (!isSetting(d)) continue;
      if (d.default === null || d.ownerParse || (d.kind === "text" && d.secret)) continue;
      const doc = d.key === "" ? d.default : { ...(STORES[d.store] as Store).requires, ...(d.key.split(".").reduceRight<unknown>((v, k) => ({ [k]: v }), d.default) as object) };
      assert.deepEqual(storedValue(d, doc), d.default, `${d.id}'s default doesn't read back as itself`);
      if (d.kind === "number" && d.rule) assert.ok(check(d.rule, (d.default as number) / (d.scale ?? 1)).ok, `${d.id}'s default breaks its rule`);
      if (d.kind === "choice" && d.choices) assert.ok(d.choices.includes(d.default), d.id);
    }
  });

  test("a condition names a declared switch or value", () => {
    for (const d of all) for (const c of [d.visibleWhen, d.enabledWhen]) if (c) assert.ok(declOf(c.setting), `${d.id} depends on ${c.setting}`);
  });

  test("summaries.line-models' default carries each summarizer's limit from topic-outline's defaultConfig (item 76)", () => {
  const d = declOf("summaries.line-models")!;
  assert.ok(isSetting(d), "summaries.line-models is a declared setting");
  const def = d.default as { primary: { timeoutMs?: number; maxBudgetUsd?: number }; fallback: { timeoutMs?: number; maxBudgetUsd?: number } | null };
  for (const [i, model] of [def.primary, def.fallback].entries()) {
    const built = defaultConfig().summarizers[i]!;
    assert.equal(model?.timeoutMs, built.timeoutMs, `summarizer ${i}'s timeoutMs is defaultConfig's`);
    assert.equal(model?.maxBudgetUsd, built.maxBudgetUsd, `summarizer ${i}'s maxBudgetUsd is defaultConfig's`);
  }
  assert.equal(declOf("summaries.line-models") && (d as { setElsewhere?: { by: string[] } }).setElsewhere?.by[0], "server/sova-settings.ts", "the summaries.limits card sets the limits");
});

test("two settings never share one key of one store", () => {
    const seen = new Map<string, string>();
    for (const d of all.filter(isSetting)) {
      const at = `${d.store}:${d.key}`;
      assert.ok(!seen.has(at), `${d.id} and ${seen.get(at)} are both ${at}`);
      seen.set(at, d.id);
    }
  });
});

describe("the factories refuse a declaration that isn't one", () => {
  const base = { kind: "switch", label: "X", default: false, store: "decisions", key: "x", save: "staged", followers: [{ context: "decisions", when: "next-check", by: ["server/x.ts"] }] } as const;
  test("no place that follows it", () => {
    // @ts-expect-error: a setting with no follower doesn't type check
    assert.throws(() => setting({ ...base, id: "decisions.x", followers: [] }), /names no place/);
    assert.throws(() => setting({ ...base, id: "decisions.x", followers: [] as unknown as typeof base.followers }), /names no place/);
    // @ts-expect-error: nor an action with no effect
    assert.throws(() => action({ id: "decisions.y", label: "Y", effects: [] }), /names no place/);
  });
  test("an unknown place or moment, a bad id, no screen, no label", () => {
    assert.throws(() => setting({ ...base, id: "decisions.x", followers: [{ context: "nowhere" as "decisions", when: "next-check", by: ["server/x.ts"] }] }), /unknown place/);
    assert.throws(() => setting({ ...base, id: "decisions.x", followers: [{ context: "decisions", when: "someday" as "next-check", by: ["server/x.ts"] }] }), /unknown moment/);
    assert.throws(() => setting({ ...base, id: "decisions.x", followers: [{ context: "decisions", when: "next-check", by: [] }] }), /no module that acts on it/);
    assert.throws(() => setting({ ...base, id: "decisions.x", setElsewhere: { where: "a menu", by: [] } }), /say where, and the modules that write it/);
    assert.throws(() => setting({ ...base, id: "Decisions" }), /isn't a declaration id/);
    assert.throws(() => setting({ ...base, id: "nowhere.x" }), /names no screen/);
    assert.throws(() => fact({ id: "decisions.z", label: " ", source: "probe" }), /no label/);
    assert.throws(() => fact({ id: "decisions.z", label: "Z", searchLabel: " ", source: "probe" }), /blank searchLabel/);
    assert.throws(() => setting({ ...base, id: "decisions.x", searchLabel: "" }), /blank searchLabel/);
    assert.ok(fact({ id: "decisions.z", label: "Z", searchLabel: "Zed", source: "probe" }));
  });
  test("this browser's page alone can't follow a value kept anywhere else", () => {
    assert.throws(() => setting({ ...base, id: "decisions.x", followers: [{ context: "page", when: "at-once", by: ["server/x.ts"] }] }), /names only this browser's page/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", store: "decisions", effects: [{ context: "page", when: "at-once", by: ["server/x.ts"] }] }), /names only this browser's page/);
    assert.ok(setting({ ...base, id: "decisions.x", followers: [{ context: "page", when: "at-once", by: ["server/x.ts"] }, { context: "decisions", when: "next-check", by: ["server/x.ts"] }] }));
    // Unless the store is kept for the pages alone, and says why (the keyboard sets).
    assert.ok(action({ id: "keyboard.y", label: "Y", store: "keyboard-sets", effects: [{ context: "page", when: "at-once", by: ["src/x.ts"] }] }));
    for (const s of STORE_IDS.filter((s) => (STORES[s] as Store).pagesOnly !== undefined)) {
      assert.ok((STORES[s] as Store).pagesOnly!.trim(), `${s} is kept for the pages: say why`);
      assert.notEqual((STORES[s] as Store).place, "browser", `${s} is the browser's own: pagesOnly says nothing`);
    }
  });
  test("a question built by a function names the function, and says what it asks", () => {
    const by = { module: "src/lib/keyboard-edits.ts", name: "recordingQuestion" };
    assert.throws(() => setting({ ...base, id: "decisions.x", confirmBy: by }), /say what it asks/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmBy: { module: "nowhere", name: "f" }, effects: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] }), /name a module/);
    assert.ok(setting({ ...base, id: "decisions.x", confirm: "the key's warning", confirmBy: by }));
    // Every declared one is a function its module exports.
    for (const d of settingsList()) {
      const c = (d as { confirmBy?: { module: string; name: string } }).confirmBy;
      if (!c) continue;
      const text = readFileSync(join(import.meta.dirname, "..", "..", c.module), "utf8");
      assert.match(text, new RegExp(`export function ${c.name}\\(`), `${d.id}: ${c.module} exports no function ${c.name}`);
    }
  });
  test("a button's confirm options are boolean checkboxes beside its question, with a key for each mark", () => {
    const ok = action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmOptions: [{ key: "delete-data", label: "Also delete its data" }, { key: "keep-copy", label: "Keep a copy", default: true }], effects: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] });
    assert.deepEqual(ok.confirmOptions?.map((o) => [o.key, o.default]), [["delete-data", undefined], ["keep-copy", true]]);
    const effects = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmOptions: [{ key: "", label: "X" }], effects: [...effects] }), /no spaces or #/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmOptions: [{ key: "a#b", label: "X" }], effects: [...effects] }), /no spaces or #/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmOptions: [{ key: "a b", label: "X" }], effects: [...effects] }), /no spaces or #/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmOptions: [{ key: "a", label: " " }], effects: [...effects] }), /no label/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirm: "Sure?", confirmOptions: [{ key: "a", label: "A" }, { key: "a", label: "B" }], effects: [...effects] }), /twice/);
    assert.throws(() => action({ id: "decisions.y", label: "Y", confirmOptions: [{ key: "a", label: "A" }], effects: [...effects] }), /no question to ask them beside/);
  });
  test("only a project's file saves by its own confirm, and it always does", () => {
    assert.throws(() => setting({ ...base, id: "decisions.x", save: "own-confirm" }), /isn't in a project's file/);
    for (const [id, store] of Object.entries(STORES) as [string, Store][])
      if (store.place === "project-file") assert.throws(() => setting({ ...base, id: "decisions.x", store: id as "decisions", save: "staged" }), /must save by its own confirm/, id);
  });
  test("the whole store (key \"\") only for a store of one value, and such a store only that way", () => {
    assert.throws(() => setting({ ...base, id: "decisions.x", key: "" }), /a store of keys/);
    assert.throws(() => setting({ ...base, id: "decisions.x", kind: "text", default: "", store: "decisions-key", key: "k" }), /a store of one value/);
  });
  test("an unknown store", () => {
    assert.throws(() => setting({ ...base, id: "decisions.x", store: "nowhere" as "decisions" }), /unknown store/);
  });
  test("a choice with no choices", () => {
    assert.throws(() => setting({ ...base, id: "decisions.x", kind: "choice", choices: [] }), /no choices/);
  });
  test("item 142: an optionsFrom choice names its source setting and key/label fields (and never static choices too)", () => {
    const of = { setting: "decisions.other", key: "id", label: "name" };
    const ok = setting({ ...base, id: "decisions.pick", kind: "choice", label: "Pick", optionsFrom: of, default: null });
    assert.deepEqual(ok.optionsFrom, of);
    assert.throws(() => setting({ ...base, id: "decisions.pick", kind: "choice", label: "Pick", choices: ["a"], optionsFrom: of, default: "a" }), /both choices and optionsFrom/);
    assert.throws(() => setting({ ...base, id: "decisions.pick", kind: "text", label: "Pick", default: "", optionsFrom: of }), /optionsFrom is for a choice only/);
    assert.throws(() => setting({ ...base, id: "decisions.pick", kind: "choice", label: "Pick", optionsFrom: { ...of, setting: "decisions.pick" }, default: null }), /names itself/);
    assert.throws(() => setting({ ...base, id: "decisions.pick", kind: "choice", label: "Pick", optionsFrom: { ...of, key: " " }, default: null }), /no key field/);
    assert.throws(() => setting({ ...base, id: "decisions.pick", kind: "choice", label: "Pick", optionsFrom: { ...of, label: "" }, default: null }), /no label field/);
  });
  test("item 142: part label variants are plain non-blank labels once each; a part look is one of the three", () => {
    const effects = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
    const baseAction = { id: "decisions.unlink-probe", label: "Unlink", effects };
    const ok = action({ ...baseAction, parts: [{ key: "reset", label: "Reset", variants: ["Back to {default}"], look: "primary" }] });
    assert.deepEqual(ok.parts?.[0]?.variants, ["Back to {default}"]);
    assert.throws(() => action({ ...baseAction, parts: [{ key: "reset", label: "Reset", variants: [" "] }] }), /blank variant/);
    assert.throws(() => action({ ...baseAction, parts: [{ key: "reset", label: "Reset", variants: ["Reset"] }] }), /names the label "Reset" twice/);
    assert.throws(() => action({ ...baseAction, parts: [{ key: "reset", label: "Reset", look: "danger" as never }] }), /only destructive, quiet, primary are allowed/);
  });
  test("a screen files a declaration only under its own id and screen", () => {
    const d = setting({ ...base, id: "decisions.x" });
    assert.throws(() => screen("decisions", { "decisions.other": d } as never), /filed under another id/);
    // @ts-expect-error: a decisions setting filed under Organizations doesn't type check
    assert.throws(() => screen("organizations", { "decisions.x": d }), /filed under the organizations screen/);
  });
});

describe("the value in force", () => {
  const n = setting<number>({
    id: "organizations.test-n",
    kind: "number",
    label: "N",
    rule: { kind: "whole", label: "N", min: 1, max: 8 },
    default: 4,
    store: "baton",
    key: "a.n",
    oldKeys: ["n"],
    save: "staged",
    followers: [{ context: "gathering-sessions", when: "next-message", by: ["server/x.ts"] }],
  });
  test("nothing stored, or nothing that holds a value: the default", () => {
    for (const doc of [undefined, null, {}, { a: {} }, { a: { n: 0 } }, { a: { n: 9 } }, { a: { n: 2.5 } }, { a: { n: "3" } }, { a: 5 }])
      assert.deepEqual(inForce(n, { doc }), { value: 4, why: "default", stored: undefined }, JSON.stringify(doc));
  });
  test("a stored value within its rule, at both edges", () => {
    for (const v of [1, 8, 3]) assert.deepEqual(inForce(n, { doc: { a: { n: v } } }), { value: v, why: "stored", stored: v });
  });
  test("an old key counts only while the key holds nothing", () => {
    assert.equal(inForce(n, { doc: { n: 2 } }).value, 2);
    assert.equal(inForce(n, { doc: { n: 2, a: { n: 7 } } }).value, 7);
    assert.equal(inForce(n, { doc: { n: 2, a: { n: 99 } } }).value, 2);
  });
  test("inherited only when nothing is stored here", () => {
    const inherited = { value: 6, from: "the host" };
    assert.deepEqual(inForce(n, { doc: {}, inherited }), { value: 6, why: "inherited", stored: undefined, from: "the host" });
    assert.deepEqual(inForce(n, { doc: { a: { n: 2 } }, inherited }), { value: 2, why: "stored", stored: 2 });
  });
  test("an override wins and keeps the stored preference beside it, untouched", () => {
    const doc = { a: { n: 2 } };
    const before = JSON.stringify(doc);
    assert.deepEqual(inForce(n, { doc, override: { value: 7, from: "SOVA_N" } }), { value: 7, why: "overridden", stored: 2, from: "SOVA_N" });
    assert.equal(JSON.stringify(doc), before);
  });
  test("a value read against another (dependsOn) takes the owner's adjust, on what is stored and on the default alike", () => {
    const dep = setting({ ...n, id: "organizations.test-dep", dependsOn: "a.m: the same as it is none" });
    assert.throws(() => inForce(dep, { doc: {} }), /pass the owner's adjust/);
    const adjust = (v: number, doc: unknown) => ((doc as { a?: { m?: number } })?.a?.m === v ? 0 : v);
    assert.deepEqual(inForce(dep, { doc: { a: { m: 4 } }, adjust }), { value: 0, why: "default", stored: undefined });
    assert.deepEqual(inForce(dep, { doc: { a: { n: 2, m: 2 } }, adjust }), { value: 0, why: "stored", stored: 2 });
    assert.deepEqual(inForce(dep, { doc: { a: { n: 2, m: 3 } }, adjust }), { value: 2, why: "stored", stored: 2 });
  });
  test("unavailable on this computer: the default, whatever is stored or overrides it", () => {
    assert.deepEqual(inForce(n, { doc: { a: { n: 2 } }, override: { value: 7, from: "x" }, unavailable: "Linux only." }), { value: 4, why: "unavailable", stored: 2, from: "Linux only." });
  });
  test("a scaled number: kept in bytes, ruled in MB", () => {
    const mb = declOf("organizations.photo-mb") as Setting<number>;
    assert.equal(inForce(mb, { doc: { photos: { maxBytes: 3 * 1024 * 1024 } } }).value, 3 * 1024 * 1024);
    assert.equal(inForce(mb, { doc: { photos: { maxBytes: 3 * 1024 * 1024 + 1 } } }).why, "default");
    assert.equal(inForce(mb, { doc: { photos: { maxBytes: 11 * 1024 * 1024 } } }).why, "default");
  });
  test("a switch reads only a boolean", () => {
    const sw = declOf("decisions.attention") as Setting<boolean>;
    for (const [raw, want] of [[true, true], [false, false], ["true", false], [1, false], [null, false]] as const)
      assert.equal(inForce(sw, { doc: { version: 1, features: { attention: raw } } }).value, want, String(raw));
    assert.equal(inForce(sw, { doc: { version: 2, features: { attention: true } } }).why, "default", "a file of another version reads as nothing stored");
  });
  test("valueAt walks own keys only", () => {
    assert.equal(valueAt({ a: { b: 1 } }, "a.b"), 1);
    assert.equal(valueAt({ a: [1] }, "a.0"), undefined);
    assert.equal(valueAt({}, "toString"), undefined);
  });
});

describe("where a value is kept", () => {
  test("shared with other computers only while Mesh syncs its category", () => {
    assert.deepEqual(whereKept("web", () => true), { place: "host", label: "This host", synced: true });
    assert.deepEqual(whereKept("web", (c) => c !== "settings"), { place: "host", label: "This host", synced: false });
    assert.equal(whereKept("decisions", () => true).synced, false, "a store nothing syncs is never shared");
  });
});

describe("retired values", () => {
  test("each names a store, is no declared setting's key, and is listed once", () => {
    const keys = new Set(all.filter(isSetting).flatMap((d) => [d.key, ...(d.oldKeys ?? []).map(oldKeyPath)].map((k) => `${d.store}:${k}`)));
    const seen = new Set<string>();
    for (const r of RETIRED) {
      const at = `${r.store}:${r.key}`;
      assert.ok(r.store in STORES, at);
      assert.ok(!keys.has(at), `${at} is retired and still a setting's key`);
      assert.ok(!seen.has(at), at);
      seen.add(at);
      assert.match(r.since, /^[0-9a-f]{7,}$/);
    }
  });
  test("a retired key is never read into a setting's value", () => {
    for (const r of RETIRED)
      for (const d of all.filter((d): d is Setting => isSetting(d) && d.store === r.store)) {
        const doc = { ...(STORES[r.store] as Store).requires, ...(r.key.split(".").reduceRight<unknown>((v, k) => ({ [k]: v }), true) as object) };
        assert.equal(storedValue(d, doc, d.ownerParse ? (raw) => raw : undefined), undefined, `${d.id} reads ${r.key}`);
      }
  });
});

test("the screens not yet declared only shrink (shared/settings/undeclared.json)", () => {
  const listed = JSON.parse(readFileSync(join(import.meta.dirname, "undeclared.json"), "utf8")) as { screens: string[] };
  const missing = SCREENS.filter((s) => !DECLARED_SCREENS.includes(s));
  assert.deepEqual(listed.screens, missing, "undeclared.json must list exactly the screens with no declarations: remove a screen once it is declared");
});

// Keep the type of a whole list usable by a proof table.
const _decls: readonly Decl[] = all;
void _decls;

test("a value that fails closed holds only while its store is there with nothing usable in it", () => {
  const d = setting<boolean>({
    id: "general.x-fails-closed",
    kind: "switch",
    label: "X",
    default: true,
    failsClosed: false,
    store: "context-approval",
    key: "allowWithoutAsking",
    save: "immediate",
    followers: [{ context: "new-chats", when: "next-new-chat", by: ["server/build-loadout.ts"] }],
  });
  assert.deepEqual(inForce(d, {}), { value: true, why: "default", stored: undefined });
  assert.deepEqual(inForce(d, { doc: {} }), { value: false, why: "fails-closed", stored: undefined });
  assert.deepEqual(inForce(d, { doc: { allowWithoutAsking: "yes" } }), { value: false, why: "fails-closed", stored: undefined });
  assert.equal(inForce(d, { doc: { allowWithoutAsking: true } }).value, true);
});

test("search lists each entry of a screen under a label of its own, with no placeholder in it", () => {
  // What search lists (searchLabelOf: the search label, or else the label) for every entry it may list: all but secrets.
  const listed = settingsList().filter((d) => !(d as { secret?: true }).secret);
  const byScreen = new Map<string, Map<string, string[]>>();
  for (const d of listed) {
    const screenOf = d.id.slice(0, d.id.indexOf("."));
    const labels = byScreen.get(screenOf) ?? new Map<string, string[]>();
    byScreen.set(screenOf, labels);
    const words = searchLabelOf(d);
    labels.set(words, [...(labels.get(words) ?? []), d.id]);
  }
  const shared = [...byScreen].flatMap(([s, labels]) => [...labels].filter(([, ids]) => ids.length > 1).map(([words, ids]) => `${s}: "${words}" (${ids.join(", ")})`));
  assert.deepEqual(shared, [], "two entries of one screen are listed under the same words: give one a searchLabel");
  const placeholders = listed.filter((d) => searchLabelOf(d).includes("<")).map((d) => `${d.id}: "${searchLabelOf(d)}"`);
  assert.deepEqual(placeholders, [], "listed with a placeholder in its words: give it a searchLabel");
});

test("general.worker-priority's parse is pi-config's parseNice: the same accepted and refused edges, and the default 10", async () => {
  const { parseNice } = await import("../../pi-config/extensions/subagents/priority.ts");
  const decl = declOf("general.worker-priority");
  assert.ok(decl && isSetting(decl), "general.worker-priority is a declared setting");
  assert.equal(decl.default, 10, "its default is 10");
  const parse = (raw: unknown) => decl.parse!(raw, undefined);
  // The edges: out of range both sides, the bounds, numeric text, junk text, a fraction, null and missing.
  const edges: unknown[] = [-1, 0, 19, 20, "10", "x", 10.5, null, undefined];
  const expected = [undefined, 0, 19, undefined, 10, undefined, undefined, undefined, undefined];
  assert.deepEqual(edges.map(parse), expected, "general.ts's local parseNice (the declaration's parse)");
  assert.deepEqual(edges.map((raw) => parseNice(raw)), expected, "pi-config's parseNice differs from the declaration's parse");
  for (const raw of edges) assert.deepEqual(parse(raw), parseNice(raw), `parse(${String(raw)}) differs between general.ts and pi-config`);
});

test("a confirm gate needs a question, a label, a word and a field of its own", () => {
  const base = { id: "decisions.gate-probe", label: "Gate", effects: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const };
  const gate = { label: "Type UNLINK to confirm", word: "UNLINK", field: "confirm" };
  const ok = action({ ...base, confirm: "Delete it?", confirmGate: gate, confirmOptions: [{ key: "delete-data", label: "Also delete its data" }] });
  assert.deepEqual(ok.confirmGate, gate);
  assert.throws(() => action({ ...base, confirmGate: gate }), /has a confirm gate but no question to ask it with/);
  assert.throws(() => action({ ...base, confirm: "Delete it?", confirmGate: { ...gate, label: " " } }), /confirm gate has no label/);
  assert.throws(() => action({ ...base, confirm: "Delete it?", confirmGate: { ...gate, word: "" } }), /confirm gate has no word/);
  assert.throws(() => action({ ...base, confirm: "Delete it?", confirmGate: { ...gate, field: "a b" } }), /needs a key with no spaces or #/);
  assert.throws(
    () => action({ ...base, confirm: "Delete it?", confirmGate: { ...gate, field: "delete-data" }, confirmOptions: [{ key: "delete-data", label: "Also delete its data" }] }),
    /is also a confirm option's key/,
  );
  // Allowed beside a confirmBy question too.
  const by = action({ ...base, confirm: "Type {x}", confirmBy: { module: "src/lib/x.ts", name: "q" }, confirmGate: gate });
  assert.equal(by.confirmGate?.word, "UNLINK");
});

test("a part of a setting or action is declared with plain words: a part key, a label, an optional question, each once", () => {
  const effects = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
  const baseAction = { id: "decisions.unlink-probe", label: "Unlink", effects };
  const okAction = action({ ...baseAction, parts: [{ key: "cancel", label: "Cancel" }, { key: "retry-now", label: "Try Again", confirm: "Try again?" }] });
  assert.deepEqual(okAction.parts?.map((p) => p.key), ["cancel", "retry-now"]);
  assert.equal(okAction.parts?.[1]?.confirm, "Try again?");
  const settingBase = {
    id: "decisions.parts-probe",
    kind: "composite" as const,
    label: "Probe",
    default: {},
    store: "decisions" as const,
    key: "probe",
    save: "staged" as const,
    followers: [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const,
  };
  const okSetting = setting<unknown>({ ...settingBase, parts: [{ key: "entry", label: "Use These Settings" }] });
  assert.deepEqual(okSetting.parts, [{ key: "entry", label: "Use These Settings" }]);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "", label: "X" }] }), /needs a part key/);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "a b", label: "X" }] }), /needs a part key/);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "a#b", label: "X" }] }), /needs a part key/);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "Cancel", label: "X" }] }), /needs a part key/);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "cancel", label: " " }] }), /has no label/);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "cancel", label: "Cancel" }, { key: "cancel", label: "Again" }] }), /names part "cancel" twice/);
  assert.throws(() => action({ ...baseAction, parts: [{ key: "cancel", label: "Cancel", confirm: " " }] }), /has a blank confirm/);
  assert.throws(() => setting<unknown>({ ...settingBase, parts: [{ key: "a b", label: "X" }] }), /needs a part key/);
});

test("item 159: empty: false is only on a text with no rule: a field that cannot hold an empty value", () => {
  const effects = [{ context: "decisions", when: "at-once", by: ["server/x.ts"] }] as const;
  const base = {
    id: "decisions.empty-probe",
    kind: "text" as const,
    label: "Probe",
    default: null,
    store: "decisions" as const,
    key: "emptyProbe",
    save: "staged" as const,
    followers: effects,
  };
  const ok = setting<string | null>({ ...base, empty: false });
  assert.equal(ok.empty, false);
  assert.throws(() => setting<string | null>({ ...base, rule: { kind: "text", label: "Probe", max: 20 }, empty: false }), /empty: false: only a text with no rule may refuse the empty value/);
  assert.throws(() => setting<boolean>({ ...base, kind: "switch", default: false, empty: false } as never), /empty: false: only a text with no rule may refuse the empty value/);
  assert.throws(() => setting<string | null>({ ...base, empty: true } as never), /only empty: false is allowed/);
});
