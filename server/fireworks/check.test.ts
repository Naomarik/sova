// Run: pnpm test server/fireworks/check.test.ts. One check of the Fireworks models against the stand-in Fireworks
// (server/fireworks-stub.test.helper.ts), in process: §app.fireworks-provider/candidates, /access-check,
// /us-address, /key-binding, /failures.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createFireworksStub, type FireworksStub, type Host, model, router, type StubAccount, type Verdict } from "../fireworks-stub.test.helper";
import { keyFingerprint } from "../key-fingerprint";
import { checkFireworks, cleanReason, FIREWORKS_RETRY_MS } from "./check";
import { fireworksVersion } from "./ids";
import type { FireworksListFile } from "./list-file";

const FLASH = model("glm-5p3-flash"), FLASH_US = router("glm-5p3-flash-us"), FAST = router("glm-5p3-fast"), GLM = model("glm-5p3"), GLM_US = router("glm-5p3-us");
const pi = [
  { id: FLASH, api: "openai-completions", contextWindow: 1_000_000, maxTokens: 131_072, input: ["text", "image"], reasoning: true, thinkingLevelMap: { off: null, low: "low" }, compat: { supportsStore: false } },
  { id: model("deepseek-v4p1-flash"), api: "anthropic-messages", contextWindow: 1_000_000, maxTokens: 384_000, input: ["text"], reasoning: true },
];
let clock = 1_000_000;
const run = (stub: FireworksStub, key: string, previous: FireworksListFile | null = null, over: { signal?: AbortSignal; exclude?: Set<string> } = {}) =>
  checkFireworks({ key, fp: keyFingerprint(key), request: stub.fetch, pi, previous, now: () => (clock += 1000), signal: over.signal ?? new AbortController().signal, exclude: over.exclude });
const ids = (r: FireworksListFile, state: string) => r.models.filter((m) => m.state === state && !m.twin).map((m) => m.id).sort();
const get = (r: FireworksListFile, id: string) => r.models.find((m) => m.id === id);
const check = async (account: StubAccount, previous: FireworksListFile | null = null) => {
  const stub = createFireworksStub();
  const key = stub.account("a", account);
  const record = await run(stub, key, previous);
  assert.deepEqual(stub.strays, [], "nothing left for another host, and models.dev got no key");
  assert.ok(!JSON.stringify(record).includes(key), "the record never holds the key");
  return { stub, key, record };
};

test("an id's parts decide its version; one Sova doesn't know is part of the model's name", () => {
  const of = (slug: string) => fireworksVersion(router(slug));
  assert.deepEqual(of("glm-5p3-flash-us"), { kind: "standard", us: true, base: "glm-5p3-flash" });
  assert.deepEqual(of("glm-5p3-us-fast"), { kind: "fast", us: true, base: "glm-5p3" });
  assert.deepEqual(of("glm-5p3-fast"), { kind: "fast", us: false, base: "glm-5p3" });
  assert.deepEqual(of("glm-5p3-turbo"), { kind: "standard", us: false, base: "glm-5p3-turbo" });
  for (const left of ["glm-5p3-spot", "kimi-k3-us-spot", "spot-deepseek-v4-flash", "glm-5p3-flex-spot", "x-batch-us", "priority-x", "x-ultrafast", "kimi-fast-latest", "glm-latest", "auto", "rune", "stub-embedding-8b", "stub-reranker-8b"]) assert.equal(of(left), null, left);
  assert.equal(fireworksVersion("auto"), null);
  // The letters alone are no tier.
  for (const name of ["spotlight-1", "glm-5p3-flexible", "batched-2"]) assert.deepEqual(of(name), { kind: "standard", us: false, base: name });
});

