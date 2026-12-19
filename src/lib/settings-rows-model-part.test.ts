// Run: pnpm test -- src/lib/settings-rows-model-part.test.ts
// Item 113: ModelRow over a PartBinding of a composite (PartSpec.kind: "model") with a live choice list, and a model
// row's plain-data words (RowCopy.words): Profiles' ref shape ("Keeps the chat's own model" first, "<name> · Claude
// Code", effort "Its default", an out-of-list saved value kept — verified against today's
// src/components/SubagentProfilesSettings.tsx:315-377 and shared/profiles.ts KEEPS_OWN_MODEL) and the worker rows'
// words ("Choose a model", "Checking…", " — off for subagents", "— not verified", "— not offered" — today's
// src/components/SubagentProfilesSettings.tsx:240 and src/lib/delegate-form.ts:137-145).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { DelegateOptions, ModelInfo, WorkerChoice } from "../../shared/protocol";
import type { FormSpec, ModelRefPick, ModelWords, PartSpec, Transport } from "../../shared/settings-kit";
import { loadDelegateCatalog } from "../components/form/model-catalog";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { loadModels } from "./models";
import "./settings-kit/all-declarations.test.helper";

// @ts-expect-error untyped .mjs import
const { importSsr } = await import("./align-card-ssr.mjs");
const { renderToString } = await import("solid-js/web");
const rows = await importSsr(new URL("../components/form/model-row.tsx", import.meta.url), (s: string) => import.meta.resolve(s));

const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const MODELS: ModelInfo[] = [
  { ref: "claude-code-cli/claude-sonnet-5-5", provider: "claude-code-cli", id: "claude-sonnet-5-5", favorite: false, thinkingLevels: ["low", "medium", "high", "max"] },
  { ref: "openai/gpt-5.2", provider: "openai", id: "gpt-5.2", favorite: false, thinkingLevels: ["off", "low", "medium", "high"] },
  { ref: "zai/glm-5.3", provider: "zai", id: "glm-5.3", favorite: false, thinkingLevels: ["off", "low", "high"] },
];
await loadModels(async () => MODELS);

const BACKENDS = [
  { id: "claude-code" as const, label: "Claude Code", efforts: ["low", "medium", "high", "max"] },
  { id: "pi" as const, label: "pi", efforts: ["off", "low", "medium", "high"] },
];
const OPTIONS: DelegateOptions = {
  backends: [
    {
      id: "claude-code",
      label: "Claude Code",
      models: [
        { id: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high", "max"] },
        { id: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "max"], denied: "This model is off for subagents." },
      ],
    },
    { id: "pi", label: "pi", models: [{ id: "zai/glm-5.3", name: "zai/glm-5.3", efforts: ["off", "low", "high"] }] },
  ],
};
await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));

type Doc = { planning?: WorkerChoice; chat?: ModelRefPick };
const PH = "profiles.helpers" as const;
const PLANNING_PART: PartSpec<Doc, WorkerChoice> = {
  key: "planning",
  label: "Planning",
  kind: "model",
  read: (whole) => whole?.planning ?? { backend: "claude-code", model: "", effort: "" },
  toValue: (whole, planning) => ({ ...(whole ?? {}), planning }),
};
const CHAT_PART: PartSpec<Doc, ModelRefPick> = {
  key: "chat-model",
  label: "This chat model",
  kind: "model",
  read: (whole) => whole?.chat ?? { model: null, thinking: null },
  toValue: (whole, chat) => ({ ...(whole ?? {}), chat }),
};
const WORK_PART: PartSpec<unknown[], WorkerChoice> = {
  key: "w",
  label: "Routine",
  kind: "model",
  read: (whole) => (whole as { w?: WorkerChoice } | undefined)?.w,
  toValue: (_whole, w) => ({ w }) as unknown as unknown[],
};

const TRANSPORT = (async () => new Response("{}")) as Transport;

