// Run: pnpm test server/harness/pi/fireworks.test.ts. Sova's Fireworks provider on pi's real model runtime and
// sessions, with the stand-in Fireworks as this process's fetch: §app.fireworks-provider/everywhere, /key-binding,
// /hand-written, /refused-in-chat, /refresh. What only separate processes can show is in checker's integration files.
import { dropScratchAgentDir, scratchAgentDir } from "../../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, beforeEach, describe, test } from "node:test";
import { applyModelLevels, CACHE_FILE } from "../../../pi-config/extensions/model-levels/core";
import { queueSnapshot, writeProviderLimits } from "../../../pi-config/extensions/provider-limits/gate";
import { applyGates } from "../../../pi-config/extensions/provider-limits/index";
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
  for (const f of ["auth.json", "models.json", "models.link", "pi-config-models.json", "pi-config-models.json.2", "sova/fireworks-models.json", "provider-limits.json", "provider-limits", CACHE_FILE]) rmSync(file(f), { force: true, recursive: true });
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

  /** A runtime whose whole pass waits midway, where any of this module's refreshes could land (P58). `during(work)`:
      whether a whole read begun now, with `work` started inside it, has the other provider's sign-in. Only the read's
      first pass waits: one it runs again goes through. */
  const passHeld = async (t: { after(fn: () => void): void }) => {
    const runtime = await ModelRuntime.create();
    const fw = (await installFireworks(runtime, { watchMs: 60_000 }))!;
    t.after(() => fw.stop());
    const inner = (runtime as unknown as { models: { getAvailable(p?: string, o?: object): Promise<unknown> } }).models;
    const pass = inner.getAvailable.bind(inner);
    let open = (): void => undefined;
    let holding = false;
    inner.getAvailable = async (p, o) => {
      if (p === undefined && holding) {
        holding = false;
        await new Promise<void>((r) => (open = r));
      }
      return pass(p, o);
    };
    const during = async (work: () => Promise<unknown>) => {
      holding = true;
      const read = runtime.getAvailable();
      const done = work();
      await Promise.race([done, new Promise((r) => setTimeout(r, 200))]);
      open();
      const signedIn = (await read).some((m) => m.provider === "deepseek");
      await done;
      return signedIn;
    };
    return { runtime, fw, during };
  };
  const otherSignIn = (on: boolean) => writeFileSync(file("auth.json"), JSON.stringify(on ? { deepseek: { type: "api_key", key: "other-provider" } } : {}));

  test("a sign-in or sign-out in auth.json is in a whole read made after it, though this module's own refresh lands during that read", async (t) => {
    const { fw, during } = await passHeld(t);
    for (const [key, signedIn] of [["a", true], [null, false]] as const) {
      save(key && stub.account(key));
      assert.equal(await during(() => fw.sync()), signedIn, signedIn ? "signed in, the read still answered the list from before" : "signed out, the read still answered the list from before");
    }
  });

  test("so is one when a chat opens on a model not offered during that read", async (t) => {
    const { fw, during } = await passHeld(t);
    for (const [id, signedIn] of [[FAST, true], [KIMI, false]] as const) {
      otherSignIn(signedIn);
      assert.equal(await during(() => fw.hold(id)), signedIn, `${signedIn ? "signed in" : "signed out"}, the read still answered the list from before`);
    }
  });

  test("so is one when the key is asked for after models.json names another variable, during that read", async (t) => {
    const names = ["FW_TEST_ONE", "FW_TEST_TWO", "FW_TEST_THREE"];
    t.after(() => names.forEach((n) => delete process.env[n]));
    for (const n of names) process.env[n] = stub.account(n);
    otherSignIn(false);
    modelsJson({ apiKey: "$FW_TEST_ONE" });
    const { fw, during } = await passHeld(t);
    for (const [name, signedIn] of [["FW_TEST_TWO", true], ["FW_TEST_THREE", false]] as const) {
      otherSignIn(signedIn);
      modelsJson({ apiKey: `$${name}` });
      assert.equal(await during(() => fw.key()), signedIn, `${signedIn ? "signed in" : "signed out"}, the read still answered the list from before`);
      assert.equal(await fw.key(), process.env[name], "the key the new name stands for");
    }
  });

  test("so is one when pi's own sign-in or sign-out of another provider lands during that read, and pi's record of who is signed in follows", async (t) => {
    const { runtime, during } = await passHeld(t);
    const zai = { type: "api_key", key: "fake-zai-key" };
    const answer = { prompt: async () => zai.key, notify() {} } as never;
    const deepseek = { type: "api_key", key: "other-provider" };
    // From the opposite state, read: the other provider's sign-in (or sign-out) is saved before the read begins, and
    // pi's own for zai lands inside it.
    for (const [signedIn, from, to, work] of [
      [true, {}, { deepseek }, () => runtime.login("zai", "api_key", answer)],
      [false, { deepseek, zai }, { zai }, () => runtime.logout("zai")],
    ] as const) {
      writeFileSync(file("auth.json"), JSON.stringify(from));
      assert.equal((await runtime.getAvailable()).some((m) => m.provider === "deepseek"), !signedIn, "the state before");
      writeFileSync(file("auth.json"), JSON.stringify(to));
      const how = signedIn ? "signed in" : "signed out";
      assert.equal(await during(work), signedIn, `${how}, the read still answered the list from before`);
      assert.equal(runtime.hasConfiguredAuth("deepseek"), signedIn, `${how}, pi's record of it still the one from before`);
    }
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

  test("the provider taken out there while its key is in use: a chat's next message is Sova's to refuse, not sent by pi's own client", async (t) => {
    t.after(() => delete process.env.FIREWORKS_API_KEY);
    process.env.FIREWORKS_API_KEY = stub.account("env");
    for (const how of Object.keys(write)) {
      rmSync(file("models.json"), { force: true });
      write.rewritten!({ apiKey: stub.account("there") });
      symlinkSync(real, file("models.json"));
      const p = await start(t, true);
      await p.checker.checkNow();
      const session = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH);
      assert.equal((await say(session)).text, replyText(FLASH, "standard", "there"));
      const sent = chats().length;
      const hold = stub.hold({ call: "check", key: "env" });
      if (how === "rewritten") writeFileSync(real, "{}");
      else if (how === "replaced") (writeFileSync(`${real}.new`, "{}"), renameSync(`${real}.new`, real));
      else rmSync(file("models.json"));
      // Before pi has loaded the file again, while it does, and after.
      for (let n = 0; n < 4; n++) assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED, `${how}, message ${n + 1}`);
      await hold.waiting();
      assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED, how);
      assert.deepEqual([chats().length, stub.strays], [sent, []], how);
      assert.ok(!p.runtime.getAvailableSnapshot().some((m) => m.provider === "fireworks"), "nor is the chat's model offered");
      hold.release();
      await until("the environment's key to be checked", () => readFireworksFile()?.fp === keyFingerprint("fw-stub-env") && !p.checker.checking());
      assert.equal((await say(session)).text, replyText(FLASH, "standard", "env"), how);
      p.fw.stop();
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

describe("a request limit (the provider-limits extension's own code)", () => {
  type Started = Awaited<ReturnType<typeof start>>;
  const limit = (limits: Record<string, number>) => writeProviderLimits(scratchAgentDir, { version: 1, limits });
  /** What the extension does at a session's start and before each turn, through the calls pi gives it. */
  const gate = ({ runtime }: Started) => applyGates({ registerProvider: (name, config) => runtime.registerProvider(name, config) }, new ModelRegistry(runtime) as never, () => scratchAgentDir);
  const waits = (n: number) => until(`${n} waiting`, () => queueSnapshot(scratchAgentDir).find((q) => q.provider === "fireworks")?.waiting.length === n);
  /** An offered model of each of pi's two Fireworks clients. */
  const perApi = async (p: Started) => ["openai-completions", "anthropic-messages"].map((api) => {
    const of = p.runtime.getAvailableSnapshot().find((m) => m.provider === "fireworks" && m.api === api);
    assert.ok(of, api);
    return of.id;
  });
  /** One chat's request held at Fireworks, another's waiting for its turn. */
  const queued = async (p: Started, on = FLASH, second = on) => {
    const [one, two] = [await p.open(SessionManager.inMemory(scratchAgentDir), on), await p.open(SessionManager.inMemory(scratchAgentDir), second)];
    const hold = stub.hold({ call: "chat" });
    const first = say(one);
    await hold.waiting();
    const waiting = say(two);
    await waits(1);
    return { hold, first, waiting, sent: chats().length };
  };

  test("the checked models stay, at the key's address, on both clients, however often it is registered", async (t) => {
    save(stub.account("a", { us: true }));
    limit({ fireworks: 1 });
    const p = await start(t);
    assert.deepEqual(gate(p), [], "nothing is listed before the first check");
    await p.checker.checkNow();
    const before = await p.offered();
    const open = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH_US);
    assert.deepEqual([gate(p), gate(p)], [["fireworks"], []], "taken once");
    await p.runtime.refresh({ allowNetwork: false });
    assert.deepEqual(await p.offered(), before);
    assert.ok(!p.runtime.getModel("fireworks", FLASH), "pi's own list isn't back");
    assert.equal((await say(open)).text, replyText(FLASH_US, "us", "a"));
    for (const id of await perApi(p)) assert.equal((await say(await p.open(SessionManager.inMemory(scratchAgentDir), id))).text, replyText(id, "us", "a"));
    assert.deepEqual([[...new Set(chats().map((r) => r.host))], stub.strays], [["us"], []]);
  });

  test("with one at a time a second request waits, on both clients, and one made with stream() too", async (t) => {
    save(stub.account("a"));
    limit({ fireworks: 1 });
    const p = await start(t);
    await p.checker.checkNow();
    gate(p);
    for (const id of await perApi(p)) {
      const { hold, first, waiting, sent } = await queued(p, id);
      const plain = p.runtime.complete(p.runtime.getModel("fireworks", id)!, { messages: [{ role: "user", content: "hello", timestamp: 1 }] } as never);
      await waits(2);
      assert.equal(chats().length, sent, id);
      hold.release();
      assert.deepEqual([(await first).text, (await waiting).text], [replyText(id, "standard", "a"), replyText(id, "standard", "a")]);
      assert.equal((await plain).stopReason, "stop");
    }
  });

  test("raised, set anew and removed, it holds from the next request on, and a waiting one goes", async (t) => {
    save(stub.account("a"));
    limit({ fireworks: 1 });
    const p = await start(t);
    await p.checker.checkNow();
    gate(p);
    for (const next of [{ fireworks: 2 }, {}] as Record<string, number>[]) {
      limit({ fireworks: 1 });
      const { hold, first, waiting, sent } = await queued(p);
      limit(next);
      await until(`the waiting one to go with ${JSON.stringify(next)}`, () => chats().length === sent + 1);
      hold.release();
      for (const turn of [first, waiting]) assert.equal((await turn).text, replyText(FLASH, "standard", "a"));
    }
  });

  test("a key changed while a request waits counts: the new one's address, or a refusal in Sova's own words", async (t) => {
    const changes: [string, (p: Started) => Promise<unknown>, string | { error: string }][] = [
      ["a new key, checked", async (p) => (save(stub.account("b")), await p.checker.keyChanged(), await p.checker.checkNow()), replyText(FLASH_US, "standard", "b")],
      ["a new key, not checked", async () => save(stub.account("c")), { error: FIREWORKS_NOT_CHECKED }],
      // In models.json: one in auth.json pi runs itself, at the refresh that follows the change.
      ["a command key", async () => (modelsJson({ apiKey: "!echo fw-stub-d" }), save(null)), { error: FIREWORKS_NOT_CHECKED }],
      ["no key", async () => save(null), { error: FIREWORKS_NO_KEY }],
    ];
    for (const [what, change, want] of changes) {
      rmSync(file("models.json"), { force: true });
      save(stub.account("a", { us: true }));
      limit({ fireworks: 1 });
      const p = await start(t);
      await p.checker.checkNow();
      gate(p);
      const { hold, first, waiting, sent } = await queued(p, FLASH_US);
      await change(p);
      hold.release();
      await first;
      const turn = await waiting;
      if (typeof want === "string") assert.equal(turn.text, want, what);
      else assert.deepEqual([turn.error, chats().length], [want.error, sent], what);
      p.fw.stop();
    }
  });

  test("a request that would be refused now is refused at once, not after its wait", async (t) => {
    save(stub.account("a"));
    limit({ fireworks: 1 });
    const p = await start(t);
    await p.checker.checkNow();
    gate(p);
    const other = await p.open(SessionManager.inMemory(scratchAgentDir), FAST);
    const session = await p.open(SessionManager.inMemory(scratchAgentDir), FLASH);
    const hold = stub.hold({ call: "chat" });
    const first = say(other);
    await hold.waiting();
    save(stub.account("b"));
    assert.equal((await say(session)).error, FIREWORKS_NOT_CHECKED);
    save(null);
    assert.equal((await say(session)).error, FIREWORKS_NO_KEY);
    hold.release();
    await first;
  });

  test("models written by hand stay as written and count in the same limit, with the key in use when their turn comes", async (t) => {
    modelsJson({ models: [{ id: "mine/one" }] });
    save(stub.account("a"));
    limit({ fireworks: 1 });
    const p = await start(t);
    await p.checker.checkNow();
    const before = p.runtime.getModel("fireworks", "mine/one");
    gate(p);
    assert.deepEqual(p.runtime.getModel("fireworks", "mine/one"), before);
    const { hold, first, waiting, sent } = await queued(p, FLASH, "mine/one");
    save(stub.account("b"));
    hold.release();
    await first;
    await waiting;
    assert.deepEqual(chats().slice(sent).map((r) => [r.model, r.key]), [["mine/one", "b"]]);
  });

  test("any other provider is registered with pi as ever", async (t) => {
    save(stub.account("a"));
    limit({ fireworks: 1, deepseek: 3 });
    const p = await start(t);
    await p.checker.checkNow();
    const alone = await ModelRuntime.create();
    assert.deepEqual(gate(p).sort(), ["deepseek", "fireworks"]);
    applyGates({ registerProvider: (name, config) => alone.registerProvider(name, config) }, new ModelRegistry(alone) as never, () => scratchAgentDir);
    const [ours, pis] = [p.runtime, alone].map((r) => r.getRegisteredProviderConfig("deepseek")!);
    assert.deepEqual([Object.keys(ours!), ours!.api, typeof ours!.streamSimple], [Object.keys(pis!), pis!.api, "function"]);
    assert.deepEqual(p.runtime.getModels("deepseek"), alone.getModels("deepseek"));
  });

  test("another extension that registers fireworks itself gets it, with its own models, under the limit too", async (t) => {
    save(null);
    limit({ fireworks: 1 });
    const theirs = { baseUrl: "http://127.0.0.1:9", apiKey: "theirs", api: "openai-completions", models: [{ id: "theirs/one", name: "One", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100 }] };
    for (const when of ["after the limit's call", "before it"]) {
      save(stub.account("a"));
      const p = await start(t);
      await p.checker.checkNow();
      if (when === "after the limit's call") gate(p);
      save(null);
      p.runtime.registerProvider("fireworks", theirs as never);
      gate(p);
      const now = p.runtime.getRegisteredProviderConfig("fireworks")!;
      assert.deepEqual([typeof now.streamSimple, now.models?.length], ["function", 1], when);
      await p.runtime.refresh({ allowNetwork: false });
      assert.deepEqual(await p.offered(), ["theirs/one"], when);
      assert.deepEqual(p.runtime.getAvailableSnapshot().filter((m) => m.provider === "fireworks").map((m) => m.id), ["theirs/one"], when);
      p.fw.stop();
    }
  });
});

describe("thinking levels for hand-written models (the model-levels extension's own code)", () => {
  const URL = "https://api.fireworks.ai/inference/v1", MINE = model("mine");
  /** What the extension does at a session's start, before each turn and when fresh levels land. */
  const levels = ({ runtime }: Awaited<ReturnType<typeof start>>) => applyModelLevels({ models: () => runtime.getModels() as never, register: (id, models) => runtime.registerProvider(id, { models } as never) }, { agentDir: scratchAgentDir });
  const byHand = () => {
    modelsJson({ baseUrl: URL, api: "openai-completions", models: [{ id: MINE, reasoning: true }] });
    // The extension reads the file as plain JSON.
    writeFileSync(file("models.json"), JSON.stringify(plainJson(readFileSync(file("models.json"), "utf8"))));
    writeFileSync(file(CACHE_FILE), JSON.stringify({ v: 1, providers: { fireworks: { fetchedAt: Date.now(), baseUrl: URL, models: { [MINE]: { source: "models.dev", reasoning: true, options: [{ type: "effort", values: ["low", "high"] }] } } } } }));
  };

  test("registering them before any check leaves Sova's provider: the checked models join beside them, under a limit too", async (t) => {
    byHand();
    for (const limited of [false, true]) {
      save(stub.account(`a-${limited}`, { us: true }));
      writeProviderLimits(scratchAgentDir, { version: 1, limits: limited ? { fireworks: 1 } : {} });
      const p = await start(t);
      const both = () => {
        const made = levels(p);
        applyGates({ registerProvider: (name, config) => p.runtime.registerProvider(name, config) }, new ModelRegistry(p.runtime) as never, () => scratchAgentDir);
        return made;
      };
      const mine = p.runtime.getModel("fireworks", MINE);
      const session = await p.open(SessionManager.inMemory(scratchAgentDir), MINE);
      assert.deepEqual(both(), ["fireworks"], "the extension makes its call");
      assert.deepEqual(await p.offered(), [MINE]);
      await p.checker.checkNow();
      both();
      const offered = await p.offered();
      assert.ok(offered.includes(MINE) && offered.includes(FLASH_US), `${offered}`);
      assert.deepEqual(p.runtime.getModel("fireworks", MINE), mine, "as written");
      await session.setModel(p.runtime.getModel("fireworks", FLASH_US) as never);
      assert.equal((await say(session)).text, replyText(FLASH_US, "us", `a-${limited}`));
      p.fw.stop();
    }
  });

  test("another extension's call goes to pi, for the very models written by hand too, and with the extension's own among them", async (t) => {
    byHand();
    save(stub.account("a"));
    for (const mixed of [false, true]) {
      const p = await start(t);
      const theirs: object[] = [{ ...p.runtime.getModel("fireworks", MINE), name: "Theirs" }];
      if (mixed) applyModelLevels({ models: () => p.runtime.getModels() as never, register: (_, models) => void theirs.push(...models.map((m) => ({ ...m, id: "levels/one" }))) }, { agentDir: scratchAgentDir });
      p.runtime.registerProvider("fireworks", { models: theirs } as never);
      assert.deepEqual(p.runtime.getModels("fireworks").map((m) => m.name), mixed ? ["Theirs", MINE] : ["Theirs"]);
      p.fw.stop();
    }
  });
});

describe("the server's check", () => {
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
