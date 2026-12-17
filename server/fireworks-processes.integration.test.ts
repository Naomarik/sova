// Run: pnpm test:int -- server/fireworks-processes.integration.test.ts
// The checked Fireworks models and their address reach every process that calls one (§app.fireworks-provider/
// everywhere, /us-address, /refused-in-chat): the server, a chat, a chat that was open before the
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
});
