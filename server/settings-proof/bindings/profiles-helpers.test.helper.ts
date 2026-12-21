/**
 * Settings → Profiles' Models part, the helper library, proven (shared/settings/profiles.ts "profiles.helpers"). The
 * value is the library's list of helper profiles; the proof's hold Proof Mine's helpers in two versions (HELPERS: each
 * of Delegate's four routes on another model and effort, and its alignment's Eagerness and writing style), saved as the
 * editor's footer saves the Models part (POST /api/profiles/mine {key, name, helpers}). Proof Mine's session half starts
 * chats in Delegate with align on, so what a chat on it is told shows its helpers: its turn's model request lists each
 * kind of work's route (server/modes/engine.ts recomputeRoutes) and gives the Eagerness and style (alignNow).
 * Places, each starting or switching a chat on Proof Mine as that place does, then reading its next turn's request:
 * - workers × engine.ts: the routes a chat on it is told to start each kind of worker on;
 * - new-chats × session-profile.ts: a chat started on it takes its helpers as its pick;
 * - open-chats × engine.ts: a chat on it, align on, told the Eagerness and style; × profile-switch.ts: a chat switching
 *   to it mid-chat;
 * - project-sessions × project-overseer.ts, project-overseer × project-overseer.ts, overseer × overseer-tools.ts: a
 *   coding session or chat each starts naming it;
 * - mesh × sync/docs.ts: another computer, after the sync merges this one's library into its own, resolves Proof Mine's
 *   routes from it (pi-config/extensions/subagents/subagent-profiles.ts resolveSubagents, as its workers would).
 */
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import type { Conversation } from "./overseer.test.helper";
import { json, PROOF_PI_MODEL, PROOF_PI_OTHER, PROOF_PI_SEER } from "../harness.test.helper";
import { aTodo, aTurn, cwdOf, hold, toldAlign } from "./profiles.test.helper";
import { anotherComputer, ID, KEY, NAME, noLeftHalf, type Linked } from "./profiles-yours.test.helper";

const KINDS = ["planning", "investigation", "routine", "complex"] as const;
type Kind = (typeof KINDS)[number];
/** Proof Mine's helpers in two versions: every route on another model and effort, and another Eagerness and style. */
const HELPERS = {
  a: { routes: { planning: [PROOF_PI_MODEL, "low"], investigation: [PROOF_PI_OTHER, "low"], routine: [PROOF_PI_SEER, "low"], complex: [PROOF_PI_MODEL, "medium"] }, eagerness: "careful", style: "simplified" },
  b: { routes: { planning: [PROOF_PI_OTHER, "high"], investigation: [PROOF_PI_SEER, "high"], routine: [PROOF_PI_MODEL, "high"], complex: [PROOF_PI_OTHER, "minimal"] }, eagerness: "eager", style: "default" },
} as const;
type Helpers = (typeof HELPERS)[keyof typeof HELPERS];
/** A value tried: the library, Proof Mine's helpers in one version (none: the empty library, the default). */
type Library = readonly Helpers[];
const helpersOf = (v: Library): Helpers | null => v[0] ?? null;

/** The Models part as the editor sends it: this computer's starting helpers, Delegate's routes and the alignment set. */
async function helpersBody(h: Helpers, env: ProofEnv): Promise<unknown> {
  const [{ delegateDefaults }, { subagentProfilesInfo }] = await Promise.all([import("../../../pi-config/extensions/mode/delegate.ts"), import("../../subagent-profiles")]);
  const { id: _id, name: _name, ...template } = subagentProfilesInfo(undefined, env.agentDir).template;
  const route = ([model, effort]: readonly [string, string]) => ({ primary: { backend: "pi", model, effort }, fallback: null });
  const delegate = { ...delegateDefaults().profiles, ...Object.fromEntries(KINDS.map((k) => [k, route(h.routes[k])])) };
  return { ...template, delegate, alignment: { visuals: false, eagerness: h.eagerness, style: h.style } };
}

/** Proof Mine's session half as these places need it: chats on it start in Delegate with align on, every tool kept. */
async function mineStartsInDelegate(env: ProofEnv): Promise<void> {
  await noLeftHalf(env);
  const { DEFAULT_LIMITS } = await import("../../../shared/profiles");
  const listed = (await (await env.request(`/api/profiles?cwd=${encodeURIComponent(cwdOf(env))}`)).json()) as { joined?: { key: string }[] };
  const here = !!listed.joined?.some((r) => r.key === KEY);
  const res = await env.request(
    "/api/profiles/mine",
    json("POST", { ...(here ? { key: KEY } : {}), name: NAME, starts: { remove: [], grant: [], singleton: false, limits: DEFAULT_LIMITS, overseerMayStart: true, mode: "delegate", minorModes: ["align"], firstMessage: "" }, model: PROOF_PI_OTHER, thinking: "low" }),
  );
  const out = (await res.json()) as { savedKey?: string; error?: string };
  if (out.savedKey !== KEY) throw new Error(`Proof Mine's session half: ${res.status} ${out.error ?? out.savedKey}`);
}

