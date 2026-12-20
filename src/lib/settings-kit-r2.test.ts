// The R2 per-setting generator's self-test (no app, no socket, no process): the edges it derives from
// declarations; its checks passing on a sound stub form over the G0 field/form contract; each planned break
// turning its named test red; and the suite registered for the pilot screen (Alignment) over a stub world.
import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { describe, test } from "node:test";
import { check } from "../../shared/form-rules";
import { setting, type Screen, type Setting } from "../../shared/settings/declare";
import { declOf, screenOf } from "../../shared/settings/index";
import type { EditPartBinding, FieldBinding, FormBinding, FormRead, FormSpec, Page, SaveFailure, SaveOutcome, SettingOnlyId, Transport, Unbranded, WriteAnswer } from "../../shared/settings-kit";
import { drawnRows, isPerRowStore, provenByBinding, R2_CHECKS, R2_PI_MODEL_REFS, R2_PROVEN_BY, R2_ROW_KEY, R2_SECOND_ROW_KEY, r2Applies, r2Edges, r2Exception, r2PiModelsJson, r2RunsCheck, r2Suite, type R2Check, type R2Edge, type R2World } from "./settings-kit/r2.test.helper";
import { optionsFromField, optionsFromProblem } from "./settings-kit/options-from";
import { clearEditEffects, createEditPart, editEffects } from "./settings-kit/composite-edit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { knowDeclarations } from "./settings-kit/declarations";
// The self-test builds forms for screens with no forms file yet (Merge Queue): it hands the kit every declaration.
import "./settings-kit/all-declarations.test.helper";

const followers = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;

const NUM = setting<number>({ id: "organizations.r2-number", kind: "number", label: "R2 number", rule: { kind: "whole", label: "R2 number", min: 1, max: 8 }, default: 4, store: "baton", key: "r2Number", save: "staged", followers });
const OPT = setting<number | null>({ id: "organizations.r2-optional", kind: "number", label: "R2 optional", rule: { kind: "whole", label: "R2 optional", min: 1, max: 9, optional: true }, default: null, store: "baton", key: "r2Optional", save: "staged", followers });
const SCALED = setting<number>({ id: "organizations.r2-scaled", kind: "number", label: "R2 scaled", rule: { kind: "whole", label: "R2 scaled", min: 1, max: 10 }, scale: 1000, default: 3000, store: "baton", key: "r2Scaled", save: "staged", followers });
const TEXT = setting<string>({ id: "organizations.r2-text", kind: "text", label: "R2 text", rule: { kind: "text", label: "R2 text", min: 2, max: 12, trim: true }, default: "ok", store: "baton", key: "r2Text", save: "staged", followers });
const CUSTOM = setting<string>({ id: "organizations.r2-custom", kind: "text", label: "R2 custom", rule: { kind: "custom", label: "R2 custom", issue: (t) => (t === "ok" ? null : "Only ok is taken.") }, default: "ok", store: "baton", key: "r2Custom", save: "staged", followers });
const CHOICE = setting<"a" | "b">({ id: "organizations.r2-choice", kind: "choice", label: "R2 choice", choices: ["a", "b"], default: "a", store: "baton", key: "r2Choice", save: "staged", followers });
const SWITCH = setting<boolean>({ id: "organizations.r2-switch", kind: "switch", label: "R2 switch", default: false, store: "baton", key: "r2Switch", save: "staged", followers });
const LIST = setting<string[]>({
  id: "organizations.r2-list",
  kind: "list",
  label: "R2 list",
  rule: { kind: "custom", label: "R2 list", issue: (t) => (t.trim() === "" || t.split("\n").every((line) => line.startsWith("/")) ? null : "Use full paths.") },
  default: [],
  store: "baton",
  key: "r2List",
  save: "staged",
  followers,
});
const MODEL = setting<Record<string, unknown> | null>({
  id: "organizations.r2-model",
  kind: "model",
  label: "R2 model",
  default: null,
  parse: (raw) => {
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const r = raw as { model?: unknown; thinking?: unknown };
    if (typeof r.model !== "string" || !/^[^\s/]+\/\S+$/.test(r.model)) return undefined;
    return { model: r.model, ...(typeof r.thinking === "string" ? { thinking: r.thinking } : {}) } as Record<string, unknown>;
  },
  store: "baton",
  key: "r2Model",
  save: "staged",
  followers,
});
const SYNTHETIC = [NUM, OPT, SCALED, TEXT, CUSTOM, CHOICE, SWITCH, LIST, MODEL] as const;
/** A secret with no rule (Public links' connector token): never read back, so it has no edges. */
const SECRET = setting<string>({ id: "organizations.r2-secret", kind: "text", label: "R2 secret", secret: true, default: "", store: "baton", key: "r2Secret", save: "staged", followers });

interface Breaks {
  /** The field model drops invalid half-typed raw text to "". */
  dropHalfTyped?: boolean;
  /** The field model checks its own rule with `max` moved by this (the server keeps the shared rule). */
  formLimitDelta?: number;
  /** The form's save answers saved and writes nothing. */
  saveWritesNothing?: boolean;
  /** The server refuses in other words than the shared rule's. */
  refusalOtherWords?: boolean;
  /** The write drops every key it didn't change back to its default (a whole-file write that omits untouched keys). */
  resetNeighbours?: boolean;
  /** The missing case leaves the store's older file in place (missing would read the inherited value). */
  legacyKeptOnRemove?: boolean;
}

const choiceSentence = (decl: Setting<any>): string => `${decl.label} must be one of ${(decl.choices ?? []).map(String).join(", ")}.`;

/** The stub server's verdict on one value: the shared rule's words, or a choice/switch sentence. */
function serverProblem(decl: Setting<any>, value: unknown, breaks: Breaks): string | null {
  // A setting whose default is none takes none (Mesh's PUT checks the front door only when it is a string).
  if (value === null && decl.default === null) return null;
  if (decl.kind === "switch") return typeof value === "boolean" ? null : `${decl.label} must be on or off.`;
  if (decl.kind === "choice") return (decl.choices ?? []).some((c) => Object.is(c, value)) ? null : choiceSentence(decl);
  if (decl.kind === "list") {
    if (!Array.isArray(value) || value.some((x) => typeof x !== "string")) return "Expected a list of strings.";
    if (!decl.rule) return null;
    const c = check(decl.rule, (value as string[]).join("\n"));
    return c.ok ? null : c.message;
  }
  if (decl.kind === "model") {
    if (value === null) return null;
    if (!value || typeof value !== "object" || Array.isArray(value)) return `Expected { model: "provider/model" } or null.`;
    const v = value as { model?: unknown; thinking?: unknown };
    if (typeof v.model !== "string" || !/^[^\s/]+\/\S+$/.test(v.model)) return "model is written as provider/model";
    if (v.thinking !== undefined && !["off", "minimal", "low", "medium", "high", "xhigh", "max"].includes(String(v.thinking))) return "thinking is not a level";
    return null;
  }
  const rule = decl.rule;
  if (!rule) return null;
  if (rule.kind === "whole") {
    if (value === null && rule.optional) return null;
    const typed = typeof value === "number" ? value / (decl.scale ?? 1) : value;
    const c = check(rule, typed);
    return c.ok ? null : c.message;
  }
  const c = check(rule, value);
  return c.ok ? null : c.message;
}

