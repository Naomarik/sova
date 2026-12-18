/**
 * Settings → Profiles' profiles of yours, proven (shared/settings/profiles.ts "profiles.yours"). The value is the list of
 * your profiles; the proof's lists hold one profile, Proof Mine, its two halves set differently (MINE: its model and
 * effort, mode and add-ons, tools, session powers, first message and whether the Overseer may start it), saved the way
 * the editor's footer saves it: POST /api/profiles/mine {key?, name, starts, model, thinking} (src/lib/profiles-draft.ts
 * over server/profile-editor.ts saveMine). Missing, none of yours: every place refuses Proof Mine in its own words.
 * Each place starts or switches a chat on it as that place does, and reads what the chat then runs on:
 * - new-chats × session-profile.ts: a chat started on it (POST /api/sessions naming it): the request its model is sent
 *   by a turn (model, effort, its tools: shell and the session powers' tools, align's), its modes, and the first message
 *   the picker fills the composer with (the listing's row);
 * - open-chats × profile-switch.ts: a chat on none switching to it (POST /api/sessions/profile-switch);
 * - overseer × overseer-tools.ts: the Overseer's sova_create_session naming it (refused while not marked);
 * - overseer × overseer-org-tools.ts: the Overseer's sova_project_overseer code naming it for a project's coding session;
 * - project-sessions × project-overseer.ts: a coding session started naming it (POST …/overseer/items/code, itemCodeMode);
 * - project-overseer × project-overseer.ts: the project overseer's own sova_create_session naming it (toolHost codingMode);
 * - mesh × sync/docs.ts: another computer granted sessions, after the sync applies this one's file there, as its own
 *   strict parse (server/profiles-store.ts readProfiles) reads it.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProofEnv, SettingBinding } from "../engine.test.helper";
import type { Conversation } from "./overseer.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_OTHER, PROOF_PI_SEER } from "../harness.test.helper";
import { aTodo, aTurn, chatState, cwdOf, hold } from "./profiles.test.helper";

export const ID = "proof-mine";
export const KEY = `user:${ID}`;
export const NAME = "Proof Mine";
/** Proof Mine's two versions: every field of its halves differs between them. */
const MINE = {
  a: { model: PROOF_PI_SEER, thinking: "high", mode: "normal", minorModes: ["align"], remove: [] as string[], grant: [] as string[], overseerMayStart: true },
  // Taking the shell takes workers and teams with it (shared/profiles.ts: a worker runs commands).
  b: { model: PROOF_PI_OTHER, thinking: "low", mode: "delegate", minorModes: [] as string[], remove: ["shell", "workers"], grant: ["sessions.read"], overseerMayStart: false, firstMessage: "Proof hello." },
} as const;
type Mine = (typeof MINE)[keyof typeof MINE];
/** A value tried: the list of your profiles, Proof Mine in one version (none: the empty list, the default). */
type Yours = readonly Mine[];
const mineOf = (v: Yours): Mine | null => v[0] ?? null;

/** Proof Mine's library half left from an earlier run goes, so its first save takes the id `proof-mine` again. */
export async function noLeftHalf(env: ProofEnv): Promise<void> {
  mkdirSync(cwdOf(env), { recursive: true });
  // A turn the stand-in provider refuses ends at once: no retry.
  writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
  const { readSubagentProfiles, writeSubagentProfiles } = await import("../../../pi-config/extensions/subagents/subagent-profiles.ts");
  const lib = readSubagentProfiles(env.agentDir);
  if (lib.state === "ok" && !lib.absent && lib.value.profiles.some((p) => p.id === ID)) writeSubagentProfiles(env.agentDir, { ...lib.value, profiles: lib.value.profiles.filter((p) => p.id !== ID) });
}