/** Saved as the editor's footer saves the Models part of Proof Mine. */
async function saveHelpers(v: Library, env: ProofEnv): Promise<Response> {
  const h = helpersOf(v);
  if (!h) throw new Error("the proof never saves an empty library: it is the default, proven with the key gone");
  return env.request("/api/profiles/mine", json("POST", { key: KEY, name: NAME, helpers: await helpersBody(h, env) }));
}

/** The text of a model request's messages (the system prompt and each message), as the model reads it. */
const textOf = (body: string): string =>
  ((JSON.parse(body) as { messages?: { content?: unknown }[] }).messages ?? [])
    .map((m) => (typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((p: { text?: string }) => p.text ?? "").join("") : ""))
    .join("\n");
/** Each kind of work's route a chat is told (the Delegate block's lines), as "model/effort", or none. */
function routesOf(body: string): Record<Kind, string> | "(no routes)" {
  const text = textOf(body);
  const line = (lead: string) => text.match(new RegExp(`^- ${lead}[^\\n]*→ backend "pi", model "([^"]+)", effort "([^"]+)"`, "m"));
  const found = { planning: line("Planning"), investigation: line("Investigation"), routine: line("Routine"), complex: line("Complex") };
  if (KINDS.every((k) => !found[k])) return "(no routes)";
  return Object.fromEntries(KINDS.map((k) => [k, found[k] ? `${found[k]![1]}/${found[k]![2]}` : "(none)"])) as Record<Kind, string>;
}
/**
 * With no library (the default), the helper profile Proof Mine's session half links isn't here: each place refuses to
 * start or switch a chat on it, in its own words (`none`).
 */
const routesExpect = (none: string) => (v: Library): unknown => {
  const h = helpersOf(v);
  return h ? Object.fromEntries(KINDS.map((k) => [k, `${h.routes[k][0]}/${h.routes[k][1]}`])) : { refused: none };
};
const alignExpect = (none: string) => (v: Library): unknown => (helpersOf(v) ? { eagerness: helpersOf(v)!.eagerness, style: helpersOf(v)!.style } : { refused: none });
/** How a start naming Proof Mine is refused while its helpers aren't here (the chat is made, on no profile). */
const NOT_PICKED = `Created the session, but its profile was not set: ${NAME} can't be picked here: Its subagent profile "${ID}" isn't in this device's library.`;
const NOT_HERE_YET = `Its helpers ("${ID}") aren't on this device yet.`;

/** A chat started on Proof Mine (POST /api/sessions naming it). */
type Started = string | { refused: string };
async function chatOnMine(env: ProofEnv): Promise<Started> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env), profile: { source: "user", id: ID } }));
  const out = (await res.json()) as { path?: string; error?: string };
  return res.ok && out.path ? out.path : { refused: String(out.error) };
}
const toldRoutes = async (env: ProofEnv, s: Started) => (typeof s === "string" ? routesOf(await aTurn(env, s)) : s);
const toldAlignOf = async (env: ProofEnv, s: Started) => (typeof s === "string" ? toldAlign(await aTurn(env, s)) : s);
const held = async (s: Started): Promise<Started> => (typeof s === "string" ? hold(s) : s);
/**
 * A chat or session started on Proof Mine before the save, held open with a turn told the helpers as they were: its next
 * turn is told the library as it is now. Before the first save none can be on it (its helpers aren't here): that step's
 * is started after the save.
 */
const openedOn = (start: (env: ProofEnv) => Promise<Started>, told: (env: ProofEnv, s: Started) => Promise<unknown>) => ({
  take: async (env: ProofEnv) => {
    const s = await held(await start(env));
    if (typeof s === "string") await aTurn(env, s);
    return s;
  },
  observe: async (h: unknown, env: ProofEnv) => told(env, typeof h === "string" ? h : await start(env)),
});

