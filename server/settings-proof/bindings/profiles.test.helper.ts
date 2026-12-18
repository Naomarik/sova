/**
 * Settings → Profiles, proven (shared/settings/profiles.ts). Make Default saves the way the screen saves it: PUT
 * /api/profiles/default {key} (server/profile-editor-routes.ts → server/default-profile.ts chooseDefaultProfile), which
 * stores the profile's id in default-profile.json and writes the older default files to match (mode.json,
 * defaults.json, subagent-profiles-default.json: mirrors of it). The places read what they read today, the mirrors
 * included, so a mirror left stale turns its place red:
 * - new-chats × default-start.ts: a new chat with no profile named (POST /api/sessions {cwd}) starts on the default:
 *   its model, effort and modes;
 * - new-chats × modes/engine.ts and × chat-manager.ts: a chat nothing names a profile or modes for (a link member
 *   session, which never starts on the default) opens in mode.json's modes and on defaults.json's model and effort.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";

/** The two profiles of yours the default moves between: each sets a model, an effort and modes of its own. */
const PROFILES = {
  "proof-default-a": { name: "Proof Default A", model: PROOF_PI_MODEL, thinking: "high", mode: "delegate", minorModes: [] as string[] },
  "proof-default-b": { name: "Proof Default B", model: PROOF_PI_OTHER, thinking: "low", mode: "normal", minorModes: ["align"] },
} as const;
type Id = keyof typeof PROFILES;
/** What a chat opens on with no default and nothing saved for new chats: pi's own default (settings.json). */
const NONE = { model: PROOF_PI_BASE, thinking: "off", mode: "normal", minorModes: [] as string[] };

/** A folder the proof's chats work in, outside Sova's state. */
const cwdOf = (env: ProofEnv) => join(env.agentDir, "proof-profiles-cwd");

/** Both profiles made through the screen's own route (POST /api/profiles/mine), once per run; nothing chosen as default. */
async function profilesHere(env: ProofEnv): Promise<void> {
  mkdirSync(cwdOf(env), { recursive: true });
  // Nothing saved for new chats by an earlier run: the mirrors start empty, so the default alone decides.
  for (const f of ["mode.json", "subagent-profiles-default.json", join("sova", "defaults.json")]) rmSync(join(env.agentDir, f), { force: true });
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
  const listed = (await (await env.request("/api/profiles")).json()) as { joined?: { key: string }[] };
  for (const [id, p] of Object.entries(PROFILES)) {
    if (listed.joined?.some((r) => r.key === `user:${id}`)) continue;
    const { DEFAULT_LIMITS } = await import("../../../shared/profiles");
    const res = await env.request(
      "/api/profiles/mine",
      json("POST", { name: p.name, starts: { remove: [], grant: [], singleton: false, limits: DEFAULT_LIMITS, overseerMayStart: true, mode: p.mode, minorModes: p.minorModes }, model: p.model, thinking: p.thinking }),
    );
    const out = (await res.json()) as { savedKey?: string; error?: string };
    if (out.savedKey !== `user:${id}`) throw new Error(`making ${p.name}: ${res.status} ${out.error ?? out.savedKey}`);
  }
}

/** What a chat runs on and in, read from the chat (its model, effort and modes as it holds them). */
async function chatState(path: string): Promise<{ model: string; thinking: string; mode: string; minorModes: string[] }> {
  const { acquireChatHandle } = await import("../../chat-handle");
  const m = (await acquireChatHandle(path)).mirror;
  return { model: m.model?.ref ?? "(none)", thinking: m.thinking ?? "(none)", mode: m.mode.mode, minorModes: [...m.mode.minorModes].sort() };
}

/**
 * The whole profile a chat is on (its profile state's `current`), or null while it is on helpers alone or none (which
 * follow the default's helpers: another follower), and what it runs on and in.
 */
async function startedOn(path: string): Promise<{ profile: string | null; model: string; thinking: string; mode: string; minorModes: string[] }> {
  const { acquireChatHandle } = await import("../../chat-handle");
  const { OFF_KEY } = await import("../../../shared/profiles");
  const cur = (await (await acquireChatHandle(path)).chatProfileState()).current;
  return { profile: cur.libraryId || cur.key === OFF_KEY ? null : (cur.key ?? null), ...(await chatState(path)) };
}