/** Saved as the editor's footer saves it: Proof Mine's halves, a new profile while it isn't one of yours yet. */
async function saveYours(v: Yours, env: ProofEnv): Promise<Response> {
  const listed = (await (await env.request(`/api/profiles?cwd=${encodeURIComponent(cwdOf(env))}`)).json()) as { joined?: { key: string }[] };
  const here = !!listed.joined?.some((r) => r.key === KEY);
  const m = mineOf(v);
  if (!m) return here ? env.request("/api/profiles/mine/delete", json("POST", { key: KEY })) : new Response("{}", { status: 200 });
  const { DEFAULT_LIMITS } = await import("../../../shared/profiles");
  const { model, thinking, ...starts } = m;
  const res = await env.request("/api/profiles/mine", json("POST", { ...(here ? { key: KEY } : {}), name: NAME, starts: { singleton: false, limits: DEFAULT_LIMITS, firstMessage: "", ...starts }, model, thinking }));
  if (!res.ok) return res;
  const out = (await res.clone().json()) as { savedKey?: string };
  return out.savedKey === KEY ? res : new Response(JSON.stringify({ error: `saved as ${out.savedKey}, not ${KEY}` }), { status: 500 });
}

/** What a turn's model request carries of the profile: the model, its effort, and the tools its halves give or take. */
const ran = (body: string) => {
  const b = JSON.parse(body) as { model?: string; reasoning_effort?: string; tools?: { function?: { name?: string } }[] };
  const tools = new Set((b.tools ?? []).map((t) => t.function?.name));
  return { model: `proof-pi/${b.model}`, effort: b.reasoning_effort ?? "(none)", shell: tools.has("bash"), readsSessions: tools.has("session_read"), align: tools.has("align") };
};
/** The first message the picker puts in the composer when a chat picks it (the listing's row: src/components/ProfilePicker.tsx). */
async function pickerFirst(env: ProofEnv): Promise<string | null> {
  const listed = (await (await env.request(`/api/profiles?cwd=${encodeURIComponent(cwdOf(env))}`)).json()) as { joined?: { key: string; session?: { firstMessage?: string } }[] };
  return listed.joined?.find((r) => r.key === KEY)?.session?.firstMessage ?? null;
}
/** A chat started on Proof Mine, as the picker starts one: its path and the composer's first message, or the refusal. */
async function startOnMine(env: ProofEnv): Promise<{ path: string; first: string | null } | { refused: string }> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env), profile: { source: "user", id: ID } }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) return { refused: String(out.error) };
  return { path: out.path, first: await pickerFirst(env) };
}
/** What a chat started on it runs on and in: its next turn's request, its modes, and the composer's first message. */
async function startedOutcome(env: ProofEnv, s: { path: string; first: string | null } | { refused: string }): Promise<unknown> {
  if ("refused" in s) return s;
  const { mode, minorModes } = await chatState(s.path);
  return { ...ran(await aTurn(env, s.path)), mode, minorModes, first: s.first };
}
const startedExpect = (v: Yours): unknown => {
  const m = mineOf(v);
  if (!m) return { refused: `No profile "${ID}" for this folder. It may have been deleted, or it belongs to another project.` };
  return { model: m.model, effort: m.thinking, shell: !m.remove.includes("shell"), readsSessions: m.grant.includes("sessions.read"), align: m.minorModes.includes("align"), mode: m.mode, minorModes: [...m.minorModes].sort(), first: "firstMessage" in m ? m.firstMessage : null };
};

/**
 * A playbook run on a schedule whose header names Proof Mine (§chat/schedules): the keeper with the server's own
 * dependencies (server/schedule-routes.ts startScheduleKeeper's: the profile found as profile-sources finds it, the
 * run's chat made through POST /api/sessions naming it), on a clock and a store of the proof's own, so it fires when
 * the proof ticks it. Each run approves the schedule as it stands (the approval pins the profile's powers: a save that
 * changes them needs a new one, as the chip asks), moves the clock past its next fire and ticks once.
 */
