// POST /api/sessions/fork: fork an ordinary, idle Sova chat through a delivered assistant reply
// into a new web-owned session on the same host. Registered by server/index.ts. The route owns
// every refusal the UI cannot know (the strip shows the server's sentence); server/harness/pi/fork.ts
// owns the read-only source parse and the fork's bytes. The source is never written, opened as a
// runtime, prompted or notified — and no model is called: creating the fork is file work only.
import { forkBorn, newChatPlacer } from "./chat-homes/place";
import { abandonNewHome } from "./chat-homes/root";
import type { Hono } from "hono";
import { ANTIGRAVITY_FORK_REFUSAL, modelCapabilities } from "../shared/antigravity";
import { CHECK_CHAT_REFUSAL } from "../shared/quiet-chats";
import { existsSync, rmSync } from "node:fs";
import { noteStartedBy, starterFor } from "./session-senders";
import { assertNotLive, BusyError, chatHandle, chatsKnown, sovasOwnJobOfFile } from "./chat-handle";
import { resolveSessionPath } from "./paths";
import { jobSeed } from "./chat-job";
import { forkSessionFile } from "./harness/pi/fork";
import { copyMemory } from "./memory/store";
import { seedClaudeFork } from "../pi-config/extensions/subagents/fork/claude.ts";
import { markSeen } from "./seen";
import { getSessionSummary } from "./sessions-index";
import { validateNewSessionCwd } from "./targets";
import { addWebSession } from "./web-sessions";
import { markScratch } from "./scratch-sessions";
import { markOwned, recentForeignWriteAgeSec } from "./write-guard";

/** The source kinds this version refuses, by the summary field that names them. */
function unsupportedBecause(s: {
  overseer?: true;
  baton?: unknown;
  projectOverseer?: unknown;
  org?: unknown;
  workerSession?: true;
  checkChat?: unknown;
  target?: string;
}): string | null {
  if (s.overseer) return "Overseer conversations cannot be forked.";
  if (s.baton) return "Baton conversations cannot be forked.";
  if (s.projectOverseer) return "Project overseer conversations cannot be forked.";
  if (s.org) return "Organization conversations cannot be forked.";
  if (s.workerSession) return "Subagent sessions cannot be forked.";
  // Its copy would be a check chat too, in no list and with nobody to archive it.
  if (s.checkChat) return CHECK_CHAT_REFUSAL;
  if (s.target) return "Sessions on a remote target cannot be forked yet.";
  return null;
}

const STARTER_NOT_RECORDED = "Couldn't record who made this copy, so it wasn't made. Try again.";

