// Run: pnpm test server/harness/pi/fireworks.test.ts. Sova's Fireworks provider on pi's real model runtime and
// sessions, with the stand-in Fireworks as this process's fetch: §app.fireworks-provider/everywhere, /key-binding,
// /hand-written, /refused-in-chat, /refresh. What only separate processes can show is in checker's integration files.
import { dropScratchAgentDir, scratchAgentDir } from "../../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { createFireworksStub, type FireworksStub, model, replyText, router } from "../../fireworks-stub.test.helper";
import { readFireworksFile } from "../../fireworks/list-file";
import { keyFingerprint } from "../../key-fingerprint";
import { loadPi } from "./testing/load-pi";

process.env.PI_OFFLINE = "1";
const realFetch = globalThis.fetch;
const envKey = process.env.FIREWORKS_API_KEY;
delete process.env.FIREWORKS_API_KEY;
after(() => {
  globalThis.fetch = realFetch;
  if (envKey !== undefined) process.env.FIREWORKS_API_KEY = envKey;
  dropScratchAgentDir();
});
const { createFireworksChecker, FIREWORKS_NO_KEY, FIREWORKS_NOT_CHECKED, installFireworks, plainJson } = await import("./fireworks");
const { ModelRegistry, ModelRuntime, createAgentSession, SessionManager, SettingsManager } = (await loadPi()).agent;

const FLASH = model("glm-5p3-flash"), FLASH_US = router("glm-5p3-flash-us"), FAST = router("glm-5p3-fast"), KIMI = model("kimi-k3");
const file = (name: string) => join(scratchAgentDir, name);
const save = (key: string | null) => writeFileSync(file("auth.json"), JSON.stringify(key ? { fireworks: { type: "api_key", key }, deepseek: { type: "api_key", key: "other-provider" } } : {}));
const modelsJson = (fireworks: object) => writeFileSync(file("models.json"), `{ "providers": { "fireworks": ${JSON.stringify(fireworks)}, }, } // as pi reads it`);

let stub: FireworksStub;
beforeEach(() => {
  for (const f of ["auth.json", "models.json", "models.link", "pi-config-models.json", "pi-config-models.json.2", "sova/fireworks-models.json"]) rmSync(file(f), { force: true });
  stub = createFireworksStub();
  globalThis.fetch = stub.fetch;
});

const until = async (what: string, so: () => boolean | Promise<boolean>) => {
  for (const end = Date.now() + 5_000; !(await so()); await new Promise((r) => setTimeout(r, 10))) assert.ok(Date.now() < end, `timed out waiting for ${what}`);
};

/** One process: its runtime and provider, and the server's check beside it. `serves`: it checks by itself, as the
    server does, when it sees a key change. */
async function start(t: { after(fn: () => void): void }, serves = false) {
  const runtime = await ModelRuntime.create();
  const fw = (await installFireworks(runtime, { watchMs: 20, ...(serves ? { onKeyChange: () => void checker.keyChanged() } : {}) }))!;
  t.after(() => fw.stop());
  const checker: ReturnType<typeof createFireworksChecker> = createFireworksChecker({ installed: async () => fw, enabled: true, request: (u, i) => stub.fetch(u, i) });
  const offered = async () => (await runtime.getAvailable()).filter((m) => m.provider === "fireworks").map((m) => m.id);
  const open = async (manager: ReturnType<typeof SessionManager.inMemory>, on?: string | Awaited<ReturnType<typeof fw.hold>>) => {
    const opened = await createAgentSession({ cwd: scratchAgentDir, agentDir: scratchAgentDir, modelRuntime: runtime, sessionManager: manager, settingsManager: SettingsManager.inMemory({ cacheWarming: "off", retry: { enabled: false } } as never), noTools: "all", ...(on ? { model: (typeof on === "string" ? runtime.getModel("fireworks", on) : on) as never } : {}) });
    fw.follow(opened.session);
    return opened.session;
  };
  return { runtime, fw, checker, offered, open };
}
type Session = Awaited<ReturnType<Awaited<ReturnType<typeof start>>["open"]>>;
async function say(session: Session): Promise<{ text: string; error?: string }> {
  await session.prompt("hello");
  const last = session.messages.at(-1) as { content: { type: string; text?: string }[]; errorMessage?: string };
  return { text: last.content.map((c) => c.text ?? "").join(""), ...(last.errorMessage ? { error: last.errorMessage } : {}) };
}
const chats = () => stub.requests.filter((r) => r.call === "chat");

