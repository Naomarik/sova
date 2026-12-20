// Item 69: one picker over a model setting and its thinking sibling (`PageItem.modelThinking`, change 66): the
// screen's MODEL_THINKING_DRAWER draws the Model select (runnable models that can run the Overseer, grouped by
// provider, pi's default first, an unlisted stored model "(not available)") and the Thinking select ("Model default"
// plus the chosen model's levels, off when the model takes one level or none; a model change clears an unsupported
// level), writing each through its own field binding. R1 checks both marks and OVR-016/017's quoted words.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { FormRead, FormSpec, Page, Transport, Values, WriteAnswer } from "../../shared/settings-kit";
import type { ModelInfo } from "../../shared/protocol";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { beforeReadProblems, changedRowProblems, elementsOf, loadR1Screen, readingLineProblems, readingRowProblems, rowNameProblems, saysQuote, savingControlProblems, stillBusyRows, textsOfMark, unreadProblems } from "./settings-kit/r1.test.helper";
import { loadModels } from "./models";
import "./settings-kit/all-declarations.test.helper";
import { createTestDom, createUniversalCompiler, findAll, fireBubble, installTestDom, makeNode } from "./test-dom-shim.test.helper";

const { renderToString } = await import("solid-js/web");
const html = (f: () => unknown) =>
  renderToString(f as never)
    .replace(/ data-hk="[^"]*"/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");

const MODELS: ModelInfo[] = [
  { ref: "openai/gpt-5.2", provider: "openai", id: "gpt-5.2", favorite: false, thinkingLevels: ["off", "low", "medium", "high"] },
  { ref: "openai/o-mini", provider: "openai", id: "o-mini", favorite: false, thinkingLevels: ["off"] },
  { ref: "zai/glm-5.3", provider: "zai", id: "glm-5.3", favorite: false, thinkingLevels: ["off", "low", "high"] },
  { ref: "antigravity-cli/agy-1", provider: "antigravity-cli", id: "agy-1", favorite: false, thinkingLevels: ["off"] },
];
await loadModels(async () => MODELS);

const fixture = new URL("./settings-kit/model-thinking-fixture.test.helper.tsx", import.meta.url);
const mt = await loadR1Screen("overseer", { component: fixture, words: "MT_WORDS", rowDrawers: "MT_DRAWERS" });

const HINT = "Applies when the Overseer is idle. It never changes the model new sessions start with.";
const PAGE = {
  screen: "overseer",
  sections: [{ id: "model", title: "Model", items: [{ modelThinking: { model: "overseer.model", thinking: "overseer.thinking", copy: { hint: HINT } } }] }],
} as unknown as Page<"overseer">;

/** A staged form over the two settings, memory transport over plain cells. */
function mtForm(stored: { model: string | null; thinking: string | null }) {
  const s = { values: { "overseer.model": stored.model, "overseer.thinking": stored.thinking } as Record<string, unknown>, puts: [] as string[] };
  const t: Transport = async (path, init) => {
    if (init?.method) {
      s.values = JSON.parse(String(init.body));
      s.puts.push(`${path} ${JSON.stringify(s.values)}`);
    }
    return Response.json({ settings: s.values, file: "overseer.json" });
  };
  const read = async (): Promise<FormRead<"overseer.model" | "overseer.thinking">> => ({
    values: { "overseer.model": s.values["overseer.model"], "overseer.thinking": s.values["overseer.thinking"] } as never,
  });
  const spec: FormSpec<"overseer.model" | "overseer.thinking"> = {
    screen: "overseer",
    label: "Overseer",
    save: "staged",
    settings: ["overseer.model", "overseer.thinking"],
    read,
    write: async (_t, next): Promise<WriteAnswer<"overseer.model" | "overseer.thinking">> => {
      s.values = { ...(next as Record<string, unknown>) };
      return { ok: true, read: { values: next as Values<"overseer.model" | "overseer.thinking"> } };
    },
  };
  return { s, spec };
}

const selectOf = (out: string, id: string): string => (/<select\b[^>]*>/.exec(out) ?? [""])[0];