/** A new chat as the page makes one: no profile named, so it starts on the default. */
async function newChat(env: ProofEnv, body: Record<string, unknown> = {}): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env), ...body }));
  const out = (await res.json()) as { path?: string; error?: string; defaultNotApplied?: string };
  if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
  if (out.defaultNotApplied) throw new Error(`the default wasn't applied: ${out.defaultNotApplied}`);
  return out.path;
}
/** A chat made before a save and kept open, as a page keeps the chat it shows (a client attached), so it is the same chat after. */
async function heldChat(env: ProofEnv, body: Record<string, unknown> = {}): Promise<string> {
  const path = await newChat(env, body);
  const { acquireChat } = await import("../../chat-manager");
  (await acquireChat(path)).attach({ send: () => {} } as never);
  return path;
}
/** A chat nothing names a profile or modes for: a link member session (the Overseer's link create), never started on the default. */
const unnamedChat = (env: ProofEnv) => newChat(env, { link: true });

const onDefault = (v: Id | null) => (v ? { ...PROFILES[v], minorModes: [...PROFILES[v].minorModes].sort() } : NONE);

export const PROFILES_BINDINGS = {
  "profiles.default": {
    values: ["proof-default-a", "proof-default-b"] satisfies Id[],
    prepare: profilesHere,
    save: (v: Id, env) => env.request("/api/profiles/default", json("PUT", { key: `user:${v}`, cwd: cwdOf(env) })),
    places: {
      "new-chats": [
        {
          seam: "server/default-start.ts startOnDefault (POST /api/sessions with no profile) → the profile the new chat is on, its model, effort and modes",
          observe: async (env) => startedOn(await newChat(env)),
          // The profile itself, not only what it sets: the mirrors give a chat nothing names the same model and modes.
          expect: (v: Id | null) => {
            const { model, thinking, mode, minorModes } = onDefault(v);
            return { profile: v ? `user:${v}` : null, model, thinking, mode, minorModes };
          },
          // A chat started before the save keeps what it started on.
          opened: { take: (env) => heldChat(env), observe: async (h) => startedOn(h as string) },
        },
        {
          seam: "server/modes/engine.ts (mode.json, written to match) → the modes a chat nothing names them for opens in",
          observe: async (env) => {
            const { mode, minorModes } = await chatState(await unnamedChat(env));
            return { mode, minorModes };
          },
          expect: (v: Id | null) => ({ mode: onDefault(v).mode, minorModes: onDefault(v).minorModes }),
          opened: { take: (env) => heldChat(env, { link: true }), observe: async (h) => (({ mode, minorModes }) => ({ mode, minorModes }))(await chatState(h as string)) },
        },
        {
          seam: "server/chat-manager.ts (defaults.json, written to match) → the model and effort a chat nothing names them for opens on",
          observe: async (env) => {
            const { model, thinking } = await chatState(await unnamedChat(env));
            return { model, thinking };
          },
          expect: (v: Id | null) => ({ model: onDefault(v).model, thinking: onDefault(v).thinking }),
          opened: { take: (env) => heldChat(env, { link: true }), observe: async (h) => (({ model, thinking }) => ({ model, thinking }))(await chatState(h as string)) },
        },
        { pending: "an automation's session nobody sits at: the saved modes", by: "server/automation-session.ts" },
      ],
      "gathering-sessions": { pending: "the model a gathering session with none of its own opens on, and its photos' check" },
      "merge-queue": { pending: "the review's and merge thread's fallback model" },
      "open-chats": [
        { pending: "the alignment overrides of a chat with no helper pick (subagent-profiles-default.json)", by: "server/align-settings.ts" },
        { pending: "picking no profile picks the default", by: "server/profile-switch.ts" },
      ],
      "project-sessions": { pending: "a project's coding session and a playbook run's chat" },
      overseer: { pending: "a project's coding session the Overseer starts, and the default's name in its report" },
    },
  },
} satisfies Record<string, SettingBinding>;