describe("what is offered", () => {
  test("nothing before the key's first check, then exactly the usable models; another key starts from nothing", async (t) => {
    save(stub.account("a", { us: true }));
    const p = await start(t);
    assert.deepEqual(await p.offered(), [], "not pi's own list");
    await p.checker.checkNow();
    assert.ok((await p.offered()).includes(FLASH_US) && !(await p.offered()).includes(FLASH));
    save(stub.account("b", { verdicts: { "*": "down" } }));
    await p.fw.sync();
    assert.deepEqual(await p.offered(), [], "before b's check");
    await p.checker.checkNow();
    assert.deepEqual(await p.offered(), [], "after b's check failed");
    assert.equal(readFireworksFile()!.host, "standard");
  });

  test("pi's other refreshes and registrations never bring a model back", async (t) => {
    save(stub.account("a", { us: true }));
    const p = await start(t);
    await p.checker.checkNow();
    const before = await p.offered();
    p.runtime.registerProvider("other", { baseUrl: "http://127.0.0.1:9", apiKey: "x", api: "openai-completions", models: [{ id: "m", name: "m", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100 }] });
    const atOnce = p.runtime.getAvailableSnapshot().filter((m) => m.provider === "fireworks").map((m) => m.id);
    assert.deepEqual(atOnce, before, "in the moment before pi has filtered its list again");
    await p.runtime.refresh({ allowNetwork: false });
    assert.deepEqual(await p.offered(), before);
  });

  test("a removed key offers nothing; the environment's key that takes over is a new key; a command key is neither run nor checked by Sova", async (t) => {
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    save(null);
    await p.checker.keyChanged();
    assert.deepEqual([await p.fw.key(), await p.offered()], [null, []]);
    t.after(() => delete process.env.FIREWORKS_API_KEY);
    process.env.FIREWORKS_API_KEY = stub.account("env", { us: true });
    await p.checker.keyChanged();
    assert.equal(p.checker.checking(), true);
    await p.checker.checkNow();
    assert.ok((await p.offered()).includes(FLASH_US));
    // In models.json, where pi runs a command only when it sends: a run here would be Sova's, and the tier guard
    // fails this file for it. (pi runs one in auth.json itself, each time it lists its models.)
    delete process.env.FIREWORKS_API_KEY;
    modelsJson({ apiKey: "!echo fw-stub-env" });
    const asked = stub.requests.length;
    await p.checker.keyChanged();
    await p.checker.checkNow();
    assert.deepEqual([await p.fw.key(), await p.offered(), stub.requests.length], [null, [], asked]);
  });
});

describe("at once", () => {
  test("every way pi answers what is available goes by the key and the check of that moment, with nothing synced", async (t) => {
    const a = stub.account("a"), b = stub.account("b", { us: true });
    save(a);
    const server = await start(t);
    await server.checker.checkNow();
    // Another process, open since before: no watch has fired and nobody has told it anything.
    const chat = await start(t);
    const registry = new ModelRegistry(chat.runtime);
    const ways = async () => {
      const of = (l: readonly { provider: string; id: string }[]) => l.filter((m) => m.provider === "fireworks").map((m) => m.id);
      return [of(registry.getAvailable()), of(chat.runtime.getAvailableSnapshot()), of(await chat.runtime.getAvailable()), of(await chat.runtime.getAvailable("fireworks"))];
    };
    const all = async (want: (l: string[]) => boolean, when: string) => {
      for (const [n, list] of (await ways()).entries()) assert.ok(want(list), `${when}, way ${n}: ${list}`);
    };
    for (let n = 0; n < 5; n++) {
      save(b);
      await all((l) => l.length === 0, "b saved, not checked");
      await server.checker.keyChanged();
      await server.checker.checkNow();
      await all((l) => l.includes(FLASH_US) && !l.includes(FLASH), "b checked");
      save(a);
      await all((l) => l.length === 0, "a saved, b's list still in the file");
      await server.checker.keyChanged();
      await server.checker.checkNow();
      await all((l) => l.includes(FLASH) && !l.includes(FLASH_US), "a checked");
    }
    save(null);
    await all((l) => l.length === 0, "no key");
  });

  test("auth.json caught half-written is read as it last was, not as no key", async (t) => {
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const before = p.runtime.getAvailableSnapshot().length;
    const whole = readFileSync(file("auth.json"), "utf8");
    for (const part of ["", whole.slice(0, 20)]) {
      writeFileSync(file("auth.json"), part);
      assert.equal(p.runtime.getAvailableSnapshot().length, before);
    }
    writeFileSync(file("auth.json"), "{}");
    assert.deepEqual(p.runtime.getAvailableSnapshot().filter((m) => m.provider === "fireworks"), []);
  });

  test("a key that names a variable is the key it stands for", async (t) => {
    t.after(() => delete process.env.FW_TEST_NAMED);
    process.env.FW_TEST_NAMED = stub.account("a");
    save("$FW_TEST_NAMED");
    const p = await start(t);
    await p.checker.checkNow();
    assert.equal(readFireworksFile()!.fp, keyFingerprint("fw-stub-a"));
    assert.ok((await p.offered()).includes(FLASH));
  });
});

