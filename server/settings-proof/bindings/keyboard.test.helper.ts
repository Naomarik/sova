/**
 * Settings → Keyboard, proven (shared/settings/keyboard.ts) at the page: the sets saved through the screen's own
 * immediate form (src/lib/settings-forms/keyboard.ts makeKeyboardForm: its read GETs /api/settings/keybindings and
 * its write PUTs it at the revision read, what the screen's key rows, Reset, Reset All Keys and set actions all
 * save through), this browser's pick written through the same form (src/lib/keyboard-sets.ts writePickChoice, never
 * sent to the server), its requests reaching the real app in-process (the form's transport is the proof's request),
 * this browser's storage the proof's stand-in. The places are the key table the page puts in force
 * (src/commands/keys.ts effectiveChord, as applyKeyboardSetsAnswer → show → putInForce sets it) and the table this
 * browser remembers for its next page (sova:keyboard-keys, a mirror of the keys).
 * A page already open (`page × opened`): src/lib/keyboard-page-open.browser.test.ts proves a reactive read of the
 * key table held before a save follows at once; here the opened handle reads the same table again after the save.
 * The five declared buttons are pressed the way their screen's factory presses them: the pure edit
 * (addSet, renameSet, deleteSet, resetAllKeys, dismissMoved) and the form's own save, with today's question builders
 * (deleteQuestion, resetAllQuestion) as the confirmation steps (settings-kit-keyboard.test.ts presses the real
 * factory bindings and proves one question, Cancel and the announcements).
 */
