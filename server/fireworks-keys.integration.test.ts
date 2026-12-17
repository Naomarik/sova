// Run: pnpm test:int -- server/fireworks-keys.integration.test.ts
// One key's Fireworks models and address are never used for another key (§app.fireworks-provider/key-binding), and a
// chat whose model is gone stays on it and says why (§app.fireworks-provider/refused-in-chat, /failures), over real
// processes and the stand-in Fireworks (fireworks-stub.test.helper.ts). The stand-in names each request's key, so
// "nothing was sent for B" is read from what arrived, on either host.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type { Chat, StubbedServer } from "./fireworks-server.test.helper";
import { ref, startStubbedServer, until } from "./fireworks-server.test.helper";
import { createFireworksStub, FIREWORKS_ANSWERS, model, replyText, router } from "./fireworks-stub.test.helper";

const FLASH = model("glm-5p3-flash");
const FLASH_US = router("glm-5p3-flash-us");
const NOT_CHECKED = /haven't been checked yet/;
const words = (b: { body: unknown }) => (b.body as { error: { message: string } }).error.message;
const literally = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

describe("key A, then key B", () => {
  const stub = createFireworksStub();
  const a = stub.account("a", { us: true });
  const b = stub.account("b");
  let f: StubbedServer;
  let open: Chat;
  let idle: Chat;
  before(async () => {
    f = await startStubbedServer(stub, { savedKey: a });
    await f.settled("A checked", (s) => s.checkedAt);
    open = await f.newChat(ref(FLASH_US));
    idle = await f.newChat(ref(FLASH_US));
    assert.equal((await f.say(open)).text, replyText(FLASH_US, "us", "a"));
    assert.equal((await f.say(idle)).text, replyText(FLASH_US, "us", "a"));
  });
  after(() => f?.stop());

  const nothingOfA = async (when: string) => {
    const st = await f.status();
    assert.deepEqual([st.checkedAt, st.usOnly, st.models], [undefined, undefined, []], when);
    assert.deepEqual(await f.offered(), [], when);
    for (const chat of [open, idle]) {
      const turn = await f.say(chat);
      assert.match(turn.error ?? "", NOT_CHECKED, when);
      assert.equal(turn.model, FLASH_US, `${when}: it keeps its model`);
    }
    assert.deepEqual(stub.requests.filter((r) => r.call === "chat" && r.key !== "a"), [], `${when}: no message was sent to either host`);
  };

  test("B saved, and no check of it gets an answer: none of A's models or address is used, then or after it fails", async () => {
    const hold = stub.hold({ call: "check", key: "b" });
    await f.saveKey(b);
    await hold.waiting();
    await nothingOfA("while B's check waits");
    // A chat whose process starts now, with A's list still the newest one that succeeded.
    await f.endProcess(idle);
    await nothingOfA("in a process started meanwhile");
    stub.account("b", { verdicts: { "*": "down" } });
    hold.release();
    const st = await f.settled("B's check failed", (s) => s.last && !s.last.ok);
    assert.ok(st.last.retryAt > st.last.at);
    await nothingOfA("after B's check failed");
  });

  test("B answers: its own models, at its own address, in the chats that were refused", async () => {
    stub.account("b");
    const st = await f.ok("POST", "/api/settings/models/check/fireworks");
    assert.equal(st.usOnly, undefined);
    assert.ok((await f.offered()).includes(FLASH));
    await until("the open chat to answer", async () => (await f.say(open)).text === replyText(FLASH_US, "standard", "b"));
    f.assertKeyStayed();
  });

});