describe("a chat", () => {
  test("already open, it follows the key and the address with nothing done to it", async (t) => {
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), model("muse-spark-open"));
    assert.equal((await say(session)).text, replyText(model("muse-spark-open"), "standard", "a"));
    save(stub.account("b", { us: true }));
    await p.checker.keyChanged();
    await p.checker.checkNow();
    assert.equal((await say(session)).text, replyText(model("muse-spark-open"), "us", "b"));
    assert.deepEqual(stub.strays, []);
  });

  test("with a key nothing was checked for, the message is refused by Sova and nothing is sent, before any sync", async (t) => {
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH);
    save(stub.account("b"));
    assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED);
    assert.deepEqual(chats(), []);
    assert.ok(!stub.requests.some((r) => r.key === "b"));
  });

  test("on a model that left the list, or after a key change, it reopens on that model and shows Fireworks' reason", async (t) => {
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const manager = SessionManager.create(scratchAgentDir, file("sessions"));
    await say(await p.open(manager, FAST));
    const reopen = async (why: string) => {
      const q = await start(t);
      // As openPiSession opens it: on the model its file records, handed to pi.
      const session = await q.open(SessionManager.open(manager.getSessionFile()!), await q.fw.hold(FAST));
      assert.equal(session.model?.id, FAST, why);
      assert.ok(!(await q.offered()).includes(FAST), `${why}: not offered`);
      return session;
    };
    stub.account("a", { verdicts: { [FAST]: "policy" } });
    await p.checker.checkNow();
    const refused = readFireworksFile()!.models.find((m) => m.id === FAST)!;
    assert.ok(refused, `the check left ${FAST} out: ${JSON.stringify({ last: readFireworksFile()!.last, asked: stub.requests.filter((r) => r.model === FAST).map((r) => [r.call, r.host, r.key, r.status]), models: readFireworksFile()!.models.map((m) => `${m.id}:${m.state}`) })}`);
    assert.equal(refused.state, "refused");
    assert.match((await say(await reopen("refused"))).error!, new RegExp(refused.reason!.slice(0, 30).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    save(stub.account("b"));
    assert.equal((await say(await reopen("an unchecked key"))).error, FIREWORKS_NOT_CHECKED);
  });

  test("with no key left, it keeps its model and says why its message wasn't sent; nothing is offered, hand-written or not", async (t) => {
    modelsJson({ models: [{ id: "mine/bare" }] });
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH);
    await say(session);
    const sent = chats().length;
    save(null);
    for (const when of ["before the process takes it in", "after"]) {
      assert.equal((await say(session)).error, FIREWORKS_NO_KEY, when);
      await p.checker.keyChanged();
    }
    assert.deepEqual([await p.fw.key(), await p.offered(), chats().length], [null, [], sent]);
    assert.ok(!(await (await start(t)).runtime.checkAuth("fireworks")), "a process with no chat on one has no Fireworks at all");
  });

  test("on a US version hidden by its standard one, it carries on, also after a reopen", async (t) => {
    save(stub.account("a", { us: true }));
    const p = await start(t);
    await p.checker.checkNow();
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH_US);
    stub.account("a", {});
    await p.checker.checkNow();
    assert.ok((await p.offered()).includes(FLASH) && !(await p.offered()).includes(FLASH_US));
    // Read while pi refreshes beside it, when pi answers with its list not yet filtered.
    const beside = p.runtime.refresh({ allowNetwork: false });
    assert.ok(!(await p.offered()).includes(FLASH_US), "not for a moment");
    await beside;
    assert.equal((await say(session)).text, replyText(FLASH_US, "standard", "a"));
    const q = await start(t);
    const again = await q.open(SessionManager.inMemory(scratchAgentDir), await q.fw.hold(FLASH_US));
    assert.equal((await say(again)).text, replyText(FLASH_US, "standard", "a"));
    assert.ok(!(await q.offered()).includes(FLASH_US));
  });
});