/** An in-memory world: the stub form over the interfaces, and a stub server behind the Transport. */
function stubWorld(decls: readonly Setting<any>[], breaks: Breaks = {}, legacy?: { value: unknown; ignoreInherited?: boolean }): R2World {
  const byId = new Map<string, Setting<any>>(decls.map((d) => [d.id, d]));
  const lookup = (id: string): Setting<any> => {
    const d = byId.get(id) ?? (declOf(id) as Setting<any> | undefined);
    assert.ok(d, `stub: no declaration for ${id}`);
    return d;
  };
  const store = new Map<string, unknown>();
  // A store with an older file starts with it present, so the missing case really removes it.
  let legacyOn = legacy !== undefined;
  const values = (): Record<string, unknown> => Object.fromEntries(decls.map((d) => [d.id, store.has(d.id) ? store.get(d.id) : legacyOn && legacy ? legacy.value : d.default]));

  const transport: Transport = async (_path, init) => {
    const method = init?.method ?? "GET";
    if (method === "GET") return Response.json({ values: values() });
    const next = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    for (const [id, value] of Object.entries(next)) {
      const refused = serverProblem(lookup(id), value, breaks);
      if (refused) {
        const message = breaks.refusalOtherWords ? "That value is no good." : refused;
        return Response.json({ ok: false, outcome: "refused", message, setting: id, partial: false, status: 400 } satisfies WriteAnswer<any>, { status: 400 });
      }
    }
    const was = values();
    for (const [id, value] of Object.entries(next)) {
      if (breaks.resetNeighbours && isDeepStrictEqual(value, was[id])) store.delete(id);
      else store.set(id, value);
    }
    return Response.json({ ok: true, read: { values: values() } } satisfies WriteAnswer<any>);
  };

  const makeForm = <Ids extends SettingOnlyId>(spec: FormSpec<Ids>): FormBinding<Ids> => {
    let saved: Record<string, unknown> = {};
    let loaded = false;
    let lastError: SaveFailure | null = null;
    const states = new Map<string, { raw: string | null; picked: boolean; pickValue: unknown }>();
    const bindings = new Map<string, FieldBinding<any>>();
    const stateOf = (id: string) => {
      let s = states.get(id);
      if (!s) states.set(id, (s = { raw: null, picked: false, pickValue: undefined }));
      return s;
    };
    const fieldOf = (id: string): FieldBinding<any> => {
      let f = bindings.get(id);
      if (f) return f;
      const decl = lookup(id);
      const state = stateOf(id);
      const scale = decl.scale ?? 1;
      const rule = decl.rule;
      const fieldRule = rule && breaks.formLimitDelta && (rule.kind === "whole" || rule.kind === "text") ? { ...rule, max: rule.max + breaks.formLimitDelta } : rule;
      const typedText = (v: unknown): string => (v === null || v === undefined ? "" : decl.kind === "number" && decl.scale ? String((v as number) / decl.scale) : String(v));
      const parsed = (): unknown => {
        if (state.raw !== null) {
          if (!rule) return undefined;
          const c = check(fieldRule!, state.raw);
          if (!c.ok) return undefined;
          return c.value === null ? null : rule.kind === "whole" ? (c.value as number) * scale : c.value;
        }
        if (state.picked) return state.pickValue;
        return saved[id];
      };
      // A mutant model, made by hand on purpose (the brand stops only product code): it casts as createForm does.
      f = ({
        decl,
        get form() {
          return form as unknown as FormBinding;
        },
        text: () => (state.raw !== null ? state.raw : typedText(parsed())),
        value: () => parsed() as never,
        saved: () => saved[id] as never,
        stored: () => false,
        inForce: () => undefined,
        atOnce: () => null,
        options: () => [] as never,
        problem: () => {
          if (state.raw !== null && rule) {
            const c = check(fieldRule!, state.raw);
            return c.ok ? null : c.message;
          }
          if (decl.kind === "list" && rule) {
            const v = state.picked ? state.pickValue : saved[id];
            if (Array.isArray(v)) {
              const c = check(fieldRule!, (v as string[]).join("\n"));
              return c.ok ? null : c.message;
            }
          }
          return null;
        },
        dirty: () => {
          if (state.raw !== null) {
            const c = rule ? check(rule, state.raw) : null;
            if (c && !c.ok) return true;
            const v = c && c.ok ? (c.value === null ? null : rule?.kind === "whole" ? (c.value as number) * scale : c.value) : parsed();
            return !isDeepStrictEqual(v, saved[id]);
          }
          if (state.picked) return !isDeepStrictEqual(state.pickValue, saved[id]);
          return false;
        },
        shown: () => true,
        disabled: () => null,
        input(raw) {
          if (decl.kind !== "number" && decl.kind !== "text") throw new Error(`stub: ${decl.id} is a ${decl.kind}: it is picked, not typed`);
          state.raw = breaks.dropHalfTyped && rule && !check(rule, raw).ok ? "" : raw;
          state.picked = false;
          state.pickValue = undefined;
        },
        pick(v) {
          // As the G1 factory: an outside value is a programming error in the kit, never a user state.
          if (decl.kind === "switch" && typeof v !== "boolean") throw new Error(`stub: ${decl.id} is a switch: pick true or false`);
          if (decl.kind === "choice" && !(decl.choices ?? []).some((c) => Object.is(c, v))) throw new Error(`stub: ${decl.id} has no choice ${JSON.stringify(v)}`);
          state.raw = null;
          state.picked = true;
          state.pickValue = v;
        },
        toDefault() {
          state.raw = null;
          state.picked = true;
          state.pickValue = decl.default;
        },
      } as Unbranded<FieldBinding<any>> as FieldBinding<any>);
      bindings.set(id, f);
      return f;
    };
    const form = {
      spec,
      screen: spec.screen,
      label: spec.label,
      saves: spec.save,
      needsWrite: () => null,
      field: (id) => fieldOf(id as string) as never,
      part: () => {
        throw new Error("stub: no parts");
      },
      async load() {
        const read = await spec.read(transport);
        saved = { ...(read.values as Record<string, unknown>) };
        lastError = null;
        for (const id of spec.settings as readonly string[]) {
          const s = stateOf(id);
          s.raw = null;
          s.picked = false;
          s.pickValue = undefined;
        }
        loaded = true;
      },
      loaded: () => loaded,
      loadError: () => null,
      dirty: () => (spec.settings as readonly string[]).some((id) => fieldOf(id).dirty()),
      problem: () => {
        for (const id of spec.settings as readonly string[]) {
          const p = fieldOf(id).problem();
          if (p) return `${lookup(id).label}: ${p}`;
        }
        return null;
      },
      saving: () => false,
      error: () => lastError,
      said: () => null,
      async save(): Promise<SaveOutcome> {
        if (!loaded) return { status: "skipped", why: "not-loaded" };
        if (form.problem()) return { status: "skipped", why: "invalid" };
        if (!form.dirty()) return { status: "skipped", why: "clean" };
        const fresh = { values: { ...saved } } as FormRead<any>;
        const next = Object.fromEntries((spec.settings as readonly string[]).map((id) => [id, fieldOf(id).value()]));
        if (breaks.saveWritesNothing) {
          saved = next;
          for (const id of spec.settings as readonly string[]) {
            const s = stateOf(id);
            s.raw = null;
            s.picked = false;
          }
          return { status: "saved", notes: [] };
        }
        const answer = await spec.write(transport, next as never, fresh);
        if (answer.ok) {
          saved = { ...(answer.read.values as Record<string, unknown>) };
          for (const id of spec.settings as readonly string[]) {
            const s = stateOf(id);
            s.raw = null;
            s.picked = false;
          }
          lastError = null;
          return { status: "saved", notes: answer.notes ?? [] };
        }
        lastError = { message: answer.message, partial: answer.partial, ...(answer.setting ? { setting: answer.setting } : {}) };
        if (answer.outcome === "refused")
          return { status: "refused", message: answer.message, partial: answer.partial, ...(answer.setting ? { setting: answer.setting } : {}), ...(answer.status !== undefined ? { http: answer.status } : {}) };
        return { status: "failed", message: answer.message, partial: answer.partial, ...(answer.setting ? { setting: answer.setting } : {}) };
      },
      discard() {
        for (const id of spec.settings as readonly string[]) {
          const s = stateOf(id);
          s.raw = null;
          s.picked = false;
          s.pickValue = undefined;
        }
        lastError = null;
      },
      reset() {
        saved = {};
        loaded = false;
        lastError = null;
        states.clear();
      },
    } as Unbranded<FormBinding<Ids>> as FormBinding<Ids>;
    return form;
  };

  return {
    makeForm,
    transport,
    readOwner: (id) => {
      const d = lookup(id);
      if (store.has(id)) return store.get(id);
      if (legacyOn && legacy) return legacy.value;
      return d.default;
    },
    remove: (id) => {
      store.delete(id);
      if (legacy && !breaks.legacyKeptOnRemove) legacyOn = false;
    },
    legacyOf: (decl) => (legacy ? { file: "legacy.json", doc: legacy.value } : null),
    seedLegacy: async (decl) => {
      store.delete(decl.id);
      legacyOn = true;
      return legacy!.ignoreInherited ? decl.default : legacy!.value;
    },
    seedStored: (decl, value) => {
      store.set(decl.id, value);
    },
  };
}

function stubSpec(decls: readonly Setting<any>[], screen: Screen, label: string, save: "staged" | "immediate" = "staged"): FormSpec<any> {
  const ids = decls.map((d) => d.id as SettingOnlyId);
  return {
    screen,
    label,
    save,
    settings: ids,
    async read(t) {
      const res = await t("/api/r2/read", { method: "GET" });
      return (await res.json()) as FormRead<any>;
    },
    async write(t, next, fresh) {
      void fresh;
      const res = await t("/api/r2/write", { method: "PUT", body: JSON.stringify(next) });
      return (await res.json()) as WriteAnswer<any>;
    },
  };
}

async function runChecks(decl: Setting<any>, world: R2World): Promise<string[]> {
  const spec = stubSpec([decl], screenOf(decl.id), `R2 ${decl.label}`);
  const failed: string[] = [];
  for (const c of R2_CHECKS) {
    if (!r2Applies(c, decl, world)) continue;
    try {
      await c.run(decl, spec, world);
    } catch {
      failed.push(c.title(decl.id as SettingOnlyId));
    }
  }
  return failed;
}

const title = (key: R2Check["key"], decl: Setting<any>): string => R2_CHECKS.find((c) => c.key === key)!.title(decl.id as SettingOnlyId);