const SCHEDULED = "proof-scheduled";
/** Two more, in a project of their own, run on approvals given before any save of the proof (approvalsBefore). */
const EARLIER_A = "proof-earlier-a";
const EARLIER_POWERS = "proof-earlier-powers";
/** Proof Mine as A, with B's tools and session powers: what the second earlier approval was given for. */
const POWERS = { ...MINE.a, remove: MINE.b.remove, grant: MINE.b.grant };
const T0 = Date.parse("2026-12-16T08:50:00Z");
type Deps = import("../../schedules").KeeperDeps;
const keepers = new WeakMap<ProofEnv, { keeper: import("../../schedules").ScheduleKeeper; clock: { t: number }; root: string; file: string; log: string; deps: Deps; earlier: string; before?: string }>();
const playbookIn = (root: string, id: string, title: string) => {
  mkdirSync(join(root, ".git"), { recursive: true });
  mkdirSync(join(root, ".sova", "playbooks", id), { recursive: true });
  writeFileSync(join(root, ".sova", "playbooks", id, "PLAYBOOK.md"), `---\ntitle: ${title}\nprofile: ${ID}\nwhen: every 30m\ntz: UTC\n---\n\nProve the profile you run on.\n`);
};
async function scheduleWorld(env: ProofEnv) {
  const had = keepers.get(env);
  if (had) return had;
  const [{ ScheduleKeeper }, { startScheduleKeeper }] = await Promise.all([import("../../schedules"), import("../../schedule-routes")]);
  const root = join(env.agentDir, "proof-scheduled-project");
  playbookIn(root, SCHEDULED, "Proof Scheduled");
  const earlier = join(env.agentDir, "proof-scheduled-earlier");
  playbookIn(earlier, EARLIER_A, "Proof Earlier A");
  playbookIn(earlier, EARLIER_POWERS, "Proof Earlier Powers");
  const wired = startScheduleKeeper((p, i) => env.request(p, i));
  const clock = { t: T0 };
  const file = join(root, "proof-schedules.json");
  const log = join(root, "proof-schedule-runs.jsonl");
  const keeper = new ScheduleKeeper({ ...wired.deps, file, logFile: log, now: () => clock.t, realNow: () => clock.t });
  const w: { keeper: typeof keeper; clock: typeof clock; root: string; file: string; log: string; deps: Deps; earlier: string; before?: string } = { keeper, clock, root, file, log, deps: wired.deps, earlier };
  keepers.set(env, w);
  return w;
}
/** One fire of the schedule: the path of the chat it started, or why it didn't run (its view's reason, or the run log's). */
async function scheduledRun(env: ProofEnv): Promise<string | { refused: string }> {
  const [w, { listProjectPlaybooks }, { readStore }] = await Promise.all([scheduleWorld(env), import("../../playbooks"), import("../../schedules")]);
  await w.keeper.discover([w.root], listProjectPlaybooks);
  const view = (await w.keeper.list()).find((s) => s.root === w.root && s.playbook === SCHEDULED);
  if (!view?.pin) return { refused: `${view?.state ?? "unknown"}: ${view?.reason ?? ""}` };
  const ok = await w.keeper.approve(w.root, { playbook: SCHEDULED }, view.pin);
  if (!ok.ok) return { refused: ok.error };
  const fired = readStore(w.file).schedules.find((s) => s.root === w.root && s.playbook === SCHEDULED)?.fires.length ?? 0;
  w.clock.t += 31 * 60_000;
  await w.keeper.tick();
  const s = readStore(w.file).schedules.find((x) => x.root === w.root && x.playbook === SCHEDULED);
  const fire = s && s.fires.length > fired ? s.fires.at(-1) : undefined;
  if (fire?.path) return fire.path;
  const lines = (await import("node:fs")).readFileSync(w.log, "utf8").trim().split("\n");
  return { refused: String((JSON.parse(lines.at(-1) ?? "{}") as { why?: string }).why) };
}
/**
 * Approvals given before any save the proof makes, as the permits chip gives them: one while Proof Mine is A, one while
 * it is A with B's tools and session powers (POWERS), each saved as the editor saves it first. The keeper's store then
 * holding both is kept, so each look runs them as they were given (approvalsBefore's snapshot).
 */