describe("models.json", () => {
  const PROXY = "https://proxy.example.invalid/v1";
  test("hand-written models stay offered as written in every state, win on the same id, and the file isn't touched", async (t) => {
    modelsJson({ models: [{ id: "mine/bare" }, { id: "mine/proxied", api: "openai-completions", baseUrl: PROXY }, { id: FLASH, name: "My Flash", baseUrl: PROXY }, { id: KIMI }] });
    const text = readFileSync(file("models.json"), "utf8");
    save(stub.account("a"));
    const today = new Map((await (await ModelRuntime.create()).getAvailable()).filter((m) => m.provider === "fireworks").map((m) => [m.id, m]));
    const p = await start(t);
    const mine = ["mine/bare", "mine/proxied", FLASH, KIMI];
    const same = async (when: string) => {
      const now = new Map((await p.runtime.getAvailable()).filter((m) => m.provider === "fireworks").map((m) => [m.id, m]));
      for (const id of mine) assert.deepEqual(now.get(id), today.get(id), `${id} ${when}: as pi alone gives it`);
      return now;
    };
    assert.equal((await same("unchecked")).size, mine.length);
    await p.checker.checkNow();
    assert.ok((await same("checked")).has(FAST), "the checked list is beside them");
    assert.ok(!readFireworksFile()!.models.some((m) => mine.includes(m.id)), "neither asked about nor counted");
    save(stub.account("b"));
    await p.fw.sync();
    assert.equal((await same("another key")).size, mine.length);
    assert.equal(readFileSync(file("models.json"), "utf8"), text);

    // It goes to the address it names; the stand-in refuses that host and notes the request.
    await say(await p.open(SessionManager.inMemory(scratchAgentDir), "mine/proxied"));
    assert.deepEqual(stub.strays.map((s) => s.host), ["proxy.example.invalid"]);
  });

  test("a provider address there moves no checked model: its key still goes only to Fireworks, or nowhere", async (t) => {
    modelsJson({ baseUrl: PROXY });
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), FAST);
    assert.equal((await say(session)).text, replyText(FAST, "standard", "a"));
    save(stub.account("b"));
    await p.fw.sync();
    assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED, "with no model of its API left in the list");
    assert.ok(!p.runtime.getAvailableSnapshot().some((m) => m.provider === "fireworks"), "though pi has that model in its own list then");
    assert.deepEqual(stub.strays, []);
  });

  /** The ways the file changes: rewritten, replaced by an editor, its link pointed elsewhere. */
  const real = file("pi-config-models.json");
  const write: Record<string, (json: object) => void> = {
    rewritten: (json) => writeFileSync(real, JSON.stringify({ providers: { fireworks: json } })),
    replaced: (json) => {
      writeFileSync(`${real}.new`, JSON.stringify({ providers: { fireworks: json } }));
      renameSync(`${real}.new`, real);
    },
    relinked: (json) => {
      writeFileSync(`${real}.2`, JSON.stringify({ providers: { fireworks: json } }));
      symlinkSync(`${real}.2`, file("models.link"));
      renameSync(file("models.link"), file("models.json"));
    },
  };

  test("a key changed there, when it is the one in use, is checked by itself; an open chat drops the old list and key at once", async (t) => {
    write.rewritten!({ apiKey: stub.account("first") });
    symlinkSync(real, file("models.json"));
    const server = await start(t, true);
    await server.checker.checkNow();
    const chat = await start(t);
    const session = await chat.open(SessionManager.inMemory(scratchAgentDir), FLASH);
    assert.equal((await say(session)).text, replyText(FLASH, "standard", "first"));
    for (const how of Object.keys(write)) {
      const key = stub.account(how);
      const hold = stub.hold({ call: "check", key: how });
      write[how]!({ apiKey: key });
      assert.deepEqual(chat.runtime.getAvailableSnapshot().filter((m) => m.provider === "fireworks"), [], `${how}: nothing offered before its check`);
      const sent = chats().length;
      assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED, how);
      assert.equal(chats().length, sent, `${how}: not sent with the old key either`);
      await hold.waiting();
      hold.release();
      await until(`${how}: the new key's list`, () => readFireworksFile()?.fp === keyFingerprint(key) && !server.checker.checking());
      assert.ok((await chat.offered()).includes(FLASH), how);
      assert.equal((await say(session)).text, replyText(FLASH, "standard", how));
    }
  });

  test("a key named by a variable there is never taken for the one the name before it stood for", async (t) => {
    const names = ["FW_TEST_OLD", "FW_TEST_NEW"];
    t.after(() => names.forEach((n) => delete process.env[n]));
    process.env.FW_TEST_OLD = stub.account("old");
    const next = (process.env.FW_TEST_NEW = stub.account("new"));
    write.rewritten!({ apiKey: "$FW_TEST_OLD" });
    symlinkSync(real, file("models.json"));
    const p = await start(t), quiet = await start(t);
    await p.checker.checkNow();
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH);
    assert.equal((await say(session)).text, replyText(FLASH, "standard", "old"));
    const sent = chats().length;
    write.rewritten!({ apiKey: "$FW_TEST_NEW" });
    assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED, "before pi has loaded the file again");
    assert.equal(chats().length, sent);
    assert.equal(await quiet.fw.key(), next, "asked for before anything was synced");
    await p.checker.keyChanged();
    await p.checker.checkNow();
    assert.equal((await say(session)).text, replyText(FLASH, "standard", "new"));
  });

  test("an edit that leaves the key in use alone checks nothing, and its hand-written models take effect", async (t) => {
    for (const where of ["models.json", "auth.json"]) {
      const key = stub.account("a");
      rmSync(file("models.json"), { force: true });
      save(where === "auth.json" ? key : null);
      // With a key in auth.json the one here isn't in use, so it may change too.
      const rest = (n: number) => ({ apiKey: where === "auth.json" ? stub.account(`unused-${n}`) : key });
      write.rewritten!({ ...rest(0), models: [{ id: "mine/one", name: "One" }] });
      symlinkSync(real, file("models.json"));
      const server = await start(t, true), chat = await start(t);
      await server.checker.checkNow();
      const asked = stub.requests.length;
      for (const [n, how] of Object.keys(write).entries()) {
        write[how]!({ ...rest(n + 1), models: [{ id: "mine/one", name: how }, { id: `mine/${how}` }] });
        for (const p of [server, chat]) {
          const named = async () => (await p.runtime.getAvailable()).filter((m) => m.id.startsWith("mine/")).map((m) => `${m.id} ${m.name}`);
          await until(`${where}, ${how}: the entries`, async () => (await named()).join() === `mine/one ${how},mine/${how} mine/${how}`);
          assert.ok((await p.offered()).includes(FLASH), "beside the checked ones");
        }
      }
      assert.deepEqual([server.checker.checking(), stub.requests.length], [false, asked], where);
    }
  });

  test("caught half-written, it is read as it last was, not as gone", async (t) => {
    const key = stub.account("a");
    write.rewritten!({ apiKey: key, models: [{ id: "mine/one" }] });
    symlinkSync(real, file("models.json"));
    const server = await start(t, true);
    await server.checker.checkNow();
    const before = await server.offered(), asked = stub.requests.length;
    const whole = readFileSync(real, "utf8");
    for (const part of ["", whole.slice(0, 40)]) {
      writeFileSync(real, part);
      await server.fw.sync(); // as any change beside it sets off: pi must not load what can't be read
      await new Promise((r) => setTimeout(r, 100)); // longer than the watch takes to see this write
      assert.deepEqual([await server.fw.key(), await server.offered(), stub.requests.length], [key, before, asked]);
    }
    writeFileSync(real, whole);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual([await server.offered(), stub.requests.length], [before, asked]);
  });

  test("it is read as pi reads it: line comments and trailing commas, but nothing inside a string", () => {
    assert.deepEqual(plainJson('\uFEFF{ "a": "http://x, }", // note\n "b": [1, 2, ], }'), { a: "http://x, }", b: [1, 2] });
  });
});