describe("R2 generator: edges from the declaration", () => {
  test("a whole number: its limits, half-typed text, out-of-range, and non-default edges first", () => {
    const edges = r2Edges(NUM);
    const valid = edges.filter((e) => e.valid);
    const invalid = edges.filter((e) => !e.valid);
    assert.deepEqual(valid.map((e) => e.value), [1, 8, 4], "min and max (really written) before the default");
    assert.ok(invalid.some((e) => e.input === "1e" && e.message));
    assert.ok(invalid.some((e) => e.input === "2.5"));
    assert.ok(invalid.some((e) => e.input === "0"), "min - 1");
    assert.ok(invalid.some((e) => e.input === "9"), "max + 1");
    for (const raw of ["", "-", "1e", "1.", "2.5", "abc", " "]) assert.ok(invalid.some((e) => e.input === raw), `half-typed ${JSON.stringify(raw)}`);
    for (const e of valid) {
      const c = check(NUM.rule!, e.input!);
      assert.ok(c.ok, e.why);
      assert.equal(c.value, e.value, e.why);
    }
  });
  test("an optional number: blank is a valid null, saved and read back as null", () => {
    const blank = r2Edges(OPT).find((e) => e.input === "");
    assert.ok(blank?.valid);
    assert.equal(blank.value, null);
  });
  test("a scaled number: typed limits become stored units (typed × scale)", () => {
    const edges = r2Edges(SCALED);
    assert.ok(edges.some((e) => e.valid && e.input === "10" && e.value === 10_000));
    assert.ok(edges.some((e) => e.valid && e.input === "3" && e.value === 3000));
    const over = edges.find((e) => !e.valid && e.input === "11");
    assert.ok(over);
    assert.equal(over.probe, 11_000, "the refusal probe sends stored units (11 × scale), not the typed text");
    assert.equal(edges.find((e) => !e.valid && e.input === "1e")?.probe, "1e", "a half-typed string has no stored value and goes as typed");
  });
  test("organizations.photo-mb (the lead's risk check): typed MB reaches the write as bytes, never as typed", async () => {
    const photos = declOf("organizations.photos") as Setting<any>;
    const photoMb = declOf("organizations.photo-mb") as Setting<any>;
    const scale = photoMb.scale!;
    const world = stubWorld([photos, photoMb]);
    const writes: Array<Record<string, unknown>> = [];
    const base = stubSpec([photos, photoMb], screenOf(photoMb.id), "Hand-off defaults");
    const spec: FormSpec<any> = {
      ...base,
      async write(t, next, fresh) {
        writes.push({ ...(next as Record<string, unknown>) });
        return base.write(t, next, fresh);
      },
    };
    await R2_CHECKS.find((c) => c.key === "refusal")!.run(photoMb, spec, world);
    const over = r2Edges(photoMb).find((e) => !e.valid && e.input === "11")!;
    assert.equal(over.probe, 11 * scale, `photo-mb's typed "11" must reach the write as ${11 * scale} bytes (11 MB), not 11 bytes or the text`);
    assert.ok(writes.some((w) => w[photoMb.id] === 11 * scale), `the write body for typed "11": ${JSON.stringify(writes.map((w) => w[photoMb.id]))}`);
    assert.ok(writes.some((w) => w[photoMb.id] === 0), `the write body for typed "0": ${JSON.stringify(writes.map((w) => w[photoMb.id]))}`);
  });
  test("text: min, max, over-long, blank when required, and trim measured as trimmed", () => {
    const edges = r2Edges(TEXT);
    assert.ok(edges.some((e) => e.valid && e.input === "x".repeat(12)));
    assert.ok(edges.some((e) => !e.valid && e.input === "x".repeat(13)));
    assert.ok(edges.some((e) => !e.valid && e.input === ""));
    assert.ok(edges.some((e) => !e.valid && e.input === "   "));
    assert.ok(edges.some((e) => e.valid && e.input === "  xx  " && e.value === "xx"));
  });
  test("item 117: a text with no rule takes its typical value from its owner's samples, and an empty box holds none (null when the default is none)", () => {
    const def = declOf("profiles.default") as Setting<any>;
    const keeper = declOf("accounts.pool-keeper") as Setting<any>;
    assert.equal(def.rule, undefined);
    assert.equal(def.ownerParse, true);
    assert.equal(keeper.rule, undefined);
    assert.equal(keeper.ownerParse, true);
    assert.equal(r2Exception(def), null, "a text with no rule is not exempt");
    assert.equal(r2Exception(keeper), null, "a text with no rule is not exempt");
    assert.equal(def.empty, false, "profiles.default declares empty: false: the default profile cannot be unset");
    assert.deepEqual(r2Edges(def), [], "profiles.default declares empty: false: no empty-box edge, and no owner sample without one");
    assert.deepEqual(
      r2Edges(def, ["mine", "off"]).filter((e) => e.valid).map((e) => [e.input, e.value]),
      [["mine", "mine"]],
      "the owner's first sample is the typical value; the empty box is left out (empty: false), later samples are not tried",
    );
    assert.deepEqual(r2Edges(keeper), [{ input: "", probe: "", valid: true, value: null, why: 'typed ""' }], "accounts.pool-keeper: the keeper device id is the mesh's, not a sample the owner lists; empty holds none");
    const plain = setting<string | null>({ id: "organizations.r2-plain-text", kind: "text", label: "Plain text", default: null, ownerParse: true, store: "baton", key: "r2PlainText", save: "staged", followers });
    assert.deepEqual(r2Edges(plain), [{ input: "", probe: "", valid: true, value: null, why: 'typed ""' }], "a ruleless text without empty: false keeps the empty-box edge");
  });
  test("a custom rule: valid and invalid probes are judged by the rule itself", () => {
    const edges = r2Edges(CUSTOM);
    assert.ok(edges.some((e) => e.valid && e.value === "ok"));
    assert.ok(edges.some((e) => !e.valid && e.message === "Only ok is taken."));
  });
  test("a choice: every choice, plus values outside it sent only through the write; a switch: both states", () => {
    const ce = r2Edges(CHOICE);
    assert.deepEqual(ce.filter((e) => e.valid).map((e) => e.value), ["b", "a"], "every choice, default last");
    const outside = ce.filter((e) => !e.valid);
    assert.ok(outside.some((e) => e.server === "__r2_not_a_choice__"));
    for (const e of outside) assert.equal(e.pick, undefined, "an outside choice is never fed through pick");
    assert.deepEqual(r2Edges(SWITCH).map((e) => e.value), [true, false], "both states, the default last so both really save");
  });
  test("an unsupported kind is refused at generation (composite is hand-written)", () => {
    assert.throws(() => r2Edges(setting({ id: "organizations.r2-comp", kind: "composite", label: "C", default: {}, store: "baton", key: "c", save: "staged", followers })), /no generated edges for kind "composite"/);
    assert.match(r2Exception(setting({ id: "organizations.r2-comp", kind: "composite", label: "C", default: {}, store: "baton", key: "c", save: "staged", followers })) ?? "", /composite editor/);
  });
  test("legacy fallback (item 105): missing removes the store's older file too; with it present and the store's file missing the owner and form read the inherited value", async () => {
    const inherited = ["/legacy/x"];
    // The world starts with the older file present: the missing case only reads the default if it removes that file.
    const sound = stubWorld([LIST], {}, { value: inherited });
    assert.deepEqual(await runChecks(LIST, sound), [], "all checks pass on a sound legacy world");
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "legacy")!, LIST, sound), true);
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "legacy")!, LIST, stubWorld([LIST])), false, "a store with no older file has no legacy case");
    // Red: the missing case leaves the older file, so the owner reads the inherited value, not the default.
    const kept = await runChecks(LIST, stubWorld([LIST], { legacyKeptOnRemove: true }, { value: inherited }));
    assert.ok(kept.includes(title("missing", LIST)), `expected the missing check red when the older file stays; failed: ${kept.join("; ")}`);
    // Red: the legacy case reads the default instead of the inherited value.
    const wrong = await runChecks(LIST, stubWorld([LIST], {}, { value: inherited, ignoreInherited: true }));
    assert.ok(wrong.includes(title("legacy", LIST)), `expected the legacy check red when the inherited value is wrong; failed: ${wrong.join("; ")}`);
  });
  test("list and model edges from the declarations: decisions.exclusions classified by its rule, decisions.fallback worker samples with null (the default) last; neither is exempt", () => {
    const exclusions = declOf("decisions.exclusions") as Setting<any>;
    const le = r2Edges(exclusions);
    assert.ok(le.some((e) => e.valid && isDeepStrictEqual(e.value, ["/srv/x"]) && e.pick !== undefined), "a valid picked list");
    assert.ok(le.some((e) => e.valid && isDeepStrictEqual(e.value, ["/srv/x", "/var/y"])));
    assert.ok(le.some((e) => !e.valid && e.message === `"docs" isn't a full path. Start it with / or ~/.`), "classified by EXCLUSIONS_RULE");
    assert.ok(le.some((e) => !e.valid && e.message === "That's 101 folders. Use at most 100."));
    assert.equal(r2Exception(exclusions), null, "a list row is no longer exempt");
    const fallback = declOf("decisions.fallback") as Setting<any>;
    const me = r2Edges(fallback);
    const valid = me.filter((e) => e.valid);
    assert.ok(valid.some((e) => isDeepStrictEqual(e.value, { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" })), "a valid worker pick first");
    assert.equal(valid.at(-1)?.value, null, "the default (none) last so every other edge really writes");
    assert.ok(me.some((e) => !e.valid && isDeepStrictEqual(e.pick, { backend: "claude-code", model: "claude-haiku-5-5", effort: "nope" })), "a pick the server refuses");
    assert.equal(r2Exception(fallback), null, "a model row is no longer exempt");
    // A model whose shape nothing names fails generation by name.
    const unknown = setting<unknown>({ id: "organizations.r2-unknown-model", kind: "model", label: "Unknown", default: null, store: "baton", key: "r2Unknown", save: "staged", followers });
    assert.throws(() => r2Edges(unknown), /organizations\.r2-unknown-model: no sample shape for its model value/);
  });
  test("model samples draw from the R2 world's own offered pi models: the stub offers every ref its worker, pick and ref samples use", () => {
    const json = r2PiModelsJson();
    const offered = Object.entries(json.providers).flatMap(([provider, p]) => (p as { models: { id: string }[] }).models.map((m) => `${provider}/${m.id}`));
    for (const ref of R2_PI_MODEL_REFS) assert.ok(offered.includes(ref), `the stub offers ${ref}`);
    const fallback = declOf("decisions.fallback") as Setting<any>;
    const piValid = r2Edges(fallback).filter((e) => e.valid && e.value !== null && typeof e.value === "object" && (e.value as { backend?: string }).backend === "pi");
    assert.ok(piValid.length > 0, "decisions.fallback has a pi worker sample");
    for (const e of piValid) assert.ok((R2_PI_MODEL_REFS as readonly string[]).includes((e.value as { model: string }).model), `${(e.value as { model: string }).model} is a stub ref`);
    const picks = r2Edges(declOf("merge-queue.review-model") as Setting<any>)
      .filter((e) => e.valid && e.pick !== null && typeof e.pick === "object" && "model" in (e.pick as object))
      .map((e) => (e.pick as { model: string }).model);
    assert.ok(picks.length > 0, "merge-queue.review-model has pick samples");
    for (const ref of picks) assert.ok((R2_PI_MODEL_REFS as readonly string[]).includes(ref), `pick sample ${ref} is a stub ref`);
    const refs = r2Edges(declOf("overseer.model") as Setting<any>)
      .filter((e) => e.valid && typeof e.pick === "string")
      .map((e) => e.pick as string);
    assert.ok(refs.length > 0, "overseer.model has ref samples");
    for (const ref of refs) assert.ok((R2_PI_MODEL_REFS as readonly string[]).includes(ref), `ref sample ${ref} is a stub ref`);
  });
});

describe("R2 generator: the checks pass on a sound stub form", () => {
  for (const decl of SYNTHETIC) {
    if (r2Exception(decl)) continue;
    test(`${decl.id}: every applicable check passes`, async () => {
      const world = stubWorld([decl]);
      const failed = await runChecks(decl, world);
      assert.deepEqual(failed, [], `${decl.id}: checks failed on a sound stub: ${failed.join("; ")}`);
    });
  }
  test("all nine synthetic kinds produce checks (raw-kept only where a box is typed; refusal where an invalid edge exists)", () => {
    for (const decl of SYNTHETIC) {
      const keys = R2_CHECKS.filter((c) => c.applies(decl)).map((c) => c.key);
      assert.ok(keys.includes("missing") && keys.includes("limits") && keys.includes("valid"), decl.id);
      assert.equal(keys.includes("refusal"), r2Edges(decl).some((e) => !e.valid), `${decl.id}: refusal applies exactly when an invalid edge exists`);
      if (decl.kind === "number" || decl.kind === "text") assert.ok(keys.includes("raw"), decl.id);
      else assert.ok(!keys.includes("raw"), decl.id);
    }
  });
});

describe("R2 generator: a text with no rule over the real field model (item 117)", () => {
  const def = declOf("profiles.default") as Setting<any>;
  const keeper = declOf("accounts.pool-keeper") as Setting<any>;
  /** The stub world with the real kit form and the owner's declared samples (OWNERS[id].samples). */
  function realWorld(decls: readonly Setting<any>[], samples: Record<string, unknown[]> = {}, onTransport?: (path: string, init?: RequestInit) => void): R2World {
    const w = stubWorld(decls);
    const transport: Transport = async (path, init) => {
      onTransport?.(path, init);
      return w.transport(path, init);
    };
    return { ...w, transport, samplesOf: (id) => samples[id] ?? [], makeForm: (s) => createForm(s, transport, plainCells) as FormBinding<any> as never };
  }
  test("profiles.default (empty: false): its owner's typical value saves and reads back; no empty-box edge; every check passes", async () => {
    const writes: unknown[] = [];
    const world = realWorld([def], { [def.id]: ["mine", "off"] }, (_path, init) => {
      if (init?.method && init.method !== "GET") writes.push((JSON.parse(String(init.body)) as Record<string, unknown>)[def.id]);
    });
    const spec = stubSpec([def], "profiles", "Profiles");
    for (const c of R2_CHECKS) if (r2Applies(c, def, world)) await c.run(def, spec, world);
    assert.deepEqual(writes, ["mine"], "the typical value was saved; the empty box is refused by declaration (empty: false), nothing for the later sample");
    assert.equal(await world.readOwner(def.id as SettingOnlyId), "mine", "the owner reads the saved default");
  });
  test("accounts.pool-keeper (ownerParse, no owner sample): the only edge is its empty box, matched to what its owner reads; every check passes", async () => {
    const writes: unknown[] = [];
    const world = realWorld([keeper], {}, (_path, init) => {
      if (init?.method && init.method !== "GET") writes.push((JSON.parse(String(init.body)) as Record<string, unknown>)[keeper.id]);
    });
    const spec = stubSpec([keeper], "accounts", "Accounts", "immediate");
    for (const c of R2_CHECKS) if (r2Applies(c, keeper, world)) await c.run(keeper, spec, world);
    assert.deepEqual(writes, [], "nothing is written: an empty box is already what the owner holds (none)");
    assert.equal(await world.readOwner(keeper.id as SettingOnlyId), null, "the owner reads none");
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "raw")!, keeper, world), true);
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "refusal")!, keeper, world), false, "no rule and no sample: no refused edge");
  });
  test("accounts.pool-keeper's typical value is recorded as proven by the proof binding, resolved against the proof's exported bindings; R2 keeps the empty edge it proves", async () => {
    assert.deepEqual(
      R2_PROVEN_BY["accounts.pool-keeper"],
      { module: "server/settings-proof/bindings/accounts-pool.test.helper.ts", exports: "POOL_BINDINGS", binding: "accounts.pool-keeper" },
      "the typical value is recorded in data as proven by the named proof binding",
    );
    assert.deepEqual(r2Edges(keeper).map((e) => [e.input, e.value]), [["", null]], "R2 keeps the empty-box edge it proves");
    const check = R2_CHECKS.find((c) => c.key === "proven-by")!;
    assert.equal(r2Applies(check, keeper, stubWorld([keeper])), true, "the proven-by check runs for accounts.pool-keeper");
    assert.equal(r2Applies(check, def, stubWorld([def])), false, "profiles.default is not recorded as proven by a proof binding");
    assert.match(check.title(keeper.id as SettingOnlyId), /accounts\.pool-keeper: its typical value is proven by the proof binding accounts\.pool-keeper in server\/settings-proof\/bindings\/accounts-pool\.test\.helper\.ts POOL_BINDINGS/);
    // The real proof binding resolves in the proof helper's exported table.
    await check.run(keeper, stubSpec([keeper], "accounts", "Accounts", "immediate"), stubWorld([keeper]));
    // A recorded binding that does not resolve in the exported table fails the check (the data is checked, never a note).
    await assert.rejects(
      provenByBinding("organizations.r2-gone", { module: "server/settings-proof/bindings/accounts-pool.test.helper.ts", exports: "POOL_BINDINGS", binding: "organizations.r2-gone" }),
      /organizations\.r2-gone: its typical value is proven by POOL_BINDINGS\["organizations\.r2-gone"\] in server\/settings-proof\/bindings\/accounts-pool\.test\.helper\.ts, which is gone \(renamed or removed\)/,
    );
    await assert.rejects(
      provenByBinding("organizations.r2-table", { module: "server/settings-proof/bindings/accounts-pool.test.helper.ts", exports: "NO_SUCH_TABLE", binding: "x" }),
      /organizations\.r2-table: its typical value is proven by NO_SUCH_TABLE\["x"\] in server\/settings-proof\/bindings\/accounts-pool\.test\.helper\.ts, which exports no such binding table/,
    );
  });
});

