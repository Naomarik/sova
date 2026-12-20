/**
 * Settings → Profiles, proven (shared/settings/profiles.ts). Make Default saves the way the screen saves it: PUT
 * /api/profiles/default {key} (server/profile-editor-routes.ts → server/default-profile.ts chooseDefaultProfile), which
 * stores the profile's id in default-profile.json and writes the older default files to match (mode.json,
 * defaults.json, subagent-profiles-default.json: mirrors of it). The places read what they read today, the mirrors
 * included, so a mirror left stale turns its place red:
 * - new-chats × default-start.ts: a new chat with no profile named (POST /api/sessions {cwd}) starts on the default:
 *   its model, effort and modes;
 * - new-chats × modes/engine.ts and × chat-manager.ts: a chat nothing names a profile or modes for (a link member
 *   session, which never starts on the default) opens in mode.json's modes and on defaults.json's model and effort;
 * - new-chats × automation-session.ts: an automation's session that names no modes, started as the schedule keeper
 *   starts it (createAutomationSession), while a new user's starting modes are in force: mode.json's saved modes, never
 *   the new user's (written only for that start, so no other place sees them);
 * - merge-queue × merge-queue/models.ts: with no model picked for the project, the merge thread opens on defaults.json's
 *   model and effort (startingModel at its own start: thread.ts), and the reviewer says it ran on them (reviewerModel);
 * - gathering-sessions × baton-loadout.ts and baton-images.ts: a gathering session with no model of its own opens on
 *   defaults.json's model and effort, and its writing link may send photos only while that model sees images;
 * - new-chats × align-settings.ts: a chat with no helper pick starts with the default helper profile's Visuals;
 * - open-chats × profile-switch.ts: picking no profile (the page's OFF_KEY) in a chat on none switches it to the default;
 * - open-chats × modes/engine.ts: a chat with no helper pick, align on, is told the default helper profile's Eagerness
 *   and writing style: a new chat in its first turn's align block, one open before the save by the next turn's note.
 * Product modules are imported when a place first acts, after the test file set the scratch agent dir.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { Conversation } from "./overseer.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_OTHER, PROOF_PI_SEER } from "../harness.test.helper";

/**
 * The two profiles of yours the default moves between: each sets a model (A's sees images), an effort and modes of its
 * own, and helpers whose alignment sets Visuals, an Eagerness and a writing style (each style other than the host's).
 */
const PROFILES = {
  "proof-default-a": { name: "Proof Default A", model: PROOF_PI_SEER, thinking: "high", mode: "delegate", minorModes: [] as string[], visuals: true, eagerness: "careful", style: "simplified" },
  "proof-default-b": { name: "Proof Default B", model: PROOF_PI_OTHER, thinking: "low", mode: "normal", minorModes: ["align"], visuals: false, eagerness: "eager", style: "default" },
} as const;
/** Visuals with no helper profile to override them: mode-align.json's, absent (alignSettingsDefaults). */
const VISUALS_NONE = false;
/** The Eagerness and style with no helper profile to override them: mode-align.json's, absent (Project manager, Eager). */
const ALIGN_NONE = { eagerness: "eager", style: "pm" };
type Id = keyof typeof PROFILES;
/** What a chat opens on with no default and nothing saved for new chats: pi's own default (settings.json). */
const NONE = { model: PROOF_PI_BASE, thinking: "off", mode: "normal", minorModes: [] as string[] };

/** A folder the proof's chats work in, outside Sova's state. */
export const cwdOf = (env: ProofEnv) => join(env.agentDir, "proof-profiles-cwd");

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
    // Its helpers: this computer's starting ones, as a new profile gets them, with Visuals of its own (the alignment override).
    const { id: _id, name: _name, ...template } = (await import("../../subagent-profiles")).subagentProfilesInfo(undefined, env.agentDir).template;
    const res = await env.request(
      "/api/profiles/mine",
      json("POST", { name: p.name, starts: { remove: [], grant: [], singleton: false, limits: DEFAULT_LIMITS, overseerMayStart: true, mode: p.mode, minorModes: p.minorModes }, model: p.model, thinking: p.thinking, helpers: { ...template, alignment: { visuals: p.visuals, eagerness: p.eagerness, style: p.style } } }),
    );
    const out = (await res.json()) as { savedKey?: string; error?: string };
    if (out.savedKey !== `user:${id}`) throw new Error(`making ${p.name}: ${res.status} ${out.error ?? out.savedKey}`);
  }
}