describe("the server's check", () => {
  test("a key that changes during a check drops its findings and is checked itself", async (t) => {
    save(stub.account("a", { us: true }));
    const p = await start(t);
    const hold = stub.hold({ call: "check", key: "a" });
    const running = p.checker.checkNow();
    await hold.waiting();
    const b = stub.account("b");
    save(b);
    await p.checker.keyChanged();
    hold.release();
    await running;
    const saved = readFireworksFile()!;
    assert.deepEqual([saved.fp, saved.host], [keyFingerprint(b), "standard"]);
    assert.ok((await p.offered()).includes(FLASH));
  });

  test("a key changed in auth.json by anyone during a check is noticed even before anyone says so", async (t) => {
    save(stub.account("a", { us: true }));
    const p = await start(t);
    const hold = stub.hold({ call: "check", key: "a" });
    const running = p.checker.checkNow();
    await hold.waiting();
    const b = stub.account("b");
    save(b);
    hold.release();
    await running;
    assert.equal(readFireworksFile()!.fp, keyFingerprint(b));
  });

  test("the same key again starts no check", async (t) => {
    save(stub.account("a"));
    const p = await start(t);
    await p.checker.checkNow();
    const asked = stub.requests.length;
    await p.checker.keyChanged();
    assert.deepEqual([p.checker.checking(), stub.requests.length], [false, asked]);
  });
});