/** A chat on no profile, align on, that switches to Proof Mine (the picker's pick), then its next turn. */
async function onNoneAligned(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env), ownProfile: true }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a chat on none: ${res.status} ${out.error}`);
  const m = await env.request(`/api/mode?path=${encodeURIComponent(out.path)}`, json("POST", { mode: "normal", minorModes: ["align"] }));
  if (!m.ok) throw new Error(`align on: ${m.status} ${await m.text()}`);
  return out.path;
}
async function switchedAlign(env: ProofEnv, path: string): Promise<unknown> {
  const res = await env.request(`/api/sessions/profile-switch?path=${encodeURIComponent(path)}`, json("POST", { profile: KEY }));
  if (!res.ok) return { refused: ((await res.json()) as { error?: string }).error };
  return toldAlign(await aTurn(env, path));
}

/** A coding session on a to-do naming Proof Mine (POST /api/projects/<id>/overseer/items/code). */
async function itemCoded(env: ProofEnv): Promise<Started> {
  const { theWorld } = await import("./organizations.test.helper");
  const id = (await theWorld(env)).projectId;
  const res = await env.request(`/api/projects/${encodeURIComponent(id)}/overseer/items/code`, json("POST", { todoId: await aTodo(env), profile: ID }));
  const out = (await res.json()) as { path?: string; error?: string };
  return res.ok && out.path ? out.path : { refused: String(out.error) };
}
/** The project overseer's own sova_create_session naming Proof Mine (its tools as its chat holds them). */
let unbounded: Promise<void> | undefined;
async function projectOverseerTool(env: ProofEnv): Promise<{ execute: (id: string, p: unknown) => Promise<unknown> }> {
  const [{ theWorld }, po] = await Promise.all([import("./organizations.test.helper"), import("../../project-overseer")]);
  const id = (await theWorld(env)).projectId;
  unbounded ??= (async () => {
    const res = await env.request(`/api/projects/${encodeURIComponent(id)}/overseer`, json("PATCH", { caps: { createPerTurn: null, createPerDay: null, codingRunning: 10 } }));
    if (!res.ok) throw new Error(`the project's limits: ${res.status} ${await res.text()}`);
  })();
  await unbounded;
  return po.toolsForTest(id, { attended: true }).find((t) => t.name === "sova_create_session") as never;
}
async function projectOverseerStarts(env: ProofEnv, tool?: { execute: (id: string, p: unknown) => Promise<unknown> }): Promise<Started> {
  try {
    const out = (await (tool ?? (await projectOverseerTool(env))).execute("proof", { prompt: "Prove your helpers.", gap: "none", already_agreed: true, profile: ID })) as { content: { text?: string }[]; details?: { path?: string } };
    return out.details?.path ?? { refused: out.content.map((b) => b.text ?? "").join("") };
  } catch (e) {
    return { refused: (e as Error).message };
  }
}
/** The Overseer's sova_create_session naming Proof Mine. */
async function overseerStarts(env: ProofEnv, held?: Conversation): Promise<Started> {
  const [{ aConversation, toolOutcome, userMessage }, ov] = await Promise.all([import("./overseer.test.helper"), import("../../overseer")]);
  const c = held ?? (await aConversation(env));
  await userMessage(c);
  ov.setOverseerDispatch((route, init) => env.request(route, init));
  const r = await toolOutcome(c, "sova_create_session", { cwd: cwdOf(env), profile: ID });
  return r.ok && typeof r.details?.path === "string" ? r.details.path : { refused: r.text };
}

/** The id of the helper profile Proof Mine's session half links, as the profiles' listing gives it. */
async function linkedHalf(env: ProofEnv): Promise<string | undefined> {
  const listed = (await (await env.request(`/api/profiles?cwd=${encodeURIComponent(cwdOf(env))}`)).json()) as { joined?: { key: string; libraryId?: string }[] };
  return listed.joined?.find((r) => r.key === KEY)?.libraryId;
}
/** Proof Mine's routes as the other computer resolves them from its library once the sync merged this one's in. */
const LIBRARY_DOC = "settings:subagent-profiles.json";
async function thereRoutes(c: Linked, env: ProofEnv): Promise<unknown> {
  try {
    const why = c.pass();
    const pick = await linkedHalf(env);
    if (why) return { notApplied: why };
    const { resolveSubagents } = await import("../../../pi-config/extensions/subagents/subagent-profiles.ts");
    // The helper profile Proof Mine's session half links (its own id, or another when that was taken first).
    const d = resolveSubagents(c.dir, pick).delegate?.profiles;
    return d ? Object.fromEntries(KINDS.map((k) => [k, `${d[k].primary.model}/${d[k].primary.effort}`])) : "(no routes)";
  } finally {
    c.stop();
  }
}

