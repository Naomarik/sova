// The value-in-force rule (shared/settings/in-force.ts) against each owner's own reader: for every declared
// setting, over edges generated from its kind (missing, both switch states, rule edges and one past them,
// every choice, wrong types, an old key alone and beside the new one, a document of the wrong version),
// `inForce(decl, {doc}).value` equals what the owner reads from the same file. Where they disagree, the row
// would say one thing and Sova do another.
import "./testing/scratch-agent-dir.ts";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { inForce, isSetting, settingsList, valueAt, type Setting, type SettingId } from "../shared/settings";
import { normalizeDecisionSettings } from "./decide-settings";
import { readBatonSettings } from "./baton-settings";
import { reconcileOn } from "../src/lib/decision-form";
import { parseChoice } from "../pi-config/extensions/mode/delegate.ts";

const dir = mkdtempSync(join(tmpdir(), "sova-settings-in-force-"));
after(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
/** Read a whole document through an owner that reads a file. */
const viaFile = (read: (file: string) => unknown) => (doc: unknown) => {
  const file = join(dir, `${++n}.json`);
  writeFileSync(file, doc === undefined ? "" : JSON.stringify(doc));
  return read(file);
};

/** How each owner reads one setting's value out of a whole document of its store. */
interface Owner {
  read: (doc: unknown) => unknown;
  /** A whole valid document the edges are set into (the owner reads some fields only beside the others). */
  base: Record<string, unknown>;
  /** Values of a model, list or editor kind to try, beside the generated ones. */
  samples?: unknown[];
  /** The owner's reading of one value, for a setting only its owner reads (`ownerParse`). */
  parse?: (raw: unknown) => unknown;
}
const decisionsBase = { version: 1, jev: { enabled: true }, fallback: null, features: { attention: false, tags: false }, exclusions: [], neverSendTui: false };
const dec = (pick: (s: ReturnType<typeof normalizeDecisionSettings>) => unknown, samples?: unknown[], parse?: Owner["parse"]): Owner => ({ read: (d) => pick(normalizeDecisionSettings(d)), base: decisionsBase, samples, parse });
/** A worker choice as Decisions reads its fallback (pi-config's parser). */
const choiceOf = (raw: unknown) => {
  if (raw === null) return null;
  const r = parseChoice(raw);
  return "error" in r ? undefined : r;
};
const baton = (pick: (s: ReturnType<typeof readBatonSettings>) => unknown, samples?: unknown[]): Owner => ({ read: (d) => pick(viaFile(readBatonSettings)(d) as ReturnType<typeof readBatonSettings>), base: {}, samples });

/** Every declared setting but a secret, by id. A setting with no row here fails below. */
const OWNERS: Partial<Record<SettingId, Owner>> = {
  "decisions.jev": dec((s) => s.jev.enabled),
  "decisions.fallback": dec((s) => s.fallback, [{ backend: "pi", model: "prov/m", effort: "off" }, { backend: "claude-code", model: "claude-sonnet-4-5", effort: "low" }, { backend: "pi", model: "m", effort: "nope" }], choiceOf),
  "decisions.attention": dec((s) => s.features.attention),
  "decisions.reconcile": dec((s) => reconcileOn(s.features)),
  "decisions.message-labels": dec((s) => s.features.messageLabels === true),
  "decisions.never-send-tui": dec((s) => s.neverSendTui),
  "decisions.exclusions": dec((s) => s.exclusions, [["/a", "~/b"], ["~"], ["/a", "x"], ["/a/", "/a", " ~/c "], Array.from({ length: 120 }, (_, i) => `/f${i}`)]),
  "organizations.messages-max": baton((s) => s.messagesMax),
  "organizations.photos": baton((s) => s.photos.enabled),
  "organizations.photos-per-message": baton((s) => s.photos.perMessage),
  "organizations.photo-mb": baton((s) => s.photos.maxBytes),
  "organizations.photos-per-conversation": baton((s) => s.photos.perConversation),
  "organizations.file-mb": baton((s) => s.files.maxBytes),
  "organizations.assistant-model": baton((s) => s.assistant, [{ model: "prov/m" }, { model: "prov/m", thinking: "high" }]),
};

/** The values to try for a setting: its kind's edges and its owner's samples. */
function edges(d: Setting, o: Owner): unknown[] {
  const wrong = ["", "yes", 1, 0, null, [], {}, 2.5];
  const scale = d.scale ?? 1;
  switch (d.kind) {
    case "switch":
      return [true, false, ...wrong];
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

const setAt = (doc: Record<string, unknown>, key: string, v: unknown): Record<string, unknown> => {
  const out = structuredClone(doc);
  const parts = key.split(".");
  let at: Record<string, unknown> = out;
  for (const p of parts.slice(0, -1)) at = (at[p] = typeof at[p] === "object" && at[p] !== null ? (at[p] as Record<string, unknown>) : {}) as Record<string, unknown>;
  at[parts[parts.length - 1]!] = v;
  return out;
};
const without = (doc: Record<string, unknown>, key: string): Record<string, unknown> => {
  const out = structuredClone(doc);
  const parts = key.split(".");
  const parent = parts.length === 1 ? out : (valueAt(out, parts.slice(0, -1).join(".")) as Record<string, unknown> | undefined);
  if (parent) delete parent[parts[parts.length - 1]!];
  return out;
};

const declared = settingsList().filter((d): d is Setting => isSetting(d) && !d.secret);

test("every declared setting has its owner's reader here", () => {
  assert.deepEqual(declared.map((d) => d.id).filter((id) => !OWNERS[id as SettingId]), []);
});

describe("the value in force is what the owner reads", () => {
  for (const d of declared) {
    const o = OWNERS[d.id as SettingId];
    if (!o) continue;
    test(d.id, () => {
      const docs: unknown[] = [undefined, {}, without(o.base, d.key), ...edges(d, o).map((v) => setAt(o.base, d.key, v))];
      for (const old of d.oldKeys ?? []) for (const v of edges(d, o)) docs.push(setAt(without(o.base, d.key), old, v), setAt(setAt(o.base, old, v), d.key, "not-a-value"));
      if ("version" in o.base) docs.push(setAt(setAt(o.base, d.key, edges(d, o)[0]), "version", 2));
      const parse = o.parse as ((raw: unknown) => unknown) | undefined;
      for (const doc of docs) assert.deepEqual(inForce(d, { doc, parse }).value, o.read(doc), `${d.id} over ${JSON.stringify(doc)?.slice(0, 200)}`);
    });
  }
});
