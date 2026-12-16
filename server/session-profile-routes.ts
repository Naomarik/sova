import { yourClickRefusal } from "./page-only";
import type { Hono } from "hono";
import { QUEUE_CHAT_MODE_REFUSAL } from "../shared/merge-queue";
import { DEFAULT_PROFILE, keyOf, normalizeCaps, OFF_ID, OFF_KEY, THINKING_LEVELS, type JoinedProfile, type ListedProfile, type ProfilesListing } from "../shared/profiles";
import type { SessionSummary } from "../shared/protocol";
import { acquireChatHandle, chatHandle, type ChatHandle, closeChat, setOpeningChoice, setSingletonCheck } from "./chat-handle";
import { modelDenial, readModelPolicy } from "./model-policy";
import { parseModePatch, readMode, type ModePatch, type ModeState } from "./mode-state";
import { listModels, modelNames } from "./models";
import { profileModelCount, subagentProfilesInfo } from "./subagent-profiles";
import { getSessionInsight } from "./insights";
import { helperProfileOf, loadSubagentProfiles } from "../pi-config/extensions/subagents/subagent-profiles.ts";
import { readConnectedAccounts } from "../pi-config/extensions/subagents/builtin-profiles.ts";
import { chatProfileKey, switchChatProfile } from "./profile-switch";
import { isNoDefault, newChatStarts, resolveDefaultProfile, startsBase } from "./default-profile";
import { buildJoined, joinedProfiles, pickJoined } from "./joined-profiles";
import { agentRoot } from "./state-root";
import { resolveSessionPath } from "./paths";
import { findProfile, profileRefusedWhy, profileSources, readHidden, setHidden } from "./profile-sources";
import { approve } from "./profile-trust";
import { projectRootOf } from "./project-root";
import { type PowersHost, type PowersSend, type PowersSendResult, sendInviting, setPowersHost } from "./session-powers";
import { customOf, resolveChoice, singletonHolder, SingletonRefusal, snapshotKey, type ProfileChoice } from "./session-profile";
import { getSessionSummary, listedSession, listSessions } from "./sessions-index";
import { allRows } from "./transcript-rows";
import { readablePath } from "./archive-compress/read";
import { compressedRowOfId } from "./archive-compress/store";
import { noteDefaultNotApplied, refusedDefaultModesOf } from "./default-start-notes";

/**
 * Profiles over HTTP (§chat.profiles/applying, /projects, /trust, §app.settings-dialog/profiles),
 * the One at a time check the chat runtime runs at a first message, and the host the session
 * powers reach other sessions through (§chat.profiles/session-tools). Registered by server/index.ts.
 * Profile files are written here only by Save Current As Profile, and only yours (profiles-store
 * addProfile); otherwise only a pick, an approval and hide/show.
 */

export type ApplyResult =
  | { ok: true }
  | { ok: false; status: 400 | 404 | 409; error: string; running?: { id: string; path: string; title: string }; approval?: true };

const holderOf = (s: SessionSummary) => ({ id: s.id, path: s.path, title: s.title });

/** One pick at a time, so two picks of a One at a time profile can't both pass the check. */
let applying: Promise<unknown> = Promise.resolve();

/**
 * Write a session's profile and reopen its runtime (§chat.profiles/applying). `by`: who picked it
 * when it wasn't the user on the empty screen. A profile's mode, minor modes and model are applied
 * in the same step. Refused once a message is on the branch, mid-turn, TUI-live, for a foreign writer, for a
 * special session, and for a One at a time profile live elsewhere.
 */
export function applyProfile(path: string, choice: ProfileChoice, by?: "overseer" | "start"): Promise<ApplyResult> {
  // A pick that took is what the chat is on now: a new chat's note that it missed the default is spent.
  const run = applying.then(() => applyNow(path, choice, by)).then((r) => {
    // Every open pane hears it, also after a pick that doesn't reopen the chat (helpers alone).
    if (r.ok && noteDefaultNotApplied(path, null, isBoard(choice) ? refusedDefaultModesOf(path) : undefined)) chatHandle(path)?.resendProfile();
    return r;
  });
  applying = run.catch(() => undefined);
  return run;
}