/** What a chat runs on and in, read from the chat (its model, effort and modes as it holds them). */
export async function chatState(path: string): Promise<{ model: string; thinking: string; mode: string; minorModes: string[] }> {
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
export async function newChat(env: ProofEnv, body: Record<string, unknown> = {}): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env), ...body }));
  const out = (await res.json()) as { path?: string; error?: string; defaultNotApplied?: string };
  if (!res.ok || !out.path) throw new Error(`a new chat: ${res.status} ${out.error}`);
  if (out.defaultNotApplied) throw new Error(`the default wasn't applied: ${out.defaultNotApplied}`);
  return out.path;
}
/** A chat made before a save and kept open, as a page keeps the chat it shows (a client attached), so it is the same chat after. */
async function heldChat(env: ProofEnv, body: Record<string, unknown> = {}): Promise<string> {
  return hold(await newChat(env, body));
}
/** Keep the chat at `path` open, as a page showing it does. */
export async function hold(path: string): Promise<string> {
  const { acquireChat } = await import("../../chat-manager");
  (await acquireChat(path)).attach({ send: () => {} } as never);
  return path;
}
/** A chat nothing names a profile or modes for: a link member session (the Overseer's link create), never started on the default. */
const unnamedChat = (env: ProofEnv) => newChat(env, { link: true });

/** An automation that names no model, effort or modes, as its file would (shared/automations.ts). */
const AUTOMATION = {
  id: "proof-nightly", label: "Proof nightly", when: "every 6h", triggers: [], playbook: "nightly", session: "long-running", settings: {},
  permissions: { remove: [], grant: [], oneAtATime: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: false },
} as const;
/**
 * An automation's session, as the schedule keeper starts one (schedule-routes.ts createForAutomation), while a new
 * user's starting modes are in force (mode-first.json, there only for this start). Its first message is sent (the
 * test file keeps every model request in the process).
 */
async function automationChat(env: ProofEnv): Promise<string> {
  const first = join(env.agentDir, "mode-first.json");
  writeFileSync(first, JSON.stringify({ version: 1, newUser: true, mode: "delegate", minorModes: ["align", "vis"] }));
  try {
    const { createAutomationSession } = await import("../../automation-session");
    const r = await createAutomationSession(env.request, cwdOf(env), AUTOMATION as never, "Go.", "Proof nightly (automation)");
    if (!r.ok) throw new Error(`the automation's session: ${r.error}`);
    return r.path;
  } finally {
    rmSync(first, { force: true });
  }
}
const modesOf = async (path: string) => (({ mode, minorModes }) => ({ mode, minorModes }))(await chatState(path));

/**
 * The merge queue's chats with no model picked for the project: the merge thread as thread.ts starts it (createChat with
 * startingModel's opening), what it opens on, and what the reviewer says it ran on (reviewerModel, no kit model).
 */
async function queueChats(env: ProofEnv): Promise<{ path: string; review: unknown }> {
  const [{ createChat, THREAD_PROFILE }, { startingModel }, { reviewerModel }] = await Promise.all([import("../../merge-queue/thread"), import("../../merge-queue/models"), import("../../merge-queue/reviewer")]);
  const made = await createChat(env.request, cwdOf(env), THREAD_PROFILE, "", "Merge thread · proof", await startingModel(cwdOf(env), "thread"));
  if (!made.ok) throw new Error(`the merge thread: ${made.error}`);
  return { path: made.path, review: (await reviewerModel(cwdOf(env), undefined)).ran };
}
const queueOutcome = async (q: { path: string; review: unknown }) => (({ model, thinking }) => ({ thread: { model, thinking }, review: q.review }))(await chatState(q.path));

/**
 * A gathering session with no model of its own, as Start Hand-off makes one (organizations' gatheringSession): whether a
 * writing link may send photos now, before it opens (server/baton-images.ts photosFor, photos on: the model it would
 * run on sees images), then the model and effort it opens on (server/baton-loadout.ts, the baton host's start).
 */
async function gathering(env: ProofEnv): Promise<{ photos: boolean; path: string }> {
  const [{ gatheringSession }, { photosFor }, { readBatonSettings }, { sessionPathOf }] = await Promise.all([import("./organizations.test.helper"), import("../../baton-images"), import("../../baton-settings"), import("../../baton")]);
  const hit = await gatheringSession(env);
  const photos = (await photosFor(hit.row, hit.dir, { ...readBatonSettings().photos, enabled: true })) !== null;
  return { photos, path: sessionPathOf(hit.dir, hit.row) };
}
const gatheringOutcome = async (g: { photos: boolean; path: string }) => (({ model, thinking }) => ({ photos: g.photos, model, thinking }))(await chatState(g.path));

/**
 * Other modes in mode.json than the default sets (a chat's Save as Default since: the store's own writer), while `fn`
 * starts a project's coding session: a start must take the default profile's modes, field by field, over mode.json's
 * (6ce592828), so one that reads mode.json alone turns red. mode.json is put back as it was after.
 */
