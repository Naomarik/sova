// Every sentence the page builds around a Fireworks model or the provider says its name, never the id alone
// (§app.fireworks-provider/names); another provider's reads as it did.
import assert from "node:assert/strict";
import { test } from "node:test";
import { costNotes } from "./costs";
import { failedPhrase, probeLine, suggestionLabel } from "./decision-form";
import { coordinatorChangeLine } from "./design-brief";
import { hiddenAskedLine, leftOutSentence } from "./design-ui";
import { lookbookLine } from "./lookbook-history";
import { loginName } from "./mesh";
import { loginSaved } from "./mesh-access";
import { namedIn } from "./model-names";
import { EMPTY_POLICY, modelOffLine } from "./model-policy";
import { limitsProblem } from "./provider-limits";
import { summarizerDenial } from "./summarizer-form";

const US = "fireworks/accounts/fireworks/routers/glm-5p3-flash-us";
const NAME = "GLM 5.3 Flash (US)";
const chain = { ready: true, providers: [] } as never;
const unpriced = (model: string) => costNotes({ unpriced: [{ model, tokens: 1200, why: "" }], notOnHost: null, prices: { source: "models.dev", fetchedAt: null } } as never)[0]!.text;
const designer = (ref: string) => ({ ref, name: ref, design: true, coordinator: true, vision: true, route: "tool" as const });

/** Each place, with the sentence it makes for a Fireworks ref and for another provider's. */
const places: [string, (ref: string) => string | null, fireworks: string, other: string][] = [
  ["Test Decisions: who answered", (ref) => probeLine({ ok: true, provider: "pi", model: ref, latencyMs: 400, chain }), `Answered by ${NAME} in 0.4 s.`, "Answered by zai/glm-5.3 in 0.4 s."],
  ["Test Decisions: who failed", (ref) => failedPhrase(ref, "timeout"), `${NAME} timed out`, "zai/glm-5.3 timed out"],
  ["Decisions: a suggestion", (ref) => suggestionLabel({ backend: "pi", model: ref, effort: "low" } as never, [{ id: "pi", label: "pi" }]), `Use ${NAME} (pi)`, "Use zai/glm-5.3 (pi)"],
  ["project costs: no price", unpriced, `1.2k tokens on ${NAME} have no API price, so they aren't in the total.`, "1.2k tokens on zai/glm-5.3 have no API price, so they aren't in the total."],
  ["the composer: the model is off", modelOffLine, `${NAME} is turned off in Settings → Models. Pick another model, then send this again.`, "zai/glm-5.3 is turned off in Settings → Models. Pick another model, then send this again."],
  ["Lookbook: a new design", (ref) => lookbookLine({ direction: "Minimalist", model: ref }), `Minimalist · ${NAME}`, "Minimalist · zai/glm-5.3"],
  ["alignment: who reviews, as a whole worker line", (ref) => namedIn(`pi · ${ref} · high`), `pi · ${NAME} · high`, "pi · zai/glm-5.3 · high"],
  ["alignment: who reviews, as a bare ref", namedIn, NAME, "zai/glm-5.3"],
  ["design: asked for and left out", (ref) => leftOutSentence({ section: "x", name: "X", why: "no-key", models: [ref, "b"] }), `X has no key, so ${NAME} and b aren't listed.`, "X has no key, so zai/glm-5.3 and b aren't listed."],
  ["design: asked for and not downloaded", (ref) => leftOutSentence({ section: "x", name: "X", why: "not-downloaded", models: [ref] }), `${NAME} isn't downloaded in X, so it isn't listed.`, "zai/glm-5.3 isn't downloaded in X, so it isn't listed."],
  ["design: asked for, in a provider you hid", (ref) => hiddenAskedLine([ref]), `${NAME} is in a provider you hid.`, "zai/glm-5.3 is in a provider you hid."],
  ["design: another Creative Director", (ref) => coordinatorChangeLine({ models: [designer(ref)] }, "a/b"), `This starts a new Creative Director on ${NAME}; it keeps the notes, not the conversation.`, "This starts a new Creative Director on zai/glm-5.3; it keeps the notes, not the conversation."],
  ["a model select: the provider is off", (ref) => summarizerDenial({ ...EMPTY_POLICY, disabledProviders: [ref.split("/")[0]!] }, { backend: "pi", model: ref } as never), "Fireworks is turned off in Settings → Models", "zai is turned off in Settings → Models"],
  ["At once: not a number", (ref) => limitsProblem({ [ref.split("/")[0]!]: "0" })?.split(" must")[0] ?? null, "Fireworks's At once", "zai's At once"],
  ["Mesh: a login on this device", (ref) => loginName({ key: "", store: "pi", provider: ref.split("/")[0]!, kind: "api_key" } as never), "Fireworks API key", "zai API key"],
  ["Mesh: a login switched off", (ref) => loginSaved(ref.split("/")[0]!, false, "Laptop"), "Fireworks no longer goes to Laptop.", "zai no longer goes to Laptop."],
];

for (const [place, say, fireworks, other] of places)
  test(`${place}: Fireworks by name, another provider as before`, () => {
    assert.equal(say(US), fireworks);
    assert.equal(say("zai/glm-5.3"), other);
  });

test("At once: a provider whose id ends in s reads as it did, and as the server says it", () => {
  assert.match(limitsProblem({ cerebras: "0" }) ?? "", /^cerebras's At once must/);
});