/** An older build's Off, or no profile at all: both mean this computer's default now. */
const namesDefault = (choice: ProfileChoice): boolean =>
  choice === null || choice === OFF_ID || choice === OFF_KEY || choice === DEFAULT_PROFILE.id ||
  (!!choice && typeof choice === "object" && (choice as { source?: unknown }).source === "sova" && (choice as { id?: unknown }).id === DEFAULT_PROFILE.id);

/** A board edit on the empty screen: the tools off and the powers on, whole, and the card the page made it from. */
type Board = { remove: string[]; grant: string[]; from?: Exclude<ProfileChoice, null> };
const isBoard = (choice: ProfileChoice): boolean => !!choice && typeof choice === "object" && Array.isArray((choice as { remove?: unknown }).remove);

/** The choice the default row is picked by: its session half, else its helpers alone. */
const choiceOfRow = (row: JoinedProfile): ProfileChoice =>
  row.session ? { source: row.session.source, id: row.session.id } : `library:${row.libraryId ?? row.id}`;
/* A project row's session half resolves in the session's own project (resolveChoice looks there first). */

/**
 * What a person's pick of no profile picks, the default `d`: its card as it stands, as a new chat starts on it. One
 * nobody chose whose model can't be used here still gives its helpers, alone; a chosen one's refusal is said.
 */
async function choiceOfDefault(path: string, d: { row: JoinedProfile; fromAccounts: boolean }): Promise<ProfileChoice> {
  const helpers = d.row.libraryId ?? d.row.library?.id;
  const half = d.row.session;
  const model = half?.model;
  if (d.fromAccounts && helpers && model) {
    const usable = !modelDenial(readModelPolicy(), model) && (await acquireChatHandle(path).then((c) => c.findModel(model)).then((f) => f.ok, () => false));
    if (!usable) return `library:${helpers}`;
  }
  return choiceOfRow(d.row);
}

/** The modes a new chat on `row` starts in: the row's own, else mode.json's default. */
function defaultModes(row: JoinedProfile): Pick<ModeState, "mode" | "minorModes"> {
  const m = readMode();
  return { mode: (row.session?.mode as ModeState["mode"] | undefined) ?? m.mode, minorModes: row.session?.minorModes ? [...row.session.minorModes] : m.minorModes };
}