const STALE = { mode: "delegate", minorModes: ["vis"] };
async function whileModeJsonDiffers<T>(env: ProofEnv, fn: () => Promise<T>): Promise<T> {
  const file = join(env.agentDir, "mode.json");
  const was = existsSync(file) ? readFileSync(file) : null;
  (await import("../../mode-state")).writeMode({ mode: STALE.mode as "delegate", minorModes: STALE.minorModes as never });
  try {
    return await fn();
  } finally {
    if (was) writeFileSync(file, was);
    else rmSync(file, { force: true });
  }
}
/** What a coding session started naming nothing runs in and on: the default's, else mode.json's modes and pi's model. */
const codingOn = (v: Id | null) => (v ? onDefault(v) : { ...NONE, ...STALE });
const codingState = (v: Id | null) => (({ model, thinking, mode, minorModes }) => ({ model, thinking, mode, minorModes }))(codingOn(v));
/** The words a start's report gives its mode and profile: "mode <modes>, profile <name>." (vis reads "visuals"). */
const startWords = (v: Id | null) => `mode ${[codingOn(v).mode, ...codingOn(v).minorModes.map((m) => (m === "vis" ? "visuals" : m))].join(" \u00b7 ")}${v ? `, profile ${PROFILES[v].name}` : ""}.`;
const reportWords = (text: string) => text.match(/, (mode [^.]*\.)/)?.[1] ?? text;

const sortedModes = (m: { mode: string; minorModes: readonly string[] }) => ({ mode: m.mode, minorModes: [...m.minorModes].sort() });

/** A project's coding session as the page's Start Coding starts it (server/project-overseer.ts startCoding), naming nothing. */
async function codingSession(env: ProofEnv): Promise<string> {
  const [{ theWorld }, po] = await Promise.all([import("./organizations.test.helper"), import("../../project-overseer")]);
  const made = await whileModeJsonDiffers(env, async () => po.startCoding((await theWorld(env)).projectId, {}));
  if (made.modeNotSet) throw new Error(made.modeNotSet);
  return made.path;
}
/** A to-do of the project's, to start a session from (an organization's coding session starts from an item). */
export async function aTodo(env: ProofEnv): Promise<string> {
  const { theWorld } = await import("./organizations.test.helper");
  const p = (await import("../../project-overseer-store")).projectOverseerPaths((await theWorld(env)).projectId);
  return (await import("../../overseer-todos")).addTodo({ text: "Prove the default" }, p.todos, p.ideas).id;
}
/** The page's Code on a to-do (POST /api/projects/<id>/overseer/items/code, server/project-overseer.ts codeItem), naming nothing. */
async function codedItem(env: ProofEnv): Promise<string> {
  const { theWorld } = await import("./organizations.test.helper");
  const id = (await theWorld(env)).projectId;
  const todoId = await aTodo(env);
  const res = await whileModeJsonDiffers(env, () => env.request(`/api/projects/${encodeURIComponent(id)}/overseer/items/code`, json("POST", { todoId })));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`Code on a to-do: ${res.status} ${out.error}`);
  return out.path;
}
/**
 * The project overseer's own start (its sova_create_session, server/project-overseer.ts toolHost codingMode and
 * createCoding), naming no mode or profile, the operator having agreed and attending: its report's words and the session.
 */
let unbounded: Promise<void> | undefined;
async function projectOverseerStart(env: ProofEnv): Promise<{ says: string; path: string }> {
  const [{ theWorld }, po] = await Promise.all([import("./organizations.test.helper"), import("../../project-overseer")]);
  // The proof starts many sessions: the project's own allowances for them lifted once, as its page's limits are.
  unbounded ??= (async () => {
    const res = await env.request(`/api/projects/${encodeURIComponent((await theWorld(env)).projectId)}/overseer`, json("PATCH", { caps: { createPerTurn: null, createPerDay: null, codingRunning: 10 } }));
    if (!res.ok) throw new Error(`the project's limits: ${res.status} ${await res.text()}`);
  })();
  await unbounded;
  const tool = po.toolsForTest((await theWorld(env)).projectId, { attended: true }).find((t) => t.name === "sova_create_session")!;
  const out = (await whileModeJsonDiffers(env, () => (tool.execute as (id: string, p: unknown) => Promise<unknown>)("proof", { prompt: "Prove the default.", gap: "none", already_agreed: true }))) as { content: { text?: string }[]; details?: { path?: string } };
  const text = out.content.map((b) => b.text ?? "").join("");
  if (!out.details?.path) throw new Error(`the project overseer's start: ${text}`);
  return { says: reportWords(text), path: out.details.path };
}

/**
 * A project's coding session the Overseer starts naming no mode or profile (sova_project_overseer code, the operator
 * having agreed, so align isn't added): what its report says the session started in and on, and the session's own
 * modes, model and effort. The Overseer's routes reach the app as server/index.ts wires them.
 */
