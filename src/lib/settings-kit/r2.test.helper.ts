/**
 * Rule R2's per-setting test generator. For every declared setting a rebuilt screen draws as a kit row, it
 * builds the tests from the declaration alone (kind, rule, choices, default, save kind, store):
 *
 * - missing reads as the default through its owner;
 * - every half-typed raw string is kept exactly as typed by the field model;
 * - the field's limits and sentences are the shared rule's (`shared/form-rules.ts`), the same the server checks;
 * - a valid edge, typed/picked through the field model, saved by the page's own form (`form.save()`), is read
 *   back through its owner from storage and compared exactly (a text with no rule has its owner's samples for a
 *   typical value, and empty holds what its owner holds as none);
 * - a refused edge is refused in the field's own problem words, nothing is written, and the server's own write
 *   answers in those same words.
 *
 * The form is built from the screen's `FormSpec` over a transport (shared/settings-kit/field.ts): in the page the
 * page's fetch, here the in-process app with the page's headers. Nothing else differs. The owner re-read goes
 * to the store itself (file under the scratch agent dir, or the browser's storage), never to the GET route.
 *
 * Test code only: no product module imports this. DOM- and Solid-free.
 */
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { check } from "../../../shared/form-rules";
import { conditionValue, isFact, oldKeyPath, variantOf, type ActionPartSpec, type Screen, type Setting } from "../../../shared/settings/declare";
import { declOf, isSetting, screenOf, settingsList, STORES } from "../../../shared/settings/index";
import type { EditPartBinding, FieldBinding, FormBinding, FormSpec, Page, PageItem, PartBinding, PartSpec, SaveOutcome, SettingOnlyId, Transport } from "../../../shared/settings-kit";
import { PAGES } from "../settings-pages/index";
import { plainCells } from "./cells";
import { itemIdsOf } from "./section";
import { createForm, type FormOptions } from "./form";
import { createHeld } from "./held";
import { clearEditEffects } from "./composite-edit";
import { optionsFromLabel, optionsFromProblem, optionsFromValue } from "./options-from";

/** One generated input edge of a setting, classified by the declaration's own rule or choice list. */
export interface R2Edge {
  /** Raw text typed into a box through `field.input(raw)`, exactly as a person leaves it. */
  input?: string;
  /** A value picked through `field.pick(value)` (switch, choice). */
  pick?: unknown;
  /**
   * A malformed value that is never a user state (a choice outside its choices): sent only through the FormSpec's
   * write, since `field.pick` throws on it (a programming error in the kit, not something a row can produce).
   */
  server?: unknown;
  valid: boolean;
  /** Item 67: a value outside a choicesFrom setting's live list, refused at pick in the field's own words. */
  pickRefused?: boolean;
  /** For a valid edge: the parsed value the field holds and the owner reads back (stored units, scaled). */
  value?: unknown;
  /**
   * What the refusal probe sends through the FormSpec's write (`Values`, the declaration's own stored units): a
   * scaled number's typed whole number is converted to stored units (typed × scale), so the server checks the same
   * value a save would carry; a half-typed string has no stored value and goes as typed.
   */
  probe?: unknown;
  /** How the edge is shown in a failure message. */
  why: string;
  /** For an invalid edge of a rule-bearing setting: the shared rule's own sentence. */
  message?: string;
}

const shown = (v: unknown): string => {
  if (typeof v === "string" && v.length > 24) return `${JSON.stringify(v.slice(0, 12))}… (${v.length} characters)`;
  return JSON.stringify(v);
};

/** Valid edges first (non-default before default, so each save really writes), then invalid ones. */
function ordered(edges: R2Edge[], def: unknown): R2Edge[] {
  const ok = edges.filter((e) => e.valid);
  const bad = edges.filter((e) => !e.valid);
  const isDefault = (e: R2Edge) => isDeepStrictEqual(e.value, def);
  return [...ok.filter((e) => !isDefault(e)), ...ok.filter(isDefault), ...bad];
}

function numberEdges(decl: Setting<any>): R2Edge[] {
  const rule = decl.rule;
  if (!rule || rule.kind !== "whole") throw new Error(`r2: ${decl.id}: a number with no whole rule (give the declaration a rule)`);
  const scale = decl.scale ?? 1;
  const raws: string[] = [];
  const add = (s: string) => {
    if (!raws.includes(s)) raws.push(s);
  };
  if (decl.default === null) add("");
  else add(String((decl.default as number) / scale));
  add(String(rule.min));
  add(String(rule.max));
  if (rule.max - rule.min > 1) add(String(Math.trunc((rule.min + rule.max) / 2)));
  // Half-typed and partial text a number box can hold.
  for (const s of ["", "-", "1e", "1.", "2.5", "-3", "abc", " "]) add(s);
  // Out of range, one past each end.
  add(String(rule.min - 1));
  add(String(rule.max + 1));
  const edges: R2Edge[] = raws.map((raw) => {
    const c = check(rule, raw);
    // The FormSpec's write takes stored units: a typed whole number becomes typed × scale (the lead's risk
    // check on organizations.photo-mb: typed "11" MB must reach the server as 11 MB in bytes, never 11 bytes).
    const probe = /^-?\d+$/.test(raw.trim()) ? Number(raw.trim()) * scale : raw;
    if (c.ok) return { input: raw, probe, valid: true, value: c.value === null ? null : c.value * scale, why: `typed ${shown(raw)}` };
    return { input: raw, probe, valid: false, why: `typed ${shown(raw)}`, message: c.message };
  });
  return ordered(edges, decl.default);
}

/** Generic text probes for a custom rule: the rule itself says which are valid and which are refused. */
const CUSTOM_TEXT_PROBES = [
  "",
  "x",
  "docs",
  "API_KEY",
  "/srv/x",
  "/srv/x\n/var/y",
  "sales",
  "https://example.com",
  "https://*.example.com",
  "mailto:a@b.co",
  "all",
  "  x  ",
  " ",
  "not a url",
  "ftp://x.example.com",
  "relative/path",
  "SOVA",
  "-bad",
  "1KEY",
  "https://example.com/path",
  "mailto:a b@c.d",
  "a".repeat(500),
];

function textEdges(decl: Setting<any>, samples: readonly unknown[] = []): R2Edge[] {
  const rule = decl.rule;
  if (!rule) {
    // A text with no rule (item 117): the declaration has no limits to derive edges from; its owner does. A typical
    // value the owner declares (OWNERS[id].samples, its first) is typed, saved and read back; an empty box does
    // what today's owner does with none — none (null) when the default is none, else the empty text.
    const raws: string[] = [];
    const add = (s: string) => {
      if (!raws.includes(s)) raws.push(s);
    };
    if (typeof decl.default === "string") add(decl.default);
    const typical = samples.find((s): s is string => typeof s === "string" && s !== "");
    if (typical !== undefined) add(typical);
    // empty: false (item 159): the setting refuses the empty value (Profiles' default can't be unset), so no empty edge.
    if (decl.empty !== false) add("");
    const edges: R2Edge[] = raws.map((raw) => ({
      input: raw,
      probe: raw,
      valid: true,
      value: raw === "" && decl.default === null ? null : raw,
      why: `typed ${shown(raw)}`,
    }));
    return ordered(edges, decl.default);
  }
  const raws: string[] = [];
  const add = (s: string) => {
    if (!raws.includes(s)) raws.push(s);
  };
  if (typeof decl.default === "string") add(decl.default);
  if (rule.kind === "text") {
    const min = rule.min ?? 0;
    add("x".repeat(Math.max(min, 1)));
    if (min > 1) add("x".repeat(min));
    add("x".repeat(rule.max));
    add(`  ${"x".repeat(Math.max(min, 1))}  `); // padded: trim measures and saves trimmed
    if (min > 0) {
      add("");
      add("   ");
      if (min > 1) add("x".repeat(min - 1));
    }
    add("x".repeat(rule.max + 1));
  } else {
    for (const s of CUSTOM_TEXT_PROBES) add(s);
  }
  const edges: R2Edge[] = raws.map((raw) => {
    const c = check(rule, raw);
    // A text whose default is none (null): an empty box is none, as the field model and the owner hold it.
    if (c.ok) return { input: raw, probe: raw, valid: true, value: c.value === "" && decl.default === null ? null : c.value, why: `typed ${shown(raw)}` };
    return { input: raw, probe: raw, valid: false, why: `typed ${shown(raw)}`, message: c.message };
  });
  if (!edges.some((e) => e.valid)) throw new Error(`r2: ${decl.id}: no valid edge from its rule (add a sample)`);
  if (!edges.some((e) => !e.valid)) throw new Error(`r2: ${decl.id}: no invalid edge from its rule (add a sample)`);
  return ordered(edges, decl.default);
}

/** A model setting's value shape (RowCopy.picker): a worker tuple, a model pick, or a model ref. */
type ModelShape = "worker" | "pick" | "ref";

/**
 * The pi models the R2 world offers (`<agent dir>/models.json`, as the proof's world does), with every thinking level:
 * a route that checks pi's list (Decisions' and Memory's fallback, Profiles' workers) accepts these refs, so the
 * generated model samples draw from the stub's own offered models. `ref` is provider/modelId, pi's registry shape.
 */
export const R2_PI_MODEL_REFS = ["zai/glm-5.3", "openai/gpt-5.2"] as const;

/** The stub's `models.json`: each ref of R2_PI_MODEL_REFS in its provider, reasoning, all thinking levels. */
export function r2PiModelsJson(): { providers: Record<string, unknown> } {
  const providers: Record<string, { baseUrl: string; api: string; apiKey: string; models: unknown[] }> = {};
  for (const ref of R2_PI_MODEL_REFS) {
    const slash = ref.indexOf("/");
    const provider = ref.slice(0, slash);
    const id = ref.slice(slash + 1);
    const entry = (providers[provider] ??= { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "r2-key", models: [] });
    entry.models.push({
      id,
      name: id,
      reasoning: true,
      thinkingLevelMap: { xhigh: "xhigh", max: "max" },
      input: ["text"],
      contextWindow: 32000,
      maxTokens: 4000,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    });
  }
  return { providers };
}