async function approvalsBefore(env: ProofEnv): Promise<void> {
  const w = await scheduleWorld(env);
  if (w.before) return;
  const [{ ScheduleKeeper }, { listProjectPlaybooks }] = await Promise.all([import("../../schedules"), import("../../playbooks")]);
  const file = join(w.earlier, "proof-earlier-schedules.json");
  const k = new ScheduleKeeper({ ...w.deps, file, logFile: join(w.earlier, "proof-earlier-runs.jsonl"), now: () => T0, realNow: () => T0 });
  for (const [pb, version] of [[EARLIER_A, MINE.a], [EARLIER_POWERS, POWERS]] as const) {
    const res = await saveYours([version as Mine], env);
    if (!res.ok) throw new Error(`Proof Mine for ${pb}: ${res.status} ${await res.text()}`);
    await k.discover([w.earlier], listProjectPlaybooks);
    const view = (await k.list()).find((s) => s.root === w.earlier && s.playbook === pb);
    const ok = await k.approve(w.earlier, { playbook: pb }, view?.pin ?? "");
    if (!ok.ok) throw new Error(`approving ${pb}: ${ok.error}`);
  }
  w.before = readFileSync(file, "utf8");
  // Its library half goes with it (the engine then removes the session half), so the proof's first save is a new profile.
  await noLeftHalf(env);
}
/**
 * The two schedules approved before (approvalsBefore), on a keeper of their own made from that store, its clock a
 * minute past their next fire, ticked once with no new approval: each one's chat's model, effort and mode, or why it
 * didn't run (its view's state and reason).
 */
let looks = 0;
async function earlierRuns(env: ProofEnv): Promise<unknown> {
  const w = await scheduleWorld(env);
  const [{ ScheduleKeeper, readStore }] = await Promise.all([import("../../schedules")]);
  const n = ++looks;
  const file = join(w.earlier, `proof-earlier-look-${n}.json`);
  writeFileSync(file, w.before!);
  // Its runs aren't counted toward the Overseer's running-at-once limit (started), which the other places' starts share.
  const k = new ScheduleKeeper({ ...w.deps, started: () => {}, file, logFile: join(w.earlier, `proof-earlier-look-${n}.jsonl`), now: () => T0 + 31 * 60_000, realNow: () => T0 + 31 * 60_000 });
  await k.tick();
  const out: Record<string, unknown> = {};
  for (const pb of [EARLIER_A, EARLIER_POWERS]) {
    const fire = readStore(file).schedules.find((s) => s.playbook === pb)?.fires.at(-1);
    if (fire?.path) {
      const { model, thinking, mode } = await chatState(fire.path);
      out[pb] = { model, thinking, mode };
    } else {
      const view = (await k.list()).find((s) => s.playbook === pb);
      out[pb] = { refused: `${view?.state}: ${view?.reason}` };
    }
  }
  return out;
}
/**
 * What the approvals given before run as: the one given for A starts its chat on A while Proof Mine is A, and stops
 * as changed while it is B (other tools, session powers and Overseer may start it); the one given for A with B's tools
 * and powers stops as changed at both (A's tools and powers differ from it; B's Overseer may start it does).
 */