async function overseerStart(env: ProofEnv, held?: Conversation): Promise<{ says: string; path: string }> {
  const [{ theWorld }, { aConversation, toolOutcome, userMessage }, ov] = await Promise.all([import("./organizations.test.helper"), import("./overseer.test.helper"), import("../../overseer")]);
  const w = await theWorld(env);
  const c = held ?? (await aConversation(env));
  // The person asked: a message of theirs, so the Overseer's per-message limit on new sessions never decides it.
  await userMessage(c);
  ov.setOverseerDispatch((route, init) => env.request(route, init));
  const todo = { id: await aTodo(env) };
  const r = await whileModeJsonDiffers(env, () => toolOutcome(c, "sova_project_overseer", { op: "code", project: w.projectId, item: todo.id, already_agreed: true }));
  if (!r.ok || typeof r.details?.path !== "string") throw new Error(`the Overseer's start: ${r.text}`);
  return { says: reportWords(r.text), path: r.details.path };
}
const overseerOutcome = async (o: { says: string; path: string }) => ({ says: o.says, ...(await chatState(o.path)) });

/** Picking no profile in the chat at `path` (the page sends OFF_KEY): the profile it is then on, and its model and effort. */
async function pickedNone(env: ProofEnv, path: string): Promise<unknown> {
  const { OFF_KEY } = await import("../../../shared/profiles");
  const res = await env.request(`/api/sessions/profile-switch?path=${encodeURIComponent(path)}`, json("POST", { profile: OFF_KEY }));
  if (!res.ok) return { refused: ((await res.json()) as { error?: string }).error };
  const { profile, model, thinking } = await startedOn(path);
  return { profile, model, thinking };
}

const onDefault = (v: Id | null) => (v ? (({ visuals: _v, eagerness: _e, style: _s, ...p }) => ({ ...p, minorModes: [...p.minorModes].sort() }))(PROFILES[v]) : NONE);

/**
 * The Eagerness and writing style the model was told by the request a turn sends, read in order (system prompt, then
 * each message, the engine's hidden notes among them): the last trigger paragraph and the last style paragraph or
 * change note given win; an align block with no style paragraph after it is Technical's (it has none).
 */
export async function toldAlign(body: string): Promise<{ eagerness: string; style: string } | string> {
  const [{ ALIGN_TRIGGER_PARAGRAPHS, ALIGN_STYLE_PARAGRAPHS, ALIGN_TRIGGER_LEAD }, { ALIGN_STYLE_LABELS }] = await Promise.all([import("../../../pi-config/extensions/mode/minor.ts"), import("../../../pi-config/extensions/mode/align-settings.ts")]);
  const parsed = JSON.parse(body) as { messages?: { content?: unknown }[] };
  const text = (parsed.messages ?? []).map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n");
  if (!text.includes(ALIGN_TRIGGER_LEAD)) return "(no align block)";
  const last = <K extends string>(markers: Record<K, string>): K | undefined => {
    const at = (Object.entries(markers) as [K, string][]).map(([k, m]) => [k, Math.max(text.lastIndexOf(m), text.lastIndexOf(JSON.stringify(m).slice(1, -1)))] as const);
    const best = at.reduce((a, b) => (b[1] > a[1] ? b : a));
    return best[1] >= 0 ? best[0] : undefined;
  };
  const styleMarkers = Object.fromEntries(Object.entries(ALIGN_STYLE_PARAGRAPHS).map(([k, p]) => [k, p ?? `set the align writing style to ${ALIGN_STYLE_LABELS[k as keyof typeof ALIGN_STYLE_LABELS]}.`])) as Record<string, string>;
  return { eagerness: last(ALIGN_TRIGGER_PARAGRAPHS) ?? "(no trigger paragraph)", style: last(styleMarkers) ?? "default" };
}

/**
 * One turn of the chat at `path` (a message sent as POST /api/sessions/prompt sends it): the request its model is sent,
 * caught at the stand-in provider's address (no request leaves the process), and the turn waited out. The message is
 * numbered, and the request caught is the one that carries it: another chat's turn running meanwhile (a coding
 * session's brief) sends its own.
 */
let turns = 0;
export async function aTurn(env: ProofEnv, path: string): Promise<string> {
  const [{ acquireChatHandle }, { until }] = await Promise.all([import("../../chat-handle"), import("../../merge-queue/testing/queue-kit")]);
  const was = globalThis.fetch;
  let body: string | undefined;
  const text = `Go on. (proof turn ${++turns})`;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith("http://127.0.0.1:9/") && body === undefined) {
      const sent = typeof init?.body === "string" ? init.body : await new Request(input, init).text();
      if (sent.includes(text)) body = sent;
    }
    return was(input, init);
  }) as typeof fetch;
  try {
    const res = await env.request("/api/sessions/prompt", json("POST", { path, text }));
    if (!res.ok) throw new Error(`a message: ${res.status} ${await res.text()}`);
    await until(() => body, "the turn's model request");
    const h = await acquireChatHandle(path);
    await until(() => !h.mirror.running, "the turn's end");
    return body!;
  } finally {
    globalThis.fetch = was;
  }
}
/**
 * A chat with no helper pick, in normal with align on as its mode menu turns it on: one nothing names a profile for (a
 * link member session). A chat started on the default is on it whole, its helpers its own pick, and keeps them.
 */
