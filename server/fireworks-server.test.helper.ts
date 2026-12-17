// Test-only: a throwaway Sova server whose Fireworks is the stand-in, and the few acts the cross-process tests
// share: save a key as the page does, run and await a check, open chats, say something, start a worker.
// Used by server/fireworks-*.integration.test.ts.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { FireworksStub } from "./fireworks-stub.test.helper";
import { FAKE_KEY_PREFIX, serveFireworksStub } from "./fireworks-stub.test.helper";
import type { HBlock, HEntry } from "../shared/harness";
import type { ModelInfo } from "../shared/protocol";
import { authCookieName } from "./auth";
import { parsePi } from "./harness/pi/reader";
import { chatProcessEnvs } from "./testing/chat-process-env";
import { type HermeticServer, STAND_IN_MODEL, startHermeticServer } from "./testing/hermetic-server";

export const ref = (id: string) => `fireworks/${id}`;
export interface Chat {
  id: string;
  path: string;
}
export interface Turn {
  /** The whole reply, or what it ended with instead. */
  text: string;
  error?: string;
  model?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function until<T>(what: string, read: () => Promise<T | undefined | false | null> | T | undefined | false | null, ms = 30_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

export interface StubbedServerOptions {
  env?: Record<string, string>;
  /** The key pi's auth.json holds at the first start. */
  savedKey?: string;
  /** A saved list from before, as fireworks-models.json. */
  savedList?: unknown;
  /** pi-config extensions the chats load beside `subagents`. */
  extensions?: string[];
  /** Request limits already saved at the first start, by provider. */
  limits?: Record<string, number>;
  /** model-levels.json, as the model-levels extension would have fetched it. */
  levels?: unknown;
  /** More of models.json's providers (a hand-written Fireworks model). */
  providers?: Record<string, unknown>;
}

export async function startStubbedServer(stub: FireworksStub, opts: StubbedServerOptions = {}) {
  const served = await serveFireworksStub(stub);
  let s: HermeticServer;
  const authFile = () => join(s.agentDir, "auth.json");
  try {
    s = await startHermeticServer({
      extensions: ["subagents", ...(opts.extensions ?? [])],
      env: { ...served.env, SOVA_MODELS_FETCH: "on", ...opts.env },
      prepare: ({ agentDir }) => {
        // A refused turn ends at once, in Fireworks' words, instead of being tried again.
        const settings = join(agentDir, "settings.json");
        writeFileSync(settings, JSON.stringify({ ...JSON.parse(readFileSync(settings, "utf8")), retry: { enabled: false } }));
        if (opts.savedKey) writeFileSync(join(agentDir, "auth.json"), JSON.stringify({ fireworks: { type: "api_key", key: opts.savedKey } }), { mode: 0o600 });
        if (opts.savedList) writeFileSync(join(agentDir, "sova", "fireworks-models.json"), JSON.stringify(opts.savedList), { mode: 0o600 });
        if (opts.levels) writeFileSync(join(agentDir, "model-levels.json"), JSON.stringify(opts.levels));
        if (opts.limits) writeFileSync(join(agentDir, "provider-limits.json"), JSON.stringify({ version: 1, limits: opts.limits }));
        if (opts.providers) {
          const file = join(agentDir, "models.json");
          const json = JSON.parse(readFileSync(file, "utf8"));
          writeFileSync(file, JSON.stringify({ ...json, providers: { ...json.providers, ...opts.providers } }, null, 2));
        }
      },
    });
  } catch (err) {
    await served.stop();
    throw err;
  }

  async function call<T = any>(method: string, path: string, body?: unknown, as: "script" | "page" = "script"): Promise<{ status: number; body: T; raw: string }> {
    const who: Record<string, string> = as === "page" ? { cookie: `${authCookieName(s.agentDir)}=${s.token}` } : { "x-sova-token": s.token };
    const res = await fetch(`${s.base}${path}`, { method, headers: { ...who, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const raw = await res.text();
    let parsed: unknown = raw;
    try {
      parsed = JSON.parse(raw);
    } catch {
      // not JSON: the text itself
    }
    return { status: res.status, body: parsed as T, raw };
  }
  const ok = async <T = any>(method: string, path: string, body?: unknown, as?: "script" | "page"): Promise<T> => {
    const r = await call<T>(method, path, body, as);
    assert.ok(r.status === 200 || r.status === 201, `${method} ${path}: ${r.status} ${r.raw.slice(0, 300)}`);
    return r.body;
  };

  const entries = (file: string): readonly HEntry[] => (existsSync(file) ? parsePi(readFileSync(file, "utf8")).entries : []);
  const textOf = (blocks: readonly HBlock[]) => blocks.map((b) => ("text" in b && typeof b.text === "string" ? b.text : "")).join("");
  const replies = (file: string): Turn[] => entries(file).flatMap((e) => (e.kind === "assistant" ? [{ text: textOf(e.blocks), ...(e.error ? { error: e.error } : {}), ...(e.model ? { model: e.model } : {}) }] : []));
  /** A worker's transcript is in its parent's home, beside the parent's own. */
  const workerFile = (parent: Chat): string | undefined => {
    const dir = dirname(parent.path);
    const file = readdirSync(dir).find((f) => f.endsWith(".jsonl") && f !== basename(parent.path));
    return file && join(dir, file);
  };

  const api = {
    s,
    stub,
    call,
    ok,
    entries,
    replies,
    /** The Fireworks ids GET /api/models offers. */
    offered: async (): Promise<string[]> => (await ok<ModelInfo[]>("GET", "/api/models")).filter((m) => m.provider === "fireworks").map((m) => m.id).sort(),
    /** Save a key as Settings → Accounts does. */
    saveKey: (key: string) => ok("PUT", "/api/settings/accounts/keys/fireworks", { key }, "page"),
    removeKey: () => ok("DELETE", "/api/settings/accounts/keys/fireworks", undefined, "page"),
    /** Write a key straight into pi's auth.json, as login sync or another program does. */
    writeAuth(key: string | null): void {
      const auth = existsSync(authFile()) ? JSON.parse(readFileSync(authFile(), "utf8")) : {};
      if (key === null) delete auth.fireworks;
      else auth.fireworks = { type: "api_key", key };
      writeFileSync(authFile(), JSON.stringify(auth), { mode: 0o600 });
    },
    /** The saved list as it is on disk. */
    savedList: (): any => {
      const file = join(s.agentDir, "sova", "fireworks-models.json");
      return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
    },
    /** End the chat's process: its next message opens it anew, in a new one. */
    async endProcess(chat: Chat): Promise<void> {
      const pid = () => [...chatProcessEnvs(s.agentDir, s.pid)].find(([, env]) => env.SOVA_CHAT_ID === chat.id)?.[0];
      const was = pid();
      assert.ok(was, "the chat has a process");
      process.kill(was, "SIGTERM");
      await until("the chat's process to end", () => pid() !== was);
    },
    status: () => ok("GET", "/api/settings/models/check/fireworks"),
    /** The status once no check runs and `when` holds. */
    settled: (what: string, when: (st: any) => boolean = () => true) =>
      until(`the Fireworks status: ${what}`, async () => {
        const st = await api.status();
        return !st.checking && when(st) ? st : null;
      }),
    async newChat(model?: string): Promise<Chat> {
      const chat = await ok<Chat>("POST", "/api/sessions", { cwd: s.work });
      if (model) await ok("POST", "/api/sessions/configure", { path: chat.path, model });
      return chat;
    },
    /** Send `text` and wait for the turn it starts to end: its last reply. */
    async say(chat: Chat, text = "hello"): Promise<Turn> {
      const before = replies(chat.path).length;
      await ok("POST", "/api/sessions/prompt", { path: chat.path, text });
      await until("a reply", () => replies(chat.path).length > before);
      await until("the turn to end", async () => !(await ok("GET", `/api/sessions/summary?id=${chat.id}`)).busy);
      return replies(chat.path).at(-1)!;
    },
    /** A pi worker on `model`, started by a chat on the stand-in model (a new one, or `by`): its first reply. */
    async worker(model: string, task = "say where you are", by?: Chat): Promise<Turn> {
      const parent = by ?? (await api.newChat(STAND_IN_MODEL));
      await ok("POST", "/api/sessions/prompt", { path: parent.path, text: `[[call:agent_ops ${JSON.stringify({ op: "spawn", prompt: task, model, backend: "pi" })}]]` });
      const file = await until(`a worker on ${model}`, () => workerFile(parent) ?? failedSpawn(parent.path));
      await until("the worker's reply", () => replies(file).length > 0);
      return replies(file).at(-1)!;
    },
    /** No key went anywhere but Fireworks' two hosts, and none is in Sova's log or in any file but pi's auth.json and
        the `written` ones, where the test itself put a key. */
    assertKeyStayed(written: readonly string[] = []): void {
      assert.deepEqual(stub.strays.filter((r) => r.carriesKey), []);
      assert.ok(stub.requests.some((r) => r.key !== "none"), "keys were sent: the line above could have failed");
      assert.ok(!s.log().includes(FAKE_KEY_PREFIX), "a key in the server's log");
      const found: string[] = [];
      // The server is still running: a file listed a moment ago (a lock, a write's temp file) may be gone by
      // the time it is read. Only a file that no longer exists is skipped; every other failure still fails.
      const gone = <T>(read: () => T, none: T): T => {
        try {
          return read();
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "ENOENT") return none;
          throw err;
        }
      };
      const walk = (dir: string) => {
        for (const e of gone(() => readdirSync(dir, { withFileTypes: true }), [])) {
          const file = join(dir, e.name);
          // The tests' process driver records the environment each chat started with, an exported key included.
          if (opts.env?.FIREWORKS_API_KEY && file === join(s.agentDir, "sova", "chats", "procs")) continue;
          if (e.isDirectory()) walk(file);
          else if (e.isFile() && file !== authFile() && !written.includes(file) && gone(() => readFileSync(file).includes(FAKE_KEY_PREFIX), false)) found.push(file.slice(s.scratch.length + 1));
        }
      };
      walk(s.scratch);
      assert.deepEqual(found, [], "a key in a saved file");
    },
    async stop(): Promise<void> {
      await s.stop();
      await served.stop();
    },
  };
  /** A refused spawn says why in its tool result: fail with that instead of a timeout. */
  function failedSpawn(path: string): null {
    const refused = entries(path).find((e) => e.kind === "tool-result" && e.isError);
    if (refused?.kind === "tool-result") throw new Error(`spawn refused: ${textOf(refused.blocks).slice(0, 500)}`);
    return null;
  }
  return api;
}
export type StubbedServer = Awaited<ReturnType<typeof startStubbedServer>>;