const earlierExpect = (v: Yours): unknown => {
  const m = mineOf(v);
  const changed = { refused: "paused: Changed since you approved it" };
  if (!m) {
    const none = { refused: `paused: No profile "${ID}" for proof-scheduled-earlier.` };
    return { [EARLIER_A]: none, [EARLIER_POWERS]: none };
  }
  return m === MINE.a ? { [EARLIER_A]: { model: m.model, thinking: m.thinking, mode: m.mode }, [EARLIER_POWERS]: changed } : { [EARLIER_A]: changed, [EARLIER_POWERS]: changed };
};
async function scheduledOutcome(env: ProofEnv, s: string | { refused: string }): Promise<unknown> {
  if (typeof s !== "string") return s;
  const { mode, minorModes } = await chatState(s);
  return { ...ran(await aTurn(env, s)), mode, minorModes };
}
const scheduledExpect = (v: Yours): unknown => {
  const m = mineOf(v);
  // No profile of that name: the schedule is invalid, in its view's words, and nothing fires.
  if (!m) return { refused: `invalid: No profile "${ID}" for proof-scheduled-project.` };
  return { model: m.model, effort: m.thinking, shell: !m.remove.includes("shell"), readsSessions: m.grant.includes("sessions.read"), align: m.minorModes.includes("align"), mode: m.mode, minorModes: [...m.minorModes].sort() };
};

/** A chat on no profile switching to Proof Mine (the picker's pick): the profile it is then on, its model and effort. */
async function switchToMine(env: ProofEnv, path: string): Promise<unknown> {
  const res = await env.request(`/api/sessions/profile-switch?path=${encodeURIComponent(path)}`, json("POST", { profile: KEY }));
  if (!res.ok) return { refused: ((await res.json()) as { error?: string }).error };
  const { acquireChatHandle } = await import("../../chat-handle");
  const cur = (await (await acquireChatHandle(path)).chatProfileState()).current;
  const { model, thinking } = await chatState(path);
  return { profile: cur.key ?? null, model, thinking };
}
/** A chat on no profile, as one opened with no default chosen (ownProfile: no default applied). */
async function onNone(env: ProofEnv): Promise<string> {
  const res = await env.request("/api/sessions", json("POST", { cwd: cwdOf(env), ownProfile: true }));
  const out = (await res.json()) as { path?: string; error?: string };
  if (!res.ok || !out.path) throw new Error(`a chat on none: ${res.status} ${out.error}`);
  return out.path;
}

/** The Overseer's sova_create_session naming Proof Mine, its routes reaching the app as server/index.ts wires them. */
async function overseerCreates(env: ProofEnv, held?: Conversation): Promise<unknown> {
  const [{ aConversation, toolOutcome, userMessage }, ov] = await Promise.all([import("./overseer.test.helper"), import("../../overseer")]);
  const c = held ?? (await aConversation(env));
  await userMessage(c);
  ov.setOverseerDispatch((route, init) => env.request(route, init));
  const r = await toolOutcome(c, "sova_create_session", { cwd: cwdOf(env), profile: ID });
  if (!r.ok || typeof r.details?.path !== "string") return { refused: r.text };
  const { model, thinking } = await chatState(r.details.path);
  return { model, thinking };
}