describe("R2 generator: a switch list (item 93)", () => {
  const IDS = ["models.providers-off", "models.models-off", "models.subagent-providers-off", "models.subagent-models-off"] as const;
  const KEYS: Record<string, string> = {
    "models.providers-off": "disabledProviders",
    "models.models-off": "disabledModels",
    "models.subagent-providers-off": "subagentDisabledProviders",
    "models.subagent-models-off": "subagentDisabledModels",
  };
  test("models' four switch lists: a template list is not exempt, and the switch-list check is registered for them only", () => {
    const check = R2_CHECKS.find((c) => (c.key as string) === "switch-list");
    assert.ok(check, "R2 has a switch-list check for a list drawn one switch per item");
    for (const id of IDS) {
      const d = declOf(id) as Setting<any>;
      assert.equal(r2Exception(d), null, `${id} is not exempt`);
      assert.equal(r2Applies(check, d, stubWorld([d])), true, `${id} gets the switch-list check`);
      assert.match(check.title(id as SettingOnlyId), /: one sample item switches off and on, each read back through its owner, while a second item stays untouched$/);
    }
    const notList = declOf("decisions.exclusions") as Setting<any>;
    assert.equal(r2Applies(check, notList, stubWorld([notList])), false, "a list whose label is no template isn't a switch list");
  });
  test("each of models' four switch lists: a sample item off then on, read back through the owner, and a second item untouched", async () => {
    const check = R2_CHECKS.find((c) => (c.key as string) === "switch-list")!;
    assert.ok(check, "R2 has a switch-list check");
    for (const id of IDS) {
      const decl = declOf(id) as Setting<any>;
      const base = stubWorld([decl]);
      const puts: unknown[] = [];
      const transport: Transport = async (path, init) => {
        if (init?.method === "PUT") puts.push((JSON.parse(String(init.body)) as Record<string, unknown>)[id]);
        return base.transport(path, init);
      };
      const world: R2World = { ...base, transport, makeForm: (s) => createForm(s, transport, plainCells) as FormBinding<any> as never };
      const spec = stubSpec([decl], "models", "Models");
      await check.run(decl, spec, world);
      assert.ok(KEYS[id], `${id}: its store key`);
      // The sample items: zai / zai/glm-5.3 first, openai / openai/gpt-5.2 second (the R2 world's pi models).
      const first = decl.label.includes("<provider>") ? "zai" : "zai/glm-5.3";
      const second = decl.label.includes("<provider>") ? "openai" : "openai/gpt-5.2";
      assert.equal(puts.length, 3, `${id}: three saves (second off, first off, first on) went through the form`);
      assert.deepEqual(puts[0], [second], `${id}: the second item switched off is saved as [${second}]`);
      assert.deepEqual([...(puts[1] as string[])].sort(), [first, second].sort(), `${id}: the first item switched off joins it`);
      assert.deepEqual(puts[2], [second], `${id}: the first item switched on leaves the second untouched`);
      assert.deepEqual(await world.readOwner(id as SettingOnlyId), [second], `${id}: the owner reads the second item still off and the first on`);
    }
  });
});

test("item 134: R2 accepts a condition naming a declared fact (mesh.on) and prepares it through the world's fact answer", async () => {
  const FACTED = setting<boolean>({
    id: "organizations.r2-facted",
    kind: "switch",
    label: "R2 facted",
    default: false,
    visibleWhen: { setting: "mesh.on", equals: true, because: "Turn on the mesh first." },
    store: "baton",
    key: "r2Facted",
    save: "staged",
    followers,
  });
  const seen: [string, unknown][] = [];
  const world = stubWorld([FACTED]);
  world.setFact = (id, value) => {
    seen.push([id, value]);
  };
  const failed = await runChecks(FACTED, world);
  assert.deepEqual(failed, [], `checks failed on a fact-conditioned setting: ${failed.join("; ")}`);
  assert.deepEqual(seen[0], ["mesh.on", true], "the fact answer is set to the condition's equals before the edges are driven");
});

describe("R2 generator: each planned break turns its named test red", () => {
  test("a field model that drops half-typed text → '<id>: keeps every half-typed raw string as typed'", async () => {
    const failed = await runChecks(NUM, stubWorld([NUM], { dropHalfTyped: true }));
    assert.ok(failed.includes(title("raw", NUM)), `expected the raw-text check red; failed: ${failed.join("; ")}`);
  });
  test("a form limit differing from the server's shared rule → '<id>: the field's limits are the shared rule's (every edge)'", async () => {
    const failed = await runChecks(NUM, stubWorld([NUM], { formLimitDelta: 5 }));
    assert.ok(failed.includes(title("limits", NUM)), `expected the limits check red; failed: ${failed.join("; ")}`);
  });
  test("a save that writes nothing → '<id>: a valid value saves and the owner reads it back'", async () => {
    const failed = await runChecks(NUM, stubWorld([NUM], { saveWritesNothing: true }));
    assert.ok(failed.includes(title("valid", NUM)), `expected the valid-save check red; failed: ${failed.join("; ")}`);
  });
  test("a refusal with other words → '<id>: a refused value is refused in the field's own words'", async () => {
    const failed = await runChecks(NUM, stubWorld([NUM], { refusalOtherWords: true }));
    assert.ok(failed.includes(title("refusal", NUM)), `expected the refusal-words check red; failed: ${failed.join("; ")}`);
  });
  test("a save that resets a neighbour of its form → '<id>: a valid value saves and the owner reads it back'", async () => {
    const valid = R2_CHECKS.find((c) => c.key === "valid")!;
    const spec = stubSpec([CHOICE, SWITCH], screenOf(CHOICE.id), "R2 pair");
    await valid.run(CHOICE, spec, stubWorld([CHOICE, SWITCH]));
    await assert.rejects(valid.run(CHOICE, spec, stubWorld([CHOICE, SWITCH], { resetNeighbours: true })), /reset its neighbour organizations\.r2-switch/);
  });
  test("a gate seeded as a neighbour keeps its dependents enabled, and the dependents are still checked as neighbours", async () => {
    // Hand-off defaults' shape: a switch (organizations.photos) gates settings of the same form (enabledWhen). Seeding
    // the gate off disabled its dependents; skipping one then discarded the whole form while the seeds stayed listed.
    const ids = ["organizations.messages-max", "organizations.photos", "organizations.photo-mb", "organizations.photos-per-message"];
    const decls = ids.map((id) => declOf(id) as Setting<any>);
    const [target, gate, dependent] = decls as [Setting<any>, Setting<any>, Setting<any>];
    assert.equal(dependent.enabledWhen?.setting, gate.id, "the case needs a dependent gated by a setting of its own form");
    const real = (breaks: Breaks = {}): R2World => {
      const w = stubWorld(decls, breaks);
      return { ...w, makeForm: (s) => createForm(s, w.transport, plainCells) as FormBinding<any> as never };
    };
    const valid = R2_CHECKS.find((c) => c.key === "valid")!;
    const spec = stubSpec(decls, "organizations", "Hand-off defaults");
    await valid.run(target, spec, real());
    await assert.rejects(valid.run(target, spec, real({ resetNeighbours: true })), new RegExp(`reset its neighbour ${dependent.id.replace(/\./g, "\\.")}`));
    // A neighbour off for a reason outside the form (its gate is another form's, read as off) is left as stored.
    const apart = [target, dependent];
    const w = stubWorld(apart);
    const offWorld: R2World = { ...w, makeForm: (s) => createForm(s, w.transport, plainCells, { outside: () => false }) as FormBinding<any> as never };
    await valid.run(target, stubSpec(apart, "organizations", "Hand-off defaults"), offWorld);
  });
  test("a text whose default is none: an empty box is none, never \"\", and every check passes over the real field model", async () => {
    // Mesh's Front door (default null, a custom rule that takes ""): the form must agree with the stored null.
    const door = declOf("mesh.front-door") as Setting<any>;
    const empty = r2Edges(door).find((e) => e.input === "");
    assert.ok(empty?.valid, "an empty front door is valid");
    assert.equal(empty.value, null, "an empty front door is none (null), as the owner stores it");
    const hostName = declOf("mesh.host-name") as Setting<any>;
    const pair = [hostName, door];
    const w = stubWorld(pair);
    const real: R2World = { ...w, makeForm: (s) => createForm(s, w.transport, plainCells) as FormBinding<any> as never };
    const spec = stubSpec(pair, "mesh", "Mesh");
    const failed: string[] = [];
    for (const c of R2_CHECKS) {
      if (!r2Applies(c, door, real)) continue;
      try {
        await c.run(door, spec, real);
      } catch (err) {
        failed.push(`${c.title(door.id as SettingOnlyId)}: ${(err as Error).message.split("\n")[0]}`);
      }
    }
    assert.deepEqual(failed, [], "checks red on a nullable text over the real field model");
    // As a neighbour it is seeded to a real address, never to "" (which is its none).
    const writes: unknown[] = [];
    const seen: R2World = {
      ...real,
      transport: async (path, init) => {
        if (init?.method && init.method !== "GET") writes.push((JSON.parse(String(init.body)) as Record<string, unknown>)[door.id]);
        return w.transport(path, init);
      },
    };
    seen.makeForm = (s) => createForm(s, seen.transport, plainCells) as FormBinding<any> as never;
    await R2_CHECKS.find((c) => c.key === "valid")!.run(hostName, spec, seen);
    assert.ok(writes.length > 0 && !writes.includes(""), `the front door was written as ${JSON.stringify(writes)}`);
  });
  test("variant condition (item 40b): prepareConditions picks a value of the condition's kind through pick (the owner's sample via the world, else { kind: {} }), and the refusal probe carries it", async () => {
    const routeDecl = declOf("public-links.route") as Setting<any>;
    const portDecl = declOf("public-links.ingress-port") as Setting<any>;
    assert.equal(portDecl.visibleWhen?.setting, "public-links.route");
    assert.equal(portDecl.visibleWhen?.variant, true);
    const spec = stubSpec([routeDecl, portDecl], "public-links", "Public links");
    const withVariant = (variantValue?: R2World["variantValue"]) => {
      const base = stubWorld([routeDecl, portDecl]);
      const writes: Record<string, unknown>[] = [];
      const transport: Transport = async (path, init) => {
        if (init?.method && init.method !== "GET") writes.push(JSON.parse(String(init.body)) as Record<string, unknown>);
        return base.transport(path, init);
      };
      const makeForm: R2World["makeForm"] = (sp) => createForm(sp as never, transport, plainCells) as FormBinding<any> as never;
      return { world: { ...base, transport, makeForm, ...(variantValue ? { variantValue } : {}) } as R2World, writes };
    };
    // Every applicable check passes over the real field model, both with the owner's sample and with the bare fallback.
    const sample = withVariant((id, equals) => (id === "public-links.route" && equals === "via" ? { via: { nodeId: "n1" } } : undefined));
    for (const c of R2_CHECKS) if (r2Applies(c, portDecl, sample.world)) await c.run(portDecl, spec, sample.world);
    assert.ok(sample.writes.some((w) => isDeepStrictEqual(w["public-links.route"], { via: { nodeId: "n1" } })), "the condition was picked through pick to a via value");
    const bare = withVariant();
    for (const c of R2_CHECKS) if (r2Applies(c, portDecl, bare.world)) await c.run(portDecl, spec, bare.world);
    assert.ok(bare.writes.some((w) => isDeepStrictEqual(w["public-links.route"], { via: {} })), "no sample: the bare { kind: {} } value");
    // The refusal probe is the page's write of the draft: it carries the picked variant value beside the refused port.
    const refusal = withVariant((id, equals) => (id === "public-links.route" && equals === "via" ? { via: { nodeId: "n1" } } : undefined));
    await R2_CHECKS.find((c) => c.key === "refusal")!.run(portDecl, spec, refusal.world);
    assert.ok(refusal.writes.some((w) => isDeepStrictEqual(w["public-links.route"], { via: { nodeId: "n1" } }) && typeof w["public-links.ingress-port"] === "string"), "the refused probe sent the via route with the bad port");
  });
  test("no sound check turns red for the same declaration", async () => {
    assert.deepEqual(await runChecks(NUM, stubWorld([NUM])), []);
  });
});

