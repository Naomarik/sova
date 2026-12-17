// Run: pnpm test -- server/fireworks-check-rules.test.ts
// What holds for one check of the Fireworks models whatever Fireworks answers (§app.fireworks-provider/access-check,
// /us-address, /failures, /key-binding): every pair of answers the two hosts can give, over a key never checked
// and one with a list; and every state of every model list. The stand-in (fireworks-stub.test.helper.ts) knows the truth.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFireworks } from "./fireworks/check";
import type { FireworksListFile } from "./fireworks/list-file";
import { createFireworksStub, FAKE_KEY_PREFIX, type ListState, model, router, STUB_MODELS, type StubAccount, type Verdict } from "./fireworks-stub.test.helper";

const VERDICTS: Verdict[] = ["usable", "runs", "region", "region-reworded", "region-elsewhere", "policy", "plan", "missing", "busy", "unpaid", "down"];
const CLEAR = new Set<Verdict>(["usable", "runs", "region", "region-reworded", "region-elsewhere", "policy", "plan", "missing"]);
const works = (v: Verdict) => v === "usable" || v === "runs";

// With a fast model's US version too, which Fireworks' refusal names ("-us-fast") and no list has shown yet.
const FAST = router("glm-5p3-fast");
const FAST_US = router("glm-5p3-us-fast");
const stub = createFireworksStub([...structuredClone(STUB_MODELS), { ...STUB_MODELS.find((m) => m.id === FAST)!, id: FAST_US, name: "GLM 5.3 Fast (US)", geo: "us", lists: [] }]);
const run = (label: string, account: StubAccount, previous: FireworksListFile | null = null, now = 1000): Promise<FireworksListFile> =>
  checkFireworks({ key: stub.account(label, account), fp: `fp-${label}`, request: (url, init) => stub.fetch(url, init), pi: [], previous, now: () => now, signal: new AbortController().signal });
const offered = (l: FireworksListFile) => l.models.filter((m) => m.state === "usable" && !m.twin).map((m) => m.id);
const strays = () => stub.strays.filter((s) => s.carriesKey);

test("any answers on the two hosts: a model is offered only where it works, a failed check changes nothing, and the key goes to the two hosts alone", async () => {
  const listed = await run("a", {});
  assert.ok(offered(listed).length > 3 && listed.checkedAt === 1000);
  let failures = 0;
  let switched = 0;
  for (const standard of VERDICTS) for (const us of VERDICTS) for (const previous of [null, listed]) {
    const what = `${standard} on the standard host, ${us} on the US one, ${previous ? "with" : "without"} a list`;
    stub.clear();
    const got = await run("a", { verdicts: { "*": { standard, us } } }, previous, 2000);
    assert.deepEqual(strays(), [], what);
    assert.ok(!JSON.stringify(got).includes(FAKE_KEY_PREFIX), what);
    // The US host is asked only after the standard host's own words for a US-only account.
    const asked = new Set(stub.requests.filter((r) => r.call === "check").map((r) => r.host));
    assert.equal(asked.has("us"), standard === "region", what);
    const said = standard === "region" ? us : standard;
    if (standard === "region" && CLEAR.has(us)) switched++;
    if (!CLEAR.has(said)) {
      failures++;
      assert.deepEqual([got.last.ok, got.last.retryAt, got.checkedAt, got.models, got.host], [false, 2000 + 3_600_000, previous?.checkedAt, previous?.models ?? [], previous?.host ?? "standard"], what);
      continue;
    }
    assert.deepEqual([got.last.ok, got.checkedAt, got.host], [true, 2000, standard === "region" ? "us" : "standard"], what);
    assert.equal(offered(got).length > 0, works(said), what);
    if (said === "missing") assert.deepEqual(got.models, [], `${what}: not found is neither offered nor named`);
    else if (!works(said)) assert.ok(got.models.length > 0 && got.models.every((m) => m.state === "refused" && m.reason), `${what}: each refused with a reason`);
  }
  assert.ok(failures > 0 && switched > 0);
});

test("one model's two versions, any answers: offered once, the standard one first, and never called refused while one has no answer", async () => {
  for (const [STANDARD, US] of [[model("glm-5p3"), router("glm-5p3-us")], [FAST, FAST_US]] as const) for (const standard of VERDICTS) for (const us of VERDICTS) {
    const what = `${STANDARD}: ${standard} for the standard version, ${us} for the US one`;
    const got = await run("a", { verdicts: { [STANDARD]: standard, [US]: us } });
    const mine = got.models.filter((m) => m.id === STANDARD || m.id === US);
    const shown = mine.filter((m) => !m.twin);
    const want = works(standard) ? [STANDARD, "usable"]
      : works(us) ? [US, "usable"]
      : !CLEAR.has(standard) ? [STANDARD, "unknown"]
      : !CLEAR.has(us) ? [US, "unknown"]
      : standard !== "missing" ? [STANDARD, "refused"]
      : us !== "missing" ? [US, "refused"]
      : undefined;
    assert.deepEqual(shown.map((m) => [m.id, m.state]), want ? [want] : [], what);
    // Still there for a chat that is on it, and marked.
    assert.equal(mine.some((m) => m.id === US && m.twin === true && m.state === "usable"), works(standard) && works(us), what);
  }
});

test("any state of any list: what the key can use doesn't change by it, but for models no other list names", async () => {
  const all = offered(await run("a", {}));
  const STATES: ListState[] = ["empty", "forbidden", "down", "garbled"];
  for (const which of ["serverless", "openai", "account", "models-dev"] as const) for (const state of STATES) {
    stub.modelsDev = which === "models-dev" ? state : "ok";
    const got = await run("a", which === "models-dev" ? {} : { lists: { [which]: state } });
    stub.modelsDev = "ok";
    assert.equal(got.last.ok, true, `${which} ${state}`);
    const others = new Set(stub.models.filter((x) => (which !== "models-dev" && x.dev) || x.lists.some((l) => l !== which)).map((x) => x.id));
    assert.deepEqual(offered(got), all.filter((id) => others.has(id)), `${which} ${state}`);
  }
  assert.deepEqual(strays(), []);
});

test("another key's list gives a check nothing: no model, no state, no address, no date", async () => {
  const a = await run("a", { us: true });
  assert.equal(a.host, "us");
  const b = await run("b", { verdicts: { "*": "down" } }, a, 5000);
  assert.deepEqual([b.fp, b.host, b.checkedAt, b.models], ["fp-b", "standard", undefined, []]);
});

test("an unpriced model is a candidate with models.dev's context window, and one only Fireworks names gets its list's", async () => {
  const got = await run("a", {});
  const context = (id: string) => got.models.find((m) => m.id === id)?.meta.contextWindow;
  assert.deepEqual([context(model("ember-1")), context(model("stub-only-1"))], [123_456, 64_000]);
  assert.deepEqual(got.models.find((m) => m.id === model("ember-1"))?.meta.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, "and no price");
  for (const out of ["spot", "ultrafast", "embedding", "reranker", "auto", "gpt-oss"]) assert.ok(!got.models.some((m) => m.id.includes(out)), out);
});