/** What a coding session started naming Proof Mine runs on and in, or the refusal's words. */
async function codingOutcome(path: string | { refused: string }): Promise<unknown> {
  if (typeof path !== "string") return path;
  const { model, thinking, mode, minorModes } = await chatState(path);
  return { model, thinking, mode, minorModes };
}
/** The Overseer's sova_project_overseer code naming Proof Mine for a project's to-do, the operator having agreed. */
async function overseerCodes(env: ProofEnv, held?: Conversation): Promise<unknown> {
  const [{ theWorld }, { aConversation, toolOutcome, userMessage }, ov] = await Promise.all([import("./organizations.test.helper"), import("./overseer.test.helper"), import("../../overseer")]);
  const w = await theWorld(env);
  const c = held ?? (await aConversation(env));
  await userMessage(c);
  ov.setOverseerDispatch((route, init) => env.request(route, init));
  const r = await toolOutcome(c, "sova_project_overseer", { op: "code", project: w.projectId, item: await aTodo(env), profile: ID, already_agreed: true });
  return codingOutcome(r.ok && typeof r.details?.path === "string" ? r.details.path : { refused: r.text });
}
/** A coding session started on a to-do naming Proof Mine (POST /api/projects/<id>/overseer/items/code). */
async function itemCoded(env: ProofEnv): Promise<string | { refused: string }> {
  const { theWorld } = await import("./organizations.test.helper");
  const id = (await theWorld(env)).projectId;
  const res = await env.request(`/api/projects/${encodeURIComponent(id)}/overseer/items/code`, json("POST", { todoId: await aTodo(env), profile: ID }));
  const out = (await res.json()) as { path?: string; error?: string };
  return res.ok && out.path ? out.path : { refused: String(out.error) };
}
/** The project overseer's tools as its chat holds them (toolsForTest), the project's start allowances lifted once. */
let unbounded: Promise<void> | undefined;
async function projectOverseerTools(env: ProofEnv): Promise<{ execute: (id: string, p: unknown) => Promise<unknown> }> {
  const [{ theWorld }, po] = await Promise.all([import("./organizations.test.helper"), import("../../project-overseer")]);
  const id = (await theWorld(env)).projectId;
  unbounded ??= (async () => {
    const res = await env.request(`/api/projects/${encodeURIComponent(id)}/overseer`, json("PATCH", { caps: { createPerTurn: null, createPerDay: null, codingRunning: 10 } }));
    if (!res.ok) throw new Error(`the project's limits: ${res.status} ${await res.text()}`);
  })();
  await unbounded;
  return po.toolsForTest(id, { attended: true }).find((t) => t.name === "sova_create_session") as never;
}
/** The project overseer's sova_create_session naming Proof Mine, through tools it held before (or now). */
async function projectOverseerCreates(env: ProofEnv, held?: { execute: (id: string, p: unknown) => Promise<unknown> }): Promise<unknown> {
  const tool = held ?? (await projectOverseerTools(env));
  try {
    const out = (await tool.execute("proof", { prompt: "Prove your profile.", gap: "none", already_agreed: true, profile: ID })) as { content: { text?: string }[]; details?: { path?: string } };
    return codingOutcome(out.details?.path ?? { refused: out.content.map((b) => b.text ?? "").join("") });
  } catch (e) {
    return { refused: (e as Error).message };
  }
}

/**
 * Another computer this one grants sessions, linked as the mesh's sync links them (server/sync/docs.ts DocSync, two
 * in-process hosts kept running): made fresh, holding nothing of yours. `pass` is the sync's next pass of this
 * computer's file to it: null when it applied, else why not.
 */
export interface Linked {
  dir: string;
  pass(): string | null;
  stop(): void;
}
let computers = 0;
export async function anotherComputer(env: ProofEnv, key = PROFILES_DOC): Promise<Linked> {
  const { DocSync } = await import("../../sync/docs");
  // Each link its own: a computer and this one's record of what it sent it (its sync sidecar).
  const n = ++computers;
  const other = join(env.agentDir, `proof-yours-other-${n}`);
  mkdirSync(join(other, "sova"), { recursive: true });
  const host = (id: string, dir: string) =>
    new DocSync({ hostId: id, agentDir: dir, stateDir: join(dir, "sova"), sidecarPath: join(dir, "sova", `proof-yours-sync-${n}.json`), deviceName: () => id, log: () => {}, shares: () => true, allows: () => true });
  const here = host("proof-here", env.agentDir);
  const there = host("proof-there", other);
  await here.start();
  await there.start();
  return {
    dir: other,
    pass() {
      // The pass looks at this computer's files first, as its watcher does, then the other computer takes the file.
      here.observe();
      const doc = here.doc(key, "proof-there");
      return doc ? there.apply(key, doc) : "(nothing sent)";
    },
    stop() {
      here.stop();
      there.stop();
      rmSync(join(env.agentDir, "sova", `proof-yours-sync-${n}.json`), { force: true });
    },
  };
}
const PROFILES_DOC = "settings:sova/session-profiles.json";
/** Proof Mine as the other computer's own strict parse reads its copy (server/profiles-store.ts readProfiles), or none. */
async function thereReads(dir: string): Promise<unknown> {
  const { readProfiles } = await import("../../profiles-store");
  const r = readProfiles(join(dir, "sova", "session-profiles.json"));
  if (!r.ok) return { unreadable: r.error.split(join(dir)).join("<there>") };
  const p = r.file.profiles.find((x) => x.id === ID);
  return p ? { model: p.model, thinking: p.thinking, mode: p.mode, minorModes: [...(p.minorModes ?? [])].sort(), remove: p.remove, grant: p.grant, overseerMayStart: p.overseerMayStart, firstMessage: p.firstMessage ?? null } : { none: true };
}
async function synced(c: Linked): Promise<unknown> {
  try {
    const why = c.pass();
    return why ? { notApplied: why } : await thereReads(c.dir);
  } finally {
    c.stop();
    rmSync(c.dir, { recursive: true, force: true });
  }
}

