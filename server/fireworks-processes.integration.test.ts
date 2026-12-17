// Run: pnpm test:int -- server/fireworks-processes.integration.test.ts
// The checked Fireworks models and their address reach every process that calls one (§app.fireworks-provider/
// everywhere, /us-address, /refused-in-chat, /hand-written): the server, a chat, a chat that was open before the
// check and a pi worker, each a real process against the stand-in Fireworks (fireworks-stub.test.helper.ts).
//
// Each answer names the model, the host and the key it came from, so a reply proves where that process went. The
// stand-in refuses a US-only account on the standard host, as Fireworks does: a process that didn't take the list
// ends its turn with that refusal.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { ref, startStubbedServer, type StubbedServer, until } from "./fireworks-server.test.helper";
import { createFireworksStub, model, replyText, router } from "./fireworks-stub.test.helper";

const FLASH = model("glm-5p3-flash");
const FLASH_US = router("glm-5p3-flash-us");

describe("a US-only account", () => {
  const stub = createFireworksStub();
  const key = stub.account("us", { us: true });
  let f: StubbedServer;
  before(async () => {
    f = await startStubbedServer(stub);
  });
  after(() => f?.stop());

  test("a new chat, a chat open before the check and a worker all reach the US host", async () => {
    // Open before there is a key at all: its process is running, and has answered.
    const open = await f.newChat("mock/m1");
    await f.say(open);
    assert.deepEqual(await f.offered(), []);

    await f.saveKey(key);
    const st = await f.settled("checked", (s) => s.checkedAt);
    assert.equal(st.usOnly, true);
    assert.deepEqual(await f.offered(), [FLASH_US, router("glm-5p3-us"), router("deepseek-v4p1-flash-us"), model("muse-spark-open")].sort());

    const want = replyText(FLASH_US, "us", "us");
    assert.equal((await f.say(await f.newChat(ref(FLASH_US)))).text, want, "a new chat");
    await f.ok("POST", "/api/sessions/configure", { path: open.path, model: ref(FLASH_US) });
    assert.equal((await f.say(open)).text, want, "the chat that was open");
    assert.equal((await f.worker(ref(FLASH_US))).text, want, "a worker");
    // On the other API type too.
    assert.equal((await f.say(await f.newChat(ref(router("deepseek-v4p1-flash-us"))))).text, replyText(router("deepseek-v4p1-flash-us"), "us", "us"));

    await assert.rejects(f.worker(ref(FLASH)), /refused/, "no worker starts on a model the key can't use");

    const chats = stub.requests.filter((r) => r.call === "chat");
    assert.deepEqual([...new Set(chats.map((r) => `${r.host} ${r.status}`))], ["us 200"], "none was even tried on the standard host");
    assert.equal(new Set(chats.map((r) => r.pid)).size, 4, "four processes asked, each for itself");
    f.assertKeyStayed();
  });

  test("its calls are one row of the US version, at the US version's price, though every reply named the base model", async () => {
    const rates = JSON.parse(readFileSync(join(import.meta.dirname, "..", "shared", "model-prices", "seed.json"), "utf8")).models;
    const of = (id: string) => rates[`fireworks-ai/${id}`].periods.at(-1).rates;
    const usd = (id: string) => (1000 * of(id).input + 100 * of(id).output) / 1e6;
    assert.ok(usd(FLASH_US) > usd(FLASH), "the two prices differ, so the row below can tell them apart");
    const row = await until("the three calls in the costs", async () => {
      const rows = (await f.ok("GET", "/api/usage/costs?range=7d&tz=UTC")).byModel as { model: string; name?: string; usd: number; calls: number }[];
      assert.ok(!rows.some((r) => r.model === FLASH), "no row for the base model");
      return rows.find((r) => r.model === FLASH_US && r.calls === 3);
    });
    assert.equal(row.name, "GLM 5.3 Flash (US)");
    assert.ok(Math.abs(row.usd - 3 * usd(FLASH_US)) < 1e-9, `${row.usd}`);
  });

  test("the US limit is lifted: chats on the US version still get answers, at the standard address, and it is listed nowhere", async () => {
    const open = await f.newChat(ref(FLASH_US));
    await f.say(open);
    stub.account("us");
    const st = await f.ok("POST", "/api/settings/models/check/fireworks");
    assert.equal(st.usOnly, undefined);
    const listed = await f.offered();
    assert.ok(listed.includes(FLASH) && !listed.includes(FLASH_US));
    assert.ok(!st.models.some((m: any) => m.ref === ref(FLASH_US)), "nor among the refused");

    const want = replyText(FLASH_US, "standard", "us");
    // Another process takes the list within a second of the file changing.
    await until("the open chat to answer from the standard address", async () => (await f.say(open)).text === want);
    await f.endProcess(open);
    const again = await f.say(open);
    assert.deepEqual([again.text, again.model], [want, FLASH_US], "reopened in a new process");
  });
});