test("item 69: PageView routes a modelThinking item to rowDrawers.modelThinking; missing throws naming the prop and the model setting", async () => {
  const { spec } = mtForm({ model: "openai/gpt-5.2", thinking: "high" });
  const form = createForm(spec, (async () => Response.json({})) as never, plainCells);
  await form.load();
  assert.throws(
    () => html(() => mt.PageView({ page: PAGE, forms: [form], words: mt.words })),
    /PageView needs rowDrawers\.modelThinking for overseer\.model/,
    "no silent fallback: the missing drawer names the prop and the model setting",
  );
  const out = html(() => mt.PageView({ page: PAGE, forms: [form], words: mt.words, rowDrawers: mt.rowDrawers }));
  // Both settings' marks are drawn; their labels are the declarations'; the runnable models, grouped, no antigravity.
  assert.match(out, /data-item="overseer\.model"/);
  assert.match(out, /data-item="overseer\.thinking"/);
  assert.match(out, /<label class="field-label" for="setting-overseer\.model">Model<\/label>/);
  assert.match(out, /<label class="field-label" for="setting-overseer\.thinking">Thinking<\/label>/);
  const mEl = elementsOf(out, "overseer.model")[0]!;
  const tEl = elementsOf(out, "overseer.thinking")[0]!;
  assert.match(mEl, /<option value>pi's default<\/option>/, "pi's default is the first model option");
  assert.match(mEl, /<optgroup label="openai">/);
  assert.match(mEl, /<optgroup label="zai">/);
  assert.match(mEl, /<option value="openai\/gpt-5\.2" selected title="openai\/gpt-5\.2">openai\/gpt-5\.2<\/option>/);
  assert.doesNotMatch(out, /antigravity|agy-1/, "models that can't run the Overseer are not offered");
  assert.match(tEl, /<option value>Model default<\/option>/, "Model default is the first thinking option");
  assert.match(tEl, /<option value="high" selected>high<\/option>/, "the stored level is selected");
  // The hint is the row's line under the model mark (OVR-018).
  assert.match(out, new RegExp(`data-item="overseer\\.model#applies"[\\s\\S]*?${HINT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  // R1's quote check for OVR-016 and OVR-017: every quoted word is inside its setting's mark.
  const parity = JSON.parse(readFileSync(new URL("../../shared/settings/parity/overseer.json", import.meta.url), "utf8")) as { items: Record<string, { text: string; to: string }> };
  for (const id of ["OVR-016", "OVR-017"] as const) {
    const it = parity.items[id]!;
    const texts = textsOfMark(it.to, out, []);
    const words = [...it.text.split(" — ")[0]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!).filter((q) => q !== "<name> (not available)");
    assert.ok(words.length > 0, `${id} quotes something`);
    for (const q of words) assert.ok(saysQuote(q, texts), `${id}: the quote "${q}" is found inside ${it.to}`);
  }
});

test("item 69: a stored model the list doesn't hold is shown (not available) and selected; a one-level model leaves Thinking off reading Model default", async () => {
  const gone = mtForm({ model: "gone/model-x", thinking: null });
  const gForm = createForm(gone.spec, (async () => Response.json({})) as never, plainCells);
  await gForm.load();
  const out = html(() => mt.PageView({ page: PAGE, forms: [gForm], words: mt.words, rowDrawers: mt.rowDrawers }));
  const mEl = elementsOf(out, "overseer.model")[0]!;
  assert.match(mEl, /<option value="gone\/model-x" selected title="gone\/model-x">gone\/model-x \(not available\)<\/option>/, "the unlisted stored model stays listed and selected");
  const tEl = elementsOf(out, "overseer.thinking")[0]!;
  assert.match(tEl, /<option value selected>Model default<\/option>/, "no model chosen (or one with no levels) reads Model default");
  assert.match(selectOf(tEl, "overseer.thinking"), /\sdisabled/, "Thinking is off when the model takes no levels");
  assert.match(selectOf(tEl, "overseer.thinking"), /aria-disabled="true"/);
  // A stored model with one level (openai/o-mini): Thinking is off too.
  const mini = mtForm({ model: "openai/o-mini", thinking: null });
  const miniForm = createForm(mini.spec, (async () => Response.json({})) as never, plainCells);
  await miniForm.load();
  const miniOut = html(() => mt.PageView({ page: PAGE, forms: [miniForm], words: mt.words, rowDrawers: mt.rowDrawers }));
  assert.match(selectOf(elementsOf(miniOut, "overseer.thinking")[0]!, "overseer.thinking"), /\sdisabled/, "Thinking is off when the model takes one level");
  // A model with levels: Thinking is on.
  assert.doesNotMatch(selectOf(elementsOf(out, "overseer.model")[0]!, "overseer.model"), /disabled/, "the model select stays usable");
});

function mountFixture() {
  const doc = createTestDom();
  const restore = installTestDom(doc);
  const compiler = createUniversalCompiler(process.cwd());
  const fixtureUrl = compiler.compile(new URL("./settings-kit/model-thinking-fixture.test.helper.tsx", import.meta.url).pathname);
  const fixture = import(fixtureUrl);
  const shim = import(compiler.shimUrl);
  const root = makeNode(doc, "root");
  doc.setRoot(root);
  return Promise.all([fixture, shim]).then(([fx, sh]) => ({
    doc,
    root,
    fixture: fx,
    shim: sh,
    cleanup: () => {
      restore();
      compiler.dispose();
    },
  }));
}

test("item 69: changing the model clears an unsupported thinking level through its own field; a supported level stays; picking writes each field only, nothing saved", async () => {
  const fx = await mountFixture();
  const { root, fixture, shim, cleanup } = fx;
  try {
    const { s, spec } = mtForm({ model: "openai/gpt-5.2", thinking: "medium" });
    const form = createForm(spec, (async () => Response.json({})) as never, plainCells);
    await form.load();
    const modelF = form.field("overseer.model");
    const thinkingF = form.field("overseer.thinking");
    const dispose = shim.render(() => fixture.ModelThinkingMount({ model: modelF, thinking: thinkingF, copy: { hint: HINT } }), root);
    await new Promise((r) => setTimeout(r, 0));
    const selects = findAll(root, (n) => n.kind === "el" && n.tag === "select");
    assert.equal(selects.length, 2, "one model select and one thinking select");
    const [modelSel, thinkingSel] = selects as [typeof selects[0], typeof selects[0]];
    // The stored choices are drawn selected (the optgroup options' selected prop; the shim's select.value covers
    // direct options only).
    const selected = (value: string) => findAll(root, (n) => n.kind === "el" && n.tag === "option" && n.props?.value === value)[0]?.props?.selected;
    assert.equal(selected("openai/gpt-5.2"), true, "the stored model option is selected");
    assert.equal(selected("medium"), true, "the stored thinking level option is selected");
    // Switch to zai/glm-5.3 (levels off, low, high; no medium): the model picks and the unsupported level clears to null.
    modelSel!.value = "zai/glm-5.3";
    fireBubble(modelSel!, ["onChange"], { type: "change" });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(modelF.value(), "zai/glm-5.3", "the model picks through its field binding");
    assert.equal(thinkingF.value(), null, "the unsupported thinking level clears to Model default");
    assert.ok(modelF.dirty() && thinkingF.dirty(), "staged: both edits wait for Save");
    assert.deepEqual(s.values, { "overseer.model": "openai/gpt-5.2", "overseer.thinking": "medium" }, "nothing is written before Save");
    // Pick a level through the thinking field, then switch to a model that takes it: the level stays.
    thinkingSel!.value = "high";
    fireBubble(thinkingSel!, ["onChange"], { type: "change" });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(thinkingF.value(), "high");
    modelSel!.value = "openai/gpt-5.2";
    fireBubble(modelSel!, ["onChange"], { type: "change" });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(modelF.value(), "openai/gpt-5.2");
    assert.equal(thinkingF.value(), "high", "a level the new model takes stays");
    // Pick "" (Model default) through the thinking field: null.
    thinkingSel!.value = "";
    fireBubble(thinkingSel!, ["onChange"], { type: "change" });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(thinkingF.value(), null, "Model default picks null");
    assert.equal(form.error(), null);
    dispose();
  } finally {
    cleanup();
  }
});

test("item 69: the model-thinking row passes R1's row checks for both settings (reading, read, changed, saving)", async () => {
  const { s, spec } = mtForm({ model: "openai/gpt-5.2", thinking: "medium" });
  const t: Transport = async (path, init) => {
    if (init?.method) return new Promise<Response>(() => {});
    return Response.json({ settings: s.values, file: "overseer.json" });
  };
  // Reading: both marked halves busy, both selects off and naming the page's reading line; nothing red.
  const unread = createForm(spec, t, plainCells);
  const readingOut = html(() => mt.PageView({ page: PAGE, forms: [unread], words: mt.words, rowDrawers: mt.rowDrawers }));
  assert.deepEqual(readingRowProblems(readingOut, [unread]), [], "both halves are aria-busy while reading");
  assert.deepEqual(beforeReadProblems(readingOut), [], "both selects are off before the read");
  assert.deepEqual(readingLineProblems(readingOut, "settings-overseer-not-read"), [], "both off selects name the page's reading line");
  assert.deepEqual(unreadProblems(readingOut), [], "no problem or aria-invalid while reading");
  // Read: names are the declarations' labels, nothing busy, nothing red.
  const form = createForm(spec, t, plainCells);
  await form.load();
  const readOut = html(() => mt.PageView({ page: PAGE, forms: [form], words: mt.words, rowDrawers: mt.rowDrawers }));
  assert.deepEqual(rowNameProblems(readOut, [form]), [], "each marked half is named by its declaration's label");
  assert.deepEqual(stillBusyRows(readOut, [form]), [], "nothing busy once read");
  assert.deepEqual(unreadProblems(readOut), [], "nothing red when read");
  // Changed (a thinking pick): the thinking half says Changed and its control names the plain word.
  form.field("overseer.thinking").pick("low");
  const changedOut = html(() => mt.PageView({ page: PAGE, forms: [form], words: mt.words, rowDrawers: mt.rowDrawers }));
  const changed = changedRowProblems(changedOut, [form]);
  assert.deepEqual(changed.problems, [], "the changed thinking half draws Changed and its control names it");
  assert.equal(changed.checked, 1, "one changed row checked");
  // Saving: both selects are aria-disabled (no native disabled) while the form saves.
  const hang: FormSpec<"overseer.model" | "overseer.thinking"> = { ...spec, write: () => new Promise<WriteAnswer<"overseer.model" | "overseer.thinking">>(() => {}) };
  const hung = createForm(hang, (async () => Response.json({})) as never, plainCells);
  await hung.load();
  hung.field("overseer.model").pick("zai/glm-5.3");
  void hung.save();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hung.saving(), true, "the write hangs");
  const savingOut = html(() => mt.PageView({ page: PAGE, forms: [hung], words: mt.words, rowDrawers: mt.rowDrawers }));
  assert.deepEqual(savingControlProblems(savingOut, [hung], hung), [], "every control in both marked halves is off while the form saves");
});
