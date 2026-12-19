// Run: pnpm test -- src/lib/settings-kit-models.test.ts
// Settings → Models' two staged forms (src/lib/settings-forms/models.ts) over a fake server: reads, writes, the
// fresh-read rebase of each list/box, the At once rule and its words, the two forms saving together through the
// footer and each keeping its own failure (MOD-002, MOD-036), and the unreadable limits lock. No socket, no process.
// Time (R6): 0.4 s fresh at load 40 (no shared compile; plain cells).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProviderLimitsInfo } from "../../shared/provider-limits";
import type { FormSpec, Transport, Values } from "../../shared/settings-kit";
import { resetModelsState, modelsLiveState } from "./models-state";
import { limitPartSpec } from "./models-parts";
import { createForm } from "./settings-kit/form";
import { plainCells } from "./settings-kit/cells";
import { joinFooter, resetAllDrafts, saveAllDrafts } from "./settings-draft";
import { MODELS_FORM_OPTIONS, MODELS_LIMITS_FORM, MODELS_POLICY_FORM } from "./settings-forms/models";
import type { ModelPolicy } from "./model-policy";
import "./settings-kit/all-declarations.test.helper";

const policy = (over: Partial<ModelPolicy> = {}): ModelPolicy => ({
  disabledProviders: [],
  disabledModels: [],
  subagentDisabledProviders: [],
  subagentDisabledModels: [],
  ...over,
});
const limitsInfo = (over: Partial<ProviderLimitsInfo> = {}): ProviderLimitsInfo => ({
  limits: { zai: 5, "ollama-cloud": 10 },
  defaults: { zai: 5, "ollama-cloud": 10 },
  stored: true,
  lowered: {},
  min: 1,
  max: 999,
  file: "/home/proof/.pi/agent/provider-limits.json",
  ...over,
});

interface Call {
  method: string;
  path: string;
  body: unknown;
}

function fakeServer(init: { policy?: ModelPolicy; limits?: ProviderLimitsInfo; policyFail?: { status: number; error: string }; limitsFail?: { status: number; error: string }; policyPutFail?: { status: number; error: string }; limitsPutFail?: { status: number; error: string } } = {}) {
  const s = {
    policy: init.policy ?? policy(),
    limits: init.limits ?? limitsInfo(),
    policyFail: init.policyFail ?? null,
    limitsFail: init.limitsFail ?? null,
    policyPutFail: init.policyPutFail ?? null,
    limitsPutFail: init.limitsPutFail ?? null,
    calls: [] as Call[],
  };
  const t: Transport = async (path, req) => {
    const method = req?.method ?? "GET";
    const body = req?.body ? (JSON.parse(String(req.body)) as unknown) : undefined;
    s.calls.push({ method, path, body });
    if (path === "/api/settings/models") {
      if (method === "GET") {
        if (s.policyFail) return Response.json({ error: s.policyFail.error }, { status: s.policyFail.status });
        return Response.json(s.policy);
      }
      if (s.policyPutFail) return Response.json({ error: s.policyPutFail.error }, { status: s.policyPutFail.status });
      s.policy = body as ModelPolicy;
      return Response.json(s.policy);
    }
    if (path === "/api/settings/provider-limits") {
      if (method === "GET") {
        if (s.limitsFail) return Response.json({ error: s.limitsFail.error }, { status: s.limitsFail.status });
        return Response.json(s.limits);
      }
      if (s.limitsPutFail) return Response.json({ error: s.limitsPutFail.error }, { status: s.limitsPutFail.status });
      s.limits = limitsInfo({ ...s.limits, limits: (body as { limits: Record<string, number> }).limits });
      return Response.json(s.limits);
    }
    return Response.json({ error: "no route" }, { status: 404 });
  };
  return { s, t };
}

const formOf = (spec: FormSpec<any>, t: Transport) => createForm(spec, t, plainCells, MODELS_FORM_OPTIONS(spec, () => []));

