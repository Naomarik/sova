import type { Context, Hono } from "hono";
import type { CodingStartInput, ItemCodeInput } from "../shared/project-overseer";
import type { IdeaUpdate } from "./overseer-ideas";
import { BusyError } from "./chat-handle";
import { OrgError } from "./org-error";
import { archivedOverseerRefusal, engineOrThrow, operatorEnvelopeOf } from "./projects/spaces";
import { gapsOf } from "./projects/contributions";
import { OVERSEER_SENDER_HEADER, overseerSender } from "./overseer-sender";
import { addIdea, IdeaConflictError, IdeaError, ideaDetail, ideasInfo, parseIdeaId, updateIdea } from "./overseer-ideas";
import { addTodo, clearDone, removeTodo, reorderTodos, TodoConflictError, TodoError, TodoNotFoundError, todosInfo, updateTodo } from "./overseer-todos";
import { askedBy } from "./asked-by";
import { clearProjectOverseer, codeItem, ensureProjectOverseer, codingWorktreeHold, lookNow, mergeCodingWorktree, messageProjectOverseer, patchProjectOverseer, projectOverseerChat, projectOverseerInfo, projectWorktrees, removeCodingWorktree, removeCodingWorktreeAnyway, startCoding } from "./project-overseer";
import { projectOf, projectOverseerPaths, type ProjectOverseerPaths, readPoSettings, writePoSettings } from "./project-overseer-store";
import { overseerMemoryInfo, putOverseerMemorySwitch } from "./memory/routes";
import { recordKept } from "./project-settings";
import { TOKEN_HEADER } from "./auth";
import { pageOnlyRefusal, personWatching, yourClickRefusal } from "./page-only";
import { notPageNorProven } from "./mesh/click-proof";
import { PAGE_IS_THE_USERS } from "./merge-queue/routes";
import { powerTurnsOn } from "../shared/powers";
import type { ProjectOverseerInfo } from "../shared/project-overseer";
import { parseLabelPairs, recordsWithLabels } from "./session-labels";

/**
 * The operator's routes for project overseers (§app/project-overseer; the list is in
 * shared/project-overseer.ts). Main listener only. Ideas and to-dos use the Overseer's own stores
 * and wire shapes, at the project's paths, so the same panels render them.
 */

const NO_STORE = { "Cache-Control": "no-store" };

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    if (typeof b === "object" && b !== null && !Array.isArray(b)) return b;
  } catch {}
  throw new OrgError("Expected a JSON object body");
}

/** The global Overseer's id when this request is its own in-process call (the sender secret), else undefined. */
const overseerOf = (c: Context): string | undefined => overseerSender(c.req.header(OVERSEER_SENDER_HEADER));

/** Its overseer refuses while the project is archived (§app.organizations/archive). */
function refuseArchived(c: Context): void {
  const project = projectOf(c.req.param("pid") ?? "");
  if (project.archived) throw new OrgError(archivedOverseerRefusal(project.name), 409);
}

/** The project's paths (404 for an unknown project). */
function pathsOf(c: Context): ProjectOverseerPaths {
  const pid = c.req.param("pid") ?? "";
  projectOf(pid);
  return projectOverseerPaths(pid);
}

const handle =
  (fn: (c: Context) => Promise<Response> | Response) =>
  async (c: Context): Promise<Response> => {
    try {
      return await fn(c);
    } catch (err) {
      if (err instanceof OrgError) return c.json({ error: err.message }, err.status);
      if (err instanceof BusyError) return c.json({ error: err.message }, 409);
      if (err instanceof IdeaConflictError) return c.json({ error: err.message, current: err.current }, 409);
      if (err instanceof IdeaError) return c.json({ error: err.message }, 400);
      if (err instanceof TodoConflictError) return c.json({ error: err.message, current: err.current }, 409);
      if (err instanceof TodoNotFoundError) return c.json({ error: err.message }, 404);
      if (err instanceof TodoError) return c.json({ error: err.message }, 400);
      throw err;
    }
  };

/** The overseer's info with each coding session's chat labels the request names (`labels=`, as the session list reads
    them), so a project's Sessions tab shows them on a row the page's list doesn't hold. A request that names none, or
    names them wrongly, gets the info exactly as before. */
