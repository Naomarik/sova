/**
 * R5 layer 1: a chat's hand-off record (shared/settings-kit/read-point.ts `HandOff`, kind "chat"). What Sova gives a
 * new chat at its start, captured at the real start: a new chat made as the page makes one (POST /api/sessions in the
 * folder, which applies this computer's default start, server/default-start.ts startOnDefault), opened on the
 * in-process host (server/chat-manager.ts acquireChat), and read back from the chat as it was opened: the launch flags
 * its build handed pi (launchFlagsOf, kept by the open as pi reads them), what its align mode launched with
 * (alignLaunchOf), its loader's folder rule (folderRuleFor), and what it is on (its profile, helpers, model, effort and
 * modes), or the default's refusal. Each declared setting of a new chat is saved in turn through its screen's own save
 * and the record compared (handoff.test.helper.ts). Unit tier: the proof's in-process app, chats in this process, no
 * socket; each record is a new chat (about 20 ms).
 *
 */
import "../testing/scratch-agent-dir";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after } from "node:test";
import type { HandOff, HandOffWorld } from "../../shared/settings-kit/read-point";
import { dropScratchAgentDir, scratchAgentDir } from "../testing/scratch-agent-dir";
import { json, proofEnv } from "./harness.test.helper";
import { type HandOffTestOptions, MCP_ELSEWHERE, normalized } from "./handoff.test.helper";
import { stableIds } from "./tests/subagents-world.test.helper";
import type { ProofEnv, SettingBinding } from "./engine.test.helper";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { chatState, cwdOf } from "./bindings/profiles.test.helper";
import { KEY as MINE } from "./bindings/profiles-yours.test.helper";
import { valuesOf } from "./engine.test.helper";
import { SETTINGS } from "../../shared/settings";
import { CHAT_PROFILE, PROFILE } from "../harness/state-kinds";

globalThis.fetch = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
await import("../testing/in-process-chats"); // chats open in this process (the server hosts none)
const { acquireChat, disposeHeldChat } = await import("../chat-manager");
const { acquireChatHandle } = await import("../chat-handle");
/** Outreach's settings save into an organization with WhatsApp senders, all in this process (setup's outreachWorld). */
let outreach: { stop: () => Promise<void> } | null = null;
after(async () => (await outreach?.stop(), dropScratchAgentDir()));

/** The proof's app, made once by the setup below: a new chat is made through its route. */
let app: ProofEnv | null = null;

export const CHAT: HandOff = {
  kind: "chat",
  by: "server/chat-manager.ts#acquireChat",
  contexts: ["new-chats"],
  carries: ["server/chat-manager.ts", "server/default-start.ts", "server/projects/folder-rule.ts"],
  async build(world: HandOffWorld) {
    // A new chat as the page makes one: no profile named, so it starts on the default (or says why it didn't).
    const res = await app!.request("/api/sessions", json("POST", { cwd: world.project! }));
    const made = (await res.json()) as { path?: string; error?: string; defaultNotApplied?: string };
    if (!res.ok || !made.path) return normalized({ refused: `${res.status} ${made.error}` }, world);
    const path = made.path;
    try {
      const chat = await acquireChat(path);
      const cur = (await (await acquireChatHandle(path)).chatProfileState()).current;
      const view = chat.harness.state.branch();
      return normalized(
        stableIds({
          flags: chat.handedFlags(),
          rule: chat.loadoutState?.rule ?? null,
          // What the chat opened on: `current` names the default whether or not the start applied it (helpers alone
          // follow the default by the loader), so it is the build's part, not the start's.
          on: { profile: cur.key ?? null, helpers: cur.libraryId ?? null, ...(await chatState(path)) },
          // What the POST's start applied: the hidden profile entries it wrote on the chat's branch (a pick, a switch).
          start: { picked: view.latest(PROFILE)?.data ?? null, switched: view.latest(CHAT_PROFILE)?.data ?? null },
          defaultNotApplied: made.defaultNotApplied ?? null,
        }),
        world,
      );
    } finally {
      await disposeHeldChat(path, "hand-off record taken");
    }
  },
};

