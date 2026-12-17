// Run: pnpm test:int -- server/fireworks-keys.integration.test.ts
// One key's Fireworks models and address are never used for another key (§app.fireworks-provider/key-binding), and a
// chat whose model is gone stays on it and says why (§app.fireworks-provider/refused-in-chat, /failures), over real
// processes and the stand-in Fireworks (fireworks-stub.test.helper.ts). The stand-in names each request's key, so
// "nothing was sent for B" is read from what arrived, on either host.
import assert from "node:assert/strict";
import { lstatSync, mkdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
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

  test("A's check still running when B is saved: its findings are never saved or shown", async () => {
    const hold = stub.hold({ call: "check", key: "a" });
    f.writeAuth(a);
    await hold.waiting();
    await f.saveKey(b);
    hold.release();
    const st = await f.settled("B checked", (s) => s.checkedAt);
    assert.equal(st.usOnly, undefined);
    assert.ok(st.models.some((m: any) => m.ref === ref(FLASH) && m.state === "usable"));
    assert.equal(f.savedList().host, "standard");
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

describe("a key written in models.json", () => {
  const stub = createFireworksStub();
  const a = stub.account("a", { us: true });
  const MINE = model("my-own");
  const theirs = (id: string, contextWindow: number) => ({ id, api: "openai-completions", baseUrl: "https://us.api.fireworks.ai/inference/v1", contextWindow, maxTokens: 4000 });
  let f: StubbedServer;
  /** models.json is a link to this file, as a config kept in a repository is. */
  let kept: string;
  /** Change what it says of Fireworks the way an editor saves: a new file put in the old one's place. */
  const edit = (fireworks: object): string => {
    const json = JSON.parse(readFileSync(kept, "utf8"));
    const text = JSON.stringify({ ...json, providers: { ...json.providers, fireworks } }, null, 2);
    writeFileSync(`${kept}.new`, text);
    renameSync(`${kept}.new`, kept);
    return text;
  };
  const mine = async () => (await f.ok("GET", "/api/models")).filter((m: any) => m.provider === "fireworks" && m.id.startsWith(MINE)).map((m: any) => `${m.id} ${m.contextWindow}`).sort();
  before(async () => {
    f = await startStubbedServer(stub, { providers: { fireworks: { apiKey: a, models: [theirs(MINE, 77_000)] } } });
    await f.settled("A checked", (s) => s.checkedAt);
    const link = join(f.s.agentDir, "models.json");
    kept = join(f.s.agentDir, "kept", "models.json");
    mkdirSync(dirname(kept));
    writeFileSync(kept, readFileSync(link));
    symlinkSync(kept, `${link}.link`);
    renameSync(`${link}.link`, link);
  });
  after(() => f?.stop());

  test("an edit that leaves the key alone checks nothing, and the entries written by hand follow it", async () => {
    const at = f.savedList().checkedAt;
    const asked = stub.requests.filter((r) => r.call !== "chat").length;
    edit({ apiKey: a, models: [theirs(MINE, 66_000), theirs(`${MINE}-2`, 55_000)] });
    await until("the hand-written entries", async () => (await mine()).join() === `${MINE} 66000,${MINE}-2 55000`);
    // The server looks at the file every second: long enough for a check to have started.
    await new Promise((r) => setTimeout(r, 2500));
    assert.deepEqual([stub.requests.filter((r) => r.call !== "chat").length, f.savedList().checkedAt], [asked, at]);
    assert.ok((await f.offered()).includes(FLASH_US), "the checked ones are still beside them");
  });

  test("another key there: checked by itself; until then an open chat and a worker use nothing of the old one's, and then the new one's", async () => {
    const open = await f.newChat(ref(FLASH_US));
    assert.equal((await f.say(open)).text, replyText(FLASH_US, "us", "a"));
    const by = await f.newChat("mock/m1");
    await f.say(by);
    const before = stub.requests.filter((r) => r.call === "chat").length;

    const hold = stub.hold({ call: "check", key: "b" });
    const text = edit({ apiKey: stub.account("b"), models: [theirs(MINE, 66_000)] });
    const turn = await f.say(open);
    assert.match(turn.error ?? "", NOT_CHECKED);
    assert.equal(turn.model, FLASH_US, "it keeps its model");
    assert.deepEqual((await f.offered()).filter((id) => !id.startsWith(MINE)), [], "only what is written by hand");
    await hold.waiting();
    await until("the hand-written entries", async () => (await mine()).join() === `${MINE} 66000`);
    assert.deepEqual([(await f.status()).checkedAt, (await f.status()).models], [undefined, []]);
    assert.equal(stub.requests.filter((r) => r.call === "chat").length, before, "no message went to either host, with either key");

    hold.release();
    const st = await f.settled("B checked", (s) => s.checkedAt);
    assert.equal(st.usOnly, undefined);
    assert.ok((await f.offered()).includes(FLASH));
    await until("the open chat to answer", async () => (await f.say(open)).text === replyText(FLASH_US, "standard", "b"));
    assert.equal((await f.worker(ref(FLASH), "say where you are", by)).text, replyText(FLASH, "standard", "b"));
    assert.equal(readFileSync(kept, "utf8"), text, "Sova never writes the file");
    assert.ok(lstatSync(join(f.s.agentDir, "models.json")).isSymbolicLink(), "nor replaces the link");
    f.assertKeyStayed([kept]);
  });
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

  test("Fireworks stops recognizing the key: a failed check. The list stays offered, the tab reads Key refused, and a message gets Fireworks' own refusal. A retry that reaches nobody changes none of it", async () => {
    stub.account("a");
    await f.saveKey(key);
    await f.ok("POST", "/api/settings/models/check/fireworks");
    const before = [await f.offered(), (await f.status()).checkedAt];
    stub.account("a", { revoked: true });
    const st = await f.ok("POST", "/api/settings/models/check/fireworks");
    const said = words(FIREWORKS_ANSWERS.badKey());
    assert.equal(st.last.ok, false);
    assert.match(st.last.error, literally(said));
    assert.equal(st.last.retryAt - st.last.at, 3_600_000);
    assert.deepEqual([await f.offered(), st.checkedAt], before);
    const row = async () => (await f.ok("GET", "/api/settings/accounts/keys")).rows.find((r: any) => r.provider === "fireworks");
    const refused = await row();
    assert.deepEqual([refused.status, refused.lastCheck.at, st.keyRefused], ["refused", st.last.at, true]);

    stub.account("a", { verdicts: { "*": "down" }, lists: { serverless: "down", openai: "down", account: "down" } });
    const retried = await f.ok("POST", "/api/settings/models/check/fireworks");
    assert.ok(retried.last.at > st.last.at && !retried.last.ok && !literally(said).test(retried.last.error), "the retry is the last check, with its own reason");
    assert.deepEqual([await row(), retried.keyRefused], [refused, true], "the refusal stands, with its own time");
    assert.deepEqual([await f.offered(), retried.checkedAt], before);
    stub.account("a", { revoked: true });
    assert.match((await f.say(chat)).error ?? "", literally(said));
    f.assertKeyStayed();
  });
});