function withCodingLabels(c: Context, info: ProjectOverseerInfo): ProjectOverseerInfo {
  const pairs = parseLabelPairs(c.req.query("labels"));
  if (!pairs || !info.coding?.length) return info;
  const coding = recordsWithLabels(info.coding, pairs);
  return coding === info.coding ? info : { ...info, coding: [...coding] };
}

export function registerProjectOverseerRoutes(app: Hono<any>): void {
  const base = "/api/projects/:pid/overseer";
  app.get(base, handle(async (c) => {
    const p = pathsOf(c);
    return c.json(withCodingLabels(c, await projectOverseerInfo(p.projectId)), 200, NO_STORE);
  }));
  app.post(base, handle(async (c) => {
    const p = pathsOf(c);
    refuseArchived(c);
    await ensureProjectOverseer(p.projectId);
    return c.json(withCodingLabels(c, await projectOverseerInfo(p.projectId)), 200, NO_STORE);
  }));
  app.patch(base, handle(async (c) => {
    const p = pathsOf(c);
    const patch = await body(c);
    // Turning a power On is your click; the Overseer keeps its own, in a turn you started (§app.access/your-click).
    if (powerTurnsOn(readPoSettings(p).powers, patch)) {
      const notYou = yourClickRefusal(c, "power", { overseerKeeps: true });
      if (notYou) return notYou;
    }
    // Who changed it, for the settings history (§app.project-overseer/settings): the global Overseer, a script (the token in a header), or the page.
    const by = overseerOf(c) ? ({ kind: "overseer" } as const) : c.req.header(TOKEN_HEADER) !== undefined ? ({ kind: "operator", via: "script" } as const) : ({ kind: "operator", via: "page" } as const);
    return c.json(withCodingLabels(c, await patchProjectOverseer(p.projectId, patch, by)), 200, NO_STORE);
  }));
  // Its memory switch: the Overseer's route's shape, its own overseer.json.
  app.get(`${base}/memory`, handle(async (c) => {
    const p = pathsOf(c);
    const chat = await projectOverseerChat(p.projectId);
    return c.json(overseerMemoryInfo(readPoSettings(p).memory, await chat?.memoryStatus()), 200, NO_STORE);
  }));
  app.put(`${base}/memory`, handle(async (c) => {
    const p = pathsOf(c);
    let b: unknown;
    try {
      b = await c.req.json();
    } catch {
      return c.json({ error: "Expected JSON body { on?, type?, size? }" }, 400);
    }
    const before = readPoSettings(p);
    const out = await putOverseerMemorySwitch(before.memory, b, (memory) => writePoSettings(p, { ...readPoSettings(p), memory }), await projectOverseerChat(p.projectId));
    if ("error" in out) return c.json({ error: out.error }, 400);
    recordKept(p.projectId, before, readPoSettings(p), overseerOf(c) ? { kind: "overseer" } : { kind: "operator", via: c.req.header(TOKEN_HEADER) !== undefined ? "script" : "page" });
    return c.json(out, 200, NO_STORE);
  }));
  app.post(`${base}/clear`, handle(async (c) => {
    const p = pathsOf(c);
    return c.json(withCodingLabels(c, await clearProjectOverseer(p.projectId)), 200, NO_STORE);
  }));
  app.post(`${base}/run`, handle(async (c) => {
    const p = pathsOf(c);
    refuseArchived(c);
    const r = await lookNow(p.projectId, true);
    if (!r.started) return c.json({ error: `Not started: ${r.why ?? "unknown"}.` }, 409);
    return c.json(withCodingLabels(c, await projectOverseerInfo(p.projectId)), 200, NO_STORE);
  }));
  app.get(`${base}/actions`, handle(async (c) => {
    const p = pathsOf(c);
    const limit = Math.min(500, Math.max(1, Number(c.req.query("limit")) || 50));
    const { readFileSync } = await import("node:fs");
    let lines: string[] = [];
    try {
      lines = readFileSync(p.actions, "utf8").split("\n").filter(Boolean);
    } catch {}
    const out: unknown[] = [];
    for (const l of lines.slice(-limit).reverse()) {
      try {
        out.push(JSON.parse(l));
      } catch {}
    }
    return c.json(out, 200, NO_STORE);
  }));

  // ---- ideas ------------------------------------------------------------------------------------
  app.get(`${base}/ideas`, handle((c) => c.json(ideasInfo(pathsOf(c).ideas), 200, NO_STORE)));
  app.post(`${base}/ideas`, handle(async (c) => {
    const p = pathsOf(c);
    const b = await body(c);
    // Never an item, even a §gap/… id: the operator's ideas are their own list (design §3.8, §app.project-overseer/ideas-and-todos).
    addIdea({ id: b.id, title: b.title, text: b.text, tags: b.tags }, p.ideas);
    // The operator's items reach its next look: a reason to look, the item itself in its prompt.
    return c.json(ideasInfo(p.ideas), 201, NO_STORE);
  }));
  app.get(`${base}/idea`, handle((c) => {
    const p = pathsOf(c);
    const id = parseIdeaId(c.req.query("id") ?? "")?.id;
    if (!id) return c.json({ error: "id must be an idea id, e.g. §gap/<name>" }, 400);
    const d = ideaDetail(id, p.ideas);
    return d ? c.json(d, 200, NO_STORE) : c.json({ error: `No idea ${id}` }, 404);
  }));
  app.patch(`${base}/idea`, handle(async (c) => {
    const p = pathsOf(c);
    const id = parseIdeaId(c.req.query("id") ?? "")?.id;
    if (!id) return c.json({ error: "id must be an idea id, e.g. §gap/<name>" }, 400);
    const b = await body(c);
    const patch: IdeaUpdate = {};
    for (const key of ["base", "title", "status", "text"] as const) {
      if (b[key] === undefined) continue;
      if (typeof b[key] !== "string") return c.json({ error: `${key} must be a string` }, 400);
      (patch as Record<string, unknown>)[key] = b[key];
    }
    for (const key of ["tags", "links"] as const) {
      if (b[key] === undefined) continue;
      if (!Array.isArray(b[key])) return c.json({ error: `${key} must be a list` }, 400);
      (patch as Record<string, unknown>)[key] = b[key];
    }
    if (b.newId !== undefined) return c.json({ error: "Renaming a project idea is not supported." }, 400);
    if (!ideaDetail(id, p.ideas)) return c.json({ error: `No idea ${id}` }, 404);
    const out = updateIdea(id, patch, p.ideas);
    // Dropping a gap the overseer filed ends its item: the idea and the item agree.
    if (out.idea.status === "dropped") await gapsOf(engineOrThrow(p.projectId), p.projectId)?.dropped(out.idea.id, operatorEnvelopeOf(p.projectId));
    return c.json(out, 200, NO_STORE);
  }));

  // ---- to-dos ------------------------------------------------------------------------------------
  const todos = (p: ProjectOverseerPaths) => todosInfo(p.todos);
  app.get(`${base}/todos`, handle((c) => c.json(todos(pathsOf(c)), 200, NO_STORE)));
  app.post(`${base}/todos`, handle(async (c) => {
    const p = pathsOf(c);
    const b = await body(c);
    for (const key of ["text", "ideaId", "sessionId"] as const)
      if (b[key] !== undefined && typeof b[key] !== "string") return c.json({ error: `${key} must be a string` }, 400);
    addTodo({ text: b.text, ideaId: b.ideaId, sessionId: b.sessionId }, p.todos, p.ideas);
    return c.json(todos(p), 201, NO_STORE);
  }));
  app.patch(`${base}/todo`, handle(async (c) => {
    const p = pathsOf(c);
    const b = await body(c);
    const patch: Parameters<typeof updateTodo>[1] = {};
    for (const key of ["base", "text"] as const) {
      if (b[key] === undefined) continue;
      if (typeof b[key] !== "string") return c.json({ error: `${key} must be a string` }, 400);
      patch[key] = b[key] as string;
    }
    if (b.done !== undefined) {
      if (typeof b.done !== "boolean") return c.json({ error: "done must be true or false" }, 400);
      patch.done = b.done;
    }
    for (const key of ["ideaId", "sessionId"] as const) {
      if (b[key] === undefined) continue;
      if (b[key] !== null && typeof b[key] !== "string") return c.json({ error: `${key} must be a string or null` }, 400);
      patch[key] = b[key] as string | null;
    }
    updateTodo(c.req.query("id") ?? "", patch, p.todos, new Date(), p.ideas);
    return c.json(todos(p), 200, NO_STORE);
  }));
  app.delete(`${base}/todo`, handle((c) => {
    const p = pathsOf(c);
    removeTodo(c.req.query("id") ?? "", p.todos);
    return c.json(todos(p), 200, NO_STORE);
  }));
  app.put(`${base}/todos/order`, handle(async (c) => {
    const p = pathsOf(c);
    const b = await body(c);
    if (!Array.isArray(b.ids)) return c.json({ error: "Expected JSON body { ids: string[] }" }, 400);
    reorderTodos(b.ids, p.todos);
    return c.json(todos(p), 200, NO_STORE);
  }));
  app.delete(`${base}/todos/done`, handle((c) => {
    const p = pathsOf(c);
    clearDone(p.todos);
    return c.json(todos(p), 200, NO_STORE);
  }));

  // ---- items → people and sessions ------------------------------------------------------------------
  app.post(`${base}/items/code`, handle(async (c) => {
    const p = pathsOf(c);
    // The global Overseer's call starts it for the operator, marked so (and may give no item).
    return c.json(await codeItem(p.projectId, (await body(c)) as unknown as ItemCodeInput, overseerOf(c) ? "overseer" : undefined, personWatching(c), askedBy(c)), 201);
  }));
  // The global Overseer's one route into the overseer's conversation (§app.overseer/org-project-overseers):
  // nothing else writes there but the operator's own composer.
  app.post(`${base}/message`, handle(async (c) => {
    const p = pathsOf(c);
    const overseerId = overseerOf(c);
    if (!overseerId) return c.json({ error: "Only the Overseer sends here. Write in the overseer's own composer." }, 403);
    return c.json(await messageProjectOverseer(p.projectId, (await body(c)).text, overseerId), 200, NO_STORE);
  }));
  // New Coding Session: tied to no item, nothing sent.
  app.post(`${base}/coding`, handle(async (c) => {
    const p = pathsOf(c);
    return c.json(await startCoding(p.projectId, (await body(c)) as CodingStartInput, askedBy(c)), 201);
  }));
  // The coding sessions with git's facts: the page's second read (GET …/overseer runs no git).
  app.get(`${base}/worktrees`, handle(async (c) => {
    const p = pathsOf(c);
    return c.json(await projectWorktrees(p.projectId), 200, NO_STORE);
  }));
  // A coding session's own worktree: merge its branch back into its target, or remove it once merged (or empty).
  // It lands the branch (through the merge queue as a Land, or a plain merge where none serves): the user's own click in
  // Sova's page only, here or a proven click from another of their computers (§app.access/your-click). A script, a
  // chat's shell, the Overseers' in-process calls: refused.
  app.post(`${base}/worktrees/merge`, handle(async (c) => {
    const raw = await c.req.text().catch(() => "");
    if (await notPageNorProven(c, raw)) return c.json({ error: PAGE_IS_THE_USERS }, 403, NO_STORE);
    const p = pathsOf(c);
    let b: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("not an object");
      b = parsed as Record<string, unknown>;
    } catch {
      throw new OrgError("Expected a JSON object body");
    }
    return c.json(await mergeCodingWorktree(p.projectId, b.sessionId, b.commit), 200, NO_STORE);
  }));
  // Remove Worktree; `dryRun: true` answers why it would keep the folder and what Remove Anyway would delete
  // (§chat.worktrees/leftovers); `digest` is Remove Anyway with that listing, on the user's own click in the page only.
  app.post(`${base}/worktrees/remove`, handle(async (c) => {
    const b = await body(c);
    if (b.dryRun !== undefined || b.digest !== undefined) {
      if (b.dryRun === true && b.digest === undefined) return c.json(await codingWorktreeHold(pathsOf(c).projectId, b.sessionId), 200, NO_STORE);
      if (b.dryRun !== undefined || typeof b.digest !== "string" || !/^[0-9a-f]{8,64}$/.test(b.digest)) return c.json({ error: "Send dryRun: true or a digest, not both" }, 400);
      const words = "Only the user removes a kept worktree anyway. Ask them to press Remove Anyway on the project page. Nothing was deleted.";
      const notYou = pageOnlyRefusal(c, { overseer: words, chat: words, script: words, extension: words, local: "A kept worktree is removed anyway only on the page of the computer it is on. Nothing was deleted." });
      if (notYou) return c.json({ error: notYou, yourClick: true }, 403);
      return c.json(await removeCodingWorktreeAnyway(pathsOf(c).projectId, b.sessionId, b.digest), 200, NO_STORE);
    }
    return c.json(await removeCodingWorktree(pathsOf(c).projectId, b.sessionId), 200, NO_STORE);
  }));
}