async function applyNow(path: string, choice: ProfileChoice, by?: "overseer" | "start"): Promise<ApplyResult> {
  const s = await getSessionSummary(path);
  if (!s) return { ok: false, status: 404, error: "Session file not found" };
  if (s.overseer || s.projectOverseer || s.baton || s.org || s.workerSession) return { ok: false, status: 409, error: "This session can't take a profile." };
  // The merge queue's own chats are marked by their Sova profile (queueChatRole): another pick would unmark them,
  // lift their mode lock and put them back in every list. The server's own start applies to a session not yet marked.
  if (s.queueChat) return { ok: false, status: 409, error: QUEUE_CHAT_MODE_REFUSAL };
  if (s.live) return { ok: false, status: 409, error: `It is open in a terminal (pid ${s.live.pid}), so this server must not write to it.` };
  if (!by && isBoard(choice)) {
    const edited = await applyBoard(path, s.cwd, choice as unknown as Board);
    if (edited !== "older") return edited;
    // An older build's edit, switched back: the card the page says it was made from, else this computer's default.
    choice = (choice as unknown as Board).from ?? null;
  }
  // What a mode field a pick leaves unset goes back to, after a profile that set it (default: mode.json's).
  let backTo: Pick<ModeState, "mode" | "minorModes"> | undefined;
  // The user's pick of no profile (an older page's Off card) is this computer's default. A server start that names
  // none (a run's new chat) keeps no profile of its own, as always.
  if (!by && namesDefault(choice)) {
    const d = await resolveDefaultProfile(s.cwd);
    // No default at all (nothing chosen, no account connected): a pick of no profile, which sets nothing.
    choice = isNoDefault(d.row) ? null : await choiceOfDefault(path, d);
    backTo = defaultModes(d.row);
  }
  // A joined key ("sova:claude", "user:night", "project:<root>#id"): the row it names, a built-in profile's
  // place taken by one of yours included.
  if (typeof choice === "string" && /^(sova|user|project):/.test(choice)) {
    const row = pickJoined(await joinedProfiles(s.cwd), choice);
    if (!row) return { ok: false, status: 400, error: `No profile "${choice}" for this folder. It may have been deleted, or it belongs to another project.` };
    choice = choiceOfRow(row);
  }
  // A library profile no session profile links (§chat.profiles/joined) is picked by its helpers alone.
  let libraryPick = libraryPickOf(choice);
  let r = await resolveChoice(libraryPick ? null : choice, s.cwd);
  if (!r.ok && typeof choice === "string" && !r.approval) {
    const row = (await joinedProfiles(s.cwd)).find((x) => x.kind === "library" && x.id === choice);
    if (row) (libraryPick = { id: row.id, name: row.name }), (r = { ok: true, profile: null });
  }
  if (!r.ok) return { ok: false, status: r.approval ? 409 : 400, error: r.error, ...(r.approval ? { approval: true as const } : {}) };
  if (libraryPick) {
    const why = subagentsUnusable(libraryPick.id);
    if (why) return { ok: false, status: 400, error: `${libraryPick.name} can't be picked here: ${why}` };
  }
  if (r.profile?.singleton) {
    const holder = singletonHolder(snapshotKey(r.profile), await listSessions(), path);
    if (holder) return { ok: false, status: 409, error: new SingletonRefusal(r.profile.label, holderOf(holder)).message, running: holderOf(holder) };
  }
  let chat;
  try {
    chat = await acquireChatHandle(path);
  } catch (err) {
    return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
  }
  const prevData = chat.mirror.profile;
  const prev = prevData?.profile ?? null;
  // What set its model, effort and helpers before this pick: its profile, or the one a board edit was made from.
  const setBy = prev?.custom ? (prevData?.base ?? null) : prev;
  // Its modes: that, or a default that was refused whole but still gave them.
  const modesFrom: { mode?: string; minorModes?: readonly string[] } | undefined = setBy ?? refusedDefaultModesOf(path);
  // Helpers alone, on a chat that started on no profile: only the helpers move, as a mid-chat switch moves them,
  // with no reopen; the chat's line names the profile. Picking it again changes nothing.
  if (libraryPick && !prev) {
    const switched = await switchChatProfile(path, `library:${libraryPick.id}`);
    if (!switched.ok) return { ok: false, status: switched.status, error: `${libraryPick.name} can't be picked here: ${switched.error}` };
    const back = modesFrom ? (backTo ?? readMode()) : undefined;
    if (back)
      try {
        await chat.switchMode({ ...(modesFrom?.mode ? { mode: back.mode } : {}), ...(modesFrom?.minorModes ? { minorModes: [...back.minorModes] } : {}) });
        await chat.pinMode();
      } catch (err) {
        return { ok: false, status: 409, error: `${libraryPick.name} was picked, but its mode wasn't (${err instanceof Error ? err.message : String(err)}).` };
      }
    return { ok: true };
  }
  const next = r.profile;
  // Everything the pick sets is checked here first, so a pick that can't apply writes nothing.
  if (next?.model) {
    const why = modelDenial(readModelPolicy(), next.model) ?? (await chat.findModel(next.model).then((f) => (f.ok ? null : f.error)));
    if (why) return { ok: false, status: 400, error: `${next.label} can't be picked here: ${why}` };
  }
  if (next?.thinking && !(THINKING_LEVELS as readonly string[]).includes(next.thinking))
    return { ok: false, status: 400, error: `${next.label} can't be picked here: "${next.thinking}" isn't an effort level.` };
  // A library profile picked alone pins its own helpers. Switching from a profile that set subagents to one that
  // sets none pins this computer's default profile's helpers, since a pick can't be cleared; a chat that never had
  // a pick gets none (it follows the default).
  let subagents = next?.subagents === OFF_ID ? undefined : next?.subagents;
  if (libraryPick) subagents = libraryPick.id;
  else if (!subagents && setBy?.subagents && chat.mirror.subagentPick !== undefined) subagents = (await resolveDefaultProfile(s.cwd)).row.library?.id;
  if (subagents && subagents === chat.mirror.subagentPick) subagents = undefined;
  if (subagents) {
    const why = (next?.subagents ? subagentsUnusable(next.subagents) : null) ?? (await chat.subagentSwitchRefusal());
    if (why) return { ok: false, status: 400, error: `${next?.label ?? libraryPick?.name ?? "This profile"} can't be picked here: ${why}` };
  }
  // A profile without a model or effort, after one that set it: back to what a new session opens on
  // (the new-session default when usable, else pi's own; read, never written), by a fresh reopen below.
  const model = next?.model;
  const thinking = next?.thinking;
  const fresh = { model: !next?.model && !!setBy?.model, thinking: !next?.thinking && !!setBy?.thinking };
  // Its mode and minor modes, pinned together; a field it doesn't set, after a profile that set it,
  // goes back to mode.json's default (read, never written) and is pinned with the other.
  const modePatch: ModePatch = {};
  const back = backTo ?? readMode();
  if (next?.mode) modePatch.mode = next.mode as ModePatch["mode"];
  else if (modesFrom?.mode) modePatch.mode = back.mode;
  if (next?.minorModes) modePatch.minorModes = [...next.minorModes];
  else if (modesFrom?.minorModes) modePatch.minorModes = [...back.minorModes];
  const now = chat.mirror.mode;
  const modeSame = (modePatch.mode === undefined || modePatch.mode === now.mode) &&
    (modePatch.minorModes === undefined || (modePatch.minorModes.length === now.minorModes.length && modePatch.minorModes.every((m) => now.minorModes.includes(m))));
  // The profile it is on already, as it stands: nothing to write, nothing to reopen.
  const sameProfile = !!next && !!prev && JSON.stringify(next) === JSON.stringify(prev);
  if (sameProfile && !subagents && modeSame && (!model || model === chat.mirror.model?.ref) && (!thinking || thinking === chat.mirror.thinking) && !fresh.model && !fresh.thinking)
    return { ok: true };
  try {
    await chat.writeProfile({ v: 1, profile: next, ...(by ? { by } : {}) });
  } catch (err) {
    return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
  }
  // Starts with: its mode and minor modes (pinned), model, effort and subagent pick, before the reopen. None saves a default.
  const failed: string[] = [];
  const step = async (what: string, run: () => unknown) => {
    try {
      await run();
    } catch (err) {
      failed.push(`its ${what} wasn't (${err instanceof Error ? err.message : String(err)})`);
    }
  };
  if ((modePatch.mode || modePatch.minorModes) && !modeSame) await step("mode", () => chat.switchMode(modePatch).then(() => chat.pinMode()));
  if (model && model !== chat.mirror.model?.ref) await step("model", () => chat.setModel(model));
  if (thinking) await step("effort", () => chat.setThinking(thinking));
  if (subagents) await step("subagent profile", () => chat.switchSubagentProfile(subagents));
  await closeChat(path, "Applying the profile.");
  if (fresh.model || fresh.thinking) {
    setOpeningChoice(path, { fresh });
    await step("model and effort reset", async () => {
      const reopened = await acquireChatHandle(path);
      await reopened.flushDeferredAppends();
    });
    await closeChat(path, "Applying the profile.");
  }
  if (failed.length) return { ok: false, status: 409, error: `${next?.label ?? libraryPick?.name ?? "The profile"} was picked, but ${failed.join(", and ")}.` };
  return { ok: true };
}