/** Valid picks for each model shape: Claude's canonical ids, or one of the pi models the R2 world's stub offers. */
const WORKER_SAMPLES: Record<string, unknown>[] = [
  { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" },
  { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" },
  { backend: "pi", model: R2_PI_MODEL_REFS[0], effort: "off" },
];
const PICK_SAMPLES: Record<string, unknown>[] = [{ model: R2_PI_MODEL_REFS[0], thinking: "high" }, { model: R2_PI_MODEL_REFS[1] }];
const REF_SAMPLES: unknown[] = [R2_PI_MODEL_REFS[0], R2_PI_MODEL_REFS[1]];
/** Picks each route refuses (a bad effort, a model with no provider prefix, a bad thinking level, not a model at all). */
const MODEL_BAD: Readonly<Record<ModelShape, unknown[]>> = {
  worker: [{ backend: "claude-code", model: "claude-haiku-5-5", effort: "nope" }, { backend: "pi", model: "no-slash", effort: "off" }, "not a model"],
  pick: [{ model: "no-slash" }, { model: "openai/gpt-5.2", thinking: "nope" }, "not a model"],
  ref: ["no-slash", 7],
};

/**
 * Model settings whose value shape no declaration carries (a null default with the parser on the owner's side): the
 * shape their row draws (RowCopy.picker). A model setting neither here, nor given by its default, nor accepted by its
 * declaration's own parse, fails generation by name until it is given its samples.
 */
const MODEL_SHAPES: Readonly<Record<string, ModelShape>> = {
  "decisions.fallback": "worker",
  "memory.fallback": "worker",
  "overseer.model": "ref",
  "merge-queue.review-model": "pick",
  "merge-queue.thread-model": "pick",
};

function modelShape(decl: Setting<any>): ModelShape {
  const d = decl.default as unknown;
  if (typeof d === "string") return "ref";
  if (d && typeof d === "object") {
    if ("backend" in (d as object)) return "worker";
    if ("model" in (d as object)) return "pick";
  }
  if (decl.parse) {
    const probes: readonly (readonly [ModelShape, unknown])[] = [
      ["worker", WORKER_SAMPLES[0]],
      ["pick", PICK_SAMPLES[1]],
      ["ref", REF_SAMPLES[0]],
    ];
    for (const [shape, sample] of probes) {
      const out = decl.parse(sample, undefined);
      if (out !== undefined && out !== null && isDeepStrictEqual(out, sample)) return shape;
    }
  }
  const named = MODEL_SHAPES[decl.id];
  if (named) return named;
  throw new Error(`r2: ${decl.id}: no sample shape for its model value (its declaration has no default or parse that names one, and MODEL_SHAPES doesn't name it)`);
}

/** A list is picked whole (never typed); its rule checks its items one per line (`form.ts listProblem`). */
function listEdges(decl: Setting<any>): R2Edge[] {
  const rule = decl.rule;
  // Canonical clean candidates (trimmed, no trailing slash, no blanks): what the owners keep as picked. A list with
  // no rule has no way to tell a valid item from its owner's own shape, so only its default is an edge.
  const candidates: string[][] = rule ? [[], ["/srv/x"], ["/srv/x", "/var/y"], ["~/work/client"], ["~"], ["docs"], ["relative/path"], ["/srv/x", "relative/path"]] : [[]];
  if (rule) candidates.push(Array.from({ length: 101 }, (_, i) => `/srv/${i}`));
  const seen = new Set<string>();
  const edges: R2Edge[] = [];
  for (const value of candidates) {
    const key = JSON.stringify(value);
    if (seen.has(key)) continue;
    seen.add(key);
    const why = `picked [${value.join(", ")}]`;
    const verdict = rule ? check(rule, value.join("\n")) : null;
    if (!verdict || verdict.ok) edges.push({ pick: value, valid: true, value, why });
    else edges.push({ pick: value, valid: false, probe: value, why, message: verdict.message });
  }
  if (!edges.some((e) => e.valid)) throw new Error(`r2: ${decl.id}: no valid edge from its rule (add a sample)`);
  return ordered(edges, decl.default);
}

/** Valid picks of a model's shape (its default and null the default when it may hold none), then picks the route refuses. */
function modelEdges(decl: Setting<any>): R2Edge[] {
  const shape = modelShape(decl);
  const valid: unknown[] = [decl.default === null ? null : decl.default, ...(shape === "worker" ? WORKER_SAMPLES : shape === "pick" ? PICK_SAMPLES : REF_SAMPLES)];
  const seen = new Set<string>();
  const edges: R2Edge[] = [];
  const add = (value: unknown, ok: boolean) => {
    const key = JSON.stringify(value);
    if (seen.has(key)) return;
    seen.add(key);
    const why = `picked ${shown(value)}`;
    edges.push(ok ? { pick: value, valid: true, value, why } : { pick: value, valid: false, probe: value, why });
  };
  for (const value of valid) add(value, true);
  for (const value of MODEL_BAD[shape]) add(value, false);
  if (!edges.some((e) => e.valid)) throw new Error(`r2: ${decl.id}: no valid edge for its model shape`);
  return ordered(edges, decl.default);
}

/**
 * The edges generated from one declaration: both switch states; every choice plus values outside it; a number's
 * limits, half-typed text, blank when optional and one past each end; a text's length edges or its custom rule's
 * probes (a text with no rule: its owner's first sample as a typical value, and the empty box); a list's clean
 * paths classified by its rule; a model's shape samples (default, null, valid picks and picks the routes refuse).
 * Every edge is classified by the declaration's own rule, default, parse or shape, never by a second copy of its
 * limits; `samples` are the owner's declared valid values (OWNERS[id].samples) for a text with no rule of its own.
 */
export function r2Edges(decl: Setting<any>, samples: readonly unknown[] = []): R2Edge[] {
  if (decl.optionsFrom) throw new Error(`r2: ${decl.id}: its options come from ${decl.optionsFrom.setting}'s live value: build its edges from the form's source value (optionsFromEdges)`);
  switch (decl.kind) {
    case "switch":
      return ordered([false, true].map((v) => ({ pick: v, valid: true, value: v, why: `picked ${String(v)}` })), decl.default);
    case "choice": {
      const choices = decl.choices ?? [];
      const valid: R2Edge[] = choices.map((c) => ({ pick: c, valid: true, value: c, why: `choice ${shown(c)}` }));
      const bads = ["__r2_not_a_choice__", ""].filter((c) => !choices.some((x) => Object.is(x, c)));
      // Never fed through `field.pick`: the kit refuses an outside value as a programming error, so the server's
      // refusal of it is tested through the FormSpec's write alone.
      const bad: R2Edge[] = bads.map((c) => ({ server: c, probe: c, valid: false, why: `not a choice: ${shown(c)}` }));
      return ordered([...valid, ...bad], decl.default);
    }
    case "number":
      return numberEdges(decl);
    case "text":
      return textEdges(decl, samples);
    case "list":
      return listEdges(decl);
    case "model":
      return modelEdges(decl);
    default:
      throw new Error(`r2: ${decl.id}: no generated edges for kind "${decl.kind}" (composite editors are hand-written)`);
  }
}

/**
 * Why a declared setting drawn on a page has no generated cases yet, or null when it does. Every exception is
 * derived from the declaration (or the store's place), never a per-setting hand list; a new setting of a generated
 * kind is covered automatically.
 */
export function r2Exception(decl: Setting<any>): string | null {
  if (decl.secret) return "secret: never read back";
  if (decl.kind === "composite") return "composite editor: hand-written over its field bindings (G3)";
  if (decl.setElsewhere) return `set elsewhere (${decl.setElsewhere.where}): no row on this screen`;
  if (decl.dependsOn) return `depends on another value (${decl.dependsOn}): hand-written edges`;
  const store = STORES[decl.store];
  if (store.place === "project-file" || store.place === "per-project") return `store ${decl.store} (${store.place}): needs a scratch project`;
  return null;
}

/** The placeholder in a per-row store's file path (`~s/mcp/<row key>.json`): one file per row. */
export const ROW_KEY_PLACEHOLDER = "<row key>";
/** Whether the setting's store is per-row: its file path has `<row key>`, and the form's value is a record keyed by row. */
export const isPerRowStore = (decl: Setting<any>): boolean => STORES[decl.store].file.includes(ROW_KEY_PLACEHOLDER);
/** The sample row key the generated cases edit in a per-row store. */
export const R2_ROW_KEY = "r2-sample-row";
/** The second seeded row of a per-row store that a save of the first must leave untouched. */
export const R2_SECOND_ROW_KEY = "r2-second-row";

/** What a generated test needs from the world: the kit form over its transport, and the owner's own read. */
export interface R2World {
  /** The kit's form factory (G1) over one transport; in the self-test a stub form. */
  makeForm<Ids extends SettingOnlyId>(spec: FormSpec<Ids>): FormBinding<Ids>;
  /** The page's transport: the proof's in-process app with the page's headers (or a stub in the self-test). */
  transport: Transport;
  /**
   * Re-reads one setting through its owner from its store (file or browser storage), not the GET route. For a per-row
   * store (`<row key>` in its file path) `rowKey` names the row's file; other stores ignore it.
   */
  readOwner(id: SettingOnlyId, rowKey?: string): unknown | Promise<unknown>;
  /** Removes the setting's stored value (its key; or its whole store when the key is the store or it fails closed). */
  remove(id: SettingOnlyId, rowKey?: string): void | Promise<void>;
  /**
   * Seeds one row of a per-row store under `rowKey` with `value` (a setting's value for that row), so the setting's
   * edges can be generated for that row. Left out, the world assumes its default row and the generated cases fail
   * naming the need when another value must be stored.
   */
  seedRow?(decl: Setting<any>, rowKey: string, value: unknown): void | Promise<void>;
  /**
   * Seeds a setting's stored value before the form's next read (item 155): its store's document with the setting's key
   * path (`decl.key`; the whole document when the key is "") set to `value`. For a composite neighbour, the owner's
   * sample (`samplesOf`), seeded before the dependent setting's edges so a dependent value may name a value inside it
   * (Profiles: profiles.default's "mine" needs profiles.yours and profiles.helpers to hold the profile "mine").
   * Required when a form has a composite neighbour with a sample; left out, the generated suite fails naming the need.
   */
  seedStored?(decl: Setting<any>, value: unknown): void | Promise<void>;
  /**
   * Item 156: the bindings of a composite setting's declared edit parts (`decl.parts` with `edit`), made by the screen's
   * editor over the form's field bindings (createEditPart, src/lib/settings-kit/composite-edit.ts). Required when the
   * setting declares edit parts: the "edits" check drives each binding's press and checks what it staged.
   */
  editParts?(decl: Setting<any>, form: FormBinding<any>): readonly EditPartBinding[];
  /**
   * Item 156: the requests the world's transport has sent, in order (method, route, JSON body when one was sent). The
   * "edits" check proves a declared effect runs at save, never at the press. Required when a declared edit part has an
   * effect.
   */
  requests?: readonly { method: string; route: string; body?: unknown }[];
  /**
   * For an own-confirm save the route took as waiting for a commit it makes later (a branch's check): finish that
   * commit in the world so the owner can be re-read. A world without it makes the wait a named exception.
   */
  finishPending?(id: SettingOnlyId): void | Promise<void>;
  /**
   * The store's older file, when its owner reads one while the store's own file is missing (declared by the store
   * owner's test helper: `STORE_OWNER.legacy`); null when the store reads its one file alone.
   */
  legacyOf?(decl: Setting<any>): R2Legacy | null;
  /**
   * The legacy case: writes the store's older file with its declared document and removes the store's own file (so
   * the owner reads the older file alone), answering the inherited value the owner's `inherited` reader declares.
   */
  seedLegacy?(decl: Setting<any>): Promise<unknown>;
  /**
   * A value whose variant matches a `variant: true` condition (`equals`, e.g. "via" over public-links.route): one of
   * the owner's samples whose variant is `equals` ({ via: { nodeId } }), when the world knows the owner's samples.
   */
  variantValue?(settingId: string, equals: unknown): unknown;
  /**
   * The outside answer a declared fact condition reads (item 134: mesh.on, item 11): R2 sets it to the value the
   * condition asks for (`equals`) before driving the setting's edges. The world's forms answer `outside(id)` with it.
   */
  setFact?(id: string, value: unknown): void | Promise<void>;
  /**
   * The owner's declared valid samples (OWNERS[id].samples, `server/settings-owners`): a text with no rule has no
   * limits of its own, so its typical value is the owner's first sample; left out, it has none and only its empty
   * box is an edge (accounts.pool-keeper: the pool's keeper device id is the mesh's, not a sample the owner lists).
   */
  samplesOf?(id: SettingOnlyId): readonly unknown[];
  /**
   * Item 142: seeds an `optionsFrom` choice's source setting before its edges are read (Keyboard's keyboard.sets), so
   * the generated options are the seeded ones. Left out, the form's own read value of the source is used.
   */
  seedSource?(decl: Setting<any>, form: FormBinding<any>): void | Promise<void>;
  /**
   * Item 67: the live allowed values of a setting or part declared `choicesFrom` (its `choicesNow` answer for the id:
   * the setting's id, or a part's `<setting>#<key>`, after the source is seeded); undefined for any other.
   */
  choicesOf?(decl: { readonly id: string }): readonly unknown[] | undefined;
  /**
   * Item 178: a composite setting's part bindings the screen's editor binds (`form.part` over its own PartSpecs),
   * for the generated choicesFrom part edges: a part with `PartSpec.choicesFrom` gets one live edge per value
   * `choicesOf` answers for its `<setting>#<key>` (picked, saved, re-read equal) and one outside edge refused at pick
   * in the part's own words. Required when an editor binds a choicesFrom part; left out, no part edges are generated.
   */
  parts?(decl: Setting<any>, form: FormBinding<any>): readonly PartBinding<any>[];
}

/** A setting's generated edges in this world: its declaration's, with the owner's samples for a text with no rule. */
function edgesOf(decl: Setting<any>, world?: R2World): R2Edge[] {
  return r2Edges(decl, world?.samplesOf?.(decl.id as SettingOnlyId) ?? []);
}

/**
 * Item 142: an `optionsFrom` choice's edges, from the source setting's live value in `form`: one valid edge per source
 * element (the element's `{ [key], [label] }` pick), then one value the source doesn't hold (refused by the field in
 * its own words, the server in the same words).
 */
function optionsFromEdges(decl: Setting<any>, sourceValue: unknown): R2Edge[] {
  const of = decl.optionsFrom!;
  const elements = Array.isArray(sourceValue) ? sourceValue : [];
  const valid: R2Edge[] = elements.map((el) => {
    const value = optionsFromValue(of, el);
    return { pick: value, valid: true, value, why: `option ${shown(optionsFromLabel(of, el))}` };
  });
  const bad: Record<string, unknown> = { [of.key]: "__r2_not_in_source__", [of.label]: "Not in the source" };
  const outside: R2Edge = { pick: bad, probe: bad, valid: false, why: `not in the source: ${shown(bad)}`, message: optionsFromProblem(decl) };
  return ordered([...valid, outside], decl.default);
}

/** The source setting's live value in `form` (item 142): an array of elements, read from the form that holds both. */
function sourceValueOf(decl: Setting<any>, form: FormBinding<any>): unknown {
  const of = decl.optionsFrom!;
  const ids = form.spec.settings as readonly string[];
  assert.ok(ids.includes(of.setting), `${decl.id}: its optionsFrom names ${of.setting}, which isn't in its form`);
  return form.field(of.setting as SettingOnlyId).value();
}

/**
 * A setting's edges in this world, given its loaded form: for `optionsFrom`, the source is seeded (`world.seedSource`)
 * and its live value read; every other declaration's are generated from its declaration alone.
 */
async function edgesIn(decl: Setting<any>, world: R2World, form: FormBinding<any>): Promise<R2Edge[]> {
  // Item 67: a setting whose form declares choicesFrom takes its edges from the seeded source's live values: one
  // valid edge per live value and one value outside the list, refused at pick in the field's own words.
  if ((form.spec.choicesFrom as readonly string[] | undefined)?.includes(decl.id)) {
    await world.seedSource?.(decl, form);
    const live = world.choicesOf?.(decl);
    assert.ok(live !== undefined, `${decl.id}: its form declares choicesFrom, so the world must answer choicesOf (its live values)`);
    const bad = live.includes("__r2_not_a_choice__") ? "__r2_other__" : "__r2_not_a_choice__";
    return ordered(
      [...live.map((v): R2Edge => ({ pick: v, valid: true, value: v, why: `live choice ${shown(v)}` })), { pick: bad, pickRefused: true, valid: false, why: `not a live choice: ${shown(bad)}` }],
      decl.default,
    );
  }
  if (!decl.optionsFrom) return edgesOf(decl, world);
  await world.seedSource?.(decl, form);
  return optionsFromEdges(decl, sourceValueOf(decl, form));
}

/** A store's older file, read while the store's own file is missing (model-policy's subagents/settings.json). */
export interface R2Legacy {
  /** The file under the agent dir ("subagents/settings.json"). */
  file: string;
  /** The document written there for the inherited case. */
  doc: unknown;
}

/**
 * Whether a generated check runs for this declaration in this world: `applies(decl)`, and the `legacy` check only
 * where the world declares the store's older file (a store with no legacy fallback has no legacy case).
 */
export function r2Applies(check: R2Check, decl: Setting<any>, world: R2World): boolean {
  if (check.key === "legacy") return world.legacyOf?.(decl) !== null && world.legacyOf?.(decl) !== undefined;
  return check.applies(decl, world);
}

/**
 * Whether the generated suite runs `check` on `decl` (item 162): a declaration exempt from its generated row checks
 * still gets a check marked `regardlessOfExemption` (the edits check on a composite editor's declared edit parts).
 */
export function r2RunsCheck(decl: Setting<any>, check: R2Check, world: R2World): boolean {
  if (r2Exception(decl) !== null && check.regardlessOfExemption !== true) return false;
  return r2Applies(check, decl, world);
}

function applyEdge(field: FieldBinding<any> | PartBinding<any>, edge: R2Edge): void {
  if (edge.input !== undefined) field.input(edge.input);
  else field.pick(edge.pick);
}

/** A per-row store's form value as its record keyed by row (anything else reads as no row entries). */
const rowRecord = (v: unknown): Record<string, unknown> => (v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * A per-row store's row as a part of its field: key is the row key, its value the record's entry there (the
 * declaration's default when the record holds none). Picking sets that entry; typing is held under `<id>#<row key>`.
 */
function rowPartSpec(decl: Setting<any>, rowKey: string): PartSpec<any, any> {
  const kind: PartSpec<any, any>["kind"] = decl.kind === "number" ? "number" : decl.kind === "switch" ? "switch" : decl.kind === "choice" ? "choice" : "text";
  return {
    key: rowKey,
    label: decl.label,
    kind,
    ...(decl.rule ? { rule: decl.rule } : {}),
    ...(decl.choices ? { choices: decl.choices } : {}),
    read: (whole: unknown) => {
      const rec = rowRecord(whole);
      return rowKey in rec ? rec[rowKey] : decl.default;
    },
    toValue: (whole: unknown, value: unknown) => ({ ...rowRecord(whole), [rowKey]: value }),
  };
}

/** The binding R2 drives a setting's edges through: its field, or a per-row store's sample row as a part of it. */
function bindingOf(decl: Setting<any>, form: FormBinding<any>, rowKey: string | undefined): FieldBinding<any> | PartBinding<any> {
  return rowKey !== undefined && isPerRowStore(decl) ? form.part(decl.id as never, rowPartSpec(decl, rowKey) as never) : (form.field(decl.id as never) as FieldBinding<any>);
}

function declOfForm(decl: Setting<any>, form: FormBinding<any>, rowKey?: string): FieldBinding<any> | PartBinding<any> {
  return bindingOf(decl, form, rowKey);
}

/** Seeds one row of a per-row store with `value`; a world without seedRow can only assume the declaration's default. */
async function seedRowValue(decl: Setting<any>, world: R2World, rowKey: string, value: unknown): Promise<void> {
  if (world.seedRow) {
    await world.seedRow(decl, rowKey, value);
    return;
  }
  if (!isDeepStrictEqual(value, decl.default)) {
    assert.fail(`${decl.id}: a per-row store setting needs the world to seed a row (seedRow(decl, rowKey, value)) so ${shown(value)} can be stored in row ${rowKey}`);
  }
}

async function loadedForm(decl: Setting<any>, spec: FormSpec<any>, world: R2World): Promise<FormBinding<any>> {
  const form = world.makeForm(spec as FormSpec<SettingOnlyId>) as FormBinding<any>;
  await form.load();
  assert.equal(form.loadError(), null, `${decl.id}: the form's read failed: ${form.loadError()}`);
  return form;
}

/** Sets the declaration's visibleWhen/enabledWhen conditions through the same form before typing it. */
async function prepareConditions(decl: Setting<any>, form: FormBinding<any>, world: R2World, seen: Set<string> = new Set()): Promise<void> {
  if (seen.has(decl.id)) return;
  seen.add(decl.id);
  for (const c of [decl.visibleWhen, decl.enabledWhen]) {
    if (!c) continue;
    const condition = declOf(c.setting);
    if (condition && isFact(condition)) {
      // A condition naming a declared fact (item 11's mesh.on, item 134): the screen answers it through the form's
      // outside answer; set that answer to the value the condition asks for before driving the edges.
      assert.ok(world.setFact, `${decl.id}: its condition names the fact ${c.setting}; this R2 world has no setFact to prepare it`);
      await world.setFact(c.setting, c.equals);
      continue;
    }
    assert.ok(condition && isSetting(condition), `${decl.id}: its condition names no declared setting (${c.setting})`);
    const ids = form.spec.settings as readonly string[];
    assert.ok(ids.includes(c.setting), `${decl.id}: needs ${c.setting} set to ${shown(c.equals)} first, and ${c.setting} is not in its form (hand-written edges)`);
    const f = form.field(c.setting as SettingOnlyId) as FieldBinding<any>;
    if (c.variant) {
      // A variant condition compares the value's kind ({ via: { nodeId } } is "via"): pick a value of that kind (the
      // owner's sample through the world, else { <kind>: {} }), unless the field already holds one.
      if (isDeepStrictEqual(conditionValue(c, f.value()), c.equals)) {
        await prepareConditions(condition, form, world, seen);
        continue;
      }
      f.pick((world.variantValue?.(c.setting, c.equals) ?? { [String(c.equals)]: {} }) as never);
    } else if (condition.kind === "text" || condition.kind === "number") f.input(String(c.equals));
    // A switch, choice, list, model or composite condition (public-links.route: "account", "self"): picked.
    else f.pick(c.equals as never);
    // Item 152: on an immediate form a pick saves at once; wait for that save before anything else touches the form.
    await quiesce(form);
    // Transitive (item 11): the condition setting may itself depend on a fact (mesh.subscriptions -> sync-logins ->
    // mesh.on), so its own conditions are prepared too.
    await prepareConditions(condition, form, world, seen);
  }
}

async function prepareOwnerDefault(decl: Setting<any>, world: R2World, rowKey?: string): Promise<void> {
  await world.remove(decl.id as SettingOnlyId, rowKey);
}

/** A form's save as its screen sends it: an own-confirm form through its hold's open confirm, any other its save. */
async function sendForm(form: FormBinding<any>): Promise<SaveOutcome> {
  if (form.spec.save !== "own-confirm") return form.save();
  const held = createHeld(form);
  assert.ok(held.begin(), `${form.label}: the screen's confirm didn't open (waits: ${held.waits()})`);
  return held.confirm();
}

/**
 * Every other setting of the form set to a valid value that isn't its default, and saved once, so a save that puts a
 * neighbour back (a whole-file write that drops an untouched key) is seen: each neighbour's owner must then keep it.
 * Settings a condition of `decl` names are left to the condition. A gate (a neighbour another setting of the form
 * shows or enables by, `visibleWhen`/`enabledWhen`) is seeded first, and only to a value that keeps every setting it
 * gates shown and enabled, so those are seeded and checked too; a gate with no such value away from its default
 * stays as stored. A neighbour hidden or off for any other reason is left as stored; nothing seeded is ever discarded.
 * Answers the neighbours and the values they hold.
 */
async function seedNeighbours(decl: Setting<any>, form: FormBinding<any>, world: R2World, rowKey?: string): Promise<Map<SettingOnlyId, { value: unknown; rowKey?: string }>> {
  const conditions = new Set([decl.visibleWhen?.setting, decl.enabledWhen?.setting].filter(Boolean));
  const ids = form.spec.settings as readonly SettingOnlyId[];
  // What each gate of the form must hold for the settings it gates to stay shown and enabled.
  const keeps = new Map<string, unknown[]>();
  for (const id of ids) {
    const d = form.field(id).decl as Setting<any>;
    for (const c of [d.visibleWhen, d.enabledWhen]) if (c && ids.includes(c.setting as SettingOnlyId)) keeps.set(c.setting, [...(keeps.get(c.setting) ?? []), c.equals]);
  }
  const seeded = new Map<SettingOnlyId, { value: unknown; rowKey?: string }>();
  const chosen: { nid: SettingOnlyId; nf: FieldBinding<any> | PartBinding<any>; edge: R2Edge }[] = [];
  /** Puts the form's drafts back to the saved values plus the already chosen neighbour edges. */
  const restore = async () => {
    await quiesce(form);
    form.discard();
    for (const c of chosen) {
      applyEdge(c.nf, c.edge);
      await quiesce(form);
    }
  };
  // Item 155: a composite neighbour has no generated edges of its own, so its owner's declared samples are seeded into
  // its store before any other neighbour or the dependent edge: a dependent value may name a value inside it
  // (Profiles: profiles.default's "mine" needs profiles.yours and profiles.helpers to hold the profile "mine"). The
  // first owner sample that keeps the form's own cross-field check valid is kept (samples can collide: two profiles
  // named "Mine"); each seed reloads the form, quiescing an immediate form first as item 152, and the dependent's
  // conditions are prepared again because a reload resets the draft.
  let seededComposite = false;
  const before = form.problem();
  for (const nid of ids) {
    if (nid === decl.id || conditions.has(nid)) continue;
    const nd = form.field(nid).decl as Setting<any>;
    if (nd.secret || nd.kind !== "composite") continue;
    if (!form.field(nid).shown()) continue;
    const samples = world.samplesOf?.(nid) ?? [];
    if (samples.length === 0) continue;
    assert.ok(world.seedStored, `${decl.id}: its composite neighbour ${nid} needs its owner's sample seeded before the dependent edge; this R2 world has no seedStored`);
    let picked = false;
    let problem: string | null = null;
    for (const sample of samples) {
      await quiesce(form);
      await world.seedStored(nd, sample);
      await form.load();
      if (form.loadError() !== null) {
        problem = form.loadError();
        continue;
      }
      problem = form.problem();
      if (problem === null) {
        picked = true;
        break;
      }
    }
    if (!picked && before !== null) {
      // The form's check already refused before seeding: seed the owner's first sample and let the dependent's own
      // check report the form's sentence, never blame the composite neighbour for it.
      await quiesce(form);
      await world.seedStored(nd, samples[0]);
      await form.load();
      picked = true;
    }
    assert.ok(picked, `${decl.id}: no owner sample of its composite neighbour ${nid} keeps the form's own check valid (${problem})`);
    seeded.set(nid, { value: await world.readOwner(nid) });
    seededComposite = true;
  }
  if (seededComposite) await prepareConditions(decl, form, world);
  for (const nid of [...ids.filter((id) => keeps.has(id)), ...ids.filter((id) => !keeps.has(id))]) {
    if (nid === decl.id || conditions.has(nid)) continue;
    const nd = form.field(nid).decl as Setting<any>;
    // A secret is never read back, so it has no edges to seed (a key with no rule has none at all).
    if (nd.secret || nd.kind === "composite") continue;
    const nRow = rowKey !== undefined && isPerRowStore(nd) ? rowKey : undefined;
    if (nRow !== undefined) await seedRowValue(nd, world, nRow, nd.default);
    const nf = bindingOf(nd, form, nRow);
    const n = nd;
    if (!nf.shown() || nf.disabled() !== null) continue;
    const keep = keeps.get(nid) ?? [];
    const candidates = (await edgesIn(n, world, form)).filter(
      (e) =>
        e.valid &&
        (e.input !== undefined || e.pick !== undefined) &&
        !isDeepStrictEqual(e.value, n.default) &&
        !isDeepStrictEqual(e.value, nf.saved()) &&
        keep.every((v) => isDeepStrictEqual(e.value, v)),
    );
    let picked: R2Edge | null = null;
    for (const edge of candidates) {
      applyEdge(nf, edge);
      // Item 152: an immediate form's pick saves at once; wait for it before deciding, restoring or seeding the next
      // neighbour, so the form's field order never changes what gets saved.
      await quiesce(form);
      // Item 140: a candidate that leaves the form's own cross-field check invalid (a two-field rule such as
      // Memory's fallback differing from its primary) is not a seeded value; try the next, never weaken the check.
      if (nf.problem() === null && form.problem() === null) {
        picked = edge;
        break;
      }
      await restore();
    }
    if (!picked) {
      await restore();
      assert.equal(form.problem(), null, `${decl.id}: no neighbour value keeps the form's own check valid (${form.problem()})`);
      continue;
    }
    chosen.push({ nid, nf, edge: picked });
    seeded.set(nid, { value: picked.value, ...(nRow !== undefined ? { rowKey: nRow } : {}) });
  }
  await quiesce(form);
  if (form.dirty()) {
    const out = await sendForm(form);
    assert.equal(out.status, "saved", `${decl.id}: seeding its neighbours (${[...seeded.keys()].join(", ")}) answered ${shown(out)}`);
  }
  for (const [nid, n] of seeded) assert.deepEqual(await world.readOwner(nid, n.rowKey), n.value, `${decl.id}: the seeded neighbour ${nid} isn't stored`);
  return seeded;
}

/** An immediate form saves as the field changes; wait for that in-flight save before changing it again or discarding. */
async function quiesce(form: FormBinding<any>): Promise<void> {
  if (form.spec.save === "immediate" && form.saving()) await form.save();
}

/**
 * A setting whose typical value R2 neither generates nor proves itself (item 117 follow-up, main chat choice (c)): the
 * proof binding that proves it, by the proof helper's exported table and its row. R2 keeps the empty-box edge it
 * proves, and records the typical value as proven by that binding; the "proven-by" check resolves the name against
 * the proof's exported bindings and fails if it is renamed, removed or pending.
 */
export interface R2ProvenBy {
  /** The proof helper module (repo-relative path). */
  readonly module: string;
  /** The binding table it exports (e.g. POOL_BINDINGS). */
  readonly exports: string;
  /** The binding's id in that table (the setting's id). */
  readonly binding: string;
}
export const R2_PROVEN_BY: Readonly<Record<string, R2ProvenBy>> = {
  "accounts.pool-keeper": { module: "server/settings-proof/bindings/accounts-pool.test.helper.ts", exports: "POOL_BINDINGS", binding: "accounts.pool-keeper" },
};

/** Resolves one R2_PROVEN_BY entry against the proof helper's exported binding table; fails when the table, the binding or its proof is gone. */
export async function provenByBinding(id: string, entry: R2ProvenBy): Promise<unknown> {
  const url = new URL(`../../../${entry.module}`, import.meta.url).href;
  const mod = (await import(url)) as Record<string, unknown>;
  const table = mod[entry.exports];
  assert.ok(table && typeof table === "object", `${id}: its typical value is proven by ${entry.exports}["${entry.binding}"] in ${entry.module}, which exports no such binding table`);
  const binding = (table as Record<string, unknown>)[entry.binding];
  assert.ok(binding && typeof binding === "object", `${id}: its typical value is proven by ${entry.exports}["${entry.binding}"] in ${entry.module}, which is gone (renamed or removed)`);
  assert.ok(!("pending" in (binding as object)), `${id}: its typical value's proof binding ${entry.exports}["${entry.binding}"] in ${entry.module} is pending, not proven`);
  return binding;
}

/**
 * Item 93: a switch list — a list setting drawn one switch per item, its label a template with a `<…>` placeholder
 * ("Enable <provider>", "Allow subagents to use <model>"). Its stored list holds the items switched off; a switch on
 * means the item is absent from the list. Only models' four policy lists declare such a template.
 */
export const isSwitchList = (decl: Setting<any>): boolean => decl.kind === "list" && /<[^<>]+>/.test(decl.label);

/** A switch-list template filled for one item ("Enable <provider>" -> "Enable zai"): every `<…>` placeholder becomes the item's words. */
export const filledTemplate = (template: string, item: string): string => template.replace(/<[^<>]+>/g, item);

/**
 * Two sample items for a switch list, from its template's placeholder and the R2 world's own offered pi models:
 * `<provider>` -> its providers ("zai", "openai"), `<model>` -> its refs (R2_PI_MODEL_REFS). Any other placeholder fails
 * generation by name until it is given its samples.
 */
export function switchListItems(decl: Setting<any>): [string, string] {
  const m = /<([^<>]+)>/.exec(decl.label);
  if (!m) throw new Error(`r2: ${decl.id}: not a switch list (its label has no <placeholder>)`);
  const what = m[1]!.trim().toLowerCase();
  const providers = [...new Set(R2_PI_MODEL_REFS.map((r) => r.slice(0, r.indexOf("/"))))];
  if (what === "provider" && providers.length >= 2) return [providers[0]!, providers[1]!];
  if (what === "model" && R2_PI_MODEL_REFS.length >= 2) return [R2_PI_MODEL_REFS[0]!, R2_PI_MODEL_REFS[1]!];
  throw new Error(`r2: ${decl.id}: its template <${m[1]}> has no sample items (add them beside the generator's samples)`);
}

/** One item of a switch list as a part binding: a switch, on while the item is not in the stored off list. */
function switchItemSpec(decl: Setting<any>, item: string): PartSpec<any, any> {
  const has = (whole: unknown): boolean => Array.isArray(whole) && whole.some((e) => typeof e === "string" && e.toLowerCase() === item.toLowerCase());
  return {
    key: item,
    label: filledTemplate(decl.label, item),
    kind: "switch",
    read: (whole: unknown) => !has(whole),
    toValue: (whole: unknown, on: unknown) => {
      const rest = (Array.isArray(whole) ? (whole as string[]) : []).filter((e) => e.toLowerCase() !== item.toLowerCase());
      return on ? rest : [...rest, item.toLowerCase()];
    },
  };
}

/**
 * Item 178: a choicesFrom part's edges from the world's live values: one live edge per value, then one value outside
 * the list refused at pick in the part's own words (`settings kit: <setting>#<key> has no choice "<v>"`).
 */
export function choicesFromPartEdges(live: readonly unknown[], defaultValue: unknown): R2Edge[] {
  const bad = live.includes("__r2_not_a_choice__") ? "__r2_other__" : "__r2_not_a_choice__";
  return ordered(
    [...live.map((v): R2Edge => ({ pick: v, valid: true, value: v, why: `live choice ${shown(v)}` })), { pick: bad, pickRefused: true, valid: false, why: `not a live choice: ${shown(bad)}` }],
    defaultValue,
  );
}

/** One generated check: its test title and what it asserts. */
export interface R2Check {
  key: "missing" | "raw" | "limits" | "valid" | "refusal" | "other-row" | "legacy" | "proven-by" | "switch-list" | "edits" | "choices-from-part";
  title(id: SettingOnlyId): string;
  applies(decl: Setting<any>, world?: R2World): boolean;
  run(decl: Setting<any>, spec: FormSpec<any>, world: R2World): Promise<void>;
  /**
   * Item 162: this check runs even when `r2Exception` exempts the declaration (the edits check on a composite whose
   * generated row checks are hand-written: its declared edit parts are still proven here).
   */
  regardlessOfExemption?: true;
}

/** The composite keys that differ between two values (item 156): ["*"] when a value isn't a plain object. */
function changedKeys(before: unknown, after: unknown): string[] {
  if (isDeepStrictEqual(before, after)) return [];
  if (before && after && typeof before === "object" && !Array.isArray(before) && typeof after === "object" && !Array.isArray(after)) {
    const keys = new Set([...Object.keys(before as object), ...Object.keys(after as object)]);
    return [...keys].filter((k) => !isDeepStrictEqual((before as Record<string, unknown>)[k], (after as Record<string, unknown>)[k]));
  }
  return ["*"];
}

/** Whether `actual` is `template` filled (item 101's placeholders stand for non-empty words with no braces). */
function templateMatches(template: string, actual: unknown): boolean {
  if (typeof actual !== "string") return false;
  if (!/\{[^{}]+\}/.test(template)) return actual === template;
  const parts = template.split(/\{[^{}]+\}/);
  return new RegExp(`^${parts.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^{}]+")}$`).test(actual);
}

export const R2_CHECKS: readonly R2Check[] = [
  {
    key: "missing",
    title: (id) => `${id}: missing reads as the default through its owner`,
    applies: () => true,
    async run(decl, spec, world) {
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      await prepareOwnerDefault(decl, world, rowKey);
      assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), decl.default, `${decl.id}: with nothing stored, the owner does not read the default`);
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const f = declOfForm(decl, form, rowKey);
        assert.deepEqual(f.saved(), decl.default, `${decl.id}: the form's read with nothing stored is not the default`);
        assert.deepEqual(f.value(), decl.default, `${decl.id}: the field's value with nothing stored is not the default`);
        assert.equal(f.problem(), null, `${decl.id}: the default has a problem: ${f.problem()}`);
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "legacy",
    title: (id) => `${id}: with the store's older file present and its own file missing, reads the inherited value`,
    // Runs only where the world declares the store's older file (r2Applies): a store with no legacy fallback has none.
    applies: () => false,
    async run(decl, spec, world) {
      if (!world.seedLegacy || !world.legacyOf?.(decl)) return;
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      const inherited = await world.seedLegacy(decl);
      assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), inherited, `${decl.id}: with the legacy file present and the store's file missing, the owner does not read the inherited value`);
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const f = declOfForm(decl, form, rowKey);
        assert.deepEqual(f.saved(), inherited, `${decl.id}: the form's read with the legacy file present is not the inherited value`);
        assert.deepEqual(f.value(), inherited, `${decl.id}: the field's value with the legacy file present is not the inherited value`);
        assert.equal(f.problem(), null, `${decl.id}: the inherited value has a problem: ${f.problem()}`);
      } finally {
        form.reset();
        // Back to a missing world for the checks after this one.
        await world.remove(decl.id as SettingOnlyId, rowKey);
      }
    },
  },
  {
    key: "raw",
    title: (id) => `${id}: keeps every half-typed raw string as typed`,
    applies: (decl, world) => decl.optionsFrom === undefined && edgesOf(decl, world).some((e) => e.input !== undefined),
    async run(decl, spec, world) {
      const typed = edgesOf(decl, world).filter((e) => e.input !== undefined);
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const f = declOfForm(decl, form, rowKey);
        for (const edge of typed) {
          f.input(edge.input!);
          assert.equal(f.text(), edge.input, `${decl.id}: ${edge.why} wasn't kept as typed (the box shows ${JSON.stringify(f.text())})`);
          await quiesce(form);
          form.discard();
        }
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "limits",
    title: (id) => `${id}: the field's limits are the shared rule's (every edge)`,
    applies: () => true,
    async run(decl, spec, world) {
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const edges = await edgesIn(decl, world, form);
        const f = declOfForm(decl, form, rowKey);
        for (const edge of edges) {
          if (edge.pickRefused || (edge.input === undefined && edge.pick === undefined)) continue; // refused at pick / server-only malformed value: refusal check
          applyEdge(f, edge);
          if (decl.rule) {
            // A list's rule is over its items one per line (form.ts listProblem); a box's is over its raw text.
            const shared = check(decl.rule, decl.kind === "list" ? (edge.pick as string[]).join("\n") : edge.input ?? edge.pick);
            if (shared.ok) {
              assert.equal(f.problem(), null, `${decl.id}: the field refuses ${edge.why}, which the shared rule takes: ${f.problem()}`);
              assert.deepEqual(f.value(), edge.value, `${decl.id}: the field's parsed value for ${edge.why} is not the shared rule's`);
            } else {
              assert.equal(f.problem(), shared.message, `${decl.id}: the field's problem for ${edge.why} is not the shared rule's own words`);
              if (decl.kind === "list") assert.deepEqual(f.value(), edge.pick, `${decl.id}: a picked list stays in the draft while its rule refuses it`);
              else assert.equal(f.value(), undefined, `${decl.id}: the field parses ${edge.why} while its rule refuses it`);
            }
          } else if (decl.optionsFrom) {
            // Item 142: a source option is picked clean; a value the source doesn't hold is the field's own sentence.
            if (edge.valid) {
              assert.equal(f.problem(), null, `${decl.id}: the field refuses ${edge.why}: ${f.problem()}`);
              assert.deepEqual(f.value(), edge.value, `${decl.id}: the field's value for ${edge.why} is not the picked option`);
            } else {
              assert.equal(f.problem(), edge.message, `${decl.id}: the field's problem for ${edge.why} is not the field's own words`);
              assert.deepEqual(f.value(), edge.value ?? edge.pick, `${decl.id}: the field's value for ${edge.why} is not the picked value`);
            }
          } else if (edge.valid) {
            assert.equal(f.problem(), null, `${decl.id}: the field refuses ${edge.why}: ${f.problem()}`);
            assert.deepEqual(f.value(), edge.value, `${decl.id}: the field's value for ${edge.why} is not the picked value`);
          }
          await quiesce(form);
          form.discard();
        }
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "valid",
    title: (id) => `${id}: a valid value saves and the owner reads it back`,
    applies: () => true,
    async run(decl, spec, world) {
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      if (rowKey !== undefined) await seedRowValue(decl, world, rowKey, decl.default);
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const f = declOfForm(decl, form, rowKey);
        const id = decl.id as SettingOnlyId;
        const ownConfirm = spec.save === "own-confirm";
        // P2: neighbours away from their defaults first, so a save that resets one is seen.
        const neighbours = await seedNeighbours(decl, form, world, rowKey);
        // Item 142: an optionsFrom choice's edges are the source's live elements (seeded first), after seeding.
        const valid = (await edgesIn(decl, world, form)).filter((e) => e.valid);
        assert.ok(valid.length > 0, `${decl.id}: no valid edge among its options (its source holds no elements)`);
        for (const edge of valid) {
          await prepareConditions(decl, form, world);
          applyEdge(f, edge);
          // Item 152: an immediate form saves a valid pick (or number box) at once; wait for that write before reading
          // the outcome, moving a neighbour or discarding.
          await quiesce(form);
          assert.equal(f.problem(), null, `${decl.id}: valid edge ${edge.why} has a problem: ${f.problem()}`);
          // Item 140: the form's own cross-field check (e.g. Memory's fallback differs from its primary) must accept the
          // combination too. If a seeded neighbour conflicts with this edge, move that neighbour to another valid value
          // (saved first, so this edge's save still leaves it alone); if no combination exists, fail naming the sentence.
          if (form.problem() !== null) {
            let moved = false;
            for (const [nid, n] of [...neighbours]) {
              const nd = form.field(nid).decl as Setting<any>;
              // Item 155: a seeded composite neighbour has no generated edges to move to; it stays at its sample.
              if (nd.kind === "composite") continue;
              const nf = bindingOf(nd, form, n.rowKey);
              if (!nf.shown() || nf.disabled() !== null) continue;
              const candidates = (await edgesIn(nd, world, form)).filter(
                (e) => e.valid && (e.input !== undefined || e.pick !== undefined) && !isDeepStrictEqual(e.value, n.value) && !isDeepStrictEqual(e.value, nf.saved()),
              );
              for (const cand of candidates) {
                await quiesce(form);
                form.discard();
                applyEdge(nf, cand);
                await quiesce(form);
                if (nf.problem() !== null || form.problem() !== null) continue;
                applyEdge(f, edge);
                await quiesce(form);
                if (f.problem() !== null || form.problem() !== null) continue;
                // Compatible: save the moved neighbour alone (this declaration's edge back at its saved value as it saves).
                await quiesce(form);
                form.discard();
                applyEdge(nf, cand);
                await quiesce(form);
                if (nf.problem() !== null || form.problem() !== null) continue;
                const movedOut = await sendForm(form);
                assert.ok(
                  movedOut.status === "saved" || (movedOut.status === "skipped" && movedOut.why === "clean"),
                  `${decl.id}: moving neighbour ${nid} to ${cand.why} answered ${shown(movedOut)}`,
                );
                assert.deepEqual(await world.readOwner(nid, n.rowKey), cand.value, `${decl.id}: the moved neighbour ${nid} doesn't read back ${shown(cand.value)}`);
                neighbours.set(nid, { value: cand.value, ...(n.rowKey !== undefined ? { rowKey: n.rowKey } : {}) });
                applyEdge(f, edge);
                await quiesce(form);
                if (f.problem() === null && form.problem() === null) {
                  moved = true;
                  break;
                }
              }
              if (moved) break;
              await quiesce(form);
              form.discard();
              applyEdge(f, edge);
              await quiesce(form);
            }
            assert.ok(moved, `${decl.id}: no valid combination with its neighbours for ${edge.why}: ${form.problem() ?? "the form's own check refused it"}`);
          }
          // A value the form already has stored (two edges parsing alike): nothing to write; the owner must hold it.
          if (isDeepStrictEqual(edge.value, f.saved())) {
            assert.deepEqual(await world.readOwner(id, rowKey), edge.value, `${decl.id}: the owner does not hold the saved ${edge.why}`);
            form.discard();
            continue;
          }
          const before = await world.readOwner(id, rowKey);
          if (ownConfirm) {
            // G4: the screen's own confirm sends the page's save. The generated save opens the confirm (held.begin())
            // and confirms it (held.confirm()), never form.save() directly.
            // The form's own hold, with the form's own lock (the world made the form with the screen's options).
            const held = createHeld(form);
            const opened = held.begin();
            assert.equal(opened, true, `${decl.id}: the screen's confirm didn't open for ${edge.why} (waits: ${held.waits()})`);
            assert.ok(held.confirming(), `${decl.id}: the confirm didn't stay open for ${edge.why}`);
            const outcome = await held.confirm();
            let after = await world.readOwner(id, rowKey);
            assert.equal(form.error(), null, `${decl.id}: saving ${edge.why} failed: ${form.error()?.message}`);
            assert.equal(outcome.status, "saved", `${decl.id}: confirming ${edge.why} answered ${shown(outcome)}, and the owner reads ${shown(after)}`);
            if (!isDeepStrictEqual(after, edge.value)) {
              // The route took the save as waiting for a commit it makes later (a branch's check): finish it in the
              // world and re-read when the world can, else name the exception — a wait never passes silently.
              if (world.finishPending) {
                await world.finishPending(id);
                after = await world.readOwner(id, rowKey);
                if (isDeepStrictEqual(after, edge.value)) await form.load();
              }
              if (!isDeepStrictEqual(after, edge.value)) {
                const notes = outcome.status === "saved" ? outcome.notes : [];
                const reason = notes.length ? notes.join(" ") : "a pending commit";
                assert.fail(`not proven: ${decl.id} read back, because the save waits for ${reason}`);
              }
            }
            assert.ok(!held.confirming(), `${decl.id}: the confirm stayed open after saving ${edge.why}`);
          } else {
            const outcome: SaveOutcome = await form.save();
            const after = await world.readOwner(id, rowKey);
            assert.equal(form.error(), null, `${decl.id}: saving ${edge.why} failed: ${form.error()?.message}`);
            if (outcome.status === "saved") {
              assert.deepEqual(after, edge.value, `${decl.id}: after saving ${edge.why}, the owner reads ${shown(after)}, not ${shown(edge.value)}`);
            } else if (outcome.status === "skipped" && outcome.why === "clean" && isDeepStrictEqual(after, edge.value)) {
              // The stored value already is this edge's value (the immediate save already wrote it, or two edges parse alike).
              assert.deepEqual(before, after, `${decl.id}: a clean save of ${edge.why} changed storage`);
            } else {
              assert.fail(`${decl.id}: saving ${edge.why} answered ${shown(outcome)}, and the owner reads ${shown(after)}`);
            }
          }
          assert.deepEqual(f.saved(), edge.value, `${decl.id}: after saving ${edge.why}, the form's saved value is ${shown(f.saved())}`);
          for (const [nid, n] of neighbours) {
            const now = await world.readOwner(nid, n.rowKey);
            assert.deepEqual(now, n.value, `${decl.id}: saving ${edge.why} reset its neighbour ${nid} to ${shown(now)}, not ${shown(n.value)}`);
          }
          await quiesce(form);
          form.discard();
        }
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "refusal",
    title: (id) => `${id}: a refused value is refused in the field's own words`,
    applies: (decl, world) => decl.optionsFrom !== undefined || world?.choicesOf?.(decl) !== undefined || edgesOf(decl, world).some((e) => !e.valid),
    async run(decl, spec, world) {
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const invalid = (await edgesIn(decl, world, form)).filter((e) => !e.valid);
        const f = declOfForm(decl, form, rowKey);
        /** The write's value for the setting: for a per-row store, the record keyed by row with this row's value. */
        const written = (fresh: Awaited<ReturnType<FormSpec<any>["read"]>>, value: unknown): unknown =>
          rowKey !== undefined ? { ...rowRecord((fresh.values as Record<string, unknown>)[decl.id]), [rowKey]: value } : value;
        // Every refused write leaves storage as it was, so one fresh read serves every probe in this check.
        let fresh: Awaited<ReturnType<FormSpec<any>["read"]>> | null = null;
        /** The form's draft values (its condition picks included, a variant route too), as the page's own save sends them. */
        const draftValues = (): Record<string, unknown> => Object.fromEntries((form.spec.settings as readonly string[]).map((sid) => [sid, form.field(sid as SettingOnlyId).value()]));
        for (const edge of invalid) {
          await prepareConditions(decl, form, world);
          const before = await world.readOwner(decl.id as SettingOnlyId, rowKey);
          if (edge.pickRefused) {
            // Item 67: a value outside a choicesFrom setting's live list is refused at pick in the field's own words.
            assert.throws(() => applyEdge(f, edge), new RegExp(`${decl.id.replace(/\./g, "\\.")} has no choice`), `${decl.id}: ${edge.why} must be refused at pick in the field's own words`);
            await quiesce(form);
            continue;
          }
          if (edge.input === undefined && edge.pick === undefined) {
            // Outside a choice's list: never a user state through pick; the server's write must refuse it and write nothing.
            fresh ??= await spec.read(world.transport);
            const next = { ...fresh.values, ...draftValues(), [decl.id]: written(fresh, edge.server) } as typeof fresh.values;
            const answer = await spec.write(world.transport, next, fresh);
            assert.equal(answer.ok, false, `${decl.id}: the page's write took ${edge.why}; the server must refuse it`);
            if (answer.ok === false) assert.equal(answer.outcome, "refused", `${decl.id}: the write of ${edge.why} did not answer refused: ${shown(answer)}`);
            assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), before, `${decl.id}: the server's refusal of ${edge.why} changed storage`);
            await quiesce(form);
            continue;
          }
          applyEdge(f, edge);
          const problem = f.problem();
          if (edge.input !== undefined) {
            // Typed text that the rule refuses: the field must carry the shared rule's own sentence.
            assert.ok(problem !== null, `${decl.id}: ${edge.why} has no field problem`);
            if (edge.message !== undefined) assert.equal(problem, edge.message, `${decl.id}: the field's problem for ${edge.why} is not the shared rule's words`);
          }
          if (problem !== null) {
            assert.ok((form.problem() ?? "").includes(problem), `${decl.id}: the form's problem does not carry the field's sentence: ${form.problem()}`);
            if (spec.save === "own-confirm") {
              // An invalid box never opens the screen's confirm and is never sent (held.ts).
              const held = createHeld(form);
              assert.equal(held.waits(), "invalid", `${decl.id}: the held confirm for ${edge.why} waits as ${held.waits()}, not invalid`);
              assert.equal(held.begin(), false, `${decl.id}: the confirm opened over ${edge.why}`);
              // A confirm that never opened sends nothing: it refuses to run at all.
              await assert.rejects(held.confirm(), /confirm isn't open/, `${decl.id}: a confirm that never opened over ${edge.why} ran`);
            } else {
              const outcome = await form.save();
              if (outcome.status === "refused") assert.equal(outcome.message, problem, `${decl.id}: the form refused ${edge.why} in other words than the field's: ${outcome.message}`);
              else assert.ok(outcome.status === "skipped" && outcome.why === "invalid", `${decl.id}: saving ${edge.why} answered ${shown(outcome)}, not a refusal`);
            }
            assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), before, `${decl.id}: the refused ${edge.why} changed storage`);
          }
          // The server's own write: the same page write, with the value the rule or choices refuse.
          fresh ??= await spec.read(world.transport);
          const probe = edge.probe !== undefined ? edge.probe : edge.input !== undefined ? edge.input : edge.pick;
          const next = { ...fresh.values, ...draftValues(), [decl.id]: written(fresh, probe) } as typeof fresh.values;
          const answer = await spec.write(world.transport, next, fresh);
          assert.equal(answer.ok, false, `${decl.id}: the page's write took ${edge.why}; the server must refuse it`);
          if (answer.ok === false) {
            assert.equal(answer.outcome, "refused", `${decl.id}: the write of ${edge.why} did not answer refused: ${shown(answer)}`);
            if (problem !== null) assert.equal(answer.message, problem, `${decl.id}: the server refused ${edge.why} in other words than the field's: ${answer.message}`);
          }
          assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), before, `${decl.id}: the server's refusal of ${edge.why} changed storage`);
          await quiesce(form);
          if (form.dirty()) form.discard();
        }
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "other-row",
    title: (id) => `${id}: saving one row of its store leaves a second row untouched`,
    applies: (decl) => isPerRowStore(decl),
    async run(decl, spec, world) {
      const rowKey = R2_ROW_KEY;
      const otherKey = R2_SECOND_ROW_KEY;
      const id = decl.id as SettingOnlyId;
      await seedRowValue(decl, world, rowKey, decl.default);
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const valid = (await edgesIn(decl, world, form)).filter((e) => e.valid && (e.pick !== undefined || e.input !== undefined));
        assert.ok(valid.length > 0, `${decl.id}: no valid edge to save for one row`);
        const edge = valid.find((e) => !isDeepStrictEqual(e.value, decl.default)) ?? valid[0]!;
        const otherValue = valid.find((e) => !isDeepStrictEqual(e.value, edge.value))?.value ?? decl.default;
        await seedRowValue(decl, world, otherKey, otherValue);
        const f = declOfForm(decl, form, rowKey);
        applyEdge(f, edge);
        assert.equal(f.problem(), null, `${decl.id}: valid edge ${edge.why} has a problem: ${f.problem()}`);
        const out = await sendForm(form);
        assert.ok(out.status === "saved" || (out.status === "skipped" && out.why === "clean"), `${decl.id}: saving ${edge.why} on one row answered ${shown(out)}`);
        assert.deepEqual(await world.readOwner(id, rowKey), edge.value, `${decl.id}: the saved row ${rowKey} doesn't read back its edge`);
        const other = await world.readOwner(id, otherKey);
        assert.deepEqual(other, otherValue, `${decl.id}: saving row ${rowKey} changed the second row ${otherKey} to ${shown(other)}, not ${shown(otherValue)}`);
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "proven-by",
    title: (id) => `${id}: its typical value is proven by the proof binding ${R2_PROVEN_BY[id]?.binding ?? "?"} in ${R2_PROVEN_BY[id]?.module ?? "?"} ${R2_PROVEN_BY[id]?.exports ?? "?"}`,
    applies: (decl) => Object.hasOwn(R2_PROVEN_BY, decl.id),
    async run(decl) {
      const entry = R2_PROVEN_BY[decl.id];
      assert.ok(entry, `${decl.id}: no provenBy entry`);
      await provenByBinding(decl.id, entry);
    },
  },
  {
    key: "switch-list",
    title: (id) => `${id}: one sample item switches off and on, each read back through its owner, while a second item stays untouched`,
    applies: (decl) => isSwitchList(decl),
    async run(decl, spec, world) {
      const [first, second] = switchListItems(decl);
      await prepareOwnerDefault(decl, world);
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const a = form.part(decl.id as never, switchItemSpec(decl, first) as never) as PartBinding<any>;
        const b = form.part(decl.id as never, switchItemSpec(decl, second) as never) as PartBinding<any>;
        const owner = async (): Promise<unknown> => {
          const v = await world.readOwner(decl.id as SettingOnlyId);
          return Array.isArray(v) ? [...(v as string[])].sort() : v;
        };
        const saved = async (what: string): Promise<void> => {
          const out = await sendForm(form);
          assert.ok(out.status === "saved" || (out.status === "skipped" && out.why === "clean"), `${decl.id}: ${what} answered ${shown(out)}`);
        };
        assert.equal(a.value(), true, `${decl.id}: ${first} starts on with nothing stored`);
        assert.equal(b.value(), true, `${decl.id}: ${second} starts on with nothing stored`);
        // The second item off: the owner reads it off; the first is still on.
        b.pick(false);
        assert.equal(a.value(), true, `${decl.id}: switching ${second} off leaves ${first} on`);
        await saved(`switching ${second} off`);
        assert.deepEqual(await owner(), [second].sort(), `${decl.id}: switching ${second} off is read back as [${second}]`);
        // The first item off too: both are in the stored list, read back.
        a.pick(false);
        assert.equal(b.value(), false, `${decl.id}: ${second} stays off when ${first} is switched off`);
        await saved(`switching ${first} off`);
        assert.deepEqual(await owner(), [first, second].sort(), `${decl.id}: switching ${first} off is read back with ${second}`);
        // The first item on again: it leaves the stored list; the second is untouched (still off).
        a.pick(true);
        assert.equal(b.value(), false, `${decl.id}: ${second} is untouched when ${first} is switched on`);
        await saved(`switching ${first} on`);
        assert.deepEqual(await owner(), [second].sort(), `${decl.id}: switching ${first} on is read back with ${second} still off`);
        assert.equal(a.value(), true, `${decl.id}: ${first} reads on after switching on`);
        assert.equal(b.value(), false, `${decl.id}: ${second} reads off, untouched`);
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "edits",
    title: (id) => `${id}: each declared edit part and each of its declared variants stages only its declared change, and a declared effect runs at save`,
    applies: (decl) => (decl.parts ?? []).some((p) => p.edit !== undefined),
    regardlessOfExemption: true,
    async run(decl, spec, world) {
      const parts = (decl.parts ?? []).filter((p) => p.edit !== undefined);
      type Change = { mark: string; partMark: string; variant?: string; edit: NonNullable<ActionPartSpec["edit"]> };
      const changes: Change[] = [];
      for (const p of parts) {
        const partMark = `${decl.id}#${p.key}`;
        if (p.editVariants?.length) {
          for (const v of p.editVariants) changes.push({ mark: `${partMark}#${v.id}`, partMark, variant: v.id, edit: v.edit });
        } else {
          changes.push({ mark: partMark, partMark, edit: p.edit! });
        }
      }
      assert.ok(world.editParts, `${decl.id}: its declared edit parts need the world's editParts bindings (createEditPart over the form's fields)`);
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        await seedNeighbours(decl, form, world, rowKey);
        const f = declOfForm(decl, form, rowKey);
        const bindings = world.editParts!(decl, form);
        const ids = spec.settings as readonly SettingOnlyId[];
        for (const { mark, partMark, variant, edit } of changes) {
          const binding = bindings.find((b) => b.decl.id === partMark && (variant === undefined ? b.decl.variant === undefined : b.decl.variant === variant));
          assert.ok(binding, variant === undefined ? `${mark}: the world's editParts has no binding for the declared edit part` : `${mark}: the world's editParts has no binding for the declared edit part variant`);
          const before = f.value();
          const othersBefore = Object.fromEntries(ids.filter((sid) => sid !== decl.id).map((sid) => [sid, form.field(sid).value()]));
          const n0 = world.requests?.length ?? 0;
          await binding.press();
          await quiesce(form);
          assert.equal(world.requests?.length ?? 0, n0, `${mark}: its press sent a request before Save`);
          const after = f.value();
          const changed = changedKeys(before, after);
          for (const k of changed) {
            assert.ok(edit.stages.includes(k) || edit.stages.includes("*"), `${mark}: its press changed "${k}", which its declaration doesn't declare (stages: ${edit.stages.join(", ")})`);
          }
          // Item 162: a part may declare its stages across the form's composites (Profiles' New, Duplicate, Reset,
          // Delete and Choose Helpers change both their own rows and the other composite's library): an other
          // setting may change only in keys the part declares (`stages`), and any undeclared key is red.
          let otherChanges = 0;
          for (const sid of Object.keys(othersBefore)) {
            const otherKeys = changedKeys(othersBefore[sid], form.field(sid as SettingOnlyId).value());
            otherChanges += otherKeys.length;
            for (const k of otherKeys) {
              assert.ok(edit.stages.includes(k) || edit.stages.includes("*"), `${mark}: its press changed ${sid}'s "${k}", which its declaration doesn't declare (stages: ${edit.stages.join(", ")})`);
            }
          }
          if (changed.length === 0 && otherChanges === 0) continue;
          // Item 162b: a press that leaves the screen's own check with a problem staged the declared change, but Save is
          // blocked in the form's own words (skipped invalid, nothing written) and a declared effect never runs. Don't
          // save it: a draft the screen already refuses (Profiles' Add Fallback with no model chosen yet) is in progress,
          // not a failed save. The staged change stays in the draft; the declared effect is dropped with the pending edit.
          const problem = form.problem();
          if (problem !== null) {
            assert.ok(f.dirty(), `${mark}: its press staged a blocked draft the form doesn't see as dirty (problem: ${problem})`);
            assert.deepEqual(f.value(), after, `${mark}: its blocked staged change isn't kept in the draft`);
            const nSave = world.requests?.length ?? 0;
            if (form.spec.save === "own-confirm") {
              const held = createHeld(form);
              assert.equal(held.begin(), false, `${mark}: a blocked draft (${problem}) opened the screen's own confirm`);
            } else {
              const blocked = await form.save();
              assert.deepEqual(blocked, { status: "skipped", why: "invalid" }, `${mark}: Save of a draft the form refuses (${problem}) answered ${shown(blocked)}, not refused invalid`);
            }
            assert.equal(world.requests?.length ?? 0, nSave, `${mark}: Save of a blocked draft (${problem}) sent a request`);
            form.discard();
            clearEditEffects();
            continue;
          }
          const out = await sendForm(form);
          assert.equal(out.status, "saved", `${mark}: saving its staged change answered ${shown(out)}`);
          const effect = edit.effect;
          if (!effect) continue;
          assert.ok(world.requests, `${mark}: its declared effect needs the world's request log (requests)`);
          const method = effect.method ?? "POST";
          const sent = world.requests.slice(n0).filter((r) => r.route === effect.route && r.method === method);
          assert.equal(sent.length, 1, `${mark}: its declared effect ${method} ${effect.route} was sent ${sent.length} times at save (expected once)`);
          const body = sent[0]!.body as Record<string, unknown> | undefined;
          const want = effect.body ?? {};
          assert.deepEqual(Object.keys(body ?? {}).sort(), Object.keys(want).sort(), `${mark}: its declared effect body keys`);
          for (const [k, v] of Object.entries(want)) {
            const got = (body ?? {})[k];
            if (typeof v === "string") assert.ok(v === "" || /\{[^{}]+\}/.test(v) ? templateMatches(v, got) : got === v, `${mark}: its declared effect body "${k}" was ${shown(got)}, not "${v}" filled`);
            else assert.equal(got, v, `${mark}: its declared effect body "${k}"`);
          }
        }
      } finally {
        form.reset();
      }
    },
  },
  {
    key: "choices-from-part",
    title: (id) => `${id}: each choicesFrom part saves a live pick (re-read equal) and refuses an outside pick in the part's own words`,
    applies: (decl, world) => decl.kind === "composite" && world?.parts !== undefined,
    regardlessOfExemption: true,
    async run(decl, spec, world) {
      const rowKey = isPerRowStore(decl) ? R2_ROW_KEY : undefined;
      const form = await loadedForm(decl, spec, world);
      try {
        await prepareConditions(decl, form, world);
        const parts = world.parts!(decl, form).filter((p) => p.decl.choicesFrom !== undefined);
        for (const part of parts) {
          const partId = part.decl.id;
          const live = world.choicesOf?.(part.decl);
          assert.ok(live !== undefined, `${partId}: its part declares choicesFrom, so the world must answer choicesOf (its live values)`);
          const f = declOfForm(decl, form, rowKey) as FieldBinding<any>;
          // Item 178: one live edge per live value, then one outside value refused at pick in the part's own words.
          for (const edge of choicesFromPartEdges(live, decl.default)) {
            await prepareConditions(decl, form, world);
            if (edge.pickRefused) {
              const before = await world.readOwner(decl.id as SettingOnlyId, rowKey);
              const draft = f.value();
              assert.throws(
                () => part.pick(edge.pick),
                (err: unknown) => err instanceof Error && err.message === `settings kit: ${partId} has no choice ${JSON.stringify(edge.pick)}`,
                `${partId}: ${edge.why} must be refused at pick in the part's own words`,
              );
              assert.deepEqual(f.value(), draft, `${partId}: a refused pick changed the draft`);
              assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), before, `${partId}: a refused pick wrote to the owner`);
              continue;
            }
            await quiesce(form);
            form.discard();
            part.pick(edge.pick);
            await quiesce(form);
            assert.equal(part.problem(), null, `${partId}: ${edge.why} has a problem: ${part.problem()}`);
            assert.equal(form.problem(), null, `${partId}: the form refuses ${edge.why}: ${form.problem()}`);
            assert.deepEqual(part.value(), edge.value, `${partId}: the part's value for ${edge.why} is not the picked live value`);
            const out = await sendForm(form);
            assert.equal(out.status, "saved", `${decl.id}: saving ${partId} ${edge.why} answered ${shown(out)}`);
            assert.equal(form.error(), null, `${decl.id}: saving ${partId} ${edge.why} failed: ${form.error()?.message}`);
            assert.deepEqual(await world.readOwner(decl.id as SettingOnlyId, rowKey), f.value(), `${decl.id}: after saving ${partId} ${edge.why} the owner doesn't hold the form's composite`);
            await form.load();
            assert.equal(form.loadError(), null, `${decl.id}: reloading after saving ${partId} ${edge.why} failed: ${form.loadError()}`);
            assert.deepEqual(part.value(), edge.value, `${partId}: reloading after saving ${edge.why} doesn't read the picked value back equal`);
          }
        }
      } finally {
        form.reset();
      }
    },
  },
];

