// Run: pnpm test -- server/fireworks-stub.test.ts
// The stand-in Fireworks itself (server/fireworks-stub.test.helper.ts): the tests that use it prove nothing
// unless it refuses what Fireworks refuses, and sees a key that goes anywhere else.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createFireworksStub, FIREWORKS_ANSWERS, type Host, model, PAGE, router, STANDARD_HOST, US_HOST } from "./fireworks-stub.test.helper";

const at = (host: Host) => `https://${host === "us" ? US_HOST : STANDARD_HOST}`;
const ask = (stub: ReturnType<typeof createFireworksStub>, key: string, host: Host, id: string, over: object = {}) =>
  stub.fetch(`${at(host)}/inference/v1/chat/completions`, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ model: id, messages: [], max_tokens: 1, ...over }) });

test("a US-only account is refused everything on the standard host, and gets the US models and the unlabelled one on the US host", async () => {
  const stub = createFireworksStub();
  const [us, full] = [stub.account("us", { us: true }), stub.account("full")];
  const usable = async (key: string, host: Host) => {
    const out: string[] = [];
    for (const x of stub.models) if ((await ask(stub, key, host, x.id)).status === 400) out.push(x.id);
    return out;
  };
  assert.deepEqual(await usable(us, "standard"), []);
  assert.deepEqual(await usable(us, "us"), [router("glm-5p3-flash-us"), router("glm-5p3-us"), router("deepseek-v4p1-flash-us"), model("muse-spark-open"), router("glm-5p3-us-spot"), router("deepseek-v4p1-flash-1017-ultrafast")]);
  const all = await usable(full, "standard");
  assert.ok(all.includes(model("glm-5p3")) && all.includes(router("glm-5p3-us")));
  assert.ok(!all.some((id) => /gpt-oss|embedding|reranker/.test(id)), "gone, and not for chat");
  assert.ok(!all.includes(router("glm-5p2-fast")) && !all.includes("auto"));
  const refused = await ask(stub, us, "standard", model("glm-5p3"));
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), FIREWORKS_ANSWERS.region("standard").body);
  const there = await ask(stub, us, "us", model("glm-5p3"));
  assert.equal(there.status, 403);
  assert.deepEqual(await there.json(), FIREWORKS_ANSWERS.region("us").body, "a standard id on the US host: refused too, in words that name the same host");
});

test("a reply names the base model as the one that answered, on both API types", async () => {
  const stub = createFireworksStub();
  const key = stub.account("a", { us: true });
  const say = { messages: [{ role: "user", content: "hi" }], stream: true };
  const completion = await (await ask(stub, key, "us", router("glm-5p3-flash-us"), say)).text();
  const message = await (await stub.fetch(`${at("us")}/inference/v1/messages`, { method: "POST", headers: { "x-api-key": key }, body: JSON.stringify({ model: router("glm-5p3-flash-us"), max_tokens: 5, ...say }) })).text();
  for (const text of [completion, message]) {
    assert.match(text, new RegExp(`"model":"${model("glm-5p3-flash")}"`));
    assert.match(text, /on us for key a\./);
  }
});

test("a list is paged, or refused, or never comes; a key nobody registered gets 401", async () => {
  const stub = createFireworksStub();
  const key = stub.account("a", { lists: { serverless: "forbidden", openai: "hang" } });
  const get = (path: string, k = key, signal?: AbortSignal) => stub.fetch(`${at("standard")}${path}`, { headers: { Authorization: `Bearer ${k}` }, ...(signal ? { signal } : {}) });
  const names: string[] = [];
  for (let token: string | null = null; token !== ""; ) {
    const page = (await (await get(`/v1/accounts/fireworks/models?pageSize=200${token ? `&pageToken=${token}` : ""}`)).json()) as { models: { name: string }[]; nextPageToken: string };
    assert.ok(page.models.length <= PAGE);
    names.push(...page.models.map((x) => x.name));
    token = page.nextPageToken;
  }
  assert.deepEqual(names, stub.models.filter((x) => x.lists.includes("account")).map((x) => x.id));
  assert.ok(names.length > PAGE, "more than one page");
  assert.equal((await get("/v1/serverless/models")).status, 403);
  await assert.rejects(get("/inference/v1/models", key, AbortSignal.timeout(20)), /timed? ?out/i);
  for (const path of ["/v1/serverless/models", "/inference/v1/models", "/v1/accounts/fireworks/models"]) assert.equal((await get(path, "fw-stub-nobody")).status, 401);
});

test("a held request waits until it is released, and is answered by the account as it is then", async () => {
  const stub = createFireworksStub();
  const key = stub.account("a");
  const hold = stub.hold({ call: "check", key: "a" });
  let done = false;
  const asked = ask(stub, key, "standard", model("glm-5p3")).then((r) => ((done = true), r));
  await hold.waiting();
  await new Promise((r) => setImmediate(r));
  assert.equal(done, false);
  stub.account("a", { revoked: true });
  hold.release();
  assert.equal((await asked).status, 401);
});

test("any other host is refused and recorded, saying whether a key went with it; so is a key to models.dev", async () => {
  const stub = createFireworksStub();
  const key = stub.account("a");
  for (const host of [`${US_HOST}.example.invalid`, "eu.example.invalid"]) await assert.rejects(stub.fetch(`https://${host}/x`, { headers: { "x-api-key": key } }));
  await assert.rejects(stub.fetch("https://example.invalid/y"));
  await stub.fetch("https://models.dev/api.json");
  assert.deepEqual(stub.strays.map((s) => s.carriesKey), [true, true, false]);
  await stub.fetch("https://models.dev/api.json", { headers: { Authorization: `Bearer ${key}` } });
  assert.equal(stub.strays.length, 4);
  assert.ok(!JSON.stringify([stub.requests, stub.strays]).includes(key), "its own log holds no key");
});