/**
 * A board edit: the chat's tools and powers as the board has them, and nothing else, so its model, effort, modes and
 * helpers stay. The entry keeps what the chat was on before the first edit (`base`), whole, so a board back as that
 * one had it puts that back, after a reload or a restart and for a page that says no `from`. The chat's own entry is
 * the truth of what it was on; `from` only names an edit of a chat with no profile entry. "older": switched back from an
 * edit an older build wrote, which kept no `base`.
 */
async function applyBoard(path: string, cwd: string, board: Board): Promise<ApplyResult | "older"> {
  let chat;
  try {
    chat = await acquireChatHandle(path);
  } catch (err) {
    return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
  }
  // An edit made from no card is named after the profile the chat is on.
  const inEffect = board.from ? undefined : await chat.chatProfileState().then((c) => c.current.name, () => undefined);
  const r = await resolveChoice(board as ProfileChoice, cwd, inEffect);
  if (!r.ok) return { ok: false, status: 400, error: r.error };
  let caps = normalizeCaps(board.remove, board.grant);
  const data = chat.mirror.profile;
  const prev = data?.profile ?? null;
  if (prev?.custom && data?.base === undefined && !caps.remove.length && !caps.grant.length) return "older";
  const base = prev?.custom ? data?.base : prev;
  // Any tool switched off takes Workers & teams with it, and a page brings them back with the last one. A profile that
  // has them off on its own keeps them off then: the board locks their switch while such a tool is off, so this
  // request can't also be someone switching them on.
  if (prev && base && workersOffAlone(base.remove) && prev.remove.some(takesWorkersAlong) && !caps.remove.some(takesWorkersAlong)) caps = normalizeCaps([...caps.remove, "workers"], caps.grant);
  const asBase = base !== undefined && sameCaps(caps, normalizeCaps(base?.remove ?? [], base?.grant ?? []));
  if (asBase && !prev?.custom) return { ok: true }; // as the chat has it: nothing to write, nothing to reopen
  if (asBase && base?.singleton) {
    const holder = singletonHolder(snapshotKey(base), await listSessions(), path);
    if (holder) return { ok: false, status: 409, error: new SingletonRefusal(base.label, holderOf(holder)).message, running: holderOf(holder) };
  }
  const next = asBase ? base : prev?.custom ? { ...prev, ...caps } : base ? customOf(base.label, caps, base.limits) : r.profile;
  try {
    await chat.writeProfile({ v: 1, profile: next, ...(next?.custom && base !== undefined ? { base } : {}) });
    await chat.pinMode(); // the modes it has, also when it only followed the saved ones
  } catch (err) {
    return { ok: false, status: 409, error: err instanceof Error ? err.message : String(err) };
  }
  await closeChat(path, "Applying the profile.");
  return { ok: true };
}

