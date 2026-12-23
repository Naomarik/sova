// Run: pnpm test -- src/lib/models-instructions.test.ts
// Settings → Models' instructions as the form keeps and saves them: what is staged, what Cancel gives back, what one save sends, and what stays when one of the screen's saves fails. Over a
// stand-in server that checks and merges with the very rule the real one uses (shared/model-instructions.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyInstructionsPatch, checkInstructionsPatch, type InstructionField, type ModelInstructions, type ModelInstructionsPatch } from "../../shared/model-instructions";
import type { ModelInfo } from "../../shared/protocol";
import type { Transport } from "../../shared/settings-kit";
import { changedInstructions, type InstructionTexts, rebaseInstructions } from "./model-instructions";
import { createModelsLive, keptModels } from "./models-live";
import { instructionSpec, providerOffSpec } from "./models-parts";
import { modelsLiveState, resetModelsState } from "./models-state";
import { dirtyForms, discardAllDrafts, joinFooter, resetAllDrafts, saveAllDrafts } from "./settings-draft";
import { plainCells } from "./settings-kit/cells";
import "./settings-kit/all-declarations.test.helper";

const A = "openai/gpt-5.2";
const B = "zai/glm-5.4";
const POLICY = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };

async function screen(models: InstructionTexts = {}, join: Parameters<typeof createModelsLive>[0]["join"] = () => {}) {
  resetModelsState();
  const s = { doc: { models } as ModelInstructions, policy: POLICY, sent: [] as ModelInstructionsPatch[], fail: null as string | null, policyFail: null as string | null };
  const t: Transport = async (path, req) => {
    const body = req?.body ? (JSON.parse(String(req.body)) as unknown) : undefined;
    if (path === "/api/settings/model-instructions") {
      if (req?.method !== "PUT") return Response.json(s.doc);
      s.sent.push(body as ModelInstructionsPatch);
      if (s.fail) return Response.json({ error: s.fail }, { status: 500 });
      const c = checkInstructionsPatch(body);
      if (!c.ok) return Response.json({ error: c.error }, { status: 400 });
      s.doc = applyInstructionsPatch(s.doc, c.patch);
      return Response.json(s.doc);
    }
    if (path === "/api/settings/models") {
      if (req?.method !== "PUT") return Response.json(s.policy);
      if (s.policyFail) return Response.json({ error: s.policyFail }, { status: 500 });
      s.policy = body as typeof POLICY;
      return Response.json(s.policy);
    }
    if (path === "/api/settings/provider-limits") return Response.json({ limits: {}, lowered: {} });
    if (path === "/api/models") return Response.json([]);
    return Response.json({ error: "not here" }, { status: 404 });
  };
  const live = createModelsLive({ transport: t, cells: plainCells, join, setTimer: () => 0, clearTimer: () => {} });
  await live.open();
  const box = (ref: string, field: InstructionField) => live.instructionsForm.part("models.instructions" as never, instructionSpec(ref, field) as never);
  return { s, live, form: live.instructionsForm, box };
}

test("one save sends only the texts that changed, by model and field, \"\" for one that was removed", async () => {
  const { s, form, box } = await screen({ [A]: { main: "Old.", subagents: "Kept." }, [B]: { main: "Gone soon." }, "gone/model": { main: "Its model left the list." } });
  assert.equal(form.dirty(), false);
  box(A, "main").input("New.\n");
  box(B, "main").input("");
  assert.equal(form.dirty(), true);
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(s.sent, [{ models: { [A]: { main: "New.\n" }, [B]: { main: "" } } }], "the text as typed; no other model, no other field");
  assert.deepEqual(s.doc.models, { [A]: { main: "New.\n", subagents: "Kept." }, "gone/model": { main: "Its model left the list." } });
  assert.equal(form.dirty(), false);
});

