import type { Context, Hono } from "hono";
import { appendHistory } from "../project-settings";
import type { ArchiveCopies, ProjectList, ProjectRegistered } from "../../shared/projects";
import { BusyError } from "../chat-handle";
import { localRequest } from "../mesh/proxy";
import { OrgError } from "../org-error";
import { guardedFolderProblem, overseerFolder } from "../overseer-folders";
import { OVERSEER_CARD_HEADER, OVERSEER_SENDER_HEADER, overseerCard, overseerSender } from "../overseer-sender";
import { cancelHeld } from "../project-holds";
import { archiveBlockers, archiveCopies } from "../project-overseer";
import { nudgeMarks } from "../session-feed";
import { knownLogin, loginOptions, reservedLoginRefusal, UNKNOWN_LOGIN } from "../claude-login-known";
import { projectLoginView, setProjectLogin } from "./claude-login";
import { registerApprovalRoutes } from "../approvals-routes";
import { cloneRepo, overseerRepoProblem } from "./clone";
import { reservedRoots } from "./contributions";
import { RegistryError, reservedRootProblem } from "./registry";
import { readGlance } from "./glance";
import { registerIconRoutes } from "./icon-routes";
import { registerRuntimeRoutes } from "./runtime-routes";
import { readSpecDetail, readSpecView, specInterval } from "./spec";
import { readRuleUpdates } from "./spec-updates";
import { editProject, listProjects, readProject, registerProjectIn, setProjectArchived, type OperatorBy } from "./spaces";
import { readJsonObject } from "../json-body";

/**
 * The project layer's routes (§app/projects): list and register projects, read, rename, move, archive and
 * unarchive one, and cancel one of its held acts. A project is found by its id in whichever engine holds it.
 * Registering is the operator's own gesture on this host: never through a peer.
 */

const NO_STORE = { "Cache-Control": "no-store" };

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    if (typeof b === "object" && b !== null && !Array.isArray(b)) return b;
  } catch {}
  throw new OrgError("Expected a JSON object body");
}

const handle =
  (fn: (c: Context) => Promise<Response> | Response) =>
  async (c: Context): Promise<Response> => {
    try {
      return await fn(c);
    } catch (err) {
      if (err instanceof OrgError) return c.json({ error: err.message }, err.status);
      if (err instanceof RegistryError) return c.json({ error: err.message }, err.status);
      if (err instanceof BusyError) return c.json({ error: err.message }, 409);
      throw err;
    }
  };

/** The operator, or the global Overseer acting for them (its own in-process call), with the confirm card its
    call carried: a card-gated act (archive) checks the card (§app.overseer/org-attribution). */
function operatorBy(c: Context): OperatorBy {
  const overseerId = overseerSender(c.req.header(OVERSEER_SENDER_HEADER));
  if (!overseerId) return { kind: "operator" };
  const card = overseerCard(c.req.header(OVERSEER_CARD_HEADER));
  return { kind: "operator", via: "overseer", overseerId, ...(card ? { card } : {}) };
}

const pidOf = (c: Context): string => c.req.param("pid") ?? "";

/** One of the global Overseer's clones at a time (§app.overseer/org-project-add). */
let overseerCloning = false;

/** The root the global Overseer's add registers (§app.overseer/org-project-add): a folder it may add (the file guard's
    refusal otherwise). It runs on the user's word, which the Overseer's act wrapper checks: no card row. */
async function overseerAddRoot(rawRoot: unknown): Promise<string> {
  const f = await overseerFolder(rawRoot);
  if ("problem" in f) throw new OrgError(f.problem);
  return f.asked;
}