/**
 * The settings a page draws as rows (inside groups too; a { switch } group's head draws its switch in the legend),
 * read through the one shared itemIdsOf (item 172): a row's setting, a modelThinking picker's model and thinking
 * settings, an editor's settings, rows' after facts and the like.
 */
export function drawnRows(page: Page<Screen>): Set<SettingOnlyId> {
  const out = new Set<SettingOnlyId>();
  const walk = (items: readonly PageItem<Screen>[]): void => {
    for (const item of items) {
      if ("group" in item) {
        if (typeof item.group === "object" && item.group !== null) out.add(item.group.switch as SettingOnlyId);
        walk(item.items);
      } else for (const id of itemIdsOf(item)) out.add(id as SettingOnlyId);
    }
  };
  for (const section of page.sections) walk(section.items);
  return out;
}

/** The settings a page draws inside bespoke editors (hand-written tests at G3). */
export function editorSettings(page: Page<Screen>): Set<SettingOnlyId> {
  const out = new Set<SettingOnlyId>();
  const walk = (items: readonly PageItem<Screen>[]): void => {
    for (const item of items) {
      if ("editor" in item) for (const id of item.settings) out.add(id as SettingOnlyId);
      else if ("group" in item) walk(item.items);
    }
  };
  for (const section of page.sections) walk(section.items);
  return out;
}