/** A staged form over Profiles' helpers composite with a worker part and a chat ref part (both kind: model). */
async function helpersForm(doc: Doc) {
  const state = { doc, writes: [] as unknown[] };
  const spec: FormSpec<typeof PH> = {
    screen: "profiles",
    label: "Profiles",
    save: "staged",
    settings: [PH],
    read: async () => ({ values: { [PH]: state.doc } as never }),
    async write(_t, next) {
      state.writes.push(next);
      state.doc = (next as Record<typeof PH, Doc>)[PH];
      return { ok: true, read: { values: { [PH]: state.doc } as never } };
    },
  };
  const form = createForm(spec, TRANSPORT, plainCells);
  await form.load();
  return {
    form,
    state,
    planning: form.part(PH, PLANNING_PART as unknown as PartSpec<unknown[], WorkerChoice>),
    chat: form.part(PH, CHAT_PART as unknown as PartSpec<unknown[], ModelRefPick>),
  };
}

const sonnet: WorkerChoice = { backend: "claude-code", model: "claude-sonnet-5-5", effort: "high" };
const haiku: WorkerChoice = { backend: "claude-code", model: "claude-haiku-5-5", effort: "low" };

// Today's Profiles worker-row words (plain data; the kit's defaults are the same strings).
const WORKER_WORDS: ModelWords = {
  choose: "Choose a model",
  checking: "Checking…",
  chooseEffort: "Choose",
  offForSubagents: " — off for subagents",
  notVerified: " — not verified",
  notOffered: " — not offered",
};
// Today's Profiles "This chat" ref-row words (plain data; SubagentProfilesSettings.tsx:315-377).
const REF_WORDS: ModelWords = {
  keepOwn: "Keeps the chat's own model",
  claudeCode: " · Claude Code",
  effortDefault: "Its default",
  chooseEffort: "Choose",
  modelLabel: "This chat model",
  effortLabel: "This chat effort",
};