export async function alignChat(env: ProofEnv): Promise<string> {
  const path = await unnamedChat(env);
  const res = await env.request(`/api/mode?path=${encodeURIComponent(path)}`, json("POST", { mode: "normal", minorModes: ["align"] }));
  if (!res.ok) throw new Error(`align on: ${res.status} ${await res.text()}`);
  return path;
}
const alignOf = (v: Id | null) => (v ? { eagerness: PROFILES[v].eagerness, style: PROFILES[v].style } : ALIGN_NONE);
/** The Visuals a chat started with (its launch values, which decide its vis tools), as the chat holds them. */
export async function launchVisuals(path: string): Promise<unknown> {
  const { acquireChat } = await import("../../chat-manager");
  return (await acquireChat(path)).alignLaunch?.data?.visuals ?? "(no launch values)";
}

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
        {
          seam: "server/align-settings.ts alignInForcePick (subagent-profiles-default.json, written to match) → the Visuals a new chat with no helper pick starts with",
          // A chat on no profile (no default applied, so no helper pick of its own).
          observe: async (env) => launchVisuals(await newChat(env, { ownProfile: true })),
          expect: (v: Id | null) => (v ? PROFILES[v].visuals : VISUALS_NONE),
          opened: { take: (env) => heldChat(env, { ownProfile: true }), observe: async (h) => launchVisuals(h as string) },
        },
        {
          seam: "server/automation-session.ts createAutomationSession (mode.json's saved modes, a new user's in force) → the modes an automation's session that names none runs in",
          observe: async (env) => modesOf(await automationChat(env)),
          expect: (v: Id | null) => ({ mode: onDefault(v).mode, minorModes: onDefault(v).minorModes }),
          opened: { take: async (env) => hold(await automationChat(env)), observe: async (h) => modesOf(h as string) },
        },
      ],
      "gathering-sessions": {
        seam: "server/baton-loadout.ts and server/baton-images.ts (defaults.json, written to match) → the model and effort a gathering session with none of its own opens on, and whether its writing link may send photos",
        observe: async (env) => gatheringOutcome(await gathering(env)),
        expect: (v: Id | null) => ({ photos: v === "proof-default-a", model: onDefault(v).model, thinking: onDefault(v).thinking }),
        // One opened before the save runs on what it opened on, and its photos follow that model.
        opened: {
          take: async (env) => {
            const g = await gathering(env);
            await hold(g.path);
            return g;
          },
          observe: async (h) => {
            const g = h as { path: string };
            const [{ photosFor }, { readBatonSettings }, { batonOfPath }] = await Promise.all([import("../../baton-images"), import("../../baton-settings"), import("../../baton")]);
            const hit = batonOfPath(g.path)!;
            return gatheringOutcome({ path: g.path, photos: (await photosFor(hit.row, hit.dir, { ...readBatonSettings().photos, enabled: true })) !== null });
          },
        },
      },
      "merge-queue": {
        seam: "server/merge-queue/models.ts startingModel and reviewerModel (no pick: defaults.json, written to match) → the model the merge thread opens on and the reviewer says it ran on",
        observe: async (env) => queueOutcome(await queueChats(env)),
        expect: (v: Id | null) => ({ thread: { model: onDefault(v).model, thinking: onDefault(v).thinking }, review: v ? { model: PROFILES[v].model, thinking: PROFILES[v].thinking } : {} }),
        // A merge thread started before the save keeps what it opened on (and its reviewer what it ran on).
        opened: { take: async (env) => (async (q) => (await hold(q.path), q))(await queueChats(env)), observe: async (h) => queueOutcome(h as { path: string; review: unknown }) },
      },
      "open-chats": [
        {
          seam: "server/modes/engine.ts alignNow (the default helper profile, subagent-profiles-default.json written to match) → the Eagerness and writing style a turn's model request tells a chat with no helper pick, align on",
          observe: async (env) => toldAlign(await aTurn(env, await alignChat(env))),
          expect: alignOf,
          // A chat open before the save, with a turn told the earlier ones: its next turn is told the new ones (the engine's note).
          opened: {
            take: async (env) => {
              const path = await hold(await alignChat(env));
              await aTurn(env, path);
              return path;
            },
            observe: async (h, env) => toldAlign(await aTurn(env, h as string)),
          },
        },
        {
          seam: "server/profile-switch.ts switchTargetOf (POST /api/sessions/profile-switch with no profile) → the profile a chat on none is then on, its model and effort",
          observe: async (env) => pickedNone(env, await newChat(env, { ownProfile: true })),
          // No default: the chat stays on none, on pi's own model.
          expect: (v: Id | null) => (v ? { profile: `user:${v}`, model: PROFILES[v].model, thinking: PROFILES[v].thinking } : { profile: null, model: NONE.model, thinking: NONE.thinking }),
          // A chat open before the save, between turns, switches to the default as it is now. The first save's chat was
          // made while no default was chosen: it follows the default's helpers alone, and picking no profile still gives
          // it the default's model and effort (server/chat-manager.ts switchChangesNothing).
          opened: { take: async (env) => heldChat(env, { ownProfile: true }), observe: (h, env) => pickedNone(env, h as string) },
        },
      ],
      "project-sessions": [
        // Each start path on its own (the default's modes once missed one, 6ce592828), mode.json saying other modes meanwhile.
        {
          seam: "server/project-overseer.ts startCoding (the page's Start Coding: hostDefaultMode and codingChoice over the default) → the modes, model and effort a coding session started naming none runs in and on",
          observe: async (env) => chatState(await codingSession(env)),
          expect: codingState,
          opened: { take: async (env) => hold(await codingSession(env)), observe: async (h) => chatState(h as string) },
        },
        {
          seam: "server/project-overseer.ts codeItem (the page's Code on a to-do, POST …/overseer/items/code) → the modes, model and effort the session runs in and on",
          observe: async (env) => chatState(await codedItem(env)),
          expect: codingState,
          opened: { take: async (env) => hold(await codedItem(env)), observe: async (h) => chatState(h as string) },
        },
        {
          seam: "server/project-overseer.ts toolHost codingMode and createCoding (the project overseer's sova_create_session) → the default named in its report, and the modes, model and effort the session runs in and on",
          observe: async (env) => overseerOutcome(await projectOverseerStart(env)),
          expect: (v: Id | null) => ({ says: startWords(v), ...codingState(v) }),
          opened: { take: async (env) => (async (o) => (await hold(o.path), o))(await projectOverseerStart(env)), observe: async (h) => overseerOutcome(h as { says: string; path: string }) },
        },
        // A verb playbook run's start needs a Git project and its verbs playbook: proven on a whole hermetic server.
        { provenIn: "server/settings-proof/project-session-modes.integration.test.ts", by: "server/projects/runtime.ts" },
        {
          seam: "server/projects/runtime-routes.ts carryOnMode (a verb run's carry-on chat, its build having recorded no mode) → the modes the chat starts in",
          observe: async (env) => sortedModes(await whileModeJsonDiffers(env, async () => (await import("../../projects/runtime-routes")).carryOnMode(undefined))),
          expect: (v: Id | null) => sortedModes({ mode: codingOn(v).mode, minorModes: [...new Set([...codingOn(v).minorModes, "align"])] }),
          opened: { none: "the pick starts nothing: the carry-on chat it names is started in that mode and pinned there, as every coding session is" },
        },
      ],
      overseer: {
        seam: "server/overseer-org-tools.ts sova_project_overseer code (defaultProfileName, then POST …/items/code) → the default named in its report, and the modes, model and effort the session it started runs in and on",
        observe: async (env) => overseerOutcome(await overseerStart(env)),
        expect: (v: Id | null) => ({ says: startWords(v), ...codingState(v) }),
        // The Overseer's conversation open before the save: its next start names and takes the new default at once.
        opened: { take: async (env) => (await import("./overseer.test.helper")).aConversation(env), observe: async (h, env) => overseerOutcome(await overseerStart(env, h as Conversation)) },
      },
      teams: [
        {
          by: "pi-config/extensions/subagents/index.ts",
          pending:
            "a team's start runs in pi-config's subagents extension, in a chat's own process: proven by its receiver contract, server/settings-proof/receiver-subagent-profiles.test.ts on feat/settings-process-b (a chat with no pick starts its team on the default, re-read at the next team), not yet on this branch",
        },
        { by: "server/playbook-runs/env.ts", pending: "a playbook run's teams take the default when the run starts: needs a playbook and a run started in-process, both proof profiles with team roles of their own" },
      ],
      workers: [
        { by: "server/modes/engine.ts", pending: "the routes a chat with no helper pick is told: both proof profiles carry this computer's starting routes, the same, so they need routes of their own first" },
        { by: "server/playbook-runs/env.ts", pending: "a playbook run's helpers take the default's routes when the run starts: needs a playbook and a run started in-process, both proof profiles with routes of their own" },
      ],
    },
  },
} satisfies Record<string, SettingBinding>;

