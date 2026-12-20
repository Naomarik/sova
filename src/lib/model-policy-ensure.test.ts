// Run: pnpm test -- src/lib/model-policy-ensure.test.ts
// S4 (desk 5): ensureModelPolicy shares one in-flight GET per host, later calls read the cache, an explicit
// loadModelPolicy replaces it, and a failed load is dropped so the next call fetches again.
// Time (R6): under 0.1 s; fetch is stubbed, no server app.
// Desk 5 W2 (pre-existing, unchanged here): a cacheModelPolicy made while an older ensureModelPolicy GET is still in
// flight is overwritten when that older response lands (loadModelPolicy caches whatever the GET answers); the dedupe
// neither introduces nor closes that race.
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cacheModelPolicy, EMPTY_POLICY, ensureModelPolicy, loadModelPolicy, modelPolicy, type ModelPolicy } from "./model-policy";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const policy = (over: Partial<ModelPolicy> = {}): ModelPolicy => ({ ...EMPTY_POLICY, ...over });
const A = policy({ disabledModels: ["zai/glm-5.3"] });
const B = policy({ disabledProviders: ["openai"] });

function stub(reply: (url: string, n: number) => Response | Promise<Response>): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return reply(url, calls.length);
  }) as typeof fetch;
  return calls;
}

test("two concurrent ensureModelPolicy calls for one host share one GET and resolve to the same policy", async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const calls = stub(async () => {
    await gate;
    return Response.json(A);
  });
  const p1 = ensureModelPolicy("ensure-concurrent");
  const p2 = ensureModelPolicy("ensure-concurrent");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 1, "one GET while both callers wait");
  release();
  const [a, b] = await Promise.all([p1, p2]);
  assert.deepEqual(a, A);
  assert.equal(a, b, "both callers take the one answer");
  assert.equal(calls.length, 1, "still one GET after both resolve");
  assert.deepEqual(modelPolicy("ensure-concurrent"), A, "the answer is cached");
});

test("a cached policy needs no GET; an explicit loadModelPolicy replaces it and later ensureModelPolicy reads the cache", async () => {
  const host = "ensure-cache";
  cacheModelPolicy(A, host);
  const calls = stub(() => Response.json(B));
  assert.deepEqual(await ensureModelPolicy(host), A, "the cache is answered with no GET");
  assert.equal(calls.length, 0);
  assert.deepEqual(await loadModelPolicy(host), B, "an explicit load fetches");
  assert.equal(calls.length, 1);
  assert.deepEqual(await ensureModelPolicy(host), B, "later ensures return the replaced policy");
  assert.equal(calls.length, 1, "and send no extra GET");
});

test("a failed load is dropped from the in-flight map: the next ensureModelPolicy fetches again and returns the fresh answer", async () => {
  const host = "ensure-retry";
  const calls = stub((_url, n) => (n === 1 ? Response.json({ error: "policy down" }, { status: 503 }) : Response.json(B)));
  await assert.rejects(ensureModelPolicy(host), /policy down/);
  assert.equal(modelPolicy(host), null, "nothing was cached from the failure");
  assert.deepEqual(await ensureModelPolicy(host), B, "the retry fetches and answers");
  assert.equal(calls.length, 2, "one GET per attempt");
  assert.deepEqual(modelPolicy(host), B);
});

test("different hosts keep separate in-flight loads", async () => {
  const gates = new Map<string, () => void>();
  const waits = new Map<string, Promise<void>>();
  const calls = stub(async (url) => {
    if (!waits.has(url)) waits.set(url, new Promise<void>((r) => gates.set(url, r)));
    await waits.get(url);
    return Response.json(url.includes("ensure-host-z") ? B : A);
  });
  const p1 = ensureModelPolicy("ensure-host-a");
  const p2 = ensureModelPolicy("ensure-host-z");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 2, "each host makes its own GET");
  assert.notEqual(calls[0], calls[1]);
  for (const unlock of gates.values()) unlock();
  const [a, b] = await Promise.all([p1, p2]);
  assert.deepEqual(a, A);
  assert.deepEqual(b, B);
});