import type { ActionBinding, ConfirmStep, EffectProof, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { KeyboardSet, KeyboardSets } from "../../../shared/keyboard-sets";
import { defaultChordOf, keyRow } from "../../../src/commands/keys";
import { addSet, deleteQuestion, deleteSet, dismissMoved, renameSet, resetAllKeys, resetAllQuestion, tellsMoved } from "../../../src/lib/keyboard-edits";
import { activeSet, activeSetId, confirmedSets, currentPick, forgetPick, keyboardSets, offerResetUndo, pickSet } from "../../../src/lib/keyboard-sets";
import { makeKeyboardForm } from "../../../src/lib/settings-forms/keyboard";
import { plainCells } from "../../../src/lib/settings-kit/cells";

const ROW = "session.new";
type KSet = { id: string; name: string; defaults: Record<string, unknown>; overrides: Record<string, string | null> };
const set = (id: string, name: string, overrides: KSet["overrides"] = {}, defaults: Record<string, unknown> = {}): KSet => ({ id, name, defaults, overrides });
const done = () => new Response("{}");
const failed = (message: string) => Response.json({ error: message }, { status: 500 });

/** The screen's own form over the proof's in-process app. */
async function pageForm(env: ProofEnv) {
  const form = makeKeyboardForm((path, init) => env.request(path, init), plainCells);
  await form.load();
  if (form.loadError()) throw new Error(`Keyboard's form couldn't read: ${form.loadError()}`);
  return form;
}
type Form = Awaited<ReturnType<typeof pageForm>>;
const anyField = (form: Form, id: string) => (form.field as unknown as (id: never) => { pick(v: unknown): void; value(): unknown })(id as never);
const setsOf = (form: Form) => anyField(form, "keyboard.sets");
const pickOf = (form: Form) => anyField(form, "keyboard.set");
const pickValue = (form: Form) => (pickOf(form).value() as { id: string; name: string } | null) ?? null;
/** Save a sets document through the page's own form (a PUT at the revision it read). */
async function saveSets(env: ProofEnv, sets: KSet[]): Promise<Response> {
  const form = await pageForm(env);
  setsOf(form).pick(sets);
  const out = await form.save();
  // A document already held (a damaged file set aside left the defaults) needs no write: the store holds what was asked.
  if (out.status === "saved" || (out.status === "skipped" && out.why === "clean")) return done();
  return failed("message" in out ? out.message : out.status);
}
/** Save this browser's pick through the page's own form (no request: the pick is this browser's). */
async function savePick(env: ProofEnv, p: { id: string; name: string } | null): Promise<Response> {
  const form = await pageForm(env);
  if (pickValue(form)?.id === (p?.id ?? null)) return done();
  pickOf(form).pick(p);
  const out = await form.save();
  return out.status === "saved" || (out.status === "skipped" && out.why === "clean") ? done() : failed("message" in out ? out.message : out.status);
}
const twoSets = (): KSet[] => [set("default", "Default"), set("laptop", "Laptop", { [ROW]: "Alt+Y" })];

/** What the page has in force now: New Session's chord, and the table remembered for the next page. */
async function inForce(): Promise<{ fires: string | null; remembered: string | null }> {
  const keys = await import("../../../src/commands/keys");
  const { chordForSystem } = await import("../../../src/lib/key-bindings");
  const { keyPlatform } = await import("../../../src/lib/type-anywhere");
  const { REMEMBERED_KEY } = await import("../../../src/lib/keyboard-sets");
  const raw = localStorage.getItem(REMEMBERED_KEY);
  const table = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  const remembered = table ? chordForSystem(table[ROW] as never, keyPlatform.mac) : null;
  return { fires: keys.effectiveChord(ROW), remembered };
}

/** A page already open: its reactive read of the key table follows a save through the client source's signals at once. */
const openPage = <O,>(observe: () => Promise<O>) => ({ take: observe, observe: () => observe() });
const live = () => inForce();

/** Recording a key for New Session in the set in force, as the screen does: judged, the question built, and on yes saved through the form. */
async function recordStep(answer: boolean, env: ProofEnv, kind: "clash" | "warning"): Promise<{ asked: string | null; sent: boolean; built: string | null }> {
  const p = { sets: await import("../../../src/lib/keyboard-sets"), edits: await import("../../../src/lib/keyboard-edits"), keys: await import("../../../src/commands/keys") };
  const form = await pageForm(env);
  const doc = confirmedSets()?.document;
  if (!doc) throw new Error("keyboard sets not loaded");
  const inForceSet = activeSet(doc, pickValue(form)?.id ?? null);
  const current = p.sets.chordIn(inForceSet, p.keys.keyRow(ROW));
  const other = p.sets.REBINDABLE.find((r) => r.id !== ROW && p.sets.chordIn(inForceSet, r));
  const tries = kind === "clash" ? [p.sets.chordIn(inForceSet, other!)!] : ["Alt+D", "Alt+ArrowLeft", "Alt+ArrowRight", "Ctrl+ArrowLeft", "Ctrl+ArrowRight"];
  for (const chord of tries) {
    const rec = p.edits.judgeRecording(inForceSet, ROW, chord);
    if (kind === "clash" ? rec.kind !== "clash" : rec.kind !== "ok" || !rec.warn) continue;
    const built = p.edits.recordingQuestion(rec, inForceSet, current);
    if (!answer) return { asked: built, sent: false, built };
    const swap = rec.kind === "clash" && rec.swaps;
    const next: KeyboardSets = rec.kind === "clash" ? p.edits.setKey(doc, inForceSet.id, ROW, chord, { swap }) : p.edits.setKey(doc, inForceSet.id, ROW, (rec as { chord: string }).chord);
    setsOf(form).pick(next.sets);
    const out = await form.save();
    if (out.status !== "saved") throw new Error("the recorded key wasn't saved");
    return { asked: built, sent: true, built };
  }
  throw new Error(`no ${kind} key found to record`);
}

/** Delete Set's press: the set in force removed through the form, this browser's pick cleared. */
async function pressDelete(env: ProofEnv): Promise<Response> {
  const form = await pageForm(env);
  const doc = confirmedSets()!.document;
  const s = activeSet(doc, pickValue(form)?.id ?? null);
  const r = deleteSet(doc, s.id);
  if ("error" in r) return failed(r.error);
  forgetPick();
  setsOf(form).pick(r.doc.sets);
  const out = await form.save();
  if (out.status !== "saved") return failed("message" in out ? out.message : out.status);
  const now = activeSet(confirmedSets()!.document, pickValue(form)?.id ?? null);
  const { announce, announcement, unannounce } = await import("../../../src/lib/ui-state");
  const line = `Deleted the set ${s.name}. ${now.name} is in force in this browser now.`;
  const prior = announcement();
  if (prior) unannounce(prior);
  announce(line);
  await new Promise((r2) => setTimeout(r2, 0));
  return done();
}

/** Reset All Keys' press: every key of the set in force back on Sova's defaults, Undo on offer. */
async function pressResetAll(env: ProofEnv): Promise<Response> {
  const form = await pageForm(env);
  const doc = confirmedSets()!.document;
  const s = activeSet(doc, pickValue(form)?.id ?? null);
  const next = resetAllKeys(doc, s.id);
  setsOf(form).pick(next.sets);
  const out = await form.save();
  if (out.status !== "saved") return failed("message" in out ? out.message : out.status);
  offerResetUndo(s);
  return done();
}

export const KEYBOARD_BINDINGS = {
  "keyboard.sets": {
    prepare: async (env) => {
      forgetPick();
      await saveSets(env, [set("default", "Default")]);
    },
    values: [[set("default", "Default", {}, {})], [set("default", "Default", { [ROW]: "Alt+Y" }, {})], [set("default", "Default", { [ROW]: null }, {})]],
    save: (v: KSet[], env) => saveSets(env, v),
    places: {
      page: {
        seam: "src/lib/settings-forms/keyboard.ts writeKeyboardForm (the screen's own form save: PUT /api/settings/keybindings at the revision read) → src/lib/keyboard-sets.ts applyKeyboardSetsAnswer → show → putInForce: the key table in force and the keys remembered",
        observe: live,
        expect: (v: KSet[]) => {
          const o = v[0]!.overrides;
          const fires = ROW in o ? o[ROW]! : defaultOr(ROW);
          return { fires, remembered: fires };
        },
        opened: openPage(live),
      },
    },
    confirm: {
      seam: "src/lib/keyboard-edits.ts judgeRecording → recordingQuestion: what Settings → Keyboard asks before saving a judged key",
      cases: [
        { what: "a key another action has", step: (answer, env) => recordStep(answer, env, "clash") },
        { what: "a key the browser keeps", step: (answer, env) => recordStep(answer, env, "warning") },
      ],
    },
  },
  "keyboard.set": {
    prepare: async (env) => {
      forgetPick();
      await saveSets(env, [...twoSets()]);
    },
    values: [{ id: "laptop", name: "Laptop" }, { id: "default", name: "Default" }],
    save: (v: { id: string; name: string } | null, env) => savePick(env, v),
    places: {
      page: {
        seam: "src/lib/settings-forms/keyboard.ts writeKeyboardForm → src/lib/keyboard-sets.ts writePickChoice → putInForce: the key table in force in this browser and the keys remembered",
        observe: live,
        expect: (v: { id: string } | null) => {
          const fires = v?.id === "laptop" ? "Alt+Y" : defaultOr(ROW);
          return { fires, remembered: fires };
        },
        opened: openPage(live),
      },
    },
  },

  "keyboard.new-set": {
    press: async (env) => {
      const form = await pageForm(env);
      const doc = confirmedSets()!.document;
      const r = addSet(doc, "Desk", activeSet(doc, pickValue(form)?.id ?? null));
      if ("error" in r) return failed(r.error);
      setsOf(form).pick(r.doc.sets);
      const out = await form.save();
      if (out.status !== "saved") return failed("message" in out ? out.message : out.status);
      const made = pickSet(r.id!);
      if (made) {
        pickOf(form).pick({ id: made.id, name: made.name });
        await form.save();
      }
      return done();
    },
    places: {
      page: {
        seam: "src/lib/settings-forms/keyboard.ts writeKeyboardForm + src/lib/keyboard-sets.ts pickSet (what keyboard.new-set's run calls): a copy of the set in force added, picked in this browser and in force",
        arrange: async (env) => {
          forgetPick();
          await saveSets(env, [set("default", "Default", { [ROW]: "Alt+Y" })]);
          return undefined;
        },
        observe: async () => ({ names: (keyboardSets()?.sets ?? []).map((s) => s.name), active: activeSetId(), picked: currentPick()?.id ?? null, fires: (await inForce()).fires }),
        before: { names: ["Default"], active: "default", picked: null, fires: "Alt+Y" },
        after: { names: ["Default", "Desk"], active: "desk", picked: "desk", fires: "Alt+Y" },
      } satisfies EffectProof<{ names: string[]; active: string | null; picked: string | null; fires: string | null }>,
    },
  },
  "keyboard.rename-set": {
    press: async (env) => {
      const form = await pageForm(env);
      const doc = confirmedSets()!.document;
      const s = activeSet(doc, pickValue(form)?.id ?? null);
      const r = renameSet(doc, s.id, "Work");
      if ("error" in r) return failed(r.error);
      setsOf(form).pick(r.doc.sets);
      const out = await form.save();
      return out.status === "saved" ? done() : failed("message" in out ? out.message : out.status);
    },
    places: {
      page: {
        seam: "src/lib/settings-forms/keyboard.ts writeKeyboardForm → src/lib/keyboard-sets.ts keyboardSets (what keyboard.rename-set's run calls): the set's name in the document every page's picker lists",
        arrange: async (env) => {
          forgetPick();
          await saveSets(env, [set("default", "Default")]);
          return undefined;
        },
        observe: async () => ({ names: (keyboardSets()?.sets ?? []).map((s) => s.name), active: activeSetId() }),
        before: { names: ["Default"], active: "default" },
        after: { names: ["Work"], active: "default" },
      } satisfies EffectProof<{ names: string[]; active: string | null }>,
    },
  },
  "keyboard.delete-set": {
    prepare: async (env) => {
      forgetPick();
      await saveSets(env, twoSets());
      await savePick(env, { id: "laptop", name: "Laptop" });
    },
    press: pressDelete,
    places: {
      page: {
        seam: "src/lib/settings-forms/keyboard.ts writeKeyboardForm + src/lib/keyboard-sets.ts forgetPick (what keyboard.delete-set's run calls): the set goes, this browser falls back to another and says so",
        arrange: async (env) => {
          forgetPick();
          await saveSets(env, twoSets());
          await savePick(env, { id: "laptop", name: "Laptop" });
          const { announcement, unannounce } = await import("../../../src/lib/ui-state");
          const prior = announcement();
          if (prior) unannounce(prior);
          await new Promise((r) => setTimeout(r, 0));
          return undefined;
        },
        observe: async () => {
          const { announcement } = await import("../../../src/lib/ui-state");
          return { ids: (keyboardSets()?.sets ?? []).map((s) => s.id), active: activeSetId(), said: announcement() };
        },
        before: { ids: ["default", "laptop"], active: "laptop", said: "" },
        after: { ids: ["default"], active: "default", said: "Deleted the set Laptop. Default is in force in this browser now." },
      } satisfies EffectProof<{ ids: string[]; active: string | null; said: string }>,
    },
    confirm: {
      seam: "src/lib/keyboard-edits.ts deleteQuestion: what Settings → Keyboard asks before deleting the set",
      step: (async (answer, env) => {
        const form = await pageForm(env);
        const setNow = activeSet(confirmedSets()!.document, pickValue(form)?.id ?? null);
        const asked = deleteQuestion(setNow);
        if (!answer) return { asked, sent: false };
        const r = await pressDelete(env);
        return { asked, sent: r.ok };
      }) as ConfirmStep,
    },
  },
  "keyboard.reset-all": {
    prepare: async (env) => {
      forgetPick();
      await saveSets(env, [set("default", "Default", { [ROW]: "Alt+Y" })]);
    },
    press: pressResetAll,
    places: {
      page: {
        seam: "src/lib/settings-forms/keyboard.ts writeKeyboardForm + src/lib/keyboard-sets.ts offerResetUndo (what keyboard.reset-all's run calls): every key of the set in force back on Sova's defaults, Undo on offer",
        arrange: async (env) => {
          forgetPick();
          await saveSets(env, [set("default", "Default", { [ROW]: "Alt+Y" })]);
          return undefined;
        },
        observe: async () => ({ fires: (await inForce()).fires, undo: (await import("../../../src/lib/keyboard-sets")).undoableReset()?.id ?? null }),
        before: { fires: "Alt+Y", undo: null },
        after: { fires: defaultOr(ROW), undo: "default" },
      } satisfies EffectProof<{ fires: string | null; undo: string | null }>,
    },
    confirm: {
      seam: "src/lib/keyboard-edits.ts resetAllQuestion: what Settings → Keyboard asks before Reset All Keys",
      step: (async (answer, env) => {
        const form = await pageForm(env);
        const s = activeSet(confirmedSets()!.document, pickValue(form)?.id ?? null);
        const asked = resetAllQuestion(s);
        if (!answer) return { asked, sent: false };
        const r = await pressResetAll(env);
        return { asked, sent: r.ok };
      }) as ConfirmStep,
    },
  },
  "keyboard.dismiss-moved": {
    prepare: async (env) => {
      const { forgetDismissed } = await import("../../../src/lib/keyboard-edits");
      forgetDismissed("default");
      await saveSets(env, [set("default", "Default", {}, { ...(await import("../../../shared/key-defaults")).KEY_DEFAULTS, [ROW]: "Alt+J" })]);
    },
    press: async () => {
      const doc = confirmedSets()!.document;
      const s = activeSet(doc, currentPick()?.id ?? null);
      dismissMoved(s);
      return done();
    },
    places: {
      page: {
        seam: "src/lib/keyboard-edits.ts dismissMoved (what keyboard.dismiss-moved's run calls): the changed-defaults line stays away in this browser until a default changes again",
        arrange: async (env) => {
          const { forgetDismissed } = await import("../../../src/lib/keyboard-edits");
          forgetDismissed("default");
          await saveSets(env, [set("default", "Default", {}, { ...(await import("../../../shared/key-defaults")).KEY_DEFAULTS, [ROW]: "Alt+J" })]);
          return undefined;
        },
        observe: async () => {
          const doc = confirmedSets()?.document ?? { sets: [] };
          return { tells: tellsMoved(activeSet(doc, currentPick()?.id ?? null)) };
        },
        before: { tells: true },
        after: { tells: false },
      } satisfies EffectProof<{ tells: boolean }>,
    },
  },
} satisfies Record<string, SettingBinding | ActionBinding>;

/** New Session's default chord on a non-Mac (the proof runs with no navigator: keyPlatform.mac false). */
function defaultOr(row: string): string | null {
  return defaultChordOf(keyRow(row as never), false);
}