// The pilot screen's suite over the stub world: the real Alignment declarations, drawn page and checks, no app.
const ALIGNMENT = ["alignment.eagerness", "alignment.style", "alignment.visuals", "alignment.review"].map((id) => declOf(id) as Setting<any>);
test("per-row store (mcp-servers.new-chats): generated for a seeded row through the record keyed by row, and a write that writes every row turns the second-row case red", async () => {
  const decl = declOf("mcp-servers.new-chats") as Setting<any>;
  assert.equal(isPerRowStore(decl), true, "mcp-rows names a <row key> in its file");
  assert.equal(r2Exception(decl), null, "a per-row store setting is not exempt");
  const build = (writeEveryRow: boolean) => {
    const rows = new Map<string, boolean>();
    const spec: FormSpec<"mcp-servers.new-chats"> = {
      screen: "mcp-servers",
      label: "MCP rows",
      save: "immediate",
      settings: ["mcp-servers.new-chats"],
      read: async () => ({ values: { "mcp-servers.new-chats": Object.fromEntries(rows) as unknown as boolean } }),
      write: async (_t, next) => {
        const rec = ((next["mcp-servers.new-chats"] as unknown as Record<string, boolean> | undefined) ?? {}) as Record<string, boolean>;
        for (const [k, v] of Object.entries(rec)) rows.set(k, v);
        if (writeEveryRow) {
          // The break: a save that writes every row of the store with the saved row's value.
          const value = Object.values(rec)[0]!;
          for (const k of rows.keys()) rows.set(k, value);
        }
        return { ok: true, read: { values: { "mcp-servers.new-chats": Object.fromEntries(rows) as unknown as boolean } } };
      },
    };
    const world: R2World = {
      makeForm: (sp) => createForm(sp as never, async () => Response.json({}), plainCells),
      transport: async () => Response.json({}),
      readOwner: (_id, rowKey) => (rowKey !== undefined && rows.has(rowKey) ? rows.get(rowKey) : decl.default),
      remove: (_id, rowKey) => {
        if (rowKey !== undefined) rows.delete(rowKey);
      },
      seedRow: (_d, rowKey, value) => {
        rows.set(rowKey, value as boolean);
      },
    };
    return { spec, world };
  };
  const sound = build(false);
  for (const c of R2_CHECKS.filter((c) => r2Applies(c, decl, sound.world))) await c.run(decl, sound.spec, sound.world);
  const bad = build(true);
  const otherRow = R2_CHECKS.find((c) => c.key === "other-row")!;
  assert.equal(otherRow.title(decl.id as never), "mcp-servers.new-chats: saving one row of its store leaves a second row untouched");
  await assert.rejects(otherRow.run(decl, bad.spec, bad.world), /changed the second row r2-second-row/, "a write that writes every row is red");
});

test("item 21: drawnRows counts a { switch } group's head as a drawn row and still walks the group's body", () => {
  const page = {
    screen: "experimental",
    sections: [
      {
        id: "features",
        items: [
          { group: { switch: "experimental.antigravity" }, items: [{ view: "antigravity-account", parts: [] }] },
          { group: { switch: "experimental.team-briefing" }, items: [{ row: "experimental.briefing-mode" }] },
          { group: "Plain", items: [{ row: "experimental.plan-to-workers" }] },
        ],
      },
    ],
  } as unknown as Page<Screen>;
  assert.deepEqual(
    [...drawnRows(page)].sort(),
    ["experimental.antigravity", "experimental.briefing-mode", "experimental.plan-to-workers", "experimental.team-briefing"],
    "a switch group head is drawn by its legend row, and its body's rows are drawn too",
  );
});

describe("R2 generator: a cross-field rule (item 140)", () => {
  const followers2 = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
  const mk = (id: string) =>
    setting<"a" | "b" | "c">({ id, kind: "choice", label: id, choices: ["a", "b", "c"], default: "a", store: "baton", key: id.slice(id.indexOf(".") + 1), save: "staged", followers: followers2 });
  const A = mk("organizations.r2-pair-a");
  const B = mk("organizations.r2-pair-b");
  knowDeclarations(Object.fromEntries([A, B].map((d) => [d.id, d])));
  const pairWorld = (decls: readonly Setting<any>[]): R2World => {
    const w = stubWorld(decls);
    return { ...w, makeForm: (s) => createForm(s as never, w.transport, plainCells) as FormBinding<any> as never };
  };
  test("seeding neighbours and every valid edge keep the form's own cross-field check valid (the two fields must differ)", async () => {
    const decls = [A, B];
    const spec: FormSpec<any> = {
      ...stubSpec(decls, "organizations", "Pair"),
      check: (next: Record<string, unknown>) => (next[A.id] === next[B.id] ? "Fallback must differ from primary." : null),
    } as FormSpec<any>;
    const world = pairWorld(decls);
    const valid = R2_CHECKS.find((c) => c.key === "valid")!;
    await valid.run(A, spec, world);
    await valid.run(B, spec, world);
  });
  test("when no valid combination exists the check fails clearly, naming the setting and the rule's sentence", async () => {
    const decls = [A, B];
    const world = pairWorld(decls);
    const impossible: FormSpec<any> = { ...stubSpec(decls, "organizations", "Pair"), check: () => "Both fields can never agree." } as FormSpec<any>;
    await assert.rejects(
      R2_CHECKS.find((c) => c.key === "valid")!.run(A, impossible, world),
      /organizations\.r2-pair-a.*Both fields can never agree\./,
      "the check names the setting and the cross-field rule's sentence",
    );
  });
});

describe("R2 generator: an immediate form's field order never matters (item 152)", () => {
  const followers2 = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
  // An at-once choice precedes a text (whose typed change is staged until commit) and a list with only its default
  // edge (so seeding has no candidate for it and restores the draft after the choice has already saved itself).
  const TAB = setting<"a" | "b">({ id: "organizations.r2-tab", kind: "choice", label: "R2 tab", choices: ["a", "b"], default: "a", store: "baton", key: "r2Tab", save: "immediate", followers: followers2 });
  const TEXT_I = setting<string>({ id: "organizations.r2-text-i", kind: "text", label: "R2 text i", rule: { kind: "text", label: "R2 text i", min: 2, max: 12 }, default: "ok", store: "baton", key: "r2TextI", save: "immediate", followers: followers2 });
  const LIST_I = setting<string[]>({ id: "organizations.r2-list-i", kind: "list", label: "R2 list i", default: [], store: "baton", key: "r2ListI", save: "immediate", followers: followers2 });
  knowDeclarations(Object.fromEntries([TAB, TEXT_I, LIST_I].map((d) => [d.id, d])));
  test("seeding an auto-saving neighbour before a later neighbour with no candidate saves and reads back on an immediate form, whichever order the fields have", async () => {
    const decls = [TAB, TEXT_I, LIST_I];
    const w = stubWorld(decls);
    const world: R2World = { ...w, makeForm: (s) => createForm(s as never, w.transport, plainCells) as FormBinding<any> as never };
    const valid = R2_CHECKS.find((c) => c.key === "valid")!;
    for (const order of [[TAB, TEXT_I, LIST_I], [TEXT_I, TAB, LIST_I], [LIST_I, TAB, TEXT_I]] as const) {
      const spec = stubSpec(order, "organizations", "R2 immediate", "immediate");
      await valid.run(TEXT_I, spec, world);
    }
  });
});

describe("R2 generator: composite neighbours are seeded before the dependent edge (item 155)", () => {
  const followers2 = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
  // Two composites whose owner samples hold the profile "mine" (Profiles' profiles.yours and profiles.helpers), and a
  // ruleless text whose first owner sample names it (profiles.default: "mine"): the route refuses that sample with
  // "That profile isn't here anymore." unless the composites hold "mine" first.
  const COMP_A = setting<{ rows: { id: string }[] }>({ id: "organizations.r2-comp-a", kind: "composite", label: "R2 comp a", default: { rows: [] }, store: "baton", key: "r2CompA", save: "staged", followers: followers2 });
  const COMP_B = setting<{ library: Record<string, { id: string }> }>({ id: "organizations.r2-comp-b", kind: "composite", label: "R2 comp b", default: { library: {} }, store: "baton", key: "r2CompB", save: "staged", followers: followers2 });
  const DEP = setting<string | null>({ id: "organizations.r2-dep", kind: "text", label: "R2 dep", default: null, ownerParse: true, store: "baton", key: "r2Dep", save: "staged", followers: followers2 });
  knowDeclarations(Object.fromEntries([COMP_A, COMP_B, DEP].map((d) => [d.id, d])));
  const SAMPLES: Record<string, unknown[]> = {
    [COMP_A.id]: [{ rows: [{ id: "mine" }] }],
    [COMP_B.id]: [{ library: { mine: { id: "mine" } } }],
    [DEP.id]: ["mine", "off"],
  };
  /** The stub world plus the Profiles route's refusal: the dependent's "mine" needs a profile "mine" in both composites. */
  function profilesLikeWorld(): { world: R2World; writes: Record<string, unknown>[] } {
    const base = stubWorld([COMP_A, COMP_B, DEP]);
    const writes: Record<string, unknown>[] = [];
    const transport: Transport = async (path, init) => {
      if ((init?.method ?? "GET") !== "GET") {
        const next = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        writes.push(next);
        const a = next[COMP_A.id] as { rows?: { id: string }[] } | undefined;
        const b = next[COMP_B.id] as { library?: Record<string, unknown> } | undefined;
        if (next[DEP.id] === "mine" && !(a?.rows?.some((r) => r.id === "mine") && b?.library?.["mine"]))
          return Response.json(
            { ok: false, outcome: "refused", message: "That profile isn't here anymore.", setting: DEP.id, partial: false, status: 404 } satisfies WriteAnswer<any>,
            { status: 404 },
          );
      }
      return base.transport(path, init);
    };
    const world: R2World = {
      ...base,
      transport,
      samplesOf: (id) => SAMPLES[id] ?? [],
      makeForm: (s) => createForm(s as never, transport, plainCells) as FormBinding<any> as never,
    };
    return { world, writes };
  }
  test("a composite's owner sample that clashes with another's under the form's own check is skipped for the next sample, and the dependent still saves", async () => {
    // Profile names must differ: COMP_A's "Mine" and COMP_B's first sample also named "Mine" clash under the form's
    // check; COMP_B's second sample ("Helpers") is taken instead.
    const base = stubWorld([COMP_A, COMP_B, DEP]);
    const samples: Record<string, unknown[]> = {
      [COMP_A.id]: [{ rows: [{ id: "mine", name: "Mine" }] }],
      [COMP_B.id]: [{ library: { mine: { id: "mine", name: "Mine" } } }, { library: { mine: { id: "mine", name: "Helpers" } } }],
      [DEP.id]: ["mine", "off"],
    };
    const transport: Transport = async (path, init) => {
      if ((init?.method ?? "GET") !== "GET") {
        const next = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
        const a = next[COMP_A.id] as { rows?: { id: string }[] } | undefined;
        const b = next[COMP_B.id] as { library?: Record<string, unknown> } | undefined;
        if (next[DEP.id] === "mine" && !(a?.rows?.some((r) => r.id === "mine") && b?.library?.["mine"]))
          return Response.json(
            { ok: false, outcome: "refused", message: "That profile isn't here anymore.", setting: DEP.id, partial: false, status: 404 } satisfies WriteAnswer<any>,
            { status: 404 },
          );
      }
      return base.transport(path, init);
    };
    const world: R2World = {
      ...base,
      transport,
      samplesOf: (id) => samples[id] ?? [],
      makeForm: (s) => createForm(s as never, transport, plainCells) as FormBinding<any> as never,
    };
    const spec: FormSpec<any> = {
      ...stubSpec([COMP_A, COMP_B, DEP], "organizations", "R2 composites"),
      check: (next: Record<string, unknown>) => {
        const a = (next[COMP_A.id] as { rows?: { name?: string }[] } | undefined)?.rows ?? [];
        const b = Object.values((next[COMP_B.id] as { library?: Record<string, { name?: string }> } | undefined)?.library ?? {});
        return a.some((r) => b.some((h) => (h.name ?? "").toLowerCase() === (r.name ?? "").toLowerCase())) ? "Another profile has this name." : null;
      },
    } as FormSpec<any>;
    await R2_CHECKS.find((c) => c.key === "valid")!.run(DEP, spec, world);
    assert.deepEqual(await world.readOwner(COMP_B.id as SettingOnlyId), samples[COMP_B.id]![1], "COMP_B's non-clashing second sample is seeded");
    assert.equal(await world.readOwner(DEP.id as SettingOnlyId), null);
  });
  test("the dependent's sample \"mine\" saves and reads back once both composites hold their owner's sample before it, and both stay seeded", async () => {
    for (const order of [
      [COMP_A, COMP_B, DEP],
      [DEP, COMP_A, COMP_B],
    ] as const) {
      const { world, writes } = profilesLikeWorld();
      const spec = stubSpec(order, "organizations", "R2 composites");
      await R2_CHECKS.find((c) => c.key === "valid")!.run(DEP, spec, world);
      assert.ok(writes.some((w) => w[DEP.id] === "mine"), "the dependent's sample \"mine\" was saved, never refused");
      assert.deepEqual(await world.readOwner(COMP_A.id as SettingOnlyId), SAMPLES[COMP_A.id]![0], "composite A holds its owner's sample");
      assert.deepEqual(await world.readOwner(COMP_B.id as SettingOnlyId), SAMPLES[COMP_B.id]![0], "composite B holds its owner's sample");
      assert.equal(await world.readOwner(DEP.id as SettingOnlyId), null, "after the loop the dependent holds its last valid edge (none)");
    }
  });
});