/** Whether the new chat's profile picker (src/lib/profiles.ts joinedPickerProfiles over GET /api/profiles) lists Proof Default A. */
async function inPicker(env: ProofEnv): Promise<{ inPicker: boolean }> {
  const { joinedPickerProfiles, pickerCards } = await import("../../../src/lib/profiles");
  const listing = await (await env.request(`/api/profiles?cwd=${encodeURIComponent(cwdOf(env))}`)).json();
  return { inPicker: pickerCards(joinedPickerProfiles(listing)).some((c) => c.key === "user:proof-default-a") };
}
const hide = (env: ProofEnv, body: Record<string, unknown>) => env.request("/api/profiles/hidden", json("POST", { cwd: cwdOf(env), ...body }));

/** A project of the proof's (a folder with `.sova/profiles/`), whose one profile may read other sessions: it needs approval. */
const CAPTAIN = { id: "proof-captain", label: "Proof Captain", icon: "network", remove: [], grant: ["sessions.read"], overseerMayStart: false };
const projectRoot = (env: ProofEnv) => join(env.agentDir, "proof-profiles-project");
/** The project's profile as its file says it, with no approval recorded for it (the approvals file taken away). */
async function unapprovedCaptain(env: ProofEnv): Promise<string> {
  const root = projectRoot(env);
  mkdirSync(join(root, ".sova", "profiles"), { recursive: true });
  writeFileSync(join(root, ".sova", "profiles", `${CAPTAIN.id}.json`), JSON.stringify(CAPTAIN));
  rmSync((await import("../../profile-trust")).trustFile(), { force: true });
  return root;
}
/** Approve Profile as the banner sends it: the powers the listing showed. */
const approveCaptain = (env: ProofEnv, over: Record<string, unknown> = {}) =>
  env.request("/api/profiles/approve", json("POST", { cwd: projectRoot(env), id: CAPTAIN.id, grant: CAPTAIN.grant, overseerMayStart: CAPTAIN.overseerMayStart, ...over }));