export function registerSessionForkRoutes(app: Hono): void {
  // Body { path, entryId } → 201 SessionSummary (the fork), or { error } with 400/404/409/500.
  app.post("/api/sessions/fork", async (c) => {
    let body: { path?: unknown; entryId?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { path, entryId }" }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      return c.json({ error: "Expected JSON body { path, entryId }" }, 400);
    if (typeof body.entryId !== "string" || !body.entryId.trim())
      return c.json({ error: "entryId must be a non-empty string" }, 400);
    const path = resolveSessionPath(typeof body.path === "string" ? body.path : null);
    if (!path) return c.json({ error: "Invalid or missing path (must be a .jsonl under the pi sessions dir)" }, 400);
    if (!existsSync(path)) return c.json({ error: "Session file not found" }, 404);

    // Classification comes from the same summary the sidebar lists: a fork of an Overseer file
    // that state no longer knows is an ordinary session and stays forkable, exactly like its
    // own open path (chat-manager's isOverseerFile rule).
    const summary = await getSessionSummary(path);
    if (!summary) return c.json({ error: "Session file not found" }, 404);
    const unsupported = unsupportedBecause(summary);
    if (unsupported) return c.json({ error: unsupported }, 400);
    // An Antigravity chat (its own model now, else the file's latest): nothing of it is ever replayed.
    if (!modelCapabilities(chatHandle(path)?.mirror.held?.model ?? summary.model).fork) return c.json({ error: ANTIGRAVITY_FORK_REFUSAL }, 400);
    // Working subagents make the source no more idle than a streaming turn does: their parent's
    // file keeps changing, and the workers themselves belong to the source's runtime, never to
    // a fork of it.
    if ((summary.workers?.working ?? 0) > 0)
      return c.json({ error: "Subagents are working in that session. Stop them or wait for them to finish before forking." }, 409);
    // The fork opens in the source's own cwd; a vanished folder would make an unopenable chat.
    const cwdError = await validateNewSessionCwd(summary.cwd);
    if (cwdError) return c.json({ error: `Cannot fork that session: its folder ${cwdError.slice("cwd ".length)}.` }, 400);

    // Whose the copy is, known before its file is made: it may wait for the chats to be back after a restart, so it
    // comes before the source is found idle.
    const starter = await starterFor(c, chatsKnown);
    if (!starter) return c.json({ error: STARTER_NOT_RECORDED }, 500);

    // One of Sova's own chats stays that in its fork, by the same test its open uses: most are told by a record under
    // the source's id, which the fork's isn't. The server's own answer, never the caller's; before the source is found
    // idle too, since it reads files.
    const job = await sovasOwnJobOfFile(path);

    // Idle. A TUI-held session is read-only here. A chat this server holds answers from its own
    // runtime — mid-turn, compacting, or with a message still on its way out (a steer can sit in
    // an extension input handler after the turn it meant to interrupt has ended) — and its own
    // writes are owned, so the recent foreign-write guard never applies to it. Anything else
    // that changed within the guarded window may still be written by a process Sova cannot
    // identify, and a torn tail line would make the fork's strict parse refuse anyway.
    try {
      assertNotLive(path);
    } catch (err) {
      if (!(err instanceof BusyError)) throw err;
      return c.json({ error: err.message }, 409);
    }
    const chat = chatHandle(path);
    if (chat) {
      if (chat.mirror.closed || chat.mirror.running)
        return c.json({ error: "Stop the current turn before forking that session." }, 409);
      if (chat.mirror.compacting) return c.json({ error: "Wait for the compaction to finish before forking that session." }, 409);
      if (chat.mirror.pendingSends)
        return c.json({ error: "A message is still on its way out. Wait for it to send, or press Stop, then fork." }, 409);
      try {
        await chat.assertNoForeignWrites();
      } catch (err) {
        if (!(err instanceof BusyError)) throw err;
        return c.json({ error: err.message }, 409);
      }
    } else {
      const recent = recentForeignWriteAgeSec(path);
      if (recent !== null)
        return c.json(
          { error: `That session changed ${recent}s ago by a process Sova can't identify. Wait a moment, then fork.` },
          409,
        );
    }

    // The fork is a new chat: its own home while the Chat homes switch is on (§app.chat-homes/new-chats).
    const fork = forkSessionFile(path, body.entryId.trim(), newChatPlacer(), job ? jobSeed(job) : undefined);
    if (!fork.ok) return c.json({ error: fork.message }, fork.status);
    markOwned(fork.path); // the fresh fork file is this server's write, never a foreign one's
    // Whoever forked it started it, as a new chat's starter is recorded (app.ts): before the fork is answered or opened,
    // so its process is bound to their logins (§app.claude-logins/reserved-chats), never the source's. A copy whose
    // starter can't be recorded would be bound to nobody: it goes.
    if (!noteStartedBy(fork.sessionId, starter)) {
      rmSync(fork.path, { force: true });
      abandonNewHome(fork.sessionId);
      return c.json({ error: STARTER_NOT_RECORDED }, 500);
    }
    // A fork of a scratch session is scratch, in its source's folder (a fork keeps its cwd); the folder goes with the
    // last scratch session running there. Unmarked it would be an ordinary chat, which a scratch one never becomes.
    if (summary.scratch) {
      try {
        markScratch(fork.sessionId);
      } catch (err) {
        rmSync(fork.path, { force: true });
        return c.json({ error: `Couldn't fork that scratch session: ${err instanceof Error ? err.message : String(err)}` }, 500);
      }
    }
    addWebSession(fork.sessionId); // origin "web" in every list, this server's and restarts' alike
    markSeen(fork.sessionId); // seen at birth: whoever forked it is about to look at it
    // A Claude Code source whose CLI session is live and idle here: the fork's first turn resumes
    // it rather than replaying the history (§chat.session-fork/claude-resume). No model call now.
    seedClaudeFork(summary.id, fork.sessionId);
    // The fork's memory starts as the source's; its first sync keeps what its own branch still matches,
    // so it holds memory up to the fork point (§chat.memory/log).
    copyMemory(summary.id, fork.sessionId);
    forkBorn(fork.path); // chat.created, when the fork has a home of its own
    const made = await getSessionSummary(fork.path);
    if (!made) return c.json({ error: "Failed to read back the forked session." }, 500);
    return c.json(made, 201);
  });
}