export function registerProjectRoutes(app: Hono<any>): void {
  app.get("/api/projects", handle((c) => c.json({ projects: listProjects() } satisfies ProjectList, 200, NO_STORE)));
  // The overview cards' runtime figures (§app.projects/home-glance): what Sova keeps, one answer for 10 s. Before
  // `/api/projects/:pid`, which would read "glance" as a project id.
  app.get("/api/projects/glance", handle(async (c) => c.json(await readGlance(), 200, NO_STORE)));

  // Add Project (a folder, a session's folder) or Clone from GitHub: the operator's, on this host only.
  app.post(
    "/api/projects",
    handle(async (c) => {
      if (!localRequest(c)) return c.json({ error: "Projects are added on their own host." }, 403);
      const b = await body(c);
      const by = operatorBy(c);
      let out: ProjectRegistered;
      if (b.clone !== undefined) {
        const cl = b.clone as Record<string, unknown> | null;
        if (!cl || typeof cl !== "object" || typeof cl.repo !== "string" || typeof cl.parent !== "string") throw new OrgError("clone must be { repo, parent, folder? }");
        const repo = cl.repo.trim();
        const req = { repo, parent: cl.parent, ...(typeof cl.folder === "string" && cl.folder.trim() ? { folder: cl.folder.trim() } : {}) };
        let dir: string;
        if (by.via === "overseer") {
          // The Overseer's clone (§app.overseer/org-project-add): its narrower URLs, the destination checked before git runs, one at a time.
          if (overseerCloning) throw new OrgError("A clone is already running; try again when it ends.", 409);
          overseerCloning = true;
          try {
            ({ dir } = await cloneRepo(req, { repo: overseerRepoProblem, dest: (d) => reservedRootProblem(d, reservedRoots()) ?? guardedFolderProblem(d) }));
          } finally {
            overseerCloning = false;
          }
        } else ({ dir } = await cloneRepo(req));
        out = await registerProjectIn("standalone", dir, { name: b.name, origin: "clone", remote: repo }, by);
      } else {
        const root = by.via === "overseer" ? await overseerAddRoot(b.root) : b.root;
        out = await registerProjectIn("standalone", root, { name: b.name, origin: b.origin === "session" ? "session" : "folder" }, by);
      }
      nudgeMarks();
      return c.json(out, 201);
    }),
  );

  app.get("/api/projects/:pid", handle((c) => c.json(readProject(pidOf(c)), 200, NO_STORE)));
  app.get("/api/projects/:pid/spec", handle(async (c) => {
    const project = readProject(pidOf(c), { icons: false });
    const { since, until } = c.req.query();
    return c.json(await readSpecView(project, specInterval(since, until), localRequest(c)), 200, NO_STORE);
  }));
  app.get("/api/projects/:pid/spec/updates", handle(async (c) => {
    const { root } = readProject(pidOf(c), { icons: false });
    const { since, until } = c.req.query();
    return c.json(await readRuleUpdates(root, specInterval(since, until), localRequest(c)), 200, NO_STORE);
  }));
  app.get("/api/projects/:pid/spec/promise", handle(async (c) => {
    const { root } = readProject(pidOf(c), { icons: false });
    const { id, since, until } = c.req.query();
    if (!id) throw new OrgError("Choose a promise to read.");
    return c.json(await readSpecDetail(root, id, specInterval(since, until), localRequest(c) ? pidOf(c) : undefined), 200, NO_STORE);
  }));

  // The project's Claude login (§app.claude-logins/project-login): kept on this host, new chats only.
  app.get("/api/projects/:pid/claude-login", handle((c) => c.json({ ...projectLoginView(pidOf(c)), options: loginOptions() }, 200, NO_STORE)));
  app.put(
    "/api/projects/:pid/claude-login",
    handle(async (c) => {
      const pid = pidOf(c);
      const p = readProject(pid);
      const login = (await body(c)).login;
      if (login === "org" && p.space.kind === "standalone") throw new OrgError("Only a project an organization places can follow it.");
      if (login !== "org" && login !== "none" && !knownLogin(login)) throw new OrgError(typeof login === "string" ? UNKNOWN_LOGIN : "Expected { login: <login id> | \"org\" | \"none\" }");
      const reserved = reservedLoginRefusal(login);
      if (reserved) throw new OrgError(reserved);
      return c.json({ ...setProjectLogin(pid, login as string), options: loginOptions() }, 200, NO_STORE);
    }),
  );

  // The project's context files and skills (shared/approvals.ts), the folder lists and the Sova-wide setting: kept on
  // this host, for chats not yet started.
  registerApprovalRoutes(app);

  app.patch(
    "/api/projects/:pid",
    handle(async (c) => {
      const b = await body(c);
      const pid = pidOf(c);
      const before = readProject(pid).name;
      const out = await editProject(pid, { name: b.name, root: b.root }, operatorBy(c));
      // The settings history (§app.project-overseer/settings): a rename is a change of a Sova-kept setting.
      if (out.name !== before) {
        const by = operatorBy(c).via === "overseer" ? ({ kind: "overseer" } as const) : ({ kind: "operator", via: c.req.header("x-sova-token") !== undefined ? "script" : "page" } as const);
        appendHistory(pid, [{ field: "project.name", from: before, to: out.name, by }]);
      }
      return c.json(out, 200, NO_STORE);
    }),
  );

  // Archive (§app.organizations/archive): refused while anything in it is open, naming each; while its copies run
  // (or wait to restart), the refusal lists them as the archive dialog does.
  app.post(
    "/api/projects/:pid/archive",
    handle(async (c) => {
      const pid = pidOf(c);
      readProject(pid);
      const copies = await archiveCopies(pid);
      try {
        const out = await setProjectArchived(pid, true, operatorBy(c), await archiveBlockers(pid, copies));
        nudgeMarks(); // its sessions leave their region: re-diff the list now
        return c.json(out, 200, NO_STORE);
      } catch (err) {
        if (err instanceof OrgError && copies.some((x) => !x.adopted)) return c.json({ error: err.message, copies }, err.status);
        throw err;
      }
    }),
  );
  // What the archive dialog lists: every copy that runs or waits to restart, adopted ones included.
  app.get(
    "/api/projects/:pid/running-copies",
    handle(async (c) => {
      const pid = pidOf(c);
      readProject(pid);
      return c.json({ copies: await archiveCopies(pid) } satisfies ArchiveCopies, 200, NO_STORE);
    }),
  );
  app.post(
    "/api/projects/:pid/unarchive",
    handle(async (c) => {
      const out = await setProjectArchived(pidOf(c), false, operatorBy(c));
      nudgeMarks();
      return c.json(out, 200, NO_STORE);
    }),
  );

  // Needs you's Cancel on a held act of the project, whichever of its engine's statecharts holds it.
  app.post(
    "/api/projects/:pid/held/:holdId/cancel",
    handle(async (c) => {
      const b = (await readJsonObject(c)) ?? {};
      const reason = typeof b.reason === "string" ? b.reason.trim() : undefined;
      const by = operatorBy(c);
      await cancelHeld(pidOf(c), c.req.param("holdId") ?? "", reason || undefined, { by: "operator", attended: true, ...(by.via ? { via: by.via, overseerId: by.overseerId } : {}) });
      return c.json({ ok: true });
    }),
  );
  // Its icon (§app.projects/icon): an upload, a found app icon, or letters.
  registerIconRoutes(app);
  // Its software registry and the Project verbs playbook (§app/project-runtime).
  registerRuntimeRoutes(app);
}
