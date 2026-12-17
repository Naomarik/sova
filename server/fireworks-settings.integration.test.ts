// Run: pnpm test:int -- server/fireworks-settings.integration.test.ts
// The other settings a user can change for a provider, on Fireworks' checked models and together with a request limit:
// the Enabled and Subagents switches, for one model and for the provider; a favorite; the model new chats start on.
// (Limits: fireworks-limits; keys and models.json: fireworks-keys and fireworks-processes.) Real processes, the
// stand-in Fireworks.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";
import type { ModelPolicy } from "../shared/protocol";
import type { Chat, StubbedServer } from "./fireworks-server.test.helper";
import { ref, startStubbedServer } from "./fireworks-server.test.helper";
import { createFireworksStub, replyText, router } from "./fireworks-stub.test.helper";
import { STAND_IN_MODEL } from "./testing/hermetic-server";

const FLASH_US = router("glm-5p3-flash-us");
const OTHER_US = router("glm-5p3-us");
const NONE: ModelPolicy = { disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] };

for (const limits of [{}, { fireworks: 1 }] as Record<string, number>[])
  describe(`the settings of a provider, ${limits.fireworks ? "with" : "without"} a request limit`, () => {
    const stub = createFireworksStub();
    let f: StubbedServer;
    let chat: Chat;
    const policy = (p: Partial<ModelPolicy>) => f.ok("PUT", "/api/settings/models", { ...NONE, ...p });
    const sent = () => stub.requests.filter((r) => r.call === "chat").length;
    const answers = async (id: string, when: string) => {
      await f.ok("POST", "/api/sessions/configure", { path: chat.path, model: ref(id) });
      assert.equal((await f.say(chat)).text, replyText(id, "us", "a"), when);
    };
    const works = async (id: string, when: string) => assert.equal((await f.worker(ref(id))).text, replyText(id, "us", "a"), when);
    const refusedSend = async (): Promise<string> => {
      const r = await f.call("POST", "/api/sessions/prompt", { path: chat.path, text: "hello" });
      assert.notEqual(r.status, 200, r.raw);
      return r.raw;
    };
    const refusedWorker = (id: string) => assert.rejects(() => f.worker(ref(id)), /spawn refused/);

    before(async () => {
      f = await startStubbedServer(stub, { savedKey: stub.account("a", { us: true }), extensions: ["provider-limits", "model-policy"], limits });
      await f.settled("checked", (s) => s.checkedAt);
      chat = await f.newChat(STAND_IN_MODEL);
      await f.say(chat);
    });
    beforeEach(() => policy({}));
    after(() => f?.stop());

    test("a model's Enabled switch: its chat is refused by name and a worker isn't started; its neighbour carries on, and it works again when switched on", async () => {
      await answers(FLASH_US, "before");
      await policy({ disabledModels: [ref(FLASH_US)] });
      const at = sent();
      assert.match(await refusedSend(), /GLM 5\.3 Flash \(US\) is turned off in Settings → Models/);
      await refusedWorker(FLASH_US);
      assert.equal(sent(), at, "nothing was sent");
      await works(OTHER_US, "another model's worker");
      await policy({});
      await answers(FLASH_US, "switched on again");
    });

    test("a model's Subagents switch: chats keep it, workers don't get it", async () => {
      await policy({ subagentDisabledModels: [ref(FLASH_US)] });
      await answers(FLASH_US, "a chat");
      await refusedWorker(FLASH_US);
      await works(OTHER_US, "another model's worker");
    });

    test("the provider's two switches: the list and its check stay, and everything works again when they are on", async () => {
      await answers(FLASH_US, "before");
      const offered = await f.offered();
      await policy({ disabledProviders: ["fireworks"] });
      const at = sent();
      assert.match(await refusedSend(), /Provider Fireworks is turned off in Settings → Models/);
      await refusedWorker(OTHER_US);
      assert.equal(sent(), at, "nothing was sent");
      assert.ok((await f.ok("POST", "/api/settings/models/check/fireworks")).checkedAt, "it can still be checked");
      await policy({ subagentDisabledProviders: ["fireworks"] });
      await answers(FLASH_US, "a chat, with workers off");
      await refusedWorker(OTHER_US);
      await policy({});
      assert.deepEqual(await f.offered(), offered);
      await works(OTHER_US, "a worker, switched on again");
    });

    test("a favorite stays one through a check, and new chats start on a checked model chosen as their default", async () => {
      await f.ok("PUT", "/api/models/favorite", { ref: ref(OTHER_US), favorite: true });
      await f.ok("POST", "/api/settings/models/check/fireworks");
      const listed = (await f.ok("GET", "/api/models")).filter((m: any) => m.provider === "fireworks" && m.favorite).map((m: any) => m.id);
      assert.deepEqual(listed, [OTHER_US]);

      const file = join(f.s.agentDir, "sova", "defaults.json");
      writeFileSync(file, JSON.stringify({ version: 1, model: ref(OTHER_US) }));
      try {
        assert.equal((await f.say(await f.newChat())).text, replyText(OTHER_US, "us", "a"));
      } finally {
        rmSync(file);
      }
    });
  });