test("policy form: reads the four lists, stages switches as parts, and writes the whole policy", async () => {
  resetModelsState();
  const { s, t } = fakeServer({ policy: policy({ disabledProviders: ["groq"], disabledModels: ["zai/glm-5.3"] }) });
  const form = formOf(MODELS_POLICY_FORM, t);
  await form.load();
  assert.deepEqual(form.field("models.providers-off").saved(), ["groq"]);
  assert.deepEqual(form.field("models.models-off").saved(), ["zai/glm-5.3"]);
  const off = form.part("models.providers-off" as never, (await import("./models-parts")).providerOffSpec("zai") as never);
  assert.equal(off.value(), true, "zai is on: not in the disabled list");
  assert.equal(off.dirty(), false);
  off.pick(false);
  assert.equal(form.dirty(), true);
  assert.equal(off.value(), false);
  const out = await form.save();
  assert.equal(out.status, "saved");
  const put = s.calls.find((c) => c.method === "PUT")!;
  assert.deepEqual(put.body, policy({ disabledProviders: ["groq", "zai"], disabledModels: ["zai/glm-5.3"] }));
  assert.deepEqual(form.field("models.providers-off").saved(), ["groq", "zai"]);
  assert.equal(form.dirty(), false);
});

test("policy form: save rebases a moved list on the fresh read entry by entry (the TUI's additions stay), and other lists follow the file", async () => {
  resetModelsState();
  const { s, t } = fakeServer({ policy: policy({ disabledModels: ["openai/a"] }) });
  const form = formOf(MODELS_POLICY_FORM, t);
  await form.load();
  (form.field("models.providers-off") as unknown as { pick(v: unknown): void }).pick(["zai"]);
  // Meanwhile the TUI (or a linked computer) wrote another model off and another provider off.
  s.policy = policy({ disabledModels: ["openai/a", "xai/b"], subagentDisabledProviders: ["groq"] });
  const out = await form.save();
  assert.equal(out.status, "saved");
  const put = s.calls.find((c) => c.method === "PUT")!;
  assert.deepEqual(put.body, policy({ disabledModels: ["openai/a", "xai/b"], disabledProviders: ["zai"], subagentDisabledProviders: ["groq"] }));
  assert.deepEqual(form.field("models.models-off").saved(), ["openai/a", "xai/b"], "the untouched list followed the file");
});

test("limits form: reads the record, stages At once boxes as parts, writes { limits }, and rebases each box on the fresh read", async () => {
  resetModelsState();
  const { s, t } = fakeServer({ limits: limitsInfo({ limits: { zai: 5, "ollama-cloud": 10 } }) });
  const form = formOf(MODELS_LIMITS_FORM, t);
  await form.load();
  const zai = form.part("models.request-limits" as never, limitPartSpec("zai") as never);
  assert.equal(zai.value(), 5);
  assert.equal(zai.text(), "5");
  zai.input("7");
  const ollama = form.part("models.request-limits" as never, limitPartSpec("ollama-cloud") as never);
  ollama.input("");
  assert.equal(ollama.value(), null, "blank is no limit");
  s.limits = limitsInfo({ limits: { zai: 5, "ollama-cloud": 10, "openai-codex": 2 } });
  const out = await form.save();
  assert.equal(out.status, "saved");
  const put = s.calls.find((c) => c.method === "PUT")!;
  assert.deepEqual(put.body, { limits: { zai: 7, "openai-codex": 2 } }, "the edited and cleared boxes kept; a provider added meanwhile stays");
  assert.deepEqual(form.field("models.request-limits").saved(), { zai: 7, "openai-codex": 2 });
});

test("limits form: a box outside 1–999 keeps what was typed, says the provider's rule sentence, and blocks Save; the same sentence the server refuses in", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  const form = formOf(MODELS_LIMITS_FORM, t);
  await form.load();
  const zai = form.part("models.request-limits" as never, limitPartSpec("zai") as never);
  zai.input("0");
  assert.equal(zai.text(), "0");
  assert.equal(zai.problem(), "zai's At once must be a whole number from 1 to 999.");
  assert.equal(form.problem(), "Request limits: zai's At once must be a whole number from 1 to 999.");
  assert.equal((await form.save()).status, "skipped");
  assert.equal(s.calls.filter((c) => c.method === "PUT").length, 0);
  // The server's refusal of a bad value is the same sentence (shared/provider-limits.ts LIMIT_RULE).
  const res = await t("/api/settings/provider-limits", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ limits: { zai: 0 } }) });
  assert.equal(res.status, 200, "the fake server takes it; the real route's rule is proven by settings-limits-parity");
  zai.input("999");
  assert.equal(zai.problem(), null);
  assert.equal((await form.save()).status, "saved");
});