describe("which address and which models", () => {
  test("a full key: the standard address, every model once, US versions kept aside as twins", async () => {
    const { record, stub } = await check({});
    assert.equal(record.host, "standard");
    assert.ok(!stub.requests.some((r) => r.host === "us"), "the US address is never asked");
    assert.ok(ids(record, "usable").includes(FLASH) && ids(record, "usable").includes(FAST));
    assert.ok(!ids(record, "usable").includes(FLASH_US));
    assert.deepEqual([get(record, FLASH_US)?.state, get(record, FLASH_US)?.twin, get(record, FLASH)?.twin], ["usable", true, undefined]);
    const names = record.models.filter((m) => !m.twin).map((m) => `${fireworksVersion(m.id)!.base} ${m.kind}`);
    assert.equal(new Set(names).size, names.length, "each model once");
    assert.ok(record.checkedAt && record.last.ok && record.last.key?.result === "accepted");
  });

  test("a US-only account: the US address, and a model with a usable US version isn't also refused", async () => {
    const { record } = await check({ us: true });
    assert.equal(record.host, "us");
    assert.ok(ids(record, "usable").includes(FLASH_US), "usable though none of Fireworks' lists names it");
    assert.ok(ids(record, "usable").includes(model("muse-spark-open")), "usable with no -us in its id");
    assert.equal(get(record, FLASH), undefined);
    assert.match(get(record, FAST)!.reason!, /To use us\.api\.fireworks\.ai, choose/, "the US address' reason, not the advice to go there");
    assert.equal(get(record, FAST)!.state, "refused");
  });

  test("a refusal in other words, or naming another host, never moves the address and keeps its reason", async () => {
    for (const verdict of ["region-reworded", "region-elsewhere", "policy", "plan"] as const) {
      const { record, stub } = await check({ verdicts: { "*": verdict } });
      assert.equal(record.host, "standard", verdict);
      assert.ok(!stub.requests.some((r) => r.host === "us"), verdict);
      assert.equal(ids(record, "usable").length, 0);
      assert.ok(record.last.ok && record.checkedAt, "a key that can use nothing was still checked");
      assert.ok(record.models.length > 0 && record.models.every((m) => m.state === "refused" && m.reason));
    }
  });

  test("a 200 counts as usable, a 404 is left out, and a request holds no message and asks for one token", async () => {
    const { record, stub } = await check({ verdicts: { [GLM]: "runs", [FLASH]: "missing" } });
    assert.equal(get(record, GLM)?.state, "usable");
    assert.equal(get(record, FLASH), undefined);
    assert.equal(get(record, model("gpt-oss-120b")), undefined, "listed, and gone");
    const checks = stub.requests.filter((r) => r.method === "POST");
    assert.ok(checks.length > 0 && checks.every((r) => r.call === "check" && r.maxTokens === 1));
  });
});