describe("a model the user wrote in models.json by hand", () => {
  const stub = createFireworksStub();
  const MINE = model("my-own");
  let f: StubbedServer;
  let written: string;
  const modelsJson = () => readFileSync(join(f.s.agentDir, "models.json"), "utf8");
  before(async () => {
    f = await startStubbedServer(stub, {
      savedKey: stub.account("a", { verdicts: { [MINE]: "runs" } }),
      // One id Fireworks' lists don't have, and one the check would find by itself.
      providers: { fireworks: { modelOverrides: { [model("glm-5p3")]: { contextWindow: 44_000 } }, models: [{ id: MINE, name: "Mine", api: "openai-completions", baseUrl: "https://us.api.fireworks.ai/inference/v1", contextWindow: 77_000, maxTokens: 4000 }, { id: FLASH, api: "openai-completions", baseUrl: "https://us.api.fireworks.ai/inference/v1", contextWindow: 55_000, maxTokens: 4000 }] } },
    });
    written = modelsJson();
  });
  after(() => f?.stop());

  test("stays offered with its own address and settings, unasked and uncounted, through a check, a new key and no check; the file is untouched", async () => {
    // Where it says, not where the key's account settled: the US host, on a full account.
    const own = async (label: string) => {
      const list = (await f.ok("GET", "/api/models")).filter((m: any) => m.provider === "fireworks");
      assert.equal(list.find((m: any) => m.id === MINE)?.contextWindow, 77_000, label);
      assert.equal(list.filter((m: any) => m.id === FLASH).length, 1, label);
      assert.equal(list.find((m: any) => m.id === FLASH)?.contextWindow, 55_000, `${label}: the hand-written entry wins`);
    };
    const st = await f.settled("checked", (s) => s.checkedAt);
    await own("checked");
    assert.equal((await f.ok("GET", "/api/models")).find((m: any) => m.id === model("glm-5p3"))?.contextWindow, 44_000, "the checked ones are beside it, with the user's overrides");
    assert.ok(!st.models.some((m: any) => [ref(MINE), ref(FLASH)].includes(m.ref)), "in neither number");
    assert.ok(!stub.requests.some((r) => r.call === "check" && [MINE, FLASH].includes(r.model!)), "never asked about");
    const open = await f.newChat(ref(MINE));
    assert.equal((await f.say(open)).text, replyText(MINE, "us", "a"));
    assert.equal((await f.worker(ref(MINE))).text, replyText(MINE, "us", "a"));

    // Another key, which nothing can check.
    stub.account("b", { verdicts: { "*": "down", [MINE]: "runs" } });
    await f.saveKey("fw-stub-b");
    await f.settled("failed", (s) => s.last && !s.last.ok);
    await own("not checked");
    assert.deepEqual(await f.offered(), [FLASH, MINE].sort(), "and nothing else");
    assert.equal((await f.say(open)).text, replyText(MINE, "us", "b"));
    assert.equal((await f.worker(ref(MINE))).text, replyText(MINE, "us", "b"));
    assert.equal(modelsJson(), written);
  });
});
