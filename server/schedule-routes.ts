import { peerFetch } from "./mesh";
import { peerClickProven } from "./mesh/click-proof";
import { yourClickRefusal } from "./page-only";
import type { Hono } from "hono";
import { join } from "node:path";
import { agentRoot, stateRoot } from "./state-root";
// The claude-code extension's login standing (node built-ins only). See agents/extensions/claude-code/overview.md.
import { accountsStatePath, defaultClaudeDir, loginDir, readAccountsState, readiness } from "../pi-config/extensions/claude-code/accounts.ts";
import { chatHandle } from "./chat-handle";
import { chatClaudeLogin, loginName } from "./claude-login-state";
import { briefOverseer, countStarted, freeRunSlots } from "./overseer";
import { promptSession } from "./session-prompt";
import { listPlaybooks, listProjectPlaybooks, readProjectPlaybook } from "./playbooks";
import { findProfile, profileRefusedWhy } from "./profile-sources";
import { projectRootOf } from "./project-root";
import { DEFAULT_TICK_MS, followDue, ScheduleKeeper, scheduleKeeper, scheduleRunsFile, schedulesFile, setScheduleKeeper, standingFiles, type LoginNow } from "./schedules";
import { readSeen } from "./seen";
import { titleNewChat } from "./session-titles";
import { lastListedRows, listSessions } from "./sessions-index";
import { sessionFeed } from "./session-feed";
import { readinessCovers, readinessIdle, readinessReading } from "./merge-readiness";
import type { HEntry } from "../shared/harness";
import { readBranch } from "./harness/pi/reader";
import { configureAutomationSession, createAutomationSession } from "./automation-session";
import { hostFile, hostIdentity } from "./org-holder";
import { playbookPayload } from "./playbook-payload";
import { getSessionSummary } from "./sessions-index";
import { readAutomations } from "./automation-files";

/**
 * The playbook schedules' keeper, wired to the real server (§chat/schedules), and their routes.
 *
 * `SOVA_SCHEDULE_TICK_MS` (default 30 s) and `SOVA_SCHEDULE_SPEED` (default 1: the keeper's clock
 * runs that many times faster than the real one, from start) exist for hermetic runs, so an
 * `every 30m` fires in seconds. Never set on a real server.
 */

const DISCOVER_MS = 5 * 60_000;
/** The feed's clean list while windows hold it (no change since, under a minute old), else a fresh one. */
const feedOrList = () => sessionFeed()?.cleanList() ?? listSessions();

type AppRequest = (path: string, init?: RequestInit) => Response | Promise<Response>;

/** This host's Claude logins as the keeper reads them: each one's standing now. */
function loginsNow(): LoginNow[] {
  const agentDir = agentRoot();
  const state = readAccountsState(agentDir);
  const out: LoginNow[] = [];
  for (const [id, standing] of Object.entries(state.logins)) {
    // `default` is Claude Code's own login: its directory is not under the logins folder.
    const r = readiness(standing, id === "default" ? defaultClaudeDir(process.env, agentDir) : loginDir(agentDir, id));
    out.push({
      id,
      name: loginName(id),
      state: r.state,
      ...(r.state === "limited" ? { since: standing.at, until: r.until } : {}),
    });
  }
  return out;
}

/** A turn's message: what the user, the model, a tool or the shell said, an extension's message in the
    conversation, a summary standing in for context, or the system prompt. An entry this version can't
    read is none of them (§app.harness/unknown-entries). */
const isMessage = (h: HEntry): boolean =>
  h.kind === "user" || h.kind === "assistant" || h.kind === "tool-result" || h.kind === "shell" || h.kind === "system" || ((h.kind === "note" || h.kind === "summary") && h.inMessage);