export const PROFILES_HELPERS_BINDINGS = {
  "profiles.helpers": {
    values: [[HELPERS.a], [HELPERS.b]] satisfies Library[],
    prepare: mineStartsInDelegate,
    // The owner reads a library without its list as one that can't be read (profiles: must be an array); none of
    // yours, the empty library, is no file at all (loadSubagentProfiles: the built-in helper profiles apply).
    missing: { noFile: "a library with no list can't be read; the empty library is no file, and the built-in helper profiles apply" },
    save: (v: Library, env) => saveHelpers(v, env),
    places: {
      workers: {
        seam: "server/modes/engine.ts recomputeRoutes (a chat on it in Delegate) → the backend, model and effort its turn's model request names for each kind of worker",
        observe: async (env) => toldRoutes(env, await chatOnMine(env)),
        expect: routesExpect(NOT_PICKED),
        opened: { pending: "a worker started before the save runs on its spawn's model to its end: a real worker (pi-config's subagents extension in a chat's own process)" },
      },
      teams: { pending: "a team's coordinator and monitor start in pi-config's subagents extension, in a chat's own process: a real team (integration tier)" },
      "new-chats": {
        seam: "server/session-profile.ts (POST /api/sessions naming it: its helpers as the chat's pick) → the routes the new chat's first turn names",
        observe: async (env) => toldRoutes(env, await chatOnMine(env)),
        expect: routesExpect(NOT_PICKED),
        // Its pick is the helper profile's id, read again at each message.
        opened: openedOn(chatOnMine, toldRoutes),
      },
      "open-chats": [
        {
          seam: "server/modes/engine.ts alignNow (a chat on it, align on, its helpers read at each turn) → the Eagerness and writing style its turn's model request gives",
          observe: async (env) => toldAlignOf(env, await chatOnMine(env)),
          expect: alignExpect(NOT_PICKED),
          // A chat open before the save, with a turn told the earlier ones: its next turn is told the new ones. Before
          // the first save no chat can be on it (its helpers aren't here): that step's chat is started after the save.
          opened: openedOn(chatOnMine, toldAlignOf),
        },
        {
          seam: "server/profile-switch.ts (POST /api/sessions/profile-switch naming it, from a chat on none with align on) → the Eagerness and style its next turn gives",
          observe: async (env) => switchedAlign(env, await onNoneAligned(env)),
          expect: alignExpect(NOT_HERE_YET),
          opened: { take: async (env) => hold(await onNoneAligned(env)), observe: async (h, env) => switchedAlign(env, h as string) },
        },
      ],
      "project-sessions": [
        {
          seam: "server/project-overseer.ts itemCodeMode (POST …/overseer/items/code naming it) → the routes the coding session's turn names",
          observe: async (env) => toldRoutes(env, await itemCoded(env)),
          expect: routesExpect(`${NAME} can't be used here: ${NOT_HERE_YET}`),
          // Its pick is the helper profile's id, read again at each message.
          opened: openedOn(itemCoded, toldRoutes),
        },
      ],
      "project-overseer": {
        seam: "server/project-overseer.ts toolHost codingMode (the project overseer's sova_create_session naming it) → the routes the coding session's turn names",
        observe: async (env) => toldRoutes(env, await projectOverseerStarts(env)),
        expect: routesExpect(`${NAME} can't be used here: ${NOT_HERE_YET} No session was created.`),
        opened: { take: async (env) => projectOverseerTool(env), observe: async (h, env) => toldRoutes(env, await projectOverseerStarts(env, h as never)) },
      },
      overseer: {
        seam: "server/overseer-tools.ts sova_create_session naming it → the routes the chat it started names at its turn",
        observe: async (env) => toldRoutes(env, await overseerStarts(env)),
        expect: routesExpect(NOT_PICKED),
        opened: { take: async (env) => (await import("./overseer.test.helper")).aConversation(env), observe: async (h, env) => toldRoutes(env, await overseerStarts(env, h as Conversation)) },
      },
      mesh: {
        seam: "server/sync/docs.ts DocSync (settings:subagent-profiles.json, merged profile by profile) → Proof Mine's routes as the other computer resolves them",
        observe: async (env) => thereRoutes(await anotherComputer(env, LIBRARY_DOC), env),
        expect: (v: Library) => (helpersOf(v) ? routesExpect("")(v) : { notApplied: "(nothing sent)" }),
        opened: { take: async (env) => (async (c) => (c.pass(), c))(await anotherComputer(env, LIBRARY_DOC)), observe: async (h, env) => thereRoutes(h as Linked, env) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