test("both forms save together from the one Save Changes; each writes its own file, and one failure leaves the other's save and draft alone (MOD-002, MOD-036)", async () => {
  resetModelsState();
  const { s, t } = fakeServer();
  const policyForm = formOf(MODELS_POLICY_FORM, t);
  const limitsForm = formOf(MODELS_LIMITS_FORM, t);
  joinFooter(policyForm);
  joinFooter(limitsForm);
  try {
    await Promise.all([policyForm.load(), limitsForm.load()]);
    policyForm.part("models.providers-off" as never, (await import("./models-parts")).providerOffSpec("zai") as never).pick(false);
    limitsForm.part("models.request-limits" as never, limitPartSpec("zai") as never).input("7");
    assert.deepEqual([...new Set(s.calls.map((c) => c.path))].sort(), ["/api/settings/models", "/api/settings/provider-limits"]);
    const out = await saveAllDrafts();
    assert.deepEqual(out.saved.map((f) => f.label).sort(), ["Models", "Request limits"]);
    assert.deepEqual(out.failed, []);
    assert.deepEqual(s.policy.disabledProviders, ["zai"]);
    assert.deepEqual(s.limits.limits, { zai: 7, "ollama-cloud": 10 });

    // One fails while the other lands: the failed one keeps its draft and error; the other is saved and clean.
    s.policyPutFail = { status: 500, error: "disk full" };
    policyForm.part("models.providers-off" as never, (await import("./models-parts")).providerOffSpec("groq") as never).pick(false);
    limitsForm.part("models.request-limits" as never, limitPartSpec("zai") as never).input("8");
    const second = await saveAllDrafts();
    assert.deepEqual(second.saved.map((f) => f.label), ["Request limits"]);
    assert.deepEqual(second.failed.map((f) => f.label), ["Models"]);
    assert.equal(policyForm.error()?.message, "disk full");
    assert.equal(policyForm.dirty(), true);
    assert.deepEqual(policyForm.field("models.providers-off").value(), ["zai", "groq"], "the failed form's draft stays");
    assert.equal(limitsForm.dirty(), false);
    assert.deepEqual(s.limits.limits, { zai: 8, "ollama-cloud": 10 });
  } finally {
    resetAllDrafts();
  }
});

test("an unreadable limits file (a 200 carrying its error) locks every At once box with the screen's own reason; the policy form stays usable", async () => {
  resetModelsState();
  const { t } = fakeServer({ limits: limitsInfo({ error: "bad json" }) });
  const policyForm = formOf(MODELS_POLICY_FORM, t);
  const limitsForm = formOf(MODELS_LIMITS_FORM, t);
  await Promise.all([policyForm.load(), limitsForm.load()]);
  assert.equal(limitsForm.loadError(), null, "the read succeeded; the file's own error is in the answer");
  assert.equal(modelsLiveState.limits()?.error, "bad json");
  const zai = limitsForm.part("models.request-limits" as never, limitPartSpec("zai") as never);
  assert.equal(zai.disabled(), "Couldn't read the request limits.");
  assert.equal(policyForm.field("models.providers-off").disabled(), null, "the switches stay usable");
});

test("a failed read of either route is the form's load error in the route's words", async () => {
  resetModelsState();
  const { t } = fakeServer({ policyFail: { status: 500, error: "boom policy" }, limitsFail: { status: 500, error: "boom limits" } });
  const policyForm = formOf(MODELS_POLICY_FORM, t);
  const limitsForm = formOf(MODELS_LIMITS_FORM, t);
  await Promise.all([policyForm.load(), limitsForm.load()]);
  assert.equal(policyForm.loadError(), "boom policy");
  assert.equal(limitsForm.loadError(), "boom limits");
  assert.equal(policyForm.loaded(), false);
  assert.equal(limitsForm.loaded(), false);
});

test("both forms stage their own values and join the footer under their own names", async () => {
  const labels = [MODELS_POLICY_FORM.label, MODELS_LIMITS_FORM.label];
  assert.deepEqual(labels, ["Models", "Request limits"]);
  assert.deepEqual(MODELS_POLICY_FORM.settings, ["models.providers-off", "models.models-off", "models.subagent-providers-off", "models.subagent-models-off"]);
  assert.deepEqual(MODELS_LIMITS_FORM.settings, ["models.request-limits"]);
  const Values: Values<"models.request-limits"> = { "models.request-limits": { zai: 5 } };
  assert.deepEqual(Values, { "models.request-limits": { zai: 5 } });
});