describe("where a key comes from", () => {
  const stub = createFireworksStub();
  const written = stub.account("written", { us: true });
  const env = stub.account("env");
  let f: StubbedServer;
  before(async () => {
    f = await startStubbedServer(stub, { env: { FIREWORKS_API_KEY: env } });
  });
  after(() => f?.stop());

  test("the environment's is checked at the start; one written into auth.json by another program takes over, and gives way when it is removed", async () => {
    await f.settled("the environment's key checked", (s) => s.checkedAt);
    assert.ok((await f.offered()).includes(FLASH));

    f.writeAuth(written);
    await stub.seen((r) => r.call === "check" && r.key === "written");
    await f.settled("the written key checked", (s) => s.checkedAt && s.usOnly);
    assert.ok(!(await f.offered()).includes(FLASH));
    const chat = await f.newChat(ref(FLASH_US));
    assert.equal((await f.say(chat)).text, replyText(FLASH_US, "us", "written"));

    const hold = stub.hold({ call: "check", key: "env" });
    await f.removeKey();
    assert.deepEqual([(await f.status()).models, await f.offered()], [[], []], "the environment's key is a new key");
    await hold.waiting();
    hold.release();
    await f.settled("the environment's key checked again", (s) => s.checkedAt && !s.usOnly);
    assert.ok((await f.offered()).includes(FLASH));
    await until("the chat to answer with it", async () => (await f.say(chat)).text === replyText(FLASH_US, "standard", "env"));
    f.assertKeyStayed();
  });

  test("a key that changed while Sova was stopped is found when it starts, and the old one's list isn't used", async () => {
    const old = f.savedList();
    const other = createFireworksStub();
    const g = await startStubbedServer(other, { savedKey: other.account("later", { us: true }), savedList: old });
    try {
      const st = await g.settled("the new key checked", (s) => s.checkedAt);
      assert.equal(st.usOnly, true);
      assert.notEqual(g.savedList().fp, old.fp);
      assert.deepEqual([...new Set(other.requests.map((r) => r.key))].filter((k) => k !== "none"), ["later"]);
    } finally {
      await g.stop();
    }
  });
});

test("a key in all three places: auth.json's is used, then models.json's, then the environment's, for the check and for a chat alike", async () => {
  const stub = createFireworksStub();
  const f = await startStubbedServer(stub, {
    savedKey: stub.account("auth", { us: true }),
    providers: { fireworks: { apiKey: stub.account("models", { us: true }) } },
    env: { FIREWORKS_API_KEY: stub.account("env", { us: true }) },
  });
  try {
    await f.settled("checked", (s) => s.checkedAt);
    const chat = await f.newChat(ref(FLASH_US));
    const file = join(f.s.agentDir, "models.json");
    const drop: Record<string, () => unknown> = {
      auth: () => f.writeAuth(null),
      models: () => {
        const json = JSON.parse(readFileSync(file, "utf8"));
        delete json.providers.fireworks;
        writeFileSync(file, JSON.stringify(json));
      },
      env: () => undefined,
    };
    const asked = () => [...new Set(stub.requests.filter((r) => r.call === "check").map((r) => r.key))];
    const order: string[] = [];
    for (const label of ["auth", "models", "env"]) {
      order.push(label);
      await until(`an answer with the key of ${label}`, async () => (await f.say(chat)).text === replyText(FLASH_US, "us", label));
      assert.deepEqual(asked(), order, "only the key in use is checked");
      drop[label]!();
    }
    assert.deepEqual([...new Set(stub.requests.filter((r) => r.call === "chat").map((r) => r.key))], order);
    f.assertKeyStayed([file]);
  } finally {
    await f.stop();
  }
});

test("a chat that is already open takes a new key's models the moment the server offers them, and so do its workers", async () => {
  const stub = createFireworksStub();
  const f = await startStubbedServer(stub);
  try {
    const open = await f.newChat("mock/m1");
    await f.say(open);
    // Several in a row: a process that only looks at the key now and then is behind for at least one of them.
    for (const label of ["one", "two", "three", "four"]) {
      await f.saveKey(stub.account(label, { us: true }));
      await f.settled(`${label} checked`, (s) => s.checkedAt);
      assert.ok((await f.offered()).includes(FLASH_US));
      const taken = await f.call("POST", "/api/sessions/configure", { path: open.path, model: ref(FLASH_US) });
      assert.equal(taken.status, 200, `${label}: ${taken.raw}`);
      assert.equal((await f.say(open)).text, replyText(FLASH_US, "us", label));
      await f.ok("POST", "/api/sessions/configure", { path: open.path, model: "mock/m1" });
    }
    await f.saveKey(stub.account("five", { us: true }));
    await f.settled("five checked", (s) => s.checkedAt);
    assert.equal((await f.worker(ref(FLASH_US), "say where you are", open)).text, replyText(FLASH_US, "us", "five"));
  } finally {
    await f.stop();
  }
});