/**
 * A chat started on the project's profile (POST /api/sessions naming it), and what the picker's row for it says
 * (src/lib/profile-switch.ts rowDisabledReason over the listing's row): refused until approved.
 */
async function onCaptain(env: ProofEnv): Promise<unknown> {
  const root = projectRoot(env);
  const res = await env.request("/api/sessions", json("POST", { cwd: root, profile: { source: "project", id: CAPTAIN.id } }));
  const out = (await res.json()) as { path?: string; error?: string };
  // The profile it is on, its project's folder named as <project> (the scratch folder differs per run).
  const started = res.ok && out.path ? ((await startedOn(out.path)).profile?.split(root).join("<project>") ?? null) : null;
  const { rowDisabledReason } = await import("../../../src/lib/profile-switch");
  const listing = (await (await env.request(`/api/profiles?cwd=${encodeURIComponent(root)}`)).json()) as { joined?: { group: string; id?: string; key: string }[] };
  const row = listing.joined?.find((r) => r.group === "project" && r.key.includes(CAPTAIN.id));
  return { started, picker: row ? rowDisabledReason(row as never) : "(no row)" };
}
/** Whether a settings change card adding the project's profile file asks for its powers' approval (server/project-settings.ts fileGrant). */
async function cardAsks(env: ProofEnv): Promise<{ asks: string | null }> {
  const { fileGrant } = await import("../../project-settings");
  const g = await fileGrant(projectRoot(env), { setting: "profile", id: CAPTAIN.id, rel: `.sova/profiles/${CAPTAIN.id}.json` }, null, JSON.stringify(CAPTAIN));
  return { asks: g?.what ?? null };
}

export const PROFILES_ACTIONS = {
  "profiles.hide": {
    // Hide From Picker on Proof Default A, as the profile's button sends it.
    prepare: profilesHere,
    press: (env) => hide(env, { key: "user:proof-default-a", hidden: true }),
    places: {
      "new-chats": {
        seam: "server/profile-sources.ts setHidden (POST /api/profiles/hidden) → server/joined-profiles.ts buildJoined (its hidden mark, as server/session-profile-routes.ts lists it) → the new chat's profile picker (src/lib/profiles.ts joinedPickerProfiles)",
        arrange: async (env) => {
          await profilesHere(env);
          const res = await hide(env, { key: "user:proof-default-a", hidden: false });
          if (!res.ok) throw new Error(`Show In Picker: ${res.status}`);
        },
        observe: async (_h, env) => inPicker(env),
        before: { inPicker: true },
        after: { inPicker: false },
      },
    },
    refusals: [
      { what: "hiding Default", send: (env) => hide(env, { key: "sova:default", hidden: true }), error: "Default can't be hidden." },
      { what: "a press naming no profile", send: (env) => hide(env, { hidden: true }), error: "Expected {key, hidden}" },
    ],
  },
  "profiles.approve": {
    // Approve Profile on a project's profile that may read other sessions, its powers as the listing showed them.
    press: (env) => approveCaptain(env),
    places: {
      "new-chats": {
        seam: "server/profile-trust.ts approve (POST /api/profiles/approve) → server/session-profile.ts and server/profile-sources.ts (a start on a project's profile), and the picker's row as server/session-profile-routes.ts lists it (src/lib/profile-switch.ts rowDisabledReason)",
        arrange: unapprovedCaptain,
        observe: async (_h, env) => onCaptain(env),
        before: { started: null, picker: "Approve it in Settings first" },
        after: { started: `project:<project>#${CAPTAIN.id}`, picker: null },
      },
      "project-overseer": {
        seam: "server/profile-trust.ts approve → server/project-settings.ts fileGrant: whether a settings change card giving the project's profile its powers asks for their approval",
        arrange: unapprovedCaptain,
        observe: async (_h, env) => cardAsks(env),
        before: { asks: "the profile Proof Captain can read other sessions" },
        after: { asks: null },
      },
    },
    refusals: [
      { what: "powers other than the file's (it changed since it was shown)", send: (env) => approveCaptain(env, { grant: [] }), error: "The profile's file changed since it was shown" },
      { what: "a profile the project hasn't", send: (env) => approveCaptain(env, { id: "proof-nobody" }), error: /proof-nobody/ },
    ],
  },
} satisfies Record<string, ActionBinding>;