/**
 * A default profile on a model each model list turns off in one of its values and not in another: the default's own
 * binding prepares its two profiles (profilesHere, as the default's proof makes them) and picks Proof Default B, on
 * proof-pi/plain. (Proof Default A, the sweep's pick, runs on proof-pi/seer, which no value of models-off names.)
 */
async function defaultOnAListedModel(env: ProofEnv): Promise<() => Promise<void>> {
  const undo = keepJsonFiles(env.agentDir);
  const binding = SERVER_BINDINGS["profiles.default"] as SettingBinding;
  await binding.prepare?.(env);
  const picked = await binding.save("proof-default-b", env);
  if (!picked.ok) throw new Error(`choosing Proof Default B as the default: ${picked.status} ${await picked.text()}`);
  return undo;
}

/**
 * Every JSON file under the world's agent dir as it is now (its stores, the mirrors profilesHere clears, the folder's
 * default), and how to put them back: changed ones rewritten, new ones removed. So the checks after this one start
 * from the world they would have had: no default picked, the helpers' alignment the start world's.
 */
function keepJsonFiles(root: string): () => Promise<void> {
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "sessions" || e.name === "chat-homes" ? [] : walk(join(dir, e.name))) : e.name.endsWith(".json") ? [join(dir, e.name)] : []));
  const before = new Map(walk(root).map((f) => [f, readFileSync(f, "utf8")] as const));
  return async () => {
    for (const f of walk(root)) if (!before.has(f)) rmSync(f, { force: true });
    for (const [f, text] of before) if (!existsSync(f) || readFileSync(f, "utf8") !== text) writeFileSync(f, text);
  };
}

export const SETUP = async () => {
  const env = (app = await proofEnv(scratchAgentDir));
  // The folder the profile bindings save a default for: a new chat starts there.
  const project = cwdOf(env);
  mkdirSync(project, { recursive: true });
  const { outreachWorld, stopOutreachWorld } = await import("./bindings/outreach.test.helper");
  await outreachWorld(env);
  outreach = { stop: stopOutreachWorld };
  return { env, world: { agentDir: scratchAgentDir, stateDir: join(scratchAgentDir, "sova"), project } };
};
export const OPTIONS: HandOffTestOptions = {
  moments: ["next-new-chat", "first-message"],
  // Each carried module's part: what the chat's build hands pi and opens it on (chat-manager.ts), the default the
  // POST's start applied, kept in the chat's profile entry, or its refusal (default-start.ts), and the loader's rule.
  sections: {
    // The chat's build also takes its loader's rule from the folder rule (loadoutState.rule): both modules own it.
    "server/chat-manager.ts": ["flags", "on", "rule"],
    "server/default-start.ts": ["start", "defaultNotApplied"],
    "server/projects/folder-rule.ts": ["rule"],
  },
  // The sweep's world: a default profile chosen, with its own model, effort and modes, what a new chat then starts on,
  // so a setting that acts on that start (a model turned off, say) is seen acting. Picked by the default's own binding.
  async sweepWorld(env) {
    const binding = SERVER_BINDINGS["profiles.default"] as SettingBinding;
    const picked = await binding.save(valuesOf(SETTINGS["profiles.default"] as never, binding)[0], env);
    if (!picked.ok) throw new Error(`choosing the default profile: ${picked.status} ${await picked.text()}`);
  },
  prepared: ["profiles.default"],
  // Each record is a real new chat (POST /api/sessions, then the chat opened): one per setting in the sweep (main chat's
  // ruling), its first value the save takes; the obliged followers' checks still try every value.
  oneStartPerSetting: true,
  elsewhere: { ...MCP_ELSEWHERE },
  arrange: {
    // A model list reaches a new chat's start only through a default profile on a model it can turn off
    // (default-start.ts startOnDefault, modelDenial).
    "models.providers-off": defaultOnAListedModel,
    "models.models-off": defaultOnAListedModel,
    // A profile of yours reaches a new chat's start while it is the default: made with the first value, then picked.
    "profiles.yours": async (env, b) => {
      await b!.save(valuesOf(SETTINGS["profiles.yours"] as never, b!)[0], env);
      const res = await env.request("/api/profiles/default", json("PUT", { key: MINE, cwd: cwdOf(env) }));
      if (!res.ok) throw new Error(`picking ${MINE} as the default: ${res.status} ${await res.text()}`);
    },
  },
};