/** The session's branch ends in a failed turn: when, and the Claude login it ran on (only a recorded one). */
export async function lastTurn(path: string): Promise<{ failed: boolean; at: number; login?: string } | null> {
  const branch = await readBranch(path);
  for (let i = branch.length - 1; i >= 0; i--) {
    const h = branch[i]!;
    if (!isMessage(h)) continue;
    if (h.kind !== "assistant" || h.stop !== "error") return { failed: false, at: 0 };
    const login = chatClaudeLogin(branch);
    return { failed: true, at: Date.parse(h.at ?? "") || 0, ...(login?.recorded ? { login: login.id } : {}) };
  }
  return null;
}

/** The playbook block for a session (§chat.schedules/delivery): its held branch, else its file. */
async function payloadFor(path: string | null, bundle: { id: string; dir: string; entry: string }) {
  if (!path) return playbookPayload(bundle, null);
  const held = chatHandle(path);
  const branch = held ? await held.branch() : await readBranch(path);
  const cwd = held?.mirror.cwd || (await getSessionSummary(path))?.cwd || bundle.dir;
  return playbookPayload(bundle, { branch, cwd });
}

/** Held and running a turn, or holding a queued message. */
function heldBusy(path: string): boolean {
  const chat = chatHandle(path);
  return !!chat && (chat.mirror.running || chat.mirror.pendingSends);
}

/**
 * Start the keeper: a tick every 30 s, and discovery in the projects of listed sessions every few
 * minutes.
 */
