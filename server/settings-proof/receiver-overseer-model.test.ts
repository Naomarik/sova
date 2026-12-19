/**
 * The Overseer on a model turned off in Settings → Models (models.providers-off, models.models-off × overseer). Its
 * start keeps the model it was saved with (server/overseer.ts overseerLoadout reads the policy only when the Overseer's
 * own settings are saved: handoff-overseer.test.ts lists both as outside the record). What follows the policy is its
 * first turn: refused before anything is sent, by the same gate and in the same words as an open chat's next message
 * (server/chat-manager.ts assertModelAllowed, server/model-policy.ts modelDenial), whichever way the turn comes:
 *  - the user's message from the Overseer's page (a client's prompt through its chat handle);
 *  - a brief the server sends it under Brief Me (server/overseer.ts briefOverseer, a send with checkModel).
 * With the list emptied again, both go out (the message's request caught at the model's address). Unit tier: the
 * proof's in-process app and chats in this process; every request is refused before it leaves.
 *
 * Time: about 2.5 s, over the unit tier's 2 s target, and nearly all of it is importing the proof's in-process app
 * (harness.test.helper.ts proofEnv): a test that imports it and in-process chats and does nothing else takes 2.4 to
 * 3.0 s on this machine. Ceiling 5 s.
 */
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { json, PROOF_PI_MODEL, proofEnv } from "./harness.test.helper";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

const offline = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
globalThis.fetch = offline;
await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { ensureOverseer, overseerLoadout, briefOverseer } = await import("../overseer");
const { acquireChatHandle } = await import("../chat-handle");
const { until } = await import("../merge-queue/testing/queue-kit");
after(dropScratchAgentDir);

/** The words a refusal by the policy has (server/model-policy.ts modelDenial). */
const TURNED_OFF = "turned off in Settings → Models";
const [PROVIDER] = PROOF_PI_MODEL.split("/") as [string, string];

let env: ProofEnv;
let overseer: string;
let plain: string;

const save = async (id: string, v: unknown) => {
  const r = await ((SERVER_BINDINGS as Record<string, unknown>)[id] as SettingBinding).save(v as never, env);
  assert.ok(r.ok, `${id} = ${JSON.stringify(v)} refused`);
};
/** Save Changes on Settings → Models: the whole policy, one list replaced, as the screen sends it. */
async function policy(key: "disabledProviders" | "disabledModels", list: string[]): Promise<void> {
  const now = (await (await env.request("/api/settings/models")).json()) as Record<string, unknown>;
  const res = await env.request("/api/settings/models", json("PUT", { ...now, disabledProviders: [], disabledModels: [], [key]: list }));
  assert.ok(res.ok, `the policy wasn't saved: ${await res.text()}`);
}

/** Watches the model's address for a request carrying `text`, while `run` goes. */
async function watched(text: string, run: (sent: () => boolean) => Promise<string>): Promise<string> {
  let sent = false;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("http://127.0.0.1:9/") && (typeof init?.body === "string" ? init.body : await new Request(input, init).text()).includes(text)) sent = true;
    return offline(input, init);
  }) as typeof fetch;
  try {
    return await run(() => sent);
  } finally {
    globalThis.fetch = offline;
  }
}

let sends = 0;
/** A message typed in the chat's page: the refusal's words, or "allowed" (its request reached the model's address, its turn waited out). */
async function typed(path: string): Promise<string> {
  const chat = await acquireChatHandle(path);
  await until(() => !chat.mirror.running, "the chat's earlier turn to end");
  const text = `Go on. (overseer policy ${++sends})`;
  const got: { type: string; message?: string }[] = [];
  const client = { send: (m: { type: string; message?: string }) => void got.push(m) };
  chat.attach(client as never);
  try {
    return await watched(text, async (sent) => {
      chat.clientMessage(client as never, { type: "prompt", text, clientId: `c-${sends}` } as never);
      await until(() => sent() || got.some((m) => m.type === "error"), "the message to go out or be refused");
      const refused = got.find((m) => m.type === "error");
      if (refused) return refused.message ?? "";
      await until(() => !chat.mirror.running, "the message's turn to end");
      return "allowed";
    });
  } finally {
    chat.detach(client as never);
  }
}
/** A brief the server sends the Overseer (Brief Me): the refusal's words, or "allowed". */
async function brief(): Promise<string> {
  const chat = await acquireChatHandle(overseer);
  await until(() => !chat.mirror.running, "the Overseer's earlier turn to end");
  const body = `A session needs you. (overseer policy ${++sends})`;
  return watched(body, async (sent) => {
    try {
      await briefOverseer(body);
    } catch (e) {
      return (e as Error).message;
    }
    await until(sent, "the brief's model request");
    await until(() => !chat.mirror.running, "the brief's turn to end");
    return "allowed";
  });
}

before(async () => {
  env = await proofEnv(scratchAgentDir);
  // pi's retry off, so a turn whose request fails ends at once; new chats on the proof's model.
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROVIDER, defaultModel: PROOF_PI_MODEL.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
  await save("overseer.model", PROOF_PI_MODEL);
  await save("overseer.proactivity", "brief");
  overseer = (await ensureOverseer()).path;
  const cwd = join(env.agentDir, "overseer-policy-cwd");
  mkdirSync(cwd, { recursive: true });
  const made = (await (await env.request("/api/sessions", json("POST", { cwd }))).json()) as { path: string };
  plain = made.path;
  const set = await env.request("/api/sessions/configure", json("POST", { path: plain, model: PROOF_PI_MODEL }));
  assert.ok(set.ok, `the open chat wasn't put on ${PROOF_PI_MODEL}`);
});

describe("the Overseer's first turn follows the model policy as an open chat's does", () => {
  for (const [id, key, list] of [
    ["models.providers-off", "disabledProviders", [PROVIDER]],
    ["models.models-off", "disabledModels", [PROOF_PI_MODEL]],
  ] as const)
    test(`${id}: its model turned off, the Overseer's message and a brief are refused in an open chat's words; on again, both go out`, async () => {
      await policy(key, [...list]);
      // Its start keeps the model (outside the record): the turn is what refuses.
      assert.equal((await overseerLoadout(overseer)).model, PROOF_PI_MODEL);
      const chat = await typed(plain);
      assert.match(chat, new RegExp(TURNED_OFF), "an open chat on the model refuses its next message");
      assert.equal(await typed(overseer), chat, "the Overseer's message: the same refusal");
      assert.equal(await brief(), chat, "a brief to the Overseer: the same refusal");
      await policy(key, []);
      assert.equal(await typed(overseer), "allowed");
      assert.equal(await brief(), "allowed");
    });
});