describe("model row over a part (item 113)", () => {
  test("a model part (PartSpec.kind: model) is picked whole, never typed; ModelRow draws the worker picker over the part and the form saves the pick", async () => {
    const { form, state, planning } = await helpersForm({ planning: { backend: "claude-code", model: "", effort: "" } });
    assert.equal(planning.decl.kind, "model");
    assert.equal(planning.decl.id, "profiles.helpers#planning", "a part's id is <composite>#<key>");
    assert.throws(() => planning.input("x"), /the part Planning is a model: it is picked, not typed/);
    assert.throws(() => planning.pick(7 as never), /profiles\.helpers#planning is a model: pick a model/);
    const out = html(() => rows.ModelRow({ field: planning, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(out, /<fieldset class="field picker row-model" data-item="profiles\.helpers#planning"/);
    assert.match(out, /<legend class="field-label">Planning<\/legend>/);
    assert.match(out, /<select[^>]*id="setting-profiles\.helpers#planning-backend"/);
    assert.match(out, /<select[^>]*id="setting-profiles\.helpers#planning-model"/);
    assert.match(out, /<select[^>]*id="setting-profiles\.helpers#planning-effort"/);
    assert.match(out, /<option value(?:=""|\s)selected disabled>Choose a model<\/option>/, "today's Profiles empty model option");
    assert.match(out, /<option value(?:=""|\s)selected disabled>Choose<\/option>/, "today's Profiles empty effort option");
    assert.match(out, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — off for subagents<\/option>/, "today's Profiles denied suffix, still choosable");
    // A pick through the part updates the composite's draft; the staged form saves it.
    planning.pick(sonnet);
    assert.deepEqual(state.doc.planning, { backend: "claude-code", model: "", effort: "" }, "nothing written before the save");
    const picked = html(() => rows.ModelRow({ field: planning, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(picked, /<option value="claude-sonnet-5-5"[^>]*selected[^>]*>Sonnet 5\.5<\/option>/);
    assert.match(picked, /<option value="high"[^>]*selected[^>]*>high<\/option>/);
    assert.match(picked, /Changed/);
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.doc.planning, sonnet, "the save wrote the composite with the part's pick");
  });

  test("worker rows take the screen's plain-data words: the kit's defaults are today's Profiles words, and other words render as given", async () => {
    const W = "profiles.helpers" as const;
    const spec: FormSpec<typeof W> = {
      screen: "profiles",
      label: "Profiles",
      save: "staged",
      settings: [W],
      read: async () => ({ values: { [W]: { w: haiku } } as never }),
      write: async () => ({ ok: true, read: { values: { [W]: { w: haiku } } as never } }),
    };
    const form = createForm(spec, TRANSPORT, plainCells);
    await form.load();
    const part = form.part(W, WORK_PART);
    // Defaults (no words): today's Delegate wording stays for every other worker row.
    const defaults = html(() => rows.ModelRow({ field: part, copy: { picker: "worker" } }));
    assert.match(defaults, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — off for subagents<\/option>/);
    // Profiles' words passed: identical to today's Profiles code.
    const today = html(() => rows.ModelRow({ field: part, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(today, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — off for subagents<\/option>/);
    // Other plain words: used, never a kit literal.
    const custom = html(() =>
      rows.ModelRow({
        field: part,
        copy: { picker: "worker", words: { choose: "Pick one", chooseEffort: "Pick an effort", offForSubagents: " — not for workers", notVerified: " — unverified", notOffered: " — gone" } },
      }),
    );
    assert.match(custom, /<option value="claude-opus-5-5"[^>]*>Opus 5\.5 — not for workers<\/option>/);
    // A stored model the list doesn't hold: today's " — not offered" (pi's list is reliable), and " — not verified"
    // when the backend couldn't list its models; the saved pick stays shown.
    const goneSpec: FormSpec<typeof W> = { ...spec, read: async () => ({ values: { [W]: { w: { backend: "pi", model: "zai/gone", effort: "low" } } } as never }) };
    const goneForm = createForm(goneSpec, TRANSPORT, plainCells);
    await goneForm.load();
    const gonePart = goneForm.part(W, WORK_PART);
    const gone = html(() => rows.ModelRow({ field: gonePart, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(gone, /<option value="zai\/gone"[^>]*selected[^>]*>zai\/gone — not offered<\/option>/);
    // A backend that couldn't list its models: saved pick reads " — not verified", never "not offered".
    const unverifiedOptions: DelegateOptions = { backends: [{ id: "pi", label: "pi", models: null }] };
    await loadDelegateCatalog(async () => unverifiedOptions, async () => ({ backends: BACKENDS }));
    const unverified = html(() => rows.ModelRow({ field: gonePart, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(unverified, /<option value="zai\/gone"[^>]*selected[^>]*>zai\/gone — not verified<\/option>/);
    // While the list is not loaded yet: "Checking…" (today's Profiles empty option).
    await loadDelegateCatalog(async () => undefined as never, async () => ({ backends: BACKENDS }));
    const emptyForm = createForm({ ...spec, read: async () => ({ values: { [W]: { w: { backend: "pi", model: "", effort: "" } } } as never }) }, TRANSPORT, plainCells);
    await emptyForm.load();
    const emptyPart = emptyForm.part(W, WORK_PART);
    const checking = html(() => rows.ModelRow({ field: emptyPart, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(checking, /<option value(?:=""|\s)selected disabled>Checking…<\/option>/);
    await loadDelegateCatalog(async () => OPTIONS, async () => ({ backends: BACKENDS }));
    const ready = html(() => rows.ModelRow({ field: emptyPart, copy: { picker: "worker", words: WORKER_WORDS } }));
    assert.match(ready, /<option value(?:=""|\s)selected disabled>Choose a model<\/option>/);
  });

  test("the ref shape over a part holds the model and its effort: today's Profiles words, out-of-list saved value kept, effort rule", async () => {
    const { form, state, chat } = await helpersForm({ chat: { model: null, thinking: null } });
    const out = html(() => rows.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    assert.match(out, /<fieldset class="field picker row-model" data-item="profiles\.helpers#chat-model"/);
    assert.match(out, /<legend class="field-label">This chat model<\/legend>/);
    // First option: today's Profiles words, not the kit's "pi's default".
    assert.match(out, /<option value(?:=""|\s)selected>Keeps the chat's own model<\/option>/);
    // A Claude Code model reads "<name> · Claude Code".
    assert.match(out, /<option value="claude-code-cli\/claude-sonnet-5-5"[^>]*>Sonnet 5\.5 · Claude Code<\/option>/);
    // The effort select: its plain-data label, "Its default" first, disabled until a model is chosen.
    assert.match(out, /<label class="field-label" for="setting-profiles\.helpers#chat-model-effort">This chat effort<\/label>/);
    const effortTag = /<select[^>]*id="setting-profiles\.helpers#chat-model-effort"[^>]*>/.exec(out)?.[0] ?? "";
    assert.match(effortTag, /\sdisabled/);
    assert.match(out, /<option value="default" selected>Its default<\/option>/);
    assert.doesNotMatch(out, /pi&#39;s default|pi's default/, "the kit's own ref words are replaced by the plain data");

    // With a model saved: the effort select is on, shows the model's thinking levels and the saved effort.
    chat.pick({ model: "claude-code-cli/claude-sonnet-5-5", thinking: "high" });
    const on = html(() => rows.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    const onTag = /<select[^>]*id="setting-profiles\.helpers#chat-model-effort"[^>]*>/.exec(on)?.[0] ?? "";
    assert.doesNotMatch(onTag, /\sdisabled/);
    assert.match(on, /<option value="high" selected>high<\/option>/);
    assert.match(on, /<option value="max">max<\/option>/, "the chosen model's own thinking levels");
    assert.doesNotMatch(on, /<option value="minimal"/, "not the whole ladder when the model takes fewer levels");

    // A model change left the effort unset (""): "Choose", selected and disabled, today's Profiles words.
    chat.pick({ model: "claude-code-cli/claude-sonnet-5-5", thinking: "" });
    const unset = html(() => rows.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    assert.match(unset, /<option value(?:=""|\s)selected disabled>Choose<\/option>/);
    assert.doesNotMatch(unset, /<option value="default" selected>/);

    // Out-of-list saved value kept: shown, selected and labelled like today's Profiles (refLabel).
    chat.pick({ model: "fireworks/accounts/fireworks/routers/glm-5p3-flash-us", thinking: null });
    const kept = html(() => rows.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    assert.match(kept, /<option value="fireworks\/accounts\/fireworks\/routers\/glm-5p3-flash-us"[^>]*selected[^>]*>GLM 5\.3 Flash \(US\) · Fireworks<\/option>/);

    // The model change's effort rule (today's SubagentProfilesSettings.tsx:346-350): a level the new model takes is
    // kept; one it doesn't take goes to ""; an unknown model's levels keep it; clearing the model clears the effort.
    assert.equal(rows.nextChatEffort("claude-code-cli/claude-sonnet-5-5", "high", ["low", "high"]), "high");
    assert.equal(rows.nextChatEffort("zai/glm-4.6", "high", ["off"]), "");
    assert.equal(rows.nextChatEffort("gone/model-x", "high", undefined), "high");
    assert.equal(rows.nextChatEffort("", "high", undefined), null);
    assert.equal(rows.nextChatEffort("claude-code-cli/claude-sonnet-5-5", null, ["low", "high"]), null);
    assert.equal(rows.nextChatEffort("claude-code-cli/claude-sonnet-5-5", "", ["low", "high"]), "");

    // The pick goes into the composite's draft; an unknown model's effort offers pi's whole thinking ladder.
    chat.pick({ model: "gone/model-x", thinking: "high" });
    assert.deepEqual(chat.value(), { model: "gone/model-x", thinking: "high" });
    assert.deepEqual(state.doc.chat, { model: null, thinking: null }, "nothing written before the save");
    const unknown = html(() => rows.ModelRow({ field: chat, copy: { picker: "ref", words: REF_WORDS } }));
    assert.match(unknown, /<option value="minimal">minimal<\/option>/, "an unknown model keeps pi's whole thinking ladder");
    assert.match(unknown, /<option value="high" selected>high<\/option>/);
    assert.deepEqual(await form.save(), { status: "saved", notes: [] });
    assert.deepEqual(state.doc.chat, { model: "gone/model-x", thinking: "high" }, "the save wrote the composite with the part's pick");
    chat.pick({ model: null, thinking: null });
    assert.deepEqual(chat.value(), { model: null, thinking: null }, "back to keeping the chat's own model, effort its default");
  });
});