test("white space alone is no text: typing it changes nothing, and it removes a text that was there", async () => {
  const { s, form, box } = await screen({ [A]: { main: "Old." } });
  box(B, "main").input("  \n");
  assert.equal(form.dirty(), false, "nothing to save");
  assert.equal((await form.save()).status, "skipped");
  assert.deepEqual(s.sent, []);
  box(A, "main").input("   ");
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(s.sent, [{ models: { [A]: { main: "" } } }]);
  assert.deepEqual(s.doc.models, {}, "a model with no text left has no entry");
});

test("a text over 8,000 characters stays in its box, says why in the server's words, and nothing is sent", async () => {
  const { s, form, box } = await screen();
  const said = { main: `${A}'s Main chat instructions can be at most 8,000 characters.`, subagents: `${A}'s Subagents instructions can be at most 8,000 characters.` };
  for (const field of ["main", "subagents"] as const) {
    box(A, field).input("x".repeat(8_000));
    assert.equal(box(A, field).problem(), null, "8,000 fits");
    box(A, field).input("x".repeat(8_001));
    assert.equal(box(A, field).problem(), said[field]);
    assert.equal(form.problem(), `Model instructions: ${said[field]}`, "the footer says it too");
    assert.equal((await form.save()).status, "skipped");
    assert.equal(box(A, field).text().length, 8_001);
    const c = checkInstructionsPatch({ models: { [A]: { [field]: "x".repeat(8_001) } } });
    assert.equal(!c.ok && c.error, said[field]);
    box(A, field).input("");
  }
  assert.deepEqual(s.sent, []);
});

test("a Fireworks model's box and the footer say its readable name; what is saved goes by its full id", async () => {
  const US = "fireworks/accounts/fireworks/routers/glm-5p3-us";
  const { s, form, box } = await screen();
  box(US, "main").input("x".repeat(8_001));
  assert.equal(box(US, "main").problem(), "GLM 5.3 (US)'s Main chat instructions can be at most 8,000 characters.");
  assert.equal(form.problem(), "Model instructions: GLM 5.3 (US)'s Main chat instructions can be at most 8,000 characters.");
  box(US, "main").input("Be brief.");
  assert.equal((await form.save()).status, "saved");
  assert.deepEqual(s.sent, [{ models: { [US]: { main: "Be brief." } } }]);
});

test("staged with the other forms: counted among the unsaved (which the footer names and closing Settings asks about), and Cancel gives the saved text back", async () => {
  const { s, form, box } = await screen({ [A]: { main: "Old." } }, joinFooter);
  try {
    assert.deepEqual(dirtyForms(), []);
    box(A, "main").input("New.");
    assert.deepEqual(dirtyForms().map((f) => f.label), ["Model instructions"]);
    discardAllDrafts();
    assert.equal(box(A, "main").text(), "Old.");
    assert.equal(form.dirty(), false);
    assert.deepEqual(s.sent, []);
  } finally {
    resetAllDrafts();
  }
});

test("Save Changes over the switches and the instructions: when either fails, its edits stay staged with the reason and the other's are saved", async () => {
  for (const failing of ["instructions", "policy"] as const) {
    const { s, live, form, box } = await screen({ [A]: { main: "Old." } }, joinFooter);
    try {
      live.policyForm.part("models.providers-off" as never, providerOffSpec("zai") as never).pick(false);
      box(A, "main").input("New.");
      s.fail = failing === "instructions" ? "disk full" : null;
      s.policyFail = failing === "policy" ? "disk full" : null;
      const out = await saveAllDrafts();
      const [bad, good] = failing === "instructions" ? [form, live.policyForm] : [live.policyForm, form];
      assert.deepEqual([out.failed.map((f) => f.label), out.saved.map((f) => f.label)], [[bad.label], [good.label]]);
      assert.equal(bad.error()?.message, "disk full");
      assert.deepEqual([bad.dirty(), good.dirty()], [true, false]);
      assert.equal(box(A, "main").text(), "New.");
      s.fail = s.policyFail = null;
      assert.deepEqual((await saveAllDrafts()).saved.map((f) => f.label), [bad.label], "and it saves from there");
      assert.deepEqual([s.doc.models[A]?.main, s.policy.disabledProviders], ["New.", ["zai"]]);
    } finally {
      resetAllDrafts();
    }
  }
});