describe("candidates", () => {
  test("any list may refuse, fail, hang up or be empty, alone or all at once", async () => {
    for (const state of ["forbidden", "empty", "down", "garbled"] as const) {
      const { record } = await check({ lists: { serverless: state, openai: state, account: state } });
      assert.ok(ids(record, "usable").includes(FLASH), state);
    }
    const stub = createFireworksStub();
    stub.modelsDev = "down";
    const record = await run(stub, stub.account("a"));
    assert.ok(get(record, model("stub-only-1")), "from the account list's later pages");
    assert.equal(get(record, model("stub-only-1"))!.meta.contextWindow, 64_000);
  });

  test("an unpriced model is asked about, with models.dev's context window and no price", async () => {
    const { record } = await check({ lists: { openai: "empty" } });
    const ember = get(record, model("ember-1"))!;
    assert.equal(ember.state, "usable");
    assert.equal(ember.meta.contextWindow, 123_456);
    assert.deepEqual(ember.meta.cost, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  });

  test("a US version copies pi's settings of its base model, at its own price", async () => {
    const { meta, name } = get((await check({ us: true })).record, FLASH_US)!;
    assert.equal(name, "GLM 5.3 Flash (US)");
    assert.equal(meta.maxTokens, 131_072);
    assert.deepEqual(meta.thinkingLevelMap, { off: null, low: "low" });
    assert.deepEqual(meta.cost, { input: 0.3, output: 1.2, cacheRead: 0.03, cacheWrite: 0 });
  });

  test("an id written by hand in models.json is never asked about", async () => {
    const stub = createFireworksStub();
    const record = await run(stub, stub.account("a"), null, { exclude: new Set([FLASH]) });
    assert.equal(get(record, FLASH), undefined);
    assert.ok(!stub.requests.some((r) => r.model === FLASH));
  });
});

describe("no clear answer", () => {
  test("the model keeps its last state with this key; a new one is unknown, never refused; asked again in an hour", async () => {
    const first = (await check({ verdicts: { [FAST]: "policy" } })).record;
    for (const verdict of ["busy", "down", "unpaid"] as const) {
      const { record } = await check({ verdicts: { [FLASH]: verdict, [FAST]: verdict } }, first);
      assert.deepEqual([get(record, FLASH)!.state, get(record, FLASH)!.kept, get(record, FLASH)!.reason], ["usable", true, undefined]);
      assert.deepEqual([get(record, FAST)!.state, get(record, FAST)!.kept, get(record, FAST)!.reason], ["refused", true, get(first, FAST)!.reason]);
      assert.equal(record.last.retryAt, record.last.at + FIREWORKS_RETRY_MS);
      assert.equal(record.last.ok, true);
      const fresh = (await check({ verdicts: { [FAST]: verdict } })).record;
      assert.equal(get(fresh, FAST)!.state, "unknown");
      assert.ok(get(fresh, FAST)!.reason);
    }
  });

  test("a standard version refused while its US version goes unanswered is unknown, not refused", async () => {
    const { record } = await check({ us: true, verdicts: { [FLASH_US]: "busy" } });
    assert.equal(get(record, FLASH), undefined);
    assert.equal(get(record, FLASH_US)!.state, "unknown");
  });

  test("no model answered, or the key refused: the check failed, and the same key's list and address stay", async () => {
    const first = (await check({ us: true })).record;
    for (const account of [{ verdicts: { "*": "busy" } }, { verdicts: { "*": "down" } }, { revoked: true }] as StubAccount[]) {
      const { record } = await check(account, first);
      assert.equal(record.last.ok, false);
      assert.ok(record.last.error);
      assert.equal(record.last.retryAt, record.last.at + FIREWORKS_RETRY_MS);
      assert.equal(record.last.key?.result, account.revoked ? "refused" : "unreachable");
      assert.deepEqual([record.host, record.checkedAt, record.models], ["us", first.checkedAt, first.models]);
    }
  });

  // Withdrawn models answer 404 whatever else Fireworks does: a clear answer that says nothing of the address.
  const GONE = [model("gpt-oss-120b"), router("glm-5p2-fast")];
  const but = (live: Partial<Record<Host, Verdict>>, gone: Partial<Record<Host, Verdict>> = {}): StubAccount["verdicts"] => ({ "*": live, ...Object.fromEntries(GONE.map((id) => [id, { standard: "missing", us: "missing", ...gone }])) });

  test("the standard address too busy to say a US-only account is one: the US address is asked, and stays with its models whatever it answers", async () => {
    const first = (await check({ us: true })).record;
    for (const verdict of ["busy", "down", "unpaid"] as const) {
      const { record } = await check({ us: true, verdicts: but({ standard: verdict }) }, first);
      assert.deepEqual([record.host, record.last.ok, ids(record, "usable"), record.models.some((m) => m.kept)], ["us", true, ids(first, "usable"), false], verdict);
      const both = (await check({ us: true, verdicts: but({ standard: verdict, us: verdict }) }, first)).record;
      assert.deepEqual([both.host, both.last.ok, ids(both, "usable")], ["us", true, ids(first, "usable")], `${verdict} on both`);
      assert.ok(both.models.every((m) => m.kept));
      const none = (await check({ us: true, verdicts: but({ standard: verdict, us: verdict }, { us: verdict }) }, first)).record;
      assert.deepEqual([none.host, none.last.ok, none.checkedAt, none.models], ["us", false, first.checkedAt, first.models], `${verdict}, and nothing clear from the US address`);
    }
  });

  test("the same with a list found at the standard address: it stays there, and the US one isn't asked", async () => {
    const first = (await check({})).record;
    const { record, stub } = await check({ verdicts: but({ standard: "busy" }) }, first);
    assert.deepEqual([record.host, ids(record, "usable")], ["standard", ids(first, "usable")]);
    assert.ok(!stub.requests.some((r) => r.host === "us"));
  });

  test("the address moves while a model goes unanswered: what the other address said of it isn't kept", async () => {
    const limited = (await check({ us: true })).record;
    const free = (await check({})).record;
    const unanswered = { [FLASH]: "busy", [FLASH_US]: "busy", [FAST]: "busy" } as const;
    const lifted = (await check({ verdicts: unanswered }, limited)).record;
    assert.deepEqual([lifted.host, get(limited, FLASH_US)!.state, get(limited, FAST)!.state], ["standard", "usable", "refused"]);
    const since = (await check({ us: true, verdicts: { [FLASH_US]: { us: "busy" }, [FAST]: { us: "busy" } } }, free)).record;
    assert.deepEqual([since.host, get(free, FLASH_US)!.state, get(free, FAST)!.state], ["us", "usable", "usable"]);
    for (const record of [lifted, since]) {
      assert.ok(ids(record, "usable").length > 0, record.host);
      assert.deepEqual(record.models.filter((m) => m.kept), [], record.host);
      assert.deepEqual([get(record, FLASH_US)?.state ?? get(record, FLASH)?.state, get(record, FAST)?.state], ["unknown", "unknown"], record.host);
      assert.ok(record.last.retryAt, "asked again in an hour");
    }
  });
});

test("a version left out is never asked about, and goes from a list an older Sova saved it in, at a check that fails too", async () => {
  const SPOT = router("spot-deepseek-v4-flash");
  const { record, stub } = await check({ us: true });
  assert.equal(get(record, SPOT), undefined, "though Fireworks lists it");
  assert.ok(!stub.requests.some((r) => r.model === SPOT));
  const old: FireworksListFile = { ...record, models: [...record.models, { ...get(record, FAST)!, id: SPOT, name: "Spot DeepSeek V4 Flash" }] };
  for (const account of [{ us: true }, { verdicts: { "*": "down" } }] as StubAccount[]) {
    const next = (await check(account, old)).record;
    assert.equal(next.last.ok, account.us === true);
    assert.deepEqual(next.models.map((m) => m.id), record.models.map((m) => m.id));
  }
});

describe("one key's list", () => {
  test("another key inherits nothing, not even when its own first check fails", async () => {
    const first = (await check({ us: true })).record;
    const stub = createFireworksStub();
    const b = stub.account("b", { verdicts: { "*": "down" } });
    const record = await run(stub, b, first);
    assert.deepEqual([record.fp, record.host, record.checkedAt, record.models], [keyFingerprint(b), "standard", undefined, []]);
  });

  test("a check whose key changed meanwhile yields nothing", async () => {
    const stub = createFireworksStub();
    const key = stub.account("a");
    const stop = new AbortController();
    const hold = stub.hold({ call: "check" });
    const running = run(stub, key, null, { signal: stop.signal });
    await hold.waiting();
    stop.abort();
    await assert.rejects(running);
    hold.release();
  });

  test("New marks what joined after a key's first success: not the first list, not a model that only changed version", async () => {
    const first = (await check({ us: true, verdicts: { [GLM_US]: "policy" } })).record;
    assert.ok(first.models.every((m) => !m.firstSeenAt));
    const second = (await check({ us: true }, first)).record;
    assert.deepEqual(second.models.filter((m) => m.firstSeenAt).map((m) => m.id), [GLM_US]);
    const third = (await check({ us: true }, second)).record;
    assert.equal(get(third, GLM_US)!.firstSeenAt, get(second, GLM_US)!.firstSeenAt, "its mark keeps its date");
    const lifted = (await check({}, first)).record;
    assert.equal(get(lifted, FLASH)!.firstSeenAt, undefined);
  });
});

test("a saved reason carries no key and stays short", () => {
  assert.equal(cleanReason("bad key fw-stub-a\n here", "fw-stub-a"), "bad key … here");
  assert.equal(cleanReason("x".repeat(900), "k").length, 300);
});