describe("R2 generator: composite edit actions (item 156)", () => {
  const followers2 = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
  type EditDoc = { rows: { id: string; name: string }[]; library: Record<string, { id: string }> };
  const EDIT_COMP = setting<EditDoc>({
    id: "organizations.r2-edit",
    kind: "composite",
    label: "R2 edit",
    default: { rows: [], library: {} },
    store: "baton",
    key: "r2Edit",
    save: "staged",
    followers: followers2,
    parts: [
      { key: "add", label: "New Profile", edit: { stages: ["rows"] } },
      { key: "both", label: "Choose Helpers", edit: { stages: ["rows", "library"] } },
      {
        key: "toggle",
        label: "Add Fallback",
        edit: { stages: ["library"] },
        editVariants: [
          { id: "add", label: "Add Fallback", edit: { stages: ["library"] } },
          { id: "remove", label: "Remove Fallback", edit: { stages: ["library"], effect: { route: "/api/r2/toggle", body: { key: "toggle", remove: true } } } },
        ],
      },
      { key: "reset", label: "Reset to Defaults", edit: { stages: ["rows"], effect: { route: "/api/r2/delete", body: { key: "{key}", reset: true } } } },
      { key: "noop", label: "No Change", edit: { stages: ["rows"] } },
    ],
  });
  knowDeclarations(Object.fromEntries([[EDIT_COMP.id, EDIT_COMP]]));
  const stageOf = {
    add: (doc: EditDoc) => ({ ...doc, rows: [...doc.rows, { id: "new", name: "New profile" }] }),
    both: (doc: EditDoc) => ({ ...doc, rows: [...doc.rows, { id: "new", name: "New profile" }], library: { ...doc.library, new: { id: "new" } } }),
    reset: (doc: EditDoc) => ({ ...doc, rows: doc.rows.filter((r) => r.id !== "a") }),
    noop: (doc: EditDoc) => doc,
  };
  const toggleStage = (which: string) => (doc: EditDoc) =>
    which === "remove"
      ? { ...doc, library: Object.fromEntries(Object.entries(doc.library).filter(([k]) => k !== "x")) }
      : { ...doc, library: { ...doc.library, x: { id: "x" } } };
  /** The stub world plus a request log, the declared effect's route answered, and the screen's edit-part bindings. */
  function editWorld(opts: { stage?: Partial<Record<string, (doc: EditDoc) => EditDoc>>; sendEffects?: boolean; omitVariant?: string } = {}) {
    const base = stubWorld([EDIT_COMP]);
    base.seedStored!(EDIT_COMP, { rows: [{ id: "a", name: "A" }], library: {} });
    const requests: { method: string; route: string; body?: unknown }[] = [];
    const transport: Transport = async (path, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      requests.push({ method, route: path, ...(body !== undefined ? { body } : {}) });
      if (path.startsWith("/api/r2/delete") || path.startsWith("/api/r2/toggle")) return Response.json({ ok: true });
      return base.transport(path, init);
    };
    const spec: FormSpec<any> = {
      ...stubSpec([EDIT_COMP], "organizations", "R2 edits"),
      async write(t, next, fresh) {
        if (opts.sendEffects !== false) for (const e of editEffects(next as Record<string, unknown>)) await t(e.route, { method: e.method, ...(e.body !== undefined ? { body: JSON.stringify(e.body) } : {}) });
        return stubSpec([EDIT_COMP], "organizations", "R2 edits").write(t, next, fresh);
      },
    };
    const world: R2World = {
      ...base,
      transport,
      requests,
      makeForm: (s) => createForm(s as never, transport, plainCells) as FormBinding<any> as never,
      editParts: (_decl, form) => {
        const field = form.field(EDIT_COMP.id as SettingOnlyId) as FieldBinding<unknown>;
        const bindings: EditPartBinding[] = [];
        const stageFn = (key: string, variant?: string): ((doc: EditDoc) => EditDoc) => {
          if (key === "toggle") return opts.stage?.[`${key}#${variant}`] ?? toggleStage(variant ?? "add");
          return opts.stage?.[key] ?? stageOf[key as keyof typeof stageOf]!;
        };
        for (const p of EDIT_COMP.parts ?? []) {
          if (!p.edit) continue;
          if (p.editVariants?.length) {
            for (const v of p.editVariants) {
              if (opts.omitVariant === `${p.key}#${v.id}`) continue;
              bindings.push(
                createEditPart(field, p.key, {
                  variant: v.id,
                  stage: (whole) => {
                    const doc = whole[EDIT_COMP.id] as EditDoc;
                    const next = stageFn(p.key, v.id)(doc);
                    return isDeepStrictEqual(next, doc) ? {} : { [EDIT_COMP.id]: next };
                  },
                  values: { key: "user:a" },
                }),
              );
            }
          } else {
            bindings.push(
              createEditPart(field, p.key, {
                stage: (whole) => {
                  const doc = whole[EDIT_COMP.id] as EditDoc;
                  const next = stageFn(p.key)(doc);
                  return isDeepStrictEqual(next, doc) ? {} : { [EDIT_COMP.id]: next };
                },
                values: { key: "user:a" },
              }),
            );
          }
        }
        return bindings;
      },
    };
    return { world, spec, requests, base };
  }
  test("item 162: the edits check runs on a composite declaration whatever its exemption says", () => {
    const edits = R2_CHECKS.find((c) => c.key === "edits")!;
    const missing = R2_CHECKS.find((c) => c.key === "missing")!;
    const yours = declOf("profiles.yours") as Setting<any>;
    const world = stubWorld([yours]);
    assert.equal(r2Exception(yours), "composite editor: hand-written over its field bindings (G3)");
    assert.equal(r2RunsCheck(yours, edits, world), true, "an exempt composite's declared edit parts still get the edits check");
    assert.equal(r2RunsCheck(yours, missing, world), false, "its other generated checks stay exempt");
    const review = declOf("alignment.review") as Setting<any>;
    assert.equal(r2RunsCheck(review, edits, stubWorld([review])), false, "a setting with no edit parts has no edits check");
  });
  test("each declared edit part and each of its variants stages only its own declared change (nothing else changes), an effect runs at save only, and a press staging nothing sends nothing", async () => {
    clearEditEffects();
    const { world, spec, requests } = editWorld();
    await R2_CHECKS.find((c) => c.key === "edits")!.run(EDIT_COMP, spec, world);
    const deletes = requests.filter((r) => r.route === "/api/r2/delete");
    assert.equal(deletes.length, 1, "the reset part's declared effect ran once, at its save");
    assert.equal(deletes[0]!.method, "POST");
    assert.deepEqual(deletes[0]!.body, { key: "user:a", reset: true });
    const toggles = requests.filter((r) => r.route === "/api/r2/toggle");
    assert.equal(toggles.length, 1, "the remove variant's declared effect ran once, at its save");
    assert.equal(toggles[0]!.method, "POST");
    assert.deepEqual(toggles[0]!.body, { key: "toggle", remove: true });
    assert.deepEqual(await world.readOwner(EDIT_COMP.id as SettingOnlyId), {
      rows: [{ id: "new", name: "New profile" }, { id: "new", name: "New profile" }],
      library: { new: { id: "new" } },
    });
    // Item 160: every declared variant needs its own binding and is checked against its own declaration.
    clearEditEffects();
    const omitted = editWorld({ omitVariant: "toggle#remove" });
    await assert.rejects(
      R2_CHECKS.find((c) => c.key === "edits")!.run(EDIT_COMP, omitted.spec, omitted.world),
      /organizations\.r2-edit#toggle#remove: the world's editParts has no binding for the declared edit part variant/,
    );
    clearEditEffects();
    const badVariant = editWorld({ stage: { "toggle#remove": (doc) => ({ ...doc, rows: [...doc.rows, { id: "z", name: "Z" }] }) } });
    await assert.rejects(
      R2_CHECKS.find((c) => c.key === "edits")!.run(EDIT_COMP, badVariant.spec, badVariant.world),
      /organizations\.r2-edit#toggle#remove: its press changed "rows", which its declaration doesn't declare \(stages: library\)/,
    );
    clearEditEffects();
    // The check is red when a part stages a key its declaration doesn't name (all other parts unchanged).
    const undeclared = editWorld({ stage: { add: (doc) => ({ ...stageOf.add(doc), library: { ...doc.library, extra: { id: "extra" } } }) } });
    await assert.rejects(R2_CHECKS.find((c) => c.key === "edits")!.run(EDIT_COMP, undeclared.spec, undeclared.world), /#add: its press changed "library", which its declaration doesn't declare \(stages: rows\)/);
    // Red when the save doesn't send the declared effect, and when a press sends a request before Save.
    const silent = editWorld({ sendEffects: false });
    await assert.rejects(
      R2_CHECKS.find((c) => c.key === "edits")!.run(EDIT_COMP, silent.spec, silent.world),
      /#toggle#remove: its declared effect POST \/api\/r2\/toggle was sent 0 times at save \(expected once\)/,
    );
    clearEditEffects();
    const pressSends = editWorld();
    const origMake = pressSends.world.makeForm;
    const sending: R2World = {
      ...pressSends.world,
      editParts: (d, f) => {
        const parts = pressSends.world.editParts!(d, f);
        const add = parts.find((p) => p.decl.id.endsWith("#add"))!;
        return parts.map((p) => (p === add ? { ...p, press: () => { pressSends.world.transport("/api/r2/early", { method: "POST" }); return p.press(); } } : p));
      },
      makeForm: origMake,
    };
    await assert.rejects(R2_CHECKS.find((c) => c.key === "edits")!.run(EDIT_COMP, pressSends.spec, sending), /#add: its press sent a request before Save/);
    clearEditEffects();
  });
});

describe("R2 generator: a part's declared stages across the form's composites (item 162)", () => {
  const followers2 = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
  type PairDoc = { rows: { id: string }[]; library: Record<string, { id: string }> };
  const CROSS_A = setting<PairDoc>({
    id: "organizations.r2-cross-a",
    kind: "composite",
    label: "Cross a",
    default: { rows: [], library: {} },
    store: "baton",
    key: "r2CrossA",
    save: "staged",
    followers: followers2,
    parts: [
      { key: "both", label: "Both sides", edit: { stages: ["rows", "library"] } },
      { key: "only-rows", label: "Only rows", edit: { stages: ["rows"] } },
    ],
  });
  const CROSS_B = setting<PairDoc>({
    id: "organizations.r2-cross-b",
    kind: "composite",
    label: "Cross b",
    default: { rows: [], library: {} },
    store: "baton",
    key: "r2CrossB",
    save: "staged",
    followers: followers2,
  });
  knowDeclarations({ [CROSS_A.id]: CROSS_A, [CROSS_B.id]: CROSS_B });
  /** A world over both composites: the both-sides part changes its own rows and the other composite's library. */
  function crossWorld(changeOtherOnOnlyRows: boolean) {
    const base = stubWorld([CROSS_A, CROSS_B]);
    base.seedStored!(CROSS_A, { rows: [{ id: "a" }], library: {} });
    base.seedStored!(CROSS_B, { rows: [], library: {} });
    const spec: FormSpec<any> = stubSpec([CROSS_A, CROSS_B], "organizations", "R2 cross composites");
    const world: R2World = {
      ...base,
      makeForm: (s) => createForm(s as never, base.transport, plainCells) as FormBinding<any> as never,
      editParts: (_decl, form) => {
        const fa = form.field(CROSS_A.id as SettingOnlyId) as FieldBinding<PairDoc>;
        const fb = form.field(CROSS_B.id as SettingOnlyId) as FieldBinding<PairDoc>;
        return [
          createEditPart(fa, "both", {
            fields: [fb],
            stage: (whole) => {
              const a = whole[CROSS_A.id] as PairDoc;
              const b = whole[CROSS_B.id] as PairDoc;
              return {
                [CROSS_A.id]: { ...a, rows: [...a.rows, { id: "x" }] },
                [CROSS_B.id]: { ...b, library: { ...b.library, x: { id: "x" } } },
              };
            },
          }),
          createEditPart(fa, "only-rows", {
            fields: [fb],
            stage: (whole) => {
              if (!changeOtherOnOnlyRows) return {};
              const a = whole[CROSS_A.id] as PairDoc;
              const b = whole[CROSS_B.id] as PairDoc;
              return {
                [CROSS_A.id]: { ...a, rows: [...a.rows, { id: "y" }] },
                [CROSS_B.id]: { ...b, library: { ...b.library, y: { id: "y" } } },
              };
            },
          }),
        ];
      },
    };
    return { world, spec };
  }
  test("a part whose declared stages include the other composite's key changes both and passes; an undeclared change on the other composite is still red", async () => {
    const allowed = crossWorld(false);
    await R2_CHECKS.find((c) => c.key === "edits")!.run(CROSS_A, allowed.spec, allowed.world);
    assert.deepEqual(await allowed.world.readOwner(CROSS_B.id as SettingOnlyId), { rows: [], library: { x: { id: "x" } } }, "the other composite's declared library key was staged and saved");
    const undeclared = crossWorld(true);
    await assert.rejects(
      R2_CHECKS.find((c) => c.key === "edits")!.run(CROSS_A, undeclared.spec, undeclared.world),
      /organizations\.r2-cross-a#only-rows: its press changed organizations\.r2-cross-b's "library", which its declaration doesn't declare \(stages: rows\)/,
    );
  });
});

describe("R2 generator: a blocked staged edit is proven staged but not saved (item 162b)", () => {
  const followers2 = [{ context: "new-chats", when: "at-once", by: ["server/x.ts"] }] as const;
  type BlockDoc = { rows: { id: string }[] };
  const BLOCK = setting<BlockDoc>({
    id: "organizations.r2-block",
    kind: "composite",
    label: "R2 blocked",
    default: { rows: [] },
    store: "baton",
    key: "r2Block",
    save: "staged",
    followers: followers2,
    parts: [{ key: "incomplete", label: "Add Incomplete", edit: { stages: ["rows"], effect: { route: "/api/r2/blocked", body: { why: "incomplete" } } } }],
  });
  knowDeclarations({ [BLOCK.id]: BLOCK });
  test("a press that leaves the form's own check with a problem stages its declared change, Save is refused invalid with no write, and the declared effect never runs", async () => {
    clearEditEffects();
    const base = stubWorld([BLOCK]);
    base.seedStored!(BLOCK, { rows: [{ id: "a" }] });
    const requests: { method: string; route: string; body?: unknown }[] = [];
    const transport: Transport = async (path, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
      requests.push({ method, route: path, ...(body !== undefined ? { body } : {}) });
      if (path.startsWith("/api/r2/blocked")) return Response.json({ ok: true });
      return base.transport(path, init);
    };
    const baseSpec = stubSpec([BLOCK], "organizations", "R2 blocked", "staged");
    const spec: FormSpec<any> = {
      ...baseSpec,
      check: (next: Record<string, unknown>) => ((next[BLOCK.id] as BlockDoc | undefined)?.rows ?? []).some((r) => r.id === "incomplete") ? "Choose a model." : null,
      async write(t, next, fresh) {
        for (const e of editEffects(next as Record<string, unknown>)) await t(e.route, { method: e.method, ...(e.body !== undefined ? { body: JSON.stringify(e.body) } : {}) });
        return baseSpec.write(t, next, fresh);
      },
    };
    const world: R2World = {
      ...base,
      transport,
      requests,
      makeForm: (s) => createForm(s as never, transport, plainCells) as FormBinding<any> as never,
      editParts: (_decl, form) => {
        const field = form.field(BLOCK.id as SettingOnlyId) as FieldBinding<BlockDoc>;
        return [
          createEditPart(field, "incomplete", {
            stage: (whole) => ({ [BLOCK.id]: { rows: [...(whole[BLOCK.id] as BlockDoc).rows, { id: "incomplete" }] } }),
          }),
        ];
      },
    };
    await R2_CHECKS.find((c) => c.key === "edits")!.run(BLOCK, spec, world);
    assert.deepEqual(requests.filter((r) => r.method !== "GET"), [], "the blocked press writes nothing and its declared effect never runs");
    assert.deepEqual(await world.readOwner(BLOCK.id as SettingOnlyId), { rows: [{ id: "a" }] }, "the stored value is unchanged");
    // Without the screen's own check problem, the same part saves and its declared effect runs at save.
    clearEditEffects();
    const unchecked = { ...spec, check: undefined } as FormSpec<any>;
    await assert.doesNotReject(R2_CHECKS.find((c) => c.key === "edits")!.run(BLOCK, unchecked, world));
    assert.ok(requests.some((r) => r.route === "/api/r2/blocked"), "with no problem the same part saves and its declared effect runs");
  });
});

await r2Suite("alignment", [stubSpec(ALIGNMENT, "alignment", "Alignment")], { world: stubWorld(ALIGNMENT) });

describe("R2 generator: forms with a secret, and settings drawn in a screen's editor", () => {
  test("a ruleless secret beside a setting is left unseeded, never thrown on: the setting's checks still pass", async () => {
    const world = stubWorld([TEXT, SECRET]);
    const spec = stubSpec([TEXT, SECRET], "organizations", "R2 with a secret");
    for (const c of R2_CHECKS) if (r2Applies(c, TEXT, world)) await c.run(TEXT, spec, world);
    assert.equal(await world.readOwner(SECRET.id as SettingOnlyId), "", "the secret was written");
  });
});

// A form whose setting the page draws inside the screen's own editor, not as a row: the suite takes it.
await r2Suite(
  "alignment",
  [stubSpec(ALIGNMENT, "alignment", "Alignment")],
  {
    world: stubWorld(ALIGNMENT),
    page: {
      screen: "alignment",
      sections: [
        { id: "plan", items: [{ row: "alignment.eagerness" }, { row: "alignment.style" }, { row: "alignment.visuals" }] },
        { id: "review", items: [{ editor: "review", settings: ["alignment.review"] }] },
      ],
    } as never,
  },
);

// Own-confirm (G4): a real own-confirm declaration (Merge Queue's One commit per branch) over a fake route that
// commits at once, or takes the save as waiting for a branch's check (the file unchanged until the world finishes
// the commit). The generated save must open the screen's confirm (held.begin()) and confirm it (held.confirm()),
// never form.save() directly; a wait either finishes in the world and re-reads, or is a named exception.
describe("R2 generator: an own-confirm form saves through the held confirm", () => {
  const id = "merge-queue.squash" as const;
  const decl = declOf(id) as Setting<any>;
  const WAIT_NOTE = "A branch is checking: this commits on master once it's done.";
  type Mode = "commit" | "waits" | "waits-finished";

  function ownConfirmWorld(mode: Mode): { world: R2World; spec: FormSpec<typeof id>; state: { stored: Record<string, unknown>; pending: Record<string, unknown> | null; puts: number } } {
    const state = { stored: { [id]: false } as Record<string, unknown>, pending: null as Record<string, unknown> | null, puts: 0 };
    const transport: Transport = async (_path, init) => {
      if (!init?.method) return Response.json({ values: state.stored });
      const next = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      state.puts++;
      if (mode === "commit") {
        state.stored = next;
        return Response.json({ ok: true, read: { values: state.stored }, notes: ["Committed on master."] });
      }
      state.pending = next;
      return Response.json({ ok: true, read: { values: state.stored }, notes: [WAIT_NOTE] });
    };
    const spec: FormSpec<typeof id> = {
      screen: "merge-queue",
      label: "Merge Queue",
      save: "own-confirm",
      settings: [id],
      async read(t) {
        const res = await t("/api/mq");
        return (await res.json()) as FormRead<typeof id>;
      },
      async write(t, next) {
        const res = await t("/api/mq", { method: "PUT", body: JSON.stringify(next) });
        return (await res.json()) as WriteAnswer<typeof id>;
      },
    };
    const world: R2World = {
      makeForm: (s) => createForm(s, transport, plainCells) as FormBinding<any> as never,
      transport,
      readOwner: () => (id in state.stored ? state.stored[id] : decl.default),
      remove: () => {
        delete state.stored[id];
      },
      ...(mode === "waits-finished"
        ? {
            finishPending: () => {
              if (state.pending) {
                state.stored = state.pending;
                state.pending = null;
              }
            },
          }
        : {}),
    };
    return { world, spec, state };
  }
  const valid = R2_CHECKS.find((c) => c.key === "valid")!;

  test("an own-confirm form saves through held.begin() and held.confirm(), and the owner reads it back", async () => {
    const { world, spec, state } = ownConfirmWorld("commit");
    await valid.run(decl, spec, world);
    assert.equal(state.puts, 2, "both switch states were written through the screen's confirm (not form.save() skipped)");
    assert.equal(state.stored[id], false, "the last edge (the default) is stored");
    assert.match(r2Exception(decl) ?? "", /project-file|merge-def/, "a project-file store is still the only own-confirm exemption");
  });

  test("an own-confirm save that waits is finished in the world when it can, then read back", async () => {
    const { world, spec, state } = ownConfirmWorld("waits-finished");
    await valid.run(decl, spec, world);
    assert.equal(state.puts, 2);
    assert.equal(state.pending, null, "the world finished each pending commit");
    assert.equal(state.stored[id], false, "the owner reads the finished commit");
  });

  test("an own-confirm save that waits with no way to finish it fails as a named exception, never silently", async () => {
    const { world, spec } = ownConfirmWorld("waits");
    await assert.rejects(
      valid.run(decl, spec, world),
      (err: Error) => err.message.includes(`not proven: ${id} read back, because the save waits for ${WAIT_NOTE}`),
      "a save that waits with no commit finished must fail naming what is not proven",
    );
  });
});

describe("R2 generator: optionsFrom — a choice's options from another setting's live value (item 142)", () => {
  test("R2 seeds the source first, builds the valid edges from its live elements, and refuses a value outside it in the field's own words", async () => {
    const setsDecl = setting<unknown[]>({
      id: "organizations.r2-sets",
      kind: "composite",
      label: "R2 sets",
      default: [{ id: "one", name: "One" }],
      store: "baton",
      key: "r2Sets",
      save: "staged",
      followers,
    });
    const fromDecl = setting<{ id: string; name: string } | null>({
      id: "organizations.r2-from",
      kind: "choice",
      label: "R2 from",
      optionsFrom: { setting: "organizations.r2-sets", key: "id", label: "name" },
      default: null,
      store: "baton",
      key: "r2From",
      save: "staged",
      followers,
    });
    knowDeclarations({ "organizations.r2-sets": setsDecl, "organizations.r2-from": fromDecl });
    const decls = [setsDecl, fromDecl];
    const store = new Map<string, unknown>([["organizations.r2-sets", [{ id: "one", name: "One" }]], ["organizations.r2-from", null]]);
    const readValues = () => Object.fromEntries(decls.map((d) => [d.id, store.has(d.id) ? store.get(d.id) : d.default]));
    const transport: Transport = async (_path, init) => {
      if ((init?.method ?? "GET") === "GET") return Response.json({ values: readValues() });
      const next = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      const chosen = next["organizations.r2-from"] as { id?: unknown } | null;
      const sets = ((next["organizations.r2-sets"] ?? store.get("organizations.r2-sets")) as { id?: unknown }[] | undefined) ?? [];
      if (chosen !== null && !sets.some((s) => s.id === chosen?.id)) {
        return Response.json({ ok: false, outcome: "refused", message: optionsFromProblem(fromDecl), setting: "organizations.r2-from", partial: false, status: 400 } satisfies WriteAnswer<any>, { status: 400 });
      }
      for (const [id, value] of Object.entries(next)) store.set(id, value);
      return Response.json({ ok: true, read: { values: readValues() } } satisfies WriteAnswer<any>);
    };
    let seeded = 0;
    const world: R2World = {
      makeForm: (spec) => createForm(spec, transport, plainCells) as FormBinding<any> as never,
      transport,
      readOwner: (id) => (store.has(id) ? store.get(id) : decls.find((d) => d.id === id)!.default),
      remove: (id) => void store.delete(id),
      seedSource: async (decl, form) => {
        seeded++;
        assert.equal(decl.id, "organizations.r2-from");
        // The source seeded away from its read value: the generated options are the seeded sets.
        const source = form.field("organizations.r2-sets" as never) as unknown as { pick(v: unknown): void };
        source.pick([{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }]);
        await form.save();
      },
    };
    const spec = { ...stubSpec(decls, "organizations", "Organizations"), optionsFrom: optionsFromField };
    for (const c of R2_CHECKS) if (r2Applies(c, fromDecl, world)) await c.run(fromDecl, spec, world);
    assert.ok(seeded > 0, "R2 seeded the source before building the options' edges");
    const stored = store.get("organizations.r2-from");
    assert.ok(
      [{ id: "alpha", name: "Alpha" }, { id: "beta", name: "Beta" }].some((s) => isDeepStrictEqual(stored, s)),
      `the saved pick is one of the seeded sets, not ${JSON.stringify(stored)}`,
    );
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "raw")!, fromDecl, world), false, "a choice row types no raw text");
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "refusal")!, fromDecl, world), true, "a value outside the source is always refused");
  });
});