// Another computer's sync writes B's text at some moment of an edit of A's. Whatever the moment, the save changes A's
// alone. Seen red with the edit's base taken from the save's own read (after a failed save), and with the kit's own load
// (after the tab was opened again): each sent B's old text back.
for (const moment of ["while the form was open", "between a failed save and the next", "and the tab was opened again"] as const) {
  test(`a text sync wrote ${moment} is kept by a save of another`, async () => {
    const { s, live, form, box } = await screen({ [A]: { main: "Old." }, [B]: { main: "B's old." } });
    box(A, "main").input("New.");
    if (moment === "between a failed save and the next") {
      s.fail = "disk full";
      s.doc = { models: { ...s.doc.models, [B]: { main: "B's from the other computer." } } };
      assert.equal((await form.save()).status, "failed");
      s.fail = null;
    }
    s.doc = { models: { ...s.doc.models, [B]: { main: "B's from the other computer." } } };
    if (moment === "and the tab was opened again") {
      live.close();
      await live.open();
      assert.equal(box(A, "main").text(), "New.", "the edit is kept");
      assert.equal(box(B, "main").text(), "B's from the other computer.", "and the other box shows what is saved now");
      assert.equal(box(B, "main").dirty(), false);
    }
    s.sent.length = 0;
    assert.equal((await form.save()).status, "saved");
    assert.deepEqual(s.sent, [{ models: { [A]: { main: "New." } } }]);
    assert.deepEqual(s.doc.models, { [A]: { main: "New." }, [B]: { main: "B's from the other computer." } });
  });
}

test("rule: a change put over any newer texts changes exactly the fields it changed", () => {
  const entries = [undefined, { main: "1" }, { main: "2" }, { subagents: "1" }, { main: "1", subagents: "2" }];
  const texts = (e: (typeof entries)[number]): InstructionTexts => (e ? { [A]: e } : {});
  for (const base of entries)
    for (const draft of entries)
      for (const fresh of entries) {
        const out = rebaseInstructions(texts(draft), texts(base), texts(fresh))[A];
        for (const f of ["main", "subagents"] as const) {
          const want = draft?.[f] !== base?.[f] ? draft?.[f] : fresh?.[f];
          assert.equal(out?.[f], want, JSON.stringify({ base, draft, fresh, f }));
        }
        assert.ok(out === undefined || Object.keys(out).length > 0, "never an empty entry");
      }
  assert.deepEqual(changedInstructions(texts(entries[4]), texts(entries[4])), { models: {} });
});

test("a model list read again keeps each unchanged model's object (its row and open boxes stay), and a list being read leaves open boxes alone", async () => {
  const m = (ref: string, over: Partial<ModelInfo> = {}): ModelInfo => ({ ref, provider: ref.split("/")[0]!, id: ref.split("/")[1]!, favorite: false, thinkingLevels: ["off"], ...over });
  const before = [m(A), m(B)];
  const next = keptModels(before, [m(B, { favorite: true }), m(A), m("zai/new")]);
  assert.equal(next[1], before[0]);
  assert.notEqual(next[0], before[1]);
  assert.deepEqual(next.map((x) => [x.ref, x.favorite]), [[B, true], [A, false], ["zai/new", false]], "the new list, in its order");
  const { live } = await screen();
  live.source.toggleInstructions(A);
  assert.deepEqual(modelsLiveState.instructionsOpen(), [A]);
  live.source.toggleInstructions(A);
  assert.deepEqual(modelsLiveState.instructionsOpen(), []);
});
