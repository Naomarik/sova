// Fireworks models named in lists (§app.fireworks-provider/names): by name, in name order, never two alike; and the
// places that label a bare ref.
import assert from "node:assert/strict";
import { namedModel } from "../../shared/fireworks";
import { test } from "node:test";
import type { ModelInfo } from "../../shared/protocol";
import { modelSelectOptions } from "./delegate-form";
import { modelSummaryLine } from "./effort";
import { compactModel, modelLabel } from "./format";
import { inListOrder, listNames, matchesWords, refLabels } from "./model-names";
import { pickerGroups, pickerModelName, providerLabel } from "./model-picker";
import { footprintModel } from "./subagent-editor";

const US = "fireworks/accounts/fireworks/routers/glm-5p3-flash-us";
const A = "fireworks/accounts/fireworks/models/glm-5p3";
const B = "fireworks/accounts/fireworks/routers/glm-5p3";
const C = "fireworks/accounts/other/models/glm-5p3";
const info = (ref: string): ModelInfo => ({ ref, provider: ref.slice(0, ref.indexOf("/")), id: ref.slice(ref.indexOf("/") + 1), favorite: false, thinkingLevels: ["off"], name: namedModel(ref) === ref ? undefined : namedModel(ref) });

test("every label of a bare Fireworks ref or id is its name, with no part of the id left in it", () => {
  for (const id of [US, US.slice("fireworks/".length)])
    for (const said of [modelLabel(id), compactModel(id), footprintModel(id), namedModel(id)]) assert.equal(said, "GLM 5.3 Flash (US)", id);
  assert.equal(modelLabel(US, "accounts/fireworks/models/glm-5p3-flash"), "GLM 5.3 Flash (US)", "the version asked for, though the base model answered");
  assert.equal(modelSummaryLine(US, "high"), "GLM 5.3 Flash (US) · Fireworks · high");
  assert.equal(modelLabel("zai/glm-5.3"), "glm-5.3", "another provider's as before");
});

test("models that share a name each show the part of the id that differs; a name of its own shows alone", () => {
  const two = listNames([A, B, US, A]);
  assert.equal(two(A), "GLM 5.3 · models/glm-5p3");
  assert.equal(two(B), "GLM 5.3 · routers/glm-5p3");
  assert.equal(two(US), "GLM 5.3 Flash (US)");
  const three = listNames([A, B, C]);
  assert.equal(new Set([A, B, C].map(three)).size, 3, "two accounts with the same kind and id");
  assert.equal(two("zai/glm-5.3"), null);
});

test("an entry the user wrote in models.json under an id of its own goes by the name they gave it", () => {
  const mine = { ref: "fireworks/my-glm", name: "GLM 5.3" };
  assert.equal(listNames([mine])(mine.ref), "GLM 5.3");
  assert.equal(listNames([mine, A])(mine.ref), "GLM 5.3 · my-glm", "told apart from Fireworks' own of that name");
  assert.equal(listNames([{ ref: mine.ref }])(mine.ref), null, "no name given: its id, as before");
  assert.equal(refLabels([mine, mine.ref])(mine.ref), "GLM 5.3 · Fireworks");
});

test("a select over every provider says the name and Fireworks, and other refs as they are", () => {
  const word = refLabels([US, "zai/glm-5.3"]);
  assert.equal(word(US), "GLM 5.3 Flash (US) · Fireworks");
  assert.equal(word("zai/glm-5.3"), "zai/glm-5.3");
  const options = modelSelectOptions({ backends: [{ id: "pi", label: "pi", models: [{ id: US, name: US, efforts: ["high"] }] }] } as never, { backend: "pi", model: A, effort: "high" } as never);
  assert.deepEqual(options.map((o) => [o.value, o.label, o.title]), [[A, "GLM 5.3 · Fireworks — not offered", A], [US, "GLM 5.3 Flash (US) · Fireworks", US]], "the stored pick that is gone keeps its name too");
});

test("the picker: Fireworks by name, its models in name order and found by name or id; others by id as before", () => {
  const kimi = "fireworks/accounts/fireworks/models/kimi-k3";
  const list = [info(kimi), info(US), info(A), info("zai/glm-5.3"), info("zai/glm-4.7")];
  assert.equal(providerLabel("fireworks"), "Fireworks");
  const step = pickerGroups(list, { kind: "provider", provider: "fireworks" }, "", null)[0]!.items;
  assert.deepEqual(step.map((i) => i.kind === "model" && i.model.ref), [A, US, kimi]);
  const found = (q: string) => pickerGroups(list, { kind: "providers" }, q, null).flatMap((g) => g.items.map((i) => (i.kind === "model" ? i.model.ref : "")));
  assert.deepEqual(found("flash (us)"), [US]);
  assert.deepEqual(found("5p3-flash"), [US]);
  assert.deepEqual(found("glm"), [A, US, "zai/glm-4.7", "zai/glm-5.3"]);
  assert.equal(listNames(list)(US), "GLM 5.3 Flash (US)");
  assert.equal(listNames(list)("zai/glm-5.3"), null);
  assert.equal(pickerModelName(info(US)), null, "no id beside the name");
  assert.equal(matchesWords({ ref: US }, ["glm", "nope"]), false);
  assert.ok(inListOrder(info("zai/a"), info("zai/b")) < 0);
});