/** A tool whose removal takes Workers & teams too: every one but MCP Servers (normalizeCaps). */
const takesWorkersAlong = (cap: string): boolean => cap !== "workers" && cap !== "mcp";
const workersOffAlone = (remove: readonly string[]): boolean => remove.includes("workers") && !remove.some(takesWorkersAlong);

const sameCaps = (a: { remove: readonly string[]; grant: readonly string[] }, b: { remove: readonly string[]; grant: readonly string[] }): boolean =>
  (["remove", "grant"] as const).every((k) => a[k].length === b[k].length && a[k].every((c) => b[k].includes(c)));

/** A library-only pick: `{source: "library", id}` or the joined key "library:<id>". */
function libraryPickOf(choice: ProfileChoice): { id: string; name: string } | undefined {
  const id =
    typeof choice === "string" && choice.startsWith("library:") ? choice.slice("library:".length)
    : choice && typeof choice === "object" && (choice as { source?: unknown }).source === "library" && typeof (choice as { id?: unknown }).id === "string" ? (choice as { id: string }).id
    : undefined;
  if (!id) return undefined;
  return { id, name: subagentProfilesInfo().profiles.find((p) => p.id === id)?.name ?? id };
}

/** Why a profile's subagent profile can't be picked on this device, or null: a library profile or a built-in one (or the profile of yours that takes its place). */
function subagentsUnusable(id: string, info = subagentProfilesInfo()): string | null {
  if (info.error) return `this device's subagent profiles can't be read (${info.error}).`;
  if (id === OFF_ID) return null;
  return helperProfileOf(id, info.settings.profiles) ? null : `Its subagent profile "${id}" isn't in this device's library.`;
}

/**
 * Why each profile that sets a model or subagents can't be used on this host now, by key: the
 * model policy's sentence, a model with no credentials here, a subagent profile this device lacks.
 */