/**
 * A coding session naming Proof Mine, in each start's words after the refusal (`tail`): A starts on its model, effort
 * and modes; B, which takes tools away and sends a first message, is refused.
 */
const codingExpect = (tail: string) => (v: Yours): unknown => {
  const m = mineOf(v);
  if (!m) return { refused: `${UNKNOWN}${tail}` };
  if (m.remove.length || "firstMessage" in m) return { refused: `Coding sessions need their tools and send their own brief, so ${NAME} can't start one.${tail}` };
  return { model: m.model, thinking: m.thinking, mode: m.mode, minorModes: [...m.minorModes].sort() };
};
/** How the Overseer's and the coding starts refuse a profile that isn't here. */
const UNKNOWN = `Unknown profile: ${ID}. sova_list_profiles lists them.`;

export const PROFILES_YOURS_BINDINGS = {
  "profiles.yours": {
    values: [[MINE.a], [MINE.b]] satisfies Yours[],
    // The schedules' earlier approvals are given first, each on Proof Mine as it was then.
    prepare: async (env) => (await noLeftHalf(env), await approvalsBefore(env)),
    // The owner reads a file without its list as one that can't be read (expected {version: 1, profiles: []}); none of
    // yours is no file at all.
    missing: { noFile: "a file with no list can't be read; none of yours is no file" },
    save: (v: Yours, env) => saveYours(v, env),
    places: {
      "new-chats": [
        {
          seam: "server/session-profile.ts (POST /api/sessions naming it) → the model, effort and tools a turn's model request carries, the chat's modes, and the first message the picker's row gives",
          observe: async (env) => startedOutcome(env, await startOnMine(env)),
          expect: startedExpect,
          // A chat started on it before the save keeps the snapshot it started on.
          opened: {
            take: async (env) => (async (s) => ("path" in s ? (await hold(s.path), s) : s))(await startOnMine(env)),
            observe: async (h, env) => startedOutcome(env, h as { path: string; first: string | null }),
          },
        },
        {
          seam: "server/schedules.ts ScheduleKeeper (a playbook whose schedule header names it, approved as the permits chip approves it, then the keeper's fire) → the model, effort and tools a turn of the run's chat sends, and its modes, or why the schedule can't run",
          observe: async (env) => scheduledOutcome(env, await scheduledRun(env)),
          expect: scheduledExpect,
          // A chat a fire started before the save keeps the snapshot it started on.
          opened: {
            take: async (env) => (async (s) => (typeof s === "string" ? hold(s) : s))(await scheduledRun(env)),
            observe: async (h, env) => scheduledOutcome(env, h as string | { refused: string }),
          },
        },
        {
          seam: "server/schedules.ts ScheduleKeeper (two playbooks whose schedule headers name it, approved before the save as the permits chip approves them, one for A and one for A with B's tools and session powers, then the keeper's fire with no new approval) → each run's chat's model, effort and mode, or its schedule stopped as changed",
          observe: earlierRuns,
          expect: earlierExpect,
          opened: { none: "each look runs the approvals given before any save, as they were given: the approval that outlives a save is what this path looks at" },
        },
      ],
      "open-chats": {
        seam: "server/profile-switch.ts (POST /api/sessions/profile-switch naming it, from a chat on none) → the profile the chat is then on, its model and effort",
        observe: async (env) => switchToMine(env, await onNone(env)),
        expect: (v: Yours) => (mineOf(v) ? { profile: KEY, model: mineOf(v)!.model, thinking: mineOf(v)!.thinking } : { refused: "Unknown profile: user:proof-mine" }),
        // A chat open before the save switches to it as it is now.
        opened: { take: async (env) => hold(await onNone(env)), observe: async (h, env) => switchToMine(env, h as string) },
      },
      overseer: [
        {
          seam: "server/overseer-tools.ts sova_create_session naming it → started on its model and effort, or refused while it isn't marked The Overseer may start it",
          observe: async (env) => overseerCreates(env),
          expect: (v: Yours) => {
            const m = mineOf(v);
            if (!m) return { refused: `${UNKNOWN} No session was created.` };
            return m.overseerMayStart ? { model: m.model, thinking: m.thinking } : { refused: `The ${NAME} profile isn't marked "The Overseer may start it" (in its file), so you can't start it. No session was created; ask the user to start it or to allow it.` };
          },
          opened: { take: async (env) => (await import("./overseer.test.helper")).aConversation(env), observe: async (h, env) => overseerCreates(env, h as Conversation) },
        },
        {
          seam: "server/overseer-org-tools.ts sova_project_overseer code naming it → the coding session's model, effort and modes, or the refusal",
          observe: async (env) => overseerCodes(env),
          expect: codingExpect(" No session was started."),
          opened: { take: async (env) => (await import("./overseer.test.helper")).aConversation(env), observe: async (h, env) => overseerCodes(env, h as Conversation) },
        },
      ],
      "project-sessions": [
        {
          seam: "server/project-overseer.ts itemCodeMode (POST …/overseer/items/code naming it) → the coding session's model, effort and modes, or the refusal",
          observe: async (env) => codingOutcome(await itemCoded(env)),
          expect: codingExpect(""),
          // A coding session started on it before the save keeps what it started on.
          opened: { take: async (env) => (async (p) => (typeof p === "string" ? hold(p) : p))(await itemCoded(env)), observe: async (h) => codingOutcome(h as string | { refused: string }) },
        },
      ],
      "project-overseer": {
        seam: "server/project-overseer.ts toolHost codingMode (the project overseer's sova_create_session naming it) → the coding session's model, effort and modes, or the refusal",
        observe: async (env) => projectOverseerCreates(env),
        expect: codingExpect(" No session was created."),
        // Its chat's tools, held from before the save: its next turn's start names the profile as it is now.
        opened: { take: async (env) => projectOverseerTools(env), observe: async (h, env) => projectOverseerCreates(env, h as never) },
      },
      mesh: {
        seam: "server/sync/docs.ts DocSync (settings:sova/session-profiles.json, to a computer granted sessions) → Proof Mine as the other computer's strict parse reads it",
        observe: async (env) => synced(await anotherComputer(env)),
        expect: (v: Yours) => {
          const m = mineOf(v);
          if (!m) return { notApplied: "(nothing sent)" };
          return { model: m.model, thinking: m.thinking, mode: m.mode, minorModes: [...m.minorModes].sort(), remove: m.remove, grant: m.grant, overseerMayStart: m.overseerMayStart, firstMessage: "firstMessage" in m ? m.firstMessage : null };
        },
        // A computer linked before the save gets the new one at the sync's next pass.
        opened: { take: async (env) => (async (c) => (c.pass(), c))(await anotherComputer(env)), observe: async (h) => synced(h as Linked) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;