export interface R2SuiteOptions {
  /** The world the tests run in. Omitted: the in-process app and the kit's own form factory (G1). */
  world?: R2World;
  /**
   * Item 156: the screen's edit-part bindings for its composite settings' declared edit parts (createEditPart over
   * the form's fields, with the screen's own stage functions and plain-data values). Passed to the world as editParts.
   */
  editParts?(decl: Setting<any>, form: FormBinding<any>): readonly EditPartBinding[];
  /**
   * Item 178: the screen's composite part bindings for its choicesFrom parts (`form.part` over its own PartSpecs,
   * e.g. General's release tag part). Passed to the world as `parts`; a composite with a choicesFrom part gets the
   * generated choicesFrom-part edges. Omitted: no part edges.
   */
  parts?(decl: Setting<any>, form: FormBinding<any>): readonly PartBinding<any>[];
  /** The page whose drawn rows the suite covers. Omitted: PAGES[screen]. */
  page?: Page<Screen>;
  /**
   * The options the screen makes each form with (its `locked`, its `outside`), so the proof's form, and its hold,
   * are the page's: a screen whose form locks passes the same lock its page does. Omitted: none.
   */
  formOptions?(spec: FormSpec<any>): FormOptions;
}

/**
 * Whether a screen's forms could have a route check the `claude` program's install (a model pick, a list of models,
 * a bespoke editor's model fields). Only then is the PATH rewritten with `pathWithoutClaude` (which scans every
 * PATH folder); a screen of switches, choices, numbers and text with plain values never asks for the program.
 */