describe("R2 generator: choicesFrom — a choice's options from a view at render time (item 67)", () => {
  test("R2 seeds the source first, picks each live value as valid, refuses one outside it at pick in the field's own words, and a form without choicesNow throws", async () => {
    const pickDecl = setting<"one" | "two" | "three">({ id: "organizations.r2-live", kind: "choice", label: "R2 live", choices: ["one", "two", "three"], default: "one", store: "baton", key: "r2Live", save: "staged", followers });
    knowDeclarations({ "organizations.r2-live": pickDecl });
    const store = new Map<string, unknown>([["organizations.r2-live", "one"]]);
    const readValues = () => ({ "organizations.r2-live": store.get("organizations.r2-live") ?? pickDecl.default });
    const transport: Transport = async (_path, init) => {
      if ((init?.method ?? "GET") === "GET") return Response.json({ values: readValues() });
      const next = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      for (const [id, value] of Object.entries(next)) store.set(id, value);
      return Response.json({ ok: true, read: { values: readValues() } } satisfies WriteAnswer<any>);
    };
    let live = ["one", "two"];
    let seeded = 0;
    const world: R2World = {
      makeForm: (spec) => createForm(spec, transport, plainCells, { choicesNow: (id) => (id === "organizations.r2-live" ? live : undefined) }) as FormBinding<any> as never,
      transport,
      readOwner: (id) => (store.has(id) ? store.get(id) : pickDecl.default),
      remove: (id) => void store.delete(id),
      choicesOf: (decl) => (decl.id === "organizations.r2-live" ? live : undefined),
      seedSource: async (decl) => {
        seeded++;
        assert.equal(decl.id, "organizations.r2-live");
        live = ["one", "two", "three"];
      },
    };
    const spec: FormSpec<any> = { ...stubSpec([pickDecl], "organizations", "Organizations"), choicesFrom: ["organizations.r2-live"] };
    for (const c of R2_CHECKS) if (r2Applies(c, pickDecl, world)) await c.run(pickDecl, spec, world);
    assert.ok(seeded > 0, "R2 seeded the source before building the choices' edges");
    assert.ok(["one", "two", "three"].includes(String(store.get("organizations.r2-live"))), "the saved pick is one of the seeded live values");
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "raw")!, pickDecl, world), false, "a choice row types no raw text");
    assert.equal(r2Applies(R2_CHECKS.find((c) => c.key === "refusal")!, pickDecl, world), true, "a value outside the live list is refused at pick");
    assert.throws(() => createForm(spec, transport, plainCells), /organizations\.r2-live: choicesNow/);
  });
});