async function unusableProfiles(profiles: readonly ListedProfile[], info = subagentProfilesInfo()): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const policy = readModelPolicy();
  let available: Set<string> | null = null;
  if (profiles.some((p) => p.model)) available = await listModels().then((ms) => new Set(ms.map((m) => m.ref)), () => null);
  for (const p of profiles) {
    const why =
      (p.model ? (modelDenial(policy, p.model) ?? (available && !available.has(p.model) ? `No credentials here for ${p.model}.` : null)) : null) ??
      (p.subagents ? subagentsUnusable(p.subagents, info) : null);
    if (why) out[p.key] = why;
  }
  return out;
}

/** The joined key of the profile the chat at `path` is on, or undefined (none, or a chat that shows no picker). */
async function thisChatKey(path: string | undefined): Promise<string | undefined> {
  const file = path ? resolveSessionPath(path) : null;
  if (!file) return undefined;
  const s = await getSessionSummary(file).catch(() => null);
  if (!s || s.overseer || s.projectOverseer || s.baton || s.workerSession || s.queueChat) return undefined;
  const key = await chatProfileKey(file).catch(() => null);
  return key && key !== OFF_KEY ? key : undefined;
}

/** GET /api/profiles?cwd=: every profile a session in `cwd` can use (§chat.profiles/projects). */
export async function profilesListing(cwd?: string | null, path?: string): Promise<ProfilesListing> {
  const [src, all] = await Promise.all([profileSources(cwd), listSessions()]);
  const running: ProfilesListing["running"] = {};
  for (const s of all) {
    const p = s.profile;
    if (!p?.singleton || p.custom || s.archived) continue;
    const key = keyOf(p);
    if (!running[key]) running[key] = holderOf(s);
  }
  const info = subagentProfilesInfo();
  const unusable = await unusableProfiles([...src.builtins, ...src.yours, ...src.project.profiles], info);
  // The one list (§chat.profiles/joined) and this computer's default (§chat.profiles/default).
  const library = loadSubagentProfiles(agentRoot());
  const joined = buildJoined({ sources: src, library, hidden: readHidden(), running, unusable, names: await modelNames(), connected: readConnectedAccounts(agentRoot()) });
  const def = await resolveDefaultProfile(cwd, joined);
  for (const r of joined) if (r.key === def.row.key) r.isDefault = true;
  const { id: _id, name: _name, ...template } = info.template;
  const base = startsBase();
  return {
    builtins: src.builtins,
    yours: src.yours,
    yoursFile: src.yoursFile,
    project: src.project,
    problems: src.problems,
    hidden: readHidden(),
    running,
    unusable,
    subagents: info.profiles.map((p) => ({ id: p.id, name: p.name, footprint: p.footprint, models: profileModelCount(info, p.id) })),
    joined,
    defaultProfile: def.info,
    library: { file: library.file, ...(library.state === "malformed" ? { error: library.errors.join("; ") } : {}) },
    template,
    // What a field a profile leaves unset starts as, and what a new chat started now starts with.
    startsBase: base,
    newChats: newChatStarts(def, base),
    // The row that chat is on: a "library:<id>" key with no row of its own is the row carrying that helper half.
    ...(await thisChatKey(path).then((k) => (k ? { thisChat: pickJoined(joined, k)?.key ?? k } : {}))),
    ...(src.yoursError ? { error: src.yoursError } : {}),
  };
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export function registerProfileRoutes(app: Hono): void {
  app.get("/api/profiles", async (c) => c.json(await profilesListing(c.req.query("cwd"), c.req.query("path"))));
  // Approve a project profile's powers (§chat.profiles/trust): the ones the file has now, and only
  // when they are the ones the client was shown.
  app.post("/api/profiles/approve", async (c) => {
    const notYou = yourClickRefusal(c, "profile");
    if (notYou) return notYou;
    const body = (await c.req.json().catch(() => null)) as { cwd?: unknown; id?: unknown; grant?: unknown; overseerMayStart?: unknown } | null;
    const cwd = str(body?.cwd);
    const id = str(body?.id);
    if (!cwd || !id || !Array.isArray(body?.grant) || typeof body?.overseerMayStart !== "boolean")
      return c.json({ error: "Expected {cwd, id, grant, overseerMayStart}" }, 400);
    const p = await findProfile({ source: "project", id }, cwd);
    if (!p) return c.json({ error: (await profileRefusedWhy(id, cwd)) ?? `No profile "${id}" in this folder's project.` }, 404);
    try {
      approve(p, { grant: body.grant as never, overseerMayStart: body.overseerMayStart });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 409);
    }
    return c.json(await profilesListing(cwd));
  });
  // Hide From Picker / Show In Picker, by identity.
  app.post("/api/profiles/hidden", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { key?: unknown; hidden?: unknown; cwd?: unknown } | null;
    const key = str(body?.key);
    if (!key || typeof body?.hidden !== "boolean") return c.json({ error: "Expected {key, hidden}" }, 400);
    try {
      setHidden(key, body.hidden);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
    return c.json(await profilesListing(str(body.cwd)));
  });
  app.post("/api/sessions/profile", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { path?: unknown; profile?: unknown } | null;
    const path = resolveSessionPath(typeof body?.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path" }, 400);
    const r = await applyProfile(path, (body?.profile ?? null) as ProfileChoice);
    return r.ok ? c.json({ ok: true }) : c.json({ error: r.error, ...(r.running ? { running: r.running } : {}), ...(r.approval ? { approval: true } : {}) }, r.status);
  });
}