function needsClaudeGuard(specs: readonly FormSpec<any>[]): boolean {
  for (const spec of specs) {
    for (const id of spec.settings as readonly string[]) {
      const d = declOf(id);
      if (!d || !isSetting(d)) continue;
      if (d.kind === "model" || d.kind === "list" || d.kind === "composite") return true;
      if (d.kind === "choice" && (d.choices ?? []).some((c) => c !== null && typeof c === "object")) return true;
      if (d.kind === "text" && d.default !== null && typeof d.default === "object") return true;
    }
  }
  return false;
}

/**
 * The in-process world a real screen's suite runs in: a scratch agent dir, the real app through `testApp()` (no
 * listener, no socket), the page's headers on a request handed to `app.fetch`, the kit's own form factory over plain
 * cells and that transport (`createForm(spec, transport, plainCells)`), and the owner re-read from the store itself
 * (never the GET route). `after` removes the scratch dir. No product module is replaced: only the transport differs
 * from the page's.
 *
 * Time (R6): the app's module graph is the bulk of a file's fresh run; everything that can load beside it does
 * (owner adapters, auth, Updates' check-only stub), and a screen that can't ask the `claude` program skips the
 * PATH scan.
 */
async function defaultWorld(specs: readonly FormSpec<any>[], formOptions?: (spec: FormSpec<any>) => FormOptions): Promise<R2World> {
  // Before any server module loads: the scratch agent dir.
  const { scratchRoot } = await import("../../../server/test-scratch");
  const agentDir = scratchRoot("sova-settings-r2-");
  process.env.PI_CODING_AGENT_DIR = agentDir;
  mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
  // The stub's pi models, so a generated worker/pick/ref sample is one the routes that check pi's list accept.
  writeFileSync(join(agentDir, "models.json"), JSON.stringify(r2PiModelsJson()));
  // Item 162: Profiles' Reset to Defaults effect (POST /api/profiles/mine/delete {key, reset: true}) acts on a profile
  // of yours that takes a built-in one's place (`replaces`), or the server answers 409: seed one in the scratch world.
  if (specs.some((s) => (s.settings as readonly string[]).includes("profiles.yours"))) {
    const stateDir = join(agentDir, "sova");
    mkdirSync(stateDir, { recursive: true });
    writeFileSync(join(stateDir, "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "claude", label: "Claude", overseerMayStart: true }] }));
  }
  if (needsClaudeGuard(specs)) {
    const { pathWithoutClaude } = await import("../../../server/testing/path-without-claude");
    process.env.PATH = pathWithoutClaude();
  }

  const appP = (async () => {
    const { testApp } = await import("../../../server/mesh/app-test-fixtures");
    return testApp();
  })();
  const ownersP = import("../../../server/settings-owners.test.helper");
  const updatesP = import("../../../server/updates/routes");
  const authP = import("../../../server/auth");
  const [app, { STORE_OWNERS, OWNERS, setAt }, updates, auth] = await Promise.all([appP, ownersP, updatesP, authP]);
  // A check-only install, as src/lib/settings-forms-roundtrip.test.ts: Updates' read needs no `systemctl` probe.
  updates.setInstallForTest({ kind: "check-only", whyNot: "test", checkout: null, unit: null, launcher: null, installPort: null, noExtensions: false, noAppEntry: false });
  const { AUTH_COOKIE, initAuthToken, setAuthPort, sovaToken } = auth;
  // The port the listener would be bound to: no socket is opened (server/auth-gate.test.ts).
  const port = 47_916;
  initAuthToken();
  setAuthPort(port);
  const self = `127.0.0.1:${port}`;
  const requests: { method: string; route: string; body?: unknown }[] = [];
  const transport: Transport = async (path, init) => {
    {
      const method = (init?.method ?? "GET").toUpperCase();
      let body: unknown;
      if (typeof init?.body === "string") {
        try {
          body = JSON.parse(init.body);
        } catch {
          body = init.body;
        }
      }
      requests.push({ method, route: path.split("?")[0]!, ...(body !== undefined ? { body } : {}) });
    }
    const headers = new Headers(init?.headers);
    for (const [k, v] of Object.entries({ Host: self, Origin: `http://${self}`, "Sec-Fetch-Site": "same-origin", Cookie: `${AUTH_COOKIE}=${sovaToken()}` })) headers.set(k, v);
    if (init?.body !== undefined && !headers.has("content-type")) headers.set("content-type", "application/json");
    const lower: Record<string, string> = {};
    headers.forEach((v, k) => (lower[k] = v));
    const incoming = { headers: lower, socket: { remoteAddress: "127.0.0.1" }, url: path, method: init?.method ?? "GET" };
    return app.fetch(new Request(`http://${self}${path}`, { ...init, headers }), { incoming });
  };
  installBrowserStorage();
  after(() => {
    updates.setInstallForTest(null);
    rmSync(agentDir, { recursive: true, force: true });
  });
  const factAnswers = new Map<string, unknown>();
  const specOptions = new Map<FormSpec<any>, FormOptions>();
  const settingOf = (id: SettingOnlyId): Setting<any> => {
    const d = declOf(id);
    assert.ok(d && isSetting(d), `r2: ${id} is no declared setting`);
    return d;
  };
  return {
    requests,
    makeForm: (spec) => {
      const own = formOptions?.(spec) ?? {};
      specOptions.set(spec, own);
      // Item 134: a condition fact's answer (set by prepareConditions through setFact) is the form's outside answer.
      return createForm(spec, transport, plainCells, {
        ...own,
        outside: (id: string) => (factAnswers.has(id) ? factAnswers.get(id) : own.outside?.(id)),
      });
    },
    setFact: (id, value) => {
      factAnswers.set(id, value);
    },
    choicesOf: (decl) => {
      const id = decl.id;
      // Item 178: a part key (`<setting>#<key>`) takes its live values from the form holding its setting; a setting
      // only from a form that names it in FormSpec.choicesFrom.
      const spec = id.includes("#")
        ? specs.find((s) => (s.settings as readonly string[]).includes(id.slice(0, id.indexOf("#"))))
        : specs.find((s) => ((s.choicesFrom as readonly string[] | undefined) ?? []).includes(id));
      return spec ? specOptions.get(spec)?.choicesNow?.(id) : undefined;
    },
    transport,
    readOwner: (id, rowKey) => {
      const d = settingOf(id);
      const owner = STORE_OWNERS[d.store];
      assert.ok(owner, `r2: no owner read for store ${d.store} (${id}): add one or exempt the setting`);
      const pick = OWNERS[id];
      assert.ok(pick, `r2: no owner pick for ${id}: add one or exempt the setting`);
      return pick.pick(owner.read(r2StoreDoc(agentDir, d.store, rowKey)));
    },
    variantValue: (settingId, equals) => {
      const pick = OWNERS[settingId as SettingOnlyId];
      return (pick?.samples ?? []).find((s) => isDeepStrictEqual(variantOf(s), equals));
    },
    remove: (id, rowKey) => {
      const d = settingOf(id);
      r2RemoveStored(agentDir, d, rowKey);
      // Missing really means missing: every file the store reads goes, its older fallback file too.
      const legacy = STORE_OWNERS[d.store]?.legacy;
      if (legacy) rmSync(join(agentDir, legacy.file), { force: true });
      // Item 162: a store that mirrors this setting goes with it too (Profiles' default profile is mirrored into
      // mode.json, defaults.json and subagent-profiles-default.json), or the server still derives the removed value
      // from the mirror and the next save sends nothing.
      for (const store of Object.values(STORES) as { file: string; mirror?: { of?: string } }[]) {
        if (store.mirror?.of !== id) continue;
        const file = r2StoreFile(agentDir, store.file, rowKey);
        if (file) rmSync(file, { force: true });
      }
    },
    samplesOf: (id) => ((OWNERS as Record<string, { samples?: unknown[] } | undefined>)[id]?.samples ?? []) as readonly unknown[],
    legacyOf: (decl) => STORE_OWNERS[decl.store]?.legacy ?? null,
    seedLegacy: async (decl) => {
      const d = decl as Setting<any>;
      const legacy = STORE_OWNERS[d.store]?.legacy;
      assert.ok(legacy, `r2: ${d.id}: store ${d.store} declares no legacy file`);
      // The store's own file goes (the new file is missing); the older file holds its inherited document.
      const storeFile = r2StoreFile(agentDir, STORES[d.store].file);
      if (storeFile) rmSync(storeFile, { force: true });
      const file = join(agentDir, legacy.file);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(legacy.doc));
      const pick = OWNERS[d.id as SettingOnlyId];
      assert.ok(pick, `r2: no owner pick for ${d.id}: add one or exempt the setting`);
      const inherited = pick.inherited?.(undefined);
      assert.ok(inherited, `r2: ${d.id}: store ${d.store} declares a legacy file, but its owner declares no inherited() reading`);
      return inherited.value;
    },
    // A per-row store's row file (`~s/mcp/<row key>.json`): each of the store's declared settings at its key, this
    // setting's at `value` (or its default) and the others' at theirs.
    // A setting's stored value (its store's document, the setting's key path set to `value`), for a composite
    // neighbour's owner sample (item 155) before the form's next read.
    seedStored: (decl, value) => {
      const store = STORES[decl.store];
      if (store.file.startsWith("browser:")) {
        const storage = (globalThis as { localStorage?: Storage }).localStorage;
        assert.ok(storage, `r2: ${decl.id}: browser store ${decl.store} has no localStorage`);
        const item = store.file.slice(8);
        const raw = storage.getItem(item);
        if (store.single) {
          storage.setItem(item, typeof value === "string" ? value : JSON.stringify(value));
          return;
        }
        let doc: Record<string, unknown> = {};
        if (raw !== null) {
          try {
            const parsed = JSON.parse(raw) as unknown;
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) doc = parsed as Record<string, unknown>;
          } catch {
            doc = {};
          }
        }
        storage.setItem(item, JSON.stringify(decl.key === "" ? value : setAt(doc, decl.key, value)));
        return;
      }
      const file = r2StoreFile(agentDir, store.file);
      assert.ok(file, `r2: ${decl.id}: store ${decl.store} (${store.file}) has no file under the scratch agent dir`);
      if (store.single) {
        writeFileSync(file, typeof value === "string" ? value : JSON.stringify(value));
        return;
      }
      let doc: Record<string, unknown> = {};
      if (existsSync(file)) {
        try {
          const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) doc = parsed as Record<string, unknown>;
        } catch {
          doc = {};
        }
      } else {
        const base = STORE_OWNERS[decl.store]?.base;
        doc = base ? (structuredClone(base) as Record<string, unknown>) : {};
      }
      const next = decl.key === "" ? (value as Record<string, unknown>) : setAt(doc, decl.key, value);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(next));
    },
    seedRow: (decl, rowKey, value) => {
      const file = r2StoreFile(agentDir, STORES[decl.store].file, rowKey);
      assert.ok(file, `r2: per-row store ${decl.store} has no file under the scratch agent dir`);
      const doc: Record<string, unknown> = {};
      const set = (key: string, v: unknown) => {
        const parts = key.split(".");
        let at = doc;
        for (const part of parts.slice(0, -1)) at = (at[part] ??= {}) as Record<string, unknown>;
        at[parts[parts.length - 1]!] = v;
      };
      for (const d of settingsList()) {
        if (!isSetting(d) || d.store !== decl.store) continue;
        set(d.key, d.id === decl.id ? value : d.default);
      }
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(doc));
    },
  };
}

