// Run: pnpm test:int -- server/fireworks-limits.integration.test.ts
// A request limit on Fireworks (Settings → Models, At once) beside its checked models: the provider-limits extension
// registers the provider again in every chat and worker, and the models this key can use and the address settled for
// the key must outlive that (§app.fireworks-provider/everywhere), while the limit still makes a second request wait.
// Real processes, the stand-in Fireworks.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { Chat, StubbedServer } from "./fireworks-server.test.helper";
import { ref, startStubbedServer, until } from "./fireworks-server.test.helper";
import { createFireworksStub, model, replyText, router } from "./fireworks-stub.test.helper";
import { STAND_IN_MODEL } from "./testing/hermetic-server";

const FLASH_US = router("glm-5p3-flash-us");

/** Usable models of the key in use, one for each of pi's two Fireworks clients. */
const perApi = (f: StubbedServer): string[] => {
  const usable = (f.savedList().models as any[]).filter((m) => m.state === "usable" && !m.twin);
  return ["openai-completions", "anthropic-messages"].map((api) => {
    const m = usable.find((x) => x.meta.api === api);
    assert.ok(m, `a usable model of ${api}`);
    return m.id as string;
  });
};

describe("a request limit on Fireworks", () => {
  const stub = createFireworksStub();
  const a = stub.account("a", { us: true });
  let f: StubbedServer;
  /** Chats opened before any limit was set. */
  let one: Chat;
  let two: Chat;
  const limit = (limits: Record<string, number>) => f.ok("PUT", "/api/settings/provider-limits", { limits });
  const waiting = async (chat: Chat) => (await f.ok("GET", "/api/provider-limits/waiting")).sessions[chat.id];
  const chatsSent = () => stub.requests.filter((r) => r.call === "chat");
  const put = (chat: Chat, id: string) => f.ok("POST", "/api/sessions/configure", { path: chat.path, model: ref(id) });

  before(async () => {
    f = await startStubbedServer(stub, { savedKey: a, extensions: ["provider-limits"] });
    await f.settled("checked", (s) => s.checkedAt);
    one = await f.newChat(ref(FLASH_US));
    two = await f.newChat(ref(FLASH_US));
    for (const chat of [one, two]) assert.equal((await f.say(chat)).text, replyText(FLASH_US, "us", "a"));
  });
  after(() => f?.stop());

  test("with one at a time the second message waits its turn, on both of pi's clients", async () => {
    await limit({ fireworks: 1 });
    for (const id of perApi(f)) {
      await put(one, id);
      await put(two, id);
      const before = chatsSent().length;
      const hold = stub.hold({ call: "chat", key: "a" });
      const first = f.say(one);
      await hold.waiting();
      const second = f.say(two);
      const wait = await until(`${id}: the second chat to wait`, () => waiting(two));
      assert.deepEqual([wait.provider, wait.inUse, wait.limit], ["fireworks", 1, 1]);
      assert.equal(chatsSent().length, before + 1, `${id}: only one was sent`);
      hold.release();
      assert.equal((await first).text, replyText(id, "us", "a"));
      assert.equal((await second).text, replyText(id, "us", "a"));
      assert.equal(chatsSent().length, before + 2);
    }
  });

});

test("a limit saved before Sova, a chat or a worker starts: each starts with the key's models at its address, also after Sova restarts", async () => {
  const stub = createFireworksStub();
  const hold = stub.hold({ call: "check" });
  const f = await startStubbedServer(stub, { savedKey: stub.account("a", { us: true }), extensions: ["provider-limits"], limits: { fireworks: 1 } });
  try {
    // A chat whose process starts under the limit before anything was checked.
    const early = await f.newChat(STAND_IN_MODEL);
    await f.say(early);
    assert.deepEqual(await f.offered(), [], "nothing before the first check, pi's own list least of all");
    await hold.waiting();
    hold.release();
    await f.settled("checked", (s) => s.checkedAt);
    const offered = await f.offered();
    assert.ok(offered.includes(FLASH_US));

    const everywhere = async (when: string) => {
      assert.deepEqual(await f.offered(), offered, when);
      for (const id of perApi(f)) {
        for (const [who, chat] of [["the early chat", early], ["a new chat", await f.newChat()]] as const) {
          await f.ok("POST", "/api/sessions/configure", { path: chat.path, model: ref(id) });
          assert.equal((await f.say(chat)).text, replyText(id, "us", "a"), `${when}, ${who}, ${id}`);
        }
        assert.equal((await f.worker(ref(id))).text, replyText(id, "us", "a"), `${when}, a worker, ${id}`);
      }
    };
    await everywhere("at the first start");
    await f.s.restart();
    await everywhere("after a restart, the early chat's process still running");
    // Its process starts anew on a Fireworks model, with the limit and the list both there from before.
    await f.endProcess(early);
    const on = perApi(f)[1]!;
    assert.equal((await f.say(early)).text, replyText(on, "us", "a"), "a chat reopened on its Fireworks model");
    assert.deepEqual([...new Set(stub.requests.filter((r) => r.call === "chat").map((r) => r.host))], ["us"]);
    f.assertKeyStayed();
  } finally {
    await f.stop();
  }
});

// The model-levels extension registers a provider again too, with the hand-written models alone, when models.json gives
// it an address and nothing checked is offered yet.
for (const limits of [undefined, { fireworks: 1 }])
  test(`thinking levels for a model written by hand, registered before the first check${limits ? ", under a request limit" : ""}: the checked models join it in the open chat, a new one and a worker`, async () => {
    const stub = createFireworksStub();
    const MINE = model("my-own");
    const baseUrl = "https://api.fireworks.ai/inference/v1";
    const hold = stub.hold({ call: "check" });
    const f = await startStubbedServer(stub, {
      savedKey: stub.account("a", { us: true, verdicts: { [MINE]: "runs" } }),
      extensions: ["model-levels", "provider-limits"],
      ...(limits ? { limits } : {}),
      providers: { fireworks: { baseUrl, api: "openai-completions", models: [{ id: MINE, reasoning: true }] } },
      levels: { v: 1, providers: { fireworks: { fetchedAt: Date.now(), baseUrl, models: { [MINE]: { source: "models.dev", reasoning: true, options: [{ type: "effort", values: ["low", "high"] }] } } } } },
    });
    try {
      const open = await f.newChat(ref(MINE));
      assert.equal((await f.say(open)).text, replyText(MINE, "standard", "a"));
      assert.deepEqual(await f.offered(), [MINE]);
      await hold.waiting();
      hold.release();
      await f.settled("checked", (s) => s.checkedAt);
      const offered = await f.offered();
      assert.ok(offered.includes(MINE) && offered.includes(FLASH_US), offered.join());
      for (const [who, chat] of [["the open chat", open], ["a new chat", await f.newChat()]] as const)
        for (const [id, host] of [[FLASH_US, "us"], [MINE, "standard"]] as const) {
          const put = await f.call("POST", "/api/sessions/configure", { path: chat.path, model: ref(id) });
          assert.equal(put.status, 200, `${who}, ${id}: ${put.raw}`);
          assert.equal((await f.say(chat)).text, replyText(id, host, "a"), `${who}, ${id}`);
        }
      // Only the stand-in model can be told to start one.
      await f.ok("POST", "/api/sessions/configure", { path: open.path, model: STAND_IN_MODEL });
      assert.equal((await f.worker(ref(FLASH_US), "say where you are", open)).text, replyText(FLASH_US, "us", "a"), "a worker of the open chat");
      f.assertKeyStayed();
    } finally {
      await f.stop();
    }
  });