// The first message of a One at a time session (chat-manager's check).
setSingletonCheck(async (key, path) => {
  const holder = singletonHolder(key, await listSessions(), path);
  return holder ? holderOf(holder) : null;
});

/** A session message handed to its target by this server (a chat here, or a chat process's
    `@powers.send` action): the target's own checks, then its send, marked as the sender's. */
async function sendToSession({ path, text, delivery, from }: PowersSend): Promise<PowersSendResult> {
  const s = await getSessionSummary(path);
  if (!s) return { ok: false, error: "That session no longer exists." };
  if (s.live) return { ok: false, error: `"${s.title}" is open in a terminal (pid ${s.live.pid}), so it is read-only.` };
  let chat;
  try {
    chat = await acquireChatHandle(path);
  } catch (err) {
    return { ok: false, error: `"${s.title}" can't take messages now: ${err instanceof Error ? err.message : String(err)}` };
  }
  // A pristine One at a time session's first message: the same check as its composer's.
  const single = chat.mirror.profile?.profile;
  if (single?.singleton && chat.mirror.pristine && singletonHolder(snapshotKey(single), await listSessions(), path))
    return { ok: false, error: `${single.label} is set to One at a time and runs in another session, so "${s.title}" takes no first message.` };
  try {
    const r = await chat.send({ text, origin: "server", checkModel: true, ...(delivery ? { delivery } : {}), sentBySession: from });
    return { ok: true, queued: r.queued, kind: r.queued ? (delivery ?? "followUp") : "prompt" };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Session powers as this server answers them: the tools of a chat it hosts, and the asks and
    `@powers.send` action of a chat in a process of its own (chat-handle.ts answerChatAsk). */
export const powersHost: PowersHost = {
  sessions: () => listSessions(),
  async session(id) {
    const s = await listedSession(id);
    // A compressed archived chat is read too, by its kept row (§app.session-list/archive-compression); its acts go
    // through routes, which refuse it.
    return s ? ((await getSessionSummary(s.path)) ?? s) : (compressedRowOfId(id) ?? null);
  },
  // The rows the Overseer reads (server/overseer.ts host.transcript): an archived chat's, a compressed one's too.
  transcript: async (path) => allRows(await readablePath(path)),
  insight: (path) => getSessionInsight(path),
  held(path) {
    const chat = chatHandle(path);
    return chat ? { streaming: chat.mirror.running, queued: chat.mirror.queue.web } : null;
  },
  projectRoot: (cwd) => projectRootOf(cwd),
  send: (a) => sendInviting(a, sendToSession),
};
setPowersHost(powersHost);