const parsedBody = (raw: string): { cwd?: unknown; playbook?: unknown; automation?: unknown; pin?: unknown } | null => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export function startScheduleKeeper(request: AppRequest): ScheduleKeeper {
  const tickMs = Number(process.env.SOVA_SCHEDULE_TICK_MS) || DEFAULT_TICK_MS;
  const speed = Math.max(1, Number(process.env.SOVA_SCHEDULE_SPEED) || 1);
  const t0 = Date.now();
  const keeper = new ScheduleKeeper({
    file: schedulesFile(),
    logFile: scheduleRunsFile(),
    now: () => t0 + (Date.now() - t0) * speed,
    realNow: () => Date.now(),
    lateAfterMs: Math.max(60_000, 2 * tickMs * speed),
    readPlaybook: readProjectPlaybook,
    findProfile: (id, root) => findProfile(id, root),
    profileRefusedWhy: (id, root) => profileRefusedWhy(id, root),
    automations: readAutomations,
    createForAutomation: (root, a, text, title) => createAutomationSession(request, root, a, text, title),
    configure: configureAutomationSession,
    payload: payloadFor,
    hostId: () => hostIdentity().id,
    sessions: () => listSessions(),
    busy: heldBusy,
    freeSlots: freeRunSlots,
    started: countStarted,
    async wake(path, text) {
      const r = await promptSession(path, text);
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    },
    async create(root, profile, text, title) {
      // The start a profile gets from the list (§chat.profiles/applying): created in the project's
      // root with the profile, then its first message; unapproved and One at a time refuse there.
      const res = await request("/api/sessions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: root, profile, prompt: text }) });
      const json = (await res.json().catch(() => null)) as { id?: string; path?: string; error?: string } | null;
      if (res.status !== 201 || !json?.id || !json.path) return { ok: false, error: json?.error ?? `HTTP ${res.status}` };
      titleNewChat(json.id, title);
      return { ok: true, id: json.id, path: json.path };
    },
    seenAt: (id) => readSeen()[id] ?? 0,
    logins: loginsNow,
    loginName: (id) => loginName(id),
    lastTurn,
    brief: (text) => void briefOverseer(text).catch(() => {}),
  });
  setScheduleKeeper(keeper);
  const tick = () => void keeper.tick().catch((err) => console.warn("[schedules] tick failed:", err instanceof Error ? err.message : String(err)));
  const discover = async () => {
    // The rows the last listing built (a window's, the start's), with no listing of its own every 5 minutes: a chat in a
    // new project is found by the next pass after any listing. Before the first listing, one is built.
    const last = lastListedRows();
    const rows = last.size ? [...last.values()] : await feedOrList();
    const cwds = new Set(rows.filter((s) => !s.archived).map((s) => s.cwd));
    const roots: string[] = [];
    for (const cwd of cwds) {
      const root = await projectRootOf(cwd).catch(() => null);
      if (root && !roots.includes(root)) roots.push(root);
    }
    await keeper.discover(roots, listProjectPlaybooks);
  };
  const find = () => void discover().catch((err) => console.warn("[schedules] discovery failed:", err instanceof Error ? err.message : String(err)));
  setTimeout(find, 3000).unref();
  setInterval(find, DISCOVER_MS).unref();
  // The first tick after the server is up, so a fire missed while it was down goes out (or is skipped) once. After it,
  // one timer at the next due time (keeper.nextDue), re-armed by every store step and by a change to the store or to
  // the logins' standing written by another process (a chat hitting a limit): no tick while nothing is due. A parked
  // schedule (paused, another device's) is looked at again when what paused it changes: a profile approved or edited,
  // this host's id, or its project's playbook, automation or profile folders (followDue).
  setTimeout(tick, 5000).unref();
  followDue(keeper, tick, tickMs, speed, [schedulesFile(), accountsStatePath(agentRoot()), ...standingFiles(), hostFile()]);
  return keeper;
}

const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export function registerScheduleRoutes(app: Hono): void {
  // The catalog, with each project schedule's state (§chat.schedules/where-shown).
  app.get("/api/playbooks", async (c) => {
    const cwd = c.req.query("cwd");
    const catalog = await listPlaybooks(cwd);
    const keeper = scheduleKeeper();
    if (!keeper || catalog.project.state !== "ok" || !cwd) return c.json(catalog);
    return c.json(await keeper.decorate(catalog, await projectRootOf(cwd)).catch(() => catalog));
  });
  app.get("/api/schedules", async (c) => {
    try {
      return c.json({ schedules: (await scheduleKeeper()?.list()) ?? [] }, 200, { "Cache-Control": "no-store" });
    } catch (err) {
      // A store that can't be read is refused, never shown as empty (§chat.schedules/store).
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 503);
    }
  });
  // Approve: the user's click only, never the Overseer (§chat.schedules/approval).
  app.post("/api/schedules/approve", async (c) => {
    const raw = await c.req.text().catch(() => "");
    // Your click here, or on another of your computers' page with its proof (server/mesh/click-proof.ts).
    const notYou = yourClickRefusal(c, "schedule");
    if (notYou && !(await peerClickProven(c, raw, peerFetch))) return notYou;
    const body = parsedBody(raw);
    const cwd = str(body?.cwd);
    const playbook = str(body?.playbook);
    const automation = str(body?.automation);
    const pin = str(body?.pin);
    if (!cwd || !(playbook || automation) || !pin) return c.json({ error: "Expected {cwd, playbook, pin} or {cwd, automation, pin}" }, 400);
    const root = await projectRootOf(cwd);
    const keeper = scheduleKeeper();
    if (!root || !keeper) return c.json({ error: `${cwd} is not a local project.` }, 404);
    const r = await keeper.approve(root, automation ? { automation } : { playbook }, pin).catch((err: unknown) => ({ ok: false as const, status: 409 as const, error: err instanceof Error ? err.message : String(err) }));
    return r.ok ? c.json(r.schedule) : c.json({ error: r.error }, r.status);
  });
  app.post("/api/schedules/revoke", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    const id = str(body?.id);
    if (!id) return c.json({ error: "Expected {id}" }, 400);
    const r = (await scheduleKeeper()?.revoke(id).catch((err: unknown) => ({ ok: false as const, status: 409 as const, error: err instanceof Error ? err.message : String(err) }))) ?? { ok: false as const, status: 404 as const, error: `No schedule ${id}.` };
    return r.ok ? c.json({ ok: true }) : c.json({ error: r.error }, r.status);
  });
}
