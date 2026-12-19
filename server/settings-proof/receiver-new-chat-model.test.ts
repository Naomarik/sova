/**
 * A model turned off in Settings → Models (models.providers-off, models.models-off × new-chats) meets a new chat at two
 * gates, and each is proven here on its own:
 *  - the start site: a new chat on a default profile whose model is off is refused the default before anything of it is
 *    written (server/session-profile-routes.ts applyProfile, "a pick that can't apply writes nothing", and the models-only
 *    path in server/default-start.ts startOn): the POST says why, and the chat's branch holds no profile entry. Only this
 *    gate keeps the entry out: without it the pick writes its entry and fails later, at the model;
 *  - the chat itself: setting a turned-off model on an open chat is refused and the chat keeps its model
 *    (server/chat-manager.ts setModel, modelDenial). Only this gate is on that road: no start site is crossed.
 * Both refuse in the policy's words (server/model-policy.ts modelDenial). With the list emptied again, both go through,
 * so neither test passes on a world where nothing could be set. Unit tier: the proof's in-process app and chats in this
 * process; no request leaves.
 */
import "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { after, before, describe, test } from "node:test";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { json, PROOF_PI_OTHER, PROOF_PI_SEER, proofEnv } from "./harness.test.helper";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { cwdOf } from "./bindings/profiles.test.helper";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { acquireChat, disposeHeldChat } = await import("../chat-manager");
const { acquireChatHandle } = await import("../chat-handle");
const { CHAT_PROFILE, PROFILE } = await import("../harness/state-kinds");
after(dropScratchAgentDir);

/** The words a refusal by the policy has (server/model-policy.ts modelDenial). */
const TURNED_OFF = "turned off in Settings → Models";
/** The default's model: Proof Default B's (bindings/profiles.test.helper.ts), which the lists below turn off. */
const OFF = PROOF_PI_OTHER;
const [PROVIDER] = OFF.split("/") as [string, string];
const LISTS = [
  { setting: "models.models-off", key: "disabledModels", list: [OFF] },
  { setting: "models.providers-off", key: "disabledProviders", list: [PROVIDER] },
] as const;

let env: ProofEnv;

/** Save Changes on Settings → Models: the whole policy, one list replaced, as the screen sends it. */
async function policy(key: "disabledProviders" | "disabledModels", list: readonly string[]): Promise<void> {
  const now = (await (await env.request("/api/settings/models")).json()) as Record<string, unknown>;
  const res = await env.request("/api/settings/models", json("PUT", { ...now, disabledProviders: [], disabledModels: [], [key]: list }));
  assert.ok(res.ok, `the policy wasn't saved: ${await res.text()}`);
}

/** A new chat as the page makes one (no profile named: it starts on the default), and what its start left. */
async function newChat(): Promise<{ path: string; defaultNotApplied: string | null; entries: number; model: string | null }> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env) }));
  const made = (await res.json()) as { path?: string; error?: string; defaultNotApplied?: string };
  assert.ok(res.ok && made.path, `a new chat: ${res.status} ${made.error}`);
  const chat = await acquireChat(made.path!);
  const view = chat.harness.state.branch();
  const entries = [view.latest(PROFILE), view.latest(CHAT_PROFILE)].filter(Boolean).length;
  const model = (await acquireChatHandle(made.path!)).mirror.model?.ref ?? null;
  return { path: made.path!, defaultNotApplied: made.defaultNotApplied ?? null, entries, model };
}

before(async () => {
  env = await proofEnv(scratchAgentDir);
  mkdirSync(cwdOf(env), { recursive: true });
  // Proof Default B as this computer's default, picked by the default's own binding, as the screen picks it.
  const binding = SERVER_BINDINGS["profiles.default"] as SettingBinding;
  await binding.prepare?.(env);
  const picked = await binding.save("proof-default-b", env);
  assert.ok(picked.ok, `choosing Proof Default B: ${picked.status} ${await picked.text()}`);
});

for (const { setting, key, list } of LISTS)
  describe(`${setting} × new-chats`, () => {
    test("the start site refuses the default before writing anything of it, in the policy's words", async () => {
      await policy(key, list);
      const off = await newChat();
      try {
        assert.match(off.defaultNotApplied ?? "(applied)", new RegExp(TURNED_OFF), "the POST says the default wasn't applied, and why");
        assert.equal(off.entries, 0, "a default refused at the start writes no profile entry on the chat");
        assert.notEqual(off.model, OFF, "the chat isn't on the turned-off model");
      } finally {
        await disposeHeldChat(off.path, "test");
      }
      await policy(key, []);
      const on = await newChat();
      try {
        assert.equal(on.defaultNotApplied, null, "with the list emptied, the default applies");
        assert.ok(on.entries > 0, "and its entry is written");
        assert.equal(on.model, OFF, "and the chat is on its model");
      } finally {
        await disposeHeldChat(on.path, "test");
      }
    });

    test("an open chat refuses a turned-off model and keeps its own", async () => {
      await policy(key, []);
      const { path } = await newChat();
      try {
        const handle = await acquireChatHandle(path);
        const other = PROOF_PI_SEER;
        await handle.setModel(other);
        assert.equal(handle.mirror.model?.ref, other, "the chat is on another model first");
        await policy(key, list);
        await assert.rejects(handle.setModel(OFF), new RegExp(TURNED_OFF), "setting the turned-off model is refused in the policy's words");
        assert.equal(handle.mirror.model?.ref, other, "the chat keeps its model");
        await policy(key, []);
        await handle.setModel(OFF);
        assert.equal(handle.mirror.model?.ref, OFF, "with the list emptied, the model is set");
      } finally {
        await disposeHeldChat(path, "test");
      }
    });
  });