describe("no key left", () => {
  const stub = createFireworksStub();
  let f: StubbedServer;
  before(async () => {
    f = await startStubbedServer(stub, { savedKey: stub.account("a") });
    await f.settled("checked", (s) => s.checkedAt);
  });
  after(() => f?.stop());

  test("a chat on a Fireworks model fails its next message and is never moved to another provider's, reopened or not", async () => {
    const chat = await f.newChat(ref(FLASH));
    await f.ok("POST", "/api/sessions/configure", { path: chat.path, thinking: "high" });
    assert.equal((await f.say(chat)).text, replyText(FLASH, "standard", "a"));
    const settings = () => f.entries(chat.path).filter((e) => e.kind === "setting").length;
    const set = settings();
    const never = await f.newChat(ref(FLASH));
    await f.removeKey();
    const st = await f.status();
    assert.deepEqual([st.hasKey, st.models, await f.offered()], [false, [], []]);
    for (const how of ["open", "reopened"]) {
      if (how === "reopened") await f.endProcess(chat);
      const turn = await f.say(chat);
      assert.deepEqual([turn.model, turn.text], [FLASH, ""], how);
      assert.ok(turn.error, how);
    }
    assert.equal(settings(), set, "reopening wrote no model or thinking level to its file");
    await f.endProcess(never);
    assert.equal((await f.say(never)).model, FLASH, "nor is one that has no message yet");
    // The key comes back: so does the chat.
    await f.saveKey(stub.account("a"));
    await f.settled("checked again", (s) => s.checkedAt);
    await until("the chat to answer", async () => (await f.say(chat)).text === replyText(FLASH, "standard", "a"));
  });
});

describe("the same key, refused", () => {
  const stub = createFireworksStub();
  const key = stub.account("a");
  let f: StubbedServer;
  let chat: Chat;
  before(async () => {
    f = await startStubbedServer(stub, { savedKey: key });
    await f.settled("checked", (s) => s.checkedAt);
    chat = await f.newChat(ref(FLASH));
    assert.equal((await f.say(chat)).text, replyText(FLASH, "standard", "a"));
  });
  after(() => f?.stop());

  test("a model refused since the check: the message fails with Fireworks' reason; the next check takes it off the list, and the chat stays on it, reopened or not", async () => {
    const reason = words(FIREWORKS_ANSWERS.policy(FLASH));
    stub.account("a", { verdicts: { [FLASH]: "policy", [FLASH_US]: "policy" } });
    assert.match((await f.say(chat)).error ?? "", literally(reason));
    const st = await f.ok("POST", "/api/settings/models/check/fireworks");
    assert.ok(!(await f.offered()).includes(FLASH));
    assert.equal(st.models.find((m: any) => m.ref === ref(FLASH))?.reason, reason);
    for (const how of ["open", "reopened"]) {
      if (how === "reopened") await f.endProcess(chat);
      const turn = await f.say(chat);
      assert.match(turn.error ?? "", literally(reason), how);
      assert.equal(turn.model, FLASH, `${how}: not moved to another model`);
    }
    assert.deepEqual(f.entries(chat.path).flatMap((e) => (e.kind === "setting" && e.what === "model" ? [`${e.provider}/${e.modelId}`] : [])).filter((r) => r !== ref(FLASH) && r !== "mock/m1"), []);
    assert.equal(stub.requests.filter((r) => r.call === "chat" && r.model !== FLASH).length, 0);
  });

  // The check's failure, the tab's Key refused and its retry are fireworks/keys.test.ts's; this is what only a chat shows.
  test("Fireworks stops recognizing the key: the check refuses it, and a message gets Fireworks' own refusal, not Sova's", async () => {
    stub.account("a");
    await f.ok("POST", "/api/settings/models/check/fireworks");
    stub.account("a", { revoked: true });
    assert.equal((await f.ok("POST", "/api/settings/models/check/fireworks")).keyRefused, true);
    assert.match((await f.say(chat)).error ?? "", literally(words(FIREWORKS_ANSWERS.badKey())));
    f.assertKeyStayed();
  });
});