/** The helper profile both computers' libraries hold, its Routine route on the model given (each a stand-in model). */
async function libProfile(model: string): Promise<unknown> {
  const { delegateDefaults } = await import("../../../pi-config/extensions/mode/delegate.ts");
  const delegate = delegateDefaults().profiles;
  return { id: "proof-lib", name: "Proof Lib", delegate: { ...delegate, routine: { primary: { backend: "pi", model, effort: "low" }, fallback: null } }, teams: null, members: null, specWriter: null };
}
/**
 * This computer's library (Proof Lib's Routine on proof-pi/seer), then another computer's copy (on proof-pi/plain,
 * edited there later) applied here as the mesh applies a peer's document (server/sync/docs.ts DocSync apply, which keeps
 * the replaced library): the Restore banner's kept copy.
 */
async function replacedByAnother(env: ProofEnv): Promise<void> {
  const [{ DocSync }, { LIBRARY_KEY }, { writeSubagentProfiles }] = await Promise.all([import("../../sync/docs"), import("../../sync/kept"), import("../../../pi-config/extensions/subagents/subagent-profiles.ts")]);
  rmSync(join(env.agentDir, "sova", "sync-kept"), { recursive: true, force: true });
  // Both computers fresh at each arrange: a record this one kept from the last would date its library's rewrite now,
  // as an edit made after the other computer's (whose copy then reads as older).
  rmSync(join(env.agentDir, "sova", "proof-doc-sync.json"), { force: true });
  writeSubagentProfiles(env.agentDir, { version: 1, profiles: [await libProfile(PROOF_PI_SEER)] } as never);
  const past = new Date(Date.now() - 60_000);
  (await import("node:fs")).utimesSync(join(env.agentDir, "subagent-profiles.json"), past, past);
  const other = join(env.agentDir, "proof-other-computer");
  rmSync(other, { recursive: true, force: true });
  mkdirSync(join(other, "sova"), { recursive: true });
  writeSubagentProfiles(other, { version: 1, profiles: [await libProfile(PROOF_PI_OTHER)] } as never);
  const host = (id: string, dir: string) => new DocSync({ hostId: id, agentDir: dir, stateDir: join(dir, "sova"), sidecarPath: join(dir, "sova", "proof-doc-sync.json"), deviceName: () => "Proof Other", log: () => {} });
  const here = host("proof-here", env.agentDir);
  const there = host("proof-there", other);
  await here.start();
  await there.start();
  try {
    const why = here.apply(LIBRARY_KEY, there.doc(LIBRARY_KEY, "proof-here")!);
    if (why) throw new Error(`the other computer's library wasn't applied: ${why}`);
  } finally {
    here.stop();
    there.stop();
  }
}
/** The Routine route a worker on Proof Lib runs on: the library as the helpers resolve it (resolveSubagents, as the engine and the worker spawn do). */
async function routineOf(env: ProofEnv): Promise<{ routine: string | null }> {
  const { resolveSubagents } = await import("../../../pi-config/extensions/subagents/subagent-profiles.ts");
  const d = resolveSubagents(env.agentDir, "proof-lib").delegate;
  return { routine: d?.profiles.routine.primary.model ?? null };
}
/** Restore Previous Library as the banner presses it: the kept copy the library's answer names (GET /api/settings/subagents). */
async function restoreKept(env: ProofEnv, file?: unknown): Promise<Response> {
  const info = (await (await env.request("/api/settings/subagents")).json()) as { replaced?: { file: string } };
  return env.request("/api/settings/subagents/restore", json("POST", { file: file === undefined ? info.replaced?.file : file }));
}

export const PROFILES_LIBRARY_ACTIONS = {
  "profiles.restore-library": {
    press: (env) => restoreKept(env),
    places: {
      workers: {
        seam: "server/subagent-profiles.ts restoreReplacedProfiles (POST /api/settings/subagents/restore) → the helper library a worker's Delegate route resolves from (pi-config/extensions/subagents/subagent-profiles.ts resolveSubagents)",
        arrange: replacedByAnother,
        observe: async (_h, env) => routineOf(env),
        before: { routine: PROOF_PI_OTHER },
        after: { routine: PROOF_PI_SEER },
      },
    },
    refusals: [
      { what: "a press naming no kept library", send: (env) => restoreKept(env, null), error: "Name the kept library to restore" },
      { what: "a kept library no longer here", send: (env) => restoreKept(env, "000000000000000-proof.json"), error: "That kept library is no longer on this device" },
    ],
  },
} satisfies Record<string, ActionBinding>;