describe("R2 generator: choicesFrom parts — a composite editor's part takes its options from a view (item 178)", () => {
  test("a General-shaped composite with a choicesFrom tag part gets generated edges: each live value saves and re-reads equal, an outside value is refused at pick in the part's own words; an unwired guard or provider is caught", async () => {
    const UPDATE = setting<{ kind: string; tag?: string }>({
      id: "organizations.r2-update",
      kind: "composite",
      label: "Update from",
      default: { kind: "stable" },
      store: "baton",
      key: "r2Update",
      save: "staged",
      followers,
    });
    knowDeclarations({ "organizations.r2-update": UPDATE });
    const TAG: import("../../shared/settings-kit").PartSpec<{ kind: string; tag?: string }, string> = {
      key: "tag",
      label: "Release",
      kind: "choice",
      choices: [],
      choicesFrom: "release-choices",
      read: (w) => (w?.kind === "release" ? (w.tag ?? "") : ""),
      toValue: (_, tag) => ({ kind: "release", tag }),
    };
    const store = new Map<string, unknown>([["organizations.r2-update", { kind: "stable" }]]);
    let live = ["v0.19.0", "v0.18.2"];
    const readValues = () => ({ "organizations.r2-update": store.get("organizations.r2-update") ?? UPDATE.default });
    const writes: unknown[] = [];
    const transport: Transport = async (_path, init) => {
      if ((init?.method ?? "GET") === "GET") return Response.json({ values: readValues() });
      const next = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      for (const [id, value] of Object.entries(next)) store.set(id, value);
      writes.push(next["organizations.r2-update"]);
      return Response.json({ ok: true, read: { values: readValues() } } satisfies WriteAnswer<any>);
    };
    const spec: FormSpec<any> = stubSpec([UPDATE], "organizations", "Organizations");
    const baseWorld: R2World = {
      makeForm: (s) => createForm(s, transport, plainCells, { choicesNow: (id) => (id === "organizations.r2-update#tag" ? live : undefined) }) as FormBinding<any> as never,
      transport,
      readOwner: (id) => (store.has(id) ? store.get(id) : UPDATE.default),
      remove: (id) => void store.delete(id),
      choicesOf: (decl) => (decl.id === "organizations.r2-update#tag" ? live : undefined),
      parts: (decl, form) => (decl.id === UPDATE.id ? [form.part(UPDATE.id as never, TAG as never)] : []),
    };
    const check = R2_CHECKS.find((c) => c.key === "choices-from-part");
    assert.ok(check, "item 178: R2 has a generated choicesFrom-part check");
    // The old generator keyed choicesFrom only on form settings: a composite (exempt) had no generated check at all.
    for (const c of R2_CHECKS) if (c.key !== "choices-from-part") assert.equal(r2RunsCheck(UPDATE, c, baseWorld), false, `no other generated check ran on the composite before item 178 (${c.key})`);
    assert.equal(r2RunsCheck(UPDATE, check, baseWorld), true, "the choicesFrom-part check runs on a composite whose editor binds a choicesFrom part");
    assert.equal(r2Applies(check, UPDATE, { ...baseWorld, parts: undefined }), false, "a world that hands no parts gets no part edges");
    // The edges: one live pick per live value, then one outside value refused at pick.
    const edges = (await import("./settings-kit/r2.test.helper")).choicesFromPartEdges(live, UPDATE.default);
    assert.equal(edges.length, live.length + 1, "two live edges + one refused edge for the General-shaped fixture");
    await check.run(UPDATE, spec, baseWorld);
    assert.equal(writes.length, live.length, "each live pick saved once");
    const saved = store.get("organizations.r2-update") as { kind: string; tag?: string };
    assert.equal(saved.kind, "release", "the saved composite holds the picked release");
    assert.ok(live.includes(saved.tag!), `the saved release is one of the live values (${saved.tag})`);
    assert.deepEqual(await baseWorld.readOwner("organizations.r2-update" as never), saved, "the owner reads the saved composite back equal");
    // Unwiring the guard: a part binding whose pick never refuses lets an outside value through — the new check catches it
    // (the old generator noticed nothing, having no part edges at all).
    const guardless: R2World = {
      ...baseWorld,
      parts: (_decl, form) => {
        const real = form.part(UPDATE.id as never, TAG as never) as unknown as import("../../shared/settings-kit").PartBinding<any>;
        return [{ ...real, pick: (v: unknown) => { if (typeof v === "string" && live.includes(v)) real.pick(v as never); } }];
      },
    };
    await assert.rejects(check.run(UPDATE, spec, guardless), /must be refused at pick in the part's own words/);
    // Unwiring the provider: a world that answers no live values for the part key fails closed.
    await assert.rejects(check.run(UPDATE, spec, { ...baseWorld, choicesOf: undefined }), /must answer choicesOf/);
  });
});