/** A stand-in localStorage for browser stores, installed once as the global the page uses (as the proof harness). */
function installBrowserStorage(): void {
  const g = globalThis as { localStorage?: Storage };
  if (g.localStorage) return;
  const items = new Map<string, string>();
  g.localStorage = {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    key: (i) => [...items.keys()][i] ?? null,
    removeItem: (k) => void items.delete(k),
    setItem: (k, v) => void items.set(k, String(v)),
  };
}

/**
 * Registers the R2 per-setting tests for one screen: one describe block with a coverage test (every setting the
 * screen declares is drawn and either generated or exempt; every form matches its declarations' save kinds and is
 * drawn), then one test per generated check per setting, each named by the setting id. Adding or changing a
 * declaration changes the suite with no test-file edit.
 */
export async function r2Suite<S extends Screen>(screen: S, forms: readonly FormSpec<any>[] | FormSpec<any>, opts: R2SuiteOptions = {}): Promise<void> {
  const specs = Array.isArray(forms) ? forms : [forms];
  const page = opts.page ?? (PAGES[screen] as unknown as Page<Screen>);
  const base = opts.world ?? (await defaultWorld(specs, opts.formOptions));
  const world: R2World = { ...base, ...(opts.editParts ? { editParts: opts.editParts } : {}), ...(opts.parts ? { parts: opts.parts } : {}) };
  const rows = drawnRows(page);
  const editors = editorSettings(page);
  /** Drawn by a row, or inside a screen's own editor over its field binding: either way its form saves it. */
  const drawn = (id: string): boolean => rows.has(id as SettingOnlyId) || editors.has(id as SettingOnlyId);
  const declared = settingsList().filter((d): d is Setting<any> => isSetting(d) && screenOf(d.id) === screen);
  const formOf = (id: string): FormSpec<any> | undefined => specs.find((s) => (s.settings as readonly string[]).includes(id));

  for (const spec of specs) {
    assert.equal(spec.screen, screen, `r2: a form for ${spec.screen} was handed to ${screen}'s suite (${spec.label})`);
    for (const id of spec.settings as readonly string[]) {
      const d = declOf(id);
      assert.ok(d && isSetting(d), `r2: ${spec.label}: form setting ${id} is no declared setting`);
      assert.equal(d.save, spec.save, `r2: ${id}: the form saves ${spec.save}, the declaration says ${d.save}`);
      // Drawn by a row, or inside a screen's own editor (over its field binding, as a kit row draws it).
      assert.ok(rows.has(id as SettingOnlyId) || editors.has(id as SettingOnlyId), `r2: ${id}: its form "${spec.label}" exists but ${screen}'s page doesn't draw it as a row or in an editor`);
    }
  }

  describe(`${screen}: R2 per-setting tests (generated from declarations)`, () => {
    test(`${screen}: every declared setting is drawn, and every drawn row has a generated suite or a named exemption`, () => {
      const undrawn = declared.filter((d) => !drawn(d.id) && r2Exception(d) === null).map((d) => d.id);
      assert.deepEqual(undrawn, [], `${screen}: settings declared with no row on its page and no exemption`);
      const noForm = declared
        .filter((d) => drawn(d.id) && !formOf(d.id) && (r2Exception(d) === null || (d.parts ?? []).some((p) => p.edit !== undefined)))
        .map((d) => d.id);
      assert.deepEqual(noForm, [], `${screen}: drawn settings with no form (their save function is missing)`);
      const unknown = [...rows].filter((id) => !declOf(id)).map(String);
      assert.deepEqual(unknown, [], `${screen}: drawn rows that are no declared setting`);
      const generated = declared.filter((d) => drawn(d.id) && r2Exception(d) === null);
      const exempt = declared.filter((d) => r2Exception(d) !== null);
      assert.equal(generated.length + exempt.length, declared.length, `${screen}: generated and exempt settings don't add up to the declarations`);
    });

    for (const decl of declared) {
      if (!drawn(decl.id)) continue;
      const spec = formOf(decl.id);
      if (!spec) continue; // the coverage test names it
      for (const c of R2_CHECKS) {
        if (!r2RunsCheck(decl, c, world)) continue;
        test(c.title(decl.id as SettingOnlyId), async () => {
          await c.run(decl, spec, world);
        });
      }
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// The in-process world used by a real screen's suite: a scratch agent dir, the app via `testApp()` (no listener, no
// socket), the page's headers on a request handed to `app.fetch`, and the owner re-read from the store itself.
// Wired to the kit's form factory (G1) and the screen's forms once G1 lands. `after` removes the scratch dir.
// ---------------------------------------------------------------------------------------------------------------------

/** The store's file under the scratch agent dir, or null for a browser store. */
export function r2StoreFile(agentDir: string, file: string, rowKey?: string): string | null {
  if (file.includes(ROW_KEY_PLACEHOLDER)) {
    assert.ok(rowKey !== undefined, `r2: the per-row store file ${file} needs a row key`);
    file = file.replace(ROW_KEY_PLACEHOLDER, rowKey);
  }
  if (file.startsWith("browser:")) return null;
  if (file.startsWith("~a/")) return join(agentDir, file.slice(3));
  if (file.startsWith("~s/")) return join(agentDir, "sova", file.slice(3));
  return null;
}

/** Reads a store's raw document from the scratch world (undefined when absent; a string for browser/single stores). */
export function r2StoreDoc(agentDir: string, storeId: string, rowKey?: string): unknown {
  const store = STORES[storeId as keyof typeof STORES];
  const file = r2StoreFile(agentDir, store.file, rowKey);
  if (file === null) {
    if (store.file.startsWith("browser:")) return (globalThis as { localStorage?: Storage }).localStorage?.getItem(store.file.slice(8)) ?? undefined;
    throw new Error(`r2: store ${storeId} (${store.file}) has no file under the scratch agent dir`);
  }
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, "utf8");
  if (store.single) return text;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Removes one setting's stored value from the scratch world (its key, or the store file when key "" or fails closed). */
export function r2RemoveStored(agentDir: string, decl: Setting<any>, rowKey?: string): void {
  const store = STORES[decl.store];
  const file = r2StoreFile(agentDir, store.file, rowKey);
  if (file === null) {
    if (store.file.startsWith("browser:")) (globalThis as { localStorage?: Storage }).localStorage?.removeItem(store.file.slice(8));
    else throw new Error(`r2: cannot remove ${decl.id}: store ${decl.store} has no file under the scratch agent dir`);
    return;
  }
  if (!existsSync(file)) return;
  if (decl.failsClosed !== undefined || decl.key === "") {
    rmSync(file, { force: true });
    return;
  }
  let doc: unknown;
  try {
    doc = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    rmSync(file, { force: true });
    return;
  }
  if (doc === null || typeof doc !== "object" || Array.isArray(doc)) {
    rmSync(file, { force: true });
    return;
  }
  for (const k of [decl.key, ...(decl.oldKeys ?? []).map(oldKeyPath)]) {
    const parts = k.split(".");
    let at: Record<string, unknown> = doc as Record<string, unknown>;
    for (const p of parts.slice(0, -1)) {
      const next = at[p];
      if (next === null || typeof next !== "object" || Array.isArray(next)) {
        at = null as never;
        break;
      }
      at = next as Record<string, unknown>;
    }
    if (at) delete at[parts[parts.length - 1]!];
  }
  writeFileSync(file, JSON.stringify(doc));
}

