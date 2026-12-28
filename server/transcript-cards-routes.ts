import { existsSync } from "node:fs";
import type { Context, Hono } from "hono";
import type { CardRaiser, ProjectCardsAnswer, SessionCardsAnswer } from "../shared/transcript-cards";
import { extensionCaller, showsToken, TOKEN_HEADER } from "./auth";
import { askedThrough } from "./asked-by";
import { callerKeys, CALLER_HEADER } from "./caller-keys";
import { OrgError } from "./org-error";
import { notPageNorProven, saysPeerClick } from "./mesh/click-proof";
import { yourClickBody, yourClickRefusal } from "./page-only";
import { resolveSessionPath } from "./paths";
import { readProject } from "./projects/spaces";
import { ANOTHER_CHAT, answerCard, type CardAnswerer, CardRefusal, cardsTrusted, drawingOwner, extensionCardsTrust, ownerName, projectCards, sessionDrawingKind, raiseCard, runCardCommand, sessionCardsAt, sessionCardType, setCardState, setCardsTrusted } from "./transcript-cards";
import { forgetView, viewCodeAt, type Source } from "./card-views";
import { codeStillApproved } from "./extension-loader";
import { EXTENSION_ID_RE, findExtension, isKeyFile, listedExtension } from "./extensions";
import { DRAWING_VIEW_FILE, DRAWINGS_DIR, distPathError, PROJECT_OWNER } from "../shared/drawing-kinds";
import { distFile } from "./extension-views";
import { commandAudit } from "./command-audit";
import { CARD_NAME_RE, CARDS_DIR, needsUpdatingText, TOOLKIT_VERSION, VIEW_FILE } from "../shared/transcript-cards";

/** How long the page's wait for a view's next build is held open. */
const VIEW_WAIT_MS = 25_000;

/**
 * Transcript cards' routes (§chat/transcript-cards). A session's cards (session.card.get), raising
 * one from outside the chat (session.card.post, §chat.transcript-cards/raise-command), answering
 * one (session.card.answer, the card's own presses too), and trusting a project's cards, a trust
 * grant the page alone makes (§chat.transcript-cards/trust). Every answer is no-store.
 */

const NO_STORE = { "Cache-Control": "no-store" };

const handle =
  (fn: (c: Context) => Promise<Response>) =>
  async (c: Context): Promise<Response> => {
    try {
      return await fn(c);
    } catch (err) {
      if (err instanceof CardRefusal) return c.json({ error: err.message, ...(err.needsTrust ? { needsTrust: err.needsTrust } : {}) }, err.status, NO_STORE);
      if (err instanceof OrgError) return c.json({ error: err.message }, err.status, NO_STORE);
      if (err instanceof Error && (err as { code?: unknown }).code === "tui-live") return c.json({ error: err.message, code: "tui-live" }, 409, NO_STORE);
      throw err;
    }
  };

async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
  } catch {
    throw new CardRefusal("Expected a JSON body.", 400);
  }
}

function sessionPath(raw: unknown): string {
  const path = resolveSessionPath(typeof raw === "string" ? raw : null);
  if (!path) throw new CardRefusal("Invalid or missing path (must be a .jsonl under the pi sessions dir)", 400);
  if (!existsSync(path)) throw new CardRefusal("Session file not found", 404);
  return path;
}

/** A session a terminal holds takes no card and no answer, in the catalogue's own words (§app.chat-actions/terminal-open). */
async function notInTerminal(path: string): Promise<void> {
  const { assertNotLive, BusyError } = await import("./chat-handle");
  try {
    assertNotLive(path);
  } catch (err) {
    if (err instanceof BusyError) throw new CardRefusal(err.message, 409);
    throw err;
  }
}

/** Who calls, by what they show: an extension by its own key, a chat by its key, else a script (the page too: `answererOf` tells it apart). */
async function callerOf(c: Context): Promise<Exclude<CardRaiser, { kind: "agent" }>> {
  const token = c.req.header(TOKEN_HEADER);
  if (token === undefined) return { kind: "script" };
  const ext = showsToken(token) ? null : extensionCaller(token);
  if (ext) return { kind: "extension", id: ext, title: findExtension(ext)?.title?.trim() || ext };
  const caller = callerKeys.callerOf(c.req.header(CALLER_HEADER));
  if (caller.startsWith("chat:")) {
    const chat = caller.slice("chat:".length);
    const title = await (await import("./sessions-index"))
      .listedSession(chat)
      .then((s) => s?.title?.trim() || ANOTHER_CHAT)
      .catch(() => ANOTHER_CHAT);
    return { kind: "chat", title };
  }
  return { kind: "script" };
}

/** Who answers, or null for a click on a linked computer's page that can't be confirmed: "you" only for the user's page, here or on another of their computers (a click it proves). A call with
    no token isn't enough: a card's command, the Overseer and a linked computer's program show none either. */
async function answererOf(c: Context, raw: string): Promise<CardAnswerer | null> {
  if (!(await notPageNorProven(c, raw))) return "you";
  return saysPeerClick(c) ? null : callerOf(c);
}

/**
 * Where a view's code is built from: a project's from the chat's checkout (`entry` names the file
 * under it), an extension's from its dist as the manifest names it now, never a backend's key; or
 * why it can't be (no checkout, the extension no longer installed).
 */
function viewSource(name: string, ext: { id: string; title: string; view?: string } | undefined, checkout: string | null, entry: (name: string) => string): Source | { error: string; hash: string } {
  const dot = name.lastIndexOf(".");
  if (ext) {
    const installed = findExtension(ext.id);
    if (!installed) {
      const l = listedExtension(ext.id);
      if (!l) return { error: `${ext.title} is no longer installed.`, hash: "uninstalled" };
      // A folder gone, waiting and the rest are its row's to explain.
      return l.state === "off" ? { error: `${ext.title} is turned off.`, hash: "off" } : { error: `${ext.title} can't run right now. Settings → Extensions says why.`, hash: "blocked" };
    }
    if (!ext.view) throw new CardRefusal(`${name} has no view.`, 400);
    if (installed.changed) return changedView(ext.title);
    if (!installed.dist) return { error: `${ext.title} has no page to draw this view from.`, hash: "no-page" };
    return { root: installed.dist, entry: ext.view, limits: { refuse: isKeyFile } };
  }
  const short = name.slice(dot + 1);
  if (name.slice(0, dot) !== PROJECT_OWNER || !CARD_NAME_RE.test(short)) throw new CardRefusal(`${name} isn't a project's view.`, 400);
  if (!checkout) return { error: "This chat has no checkout to build its view from.", hash: "no-checkout" };
  return { root: checkout, entry: entry(short) };
}

const changedView = (title: string) => ({ ok: false as const, error: `${title} changed and is waiting for your approval.`, hash: "changed" });

/** The source now, or once it has one again: a page already told why it can't draw waits here, not in a tight loop. */
async function sourceOrHold(make: () => Source | { error: string; hash: string }, have: string | undefined, wait: boolean, signal: AbortSignal): Promise<Source | { error: string; hash: string }> {
  const end = Date.now() + VIEW_WAIT_MS;
  let src = make();
  while ("error" in src && wait && src.hash === have && !signal.aborted && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 1000));
    src = make();
  }
  return src;
}

/** The builds of an extension's views already checked against what you approved. */
const checkedBuilds = new Map<string, string>();

/**
 * An extension's build, only as long as it is what you approved. A save reaches this within a second, before
 * the pass, so a build not yet seen reads the code folders afresh; one already checked walks nothing.
 */
async function approvedBuild<B extends { ok: boolean; hash: string }>(name: string, ext: { id: string; title: string } | undefined, build: B): Promise<B | ReturnType<typeof changedView>> {
  if (!ext) return build;
  if (findExtension(ext.id)?.changed) return changedView(ext.title);
  const key = `${ext.id}\n${name}`;
  if (!build.ok || checkedBuilds.get(key) === build.hash) return build;
  if (!(await codeStillApproved(ext.id))) return changedView(ext.title);
  checkedBuilds.set(key, build.hash);
  return build;
}

/** The drawing each extension has at the top of the session list, as last asked for: one is kept and watched. */
const topViews = new Map<string, Source>();

export function registerTranscriptCardRoutes(app: Hono<any>): void {
  // The program an extension draws its area at the top of the session list with (extension contract 25), built
  // as a card's view is. Its path comes with the extension's answer, not its manifest, so it is checked here:
  // a file in `dist`, followed through links, and only while the code is what you approved.
  app.get(
    "/api/extensions/:id/list-top-view",
    handle(async (c) => {
      const id = c.req.param("id") ?? "";
      const view = c.req.query("view");
      if (!EXTENSION_ID_RE.test(id)) throw new CardRefusal("Names an installed extension's id.", 400);
      const bad = distPathError(view);
      if (bad) throw new CardRefusal(`view ${bad}`, 400);
      const src = viewSource(id, { id, title: ownerName(`ext:${id}`), view: view as string }, null, () => "");
      if ("error" in src) return c.json({ ok: false, hash: src.hash, error: src.error }, 200, NO_STORE);
      if (!distFile(src.root, src.entry)) return c.json({ ok: false, hash: "missing", error: `${src.entry} isn't in its page's folder.` }, 200, NO_STORE);
      const last = topViews.get(id);
      if (last && (last.root !== src.root || last.entry !== src.entry)) forgetView(last);
      topViews.set(id, src);
      return c.json(await approvedBuild(`list-top ${id}`, { id, title: ownerName(`ext:${id}`) }, await viewCodeAt(src)), 200, NO_STORE);
    }),
  );
  // A view card's built code (§chat.transcript-cards/building), from the chat's own checkout: at
  // once, or with `have` (the build the page has) and `wait`, once a save changes it
  // (§chat.transcript-cards/redraw). A view built for another toolkit never builds
  // (§chat.transcript-cards/versions). Its type comes from the session's snapshot: only the view
  // code is fresh, never its declaration.
  app.get(
    "/api/session-cards/view",
    handle(async (c) => {
      const path = sessionPath(c.req.query("path"));
      const { decl, checkout } = await sessionCardType(path, c.req.query("type"));
      if (decl.draws !== "view") throw new CardRefusal(`${decl.type} isn't a view.`, 400);
      if (decl.toolkit !== TOOLKIT_VERSION) return c.json({ ok: false, hash: `toolkit-${decl.toolkit}`, error: needsUpdatingText(decl.toolkit ?? 0), outdated: true }, 200, NO_STORE);
      const src = await sourceOrHold(() => viewSource(decl.type, decl.ext, checkout, (name) => `${CARDS_DIR}/${name}/${VIEW_FILE}`), c.req.query("have"), c.req.query("wait") === "1", c.req.raw.signal);
      if ("error" in src) return c.json({ ok: false, hash: src.hash, error: src.error }, 200, NO_STORE);
      const build = await viewCodeAt(src, c.req.query("have") || null, c.req.query("wait") === "1" ? VIEW_WAIT_MS : 0, c.req.raw.signal);
      return c.json(await approvedBuild(decl.type, decl.ext, build), 200, NO_STORE);
    }),
  );
  // A drawing kind's built view (§chat.transcript-cards/drawing-kinds), the way a card's view is
  // built and redrawn: the kind from the session's snapshot, its code fresh from the chat's own
  // checkout (a project's) or the extension's dist.
  app.get(
    "/api/session-cards/drawing",
    handle(async (c) => {
      const path = sessionPath(c.req.query("path"));
      const { decl, checkout } = await sessionDrawingKind(path, c.req.query("kind"));
      if (decl.toolkit !== TOOLKIT_VERSION) return c.json({ ok: false, hash: `toolkit-${decl.toolkit}`, error: needsUpdatingText(decl.toolkit), outdated: true }, 200, NO_STORE);
      const src = await sourceOrHold(() => viewSource(decl.kind, decl.ext, checkout, (name) => `${DRAWINGS_DIR}/${name}/${DRAWING_VIEW_FILE}`), c.req.query("have"), c.req.query("wait") === "1", c.req.raw.signal);
      if ("error" in src) return c.json({ ok: false, hash: src.hash, error: src.error }, 200, NO_STORE);
      const build = await viewCodeAt(src, c.req.query("have") || null, c.req.query("wait") === "1" ? VIEW_WAIT_MS : 0, c.req.raw.signal);
      return c.json(await approvedBuild(decl.kind, decl.ext, build), 200, NO_STORE);
    }),
  );
  // An extension's cards' trust, as its page shows it with Stop Trusting Cards (§chat.transcript-cards/trust).
  app.get(
    "/api/session-cards/trust",
    handle(async (c) => {
      const id = c.req.query("ext") ?? "";
      if (!EXTENSION_ID_RE.test(id)) throw new CardRefusal("ext names an installed extension's id.", 400);
      // `drawing`: its drawing at the top of the session list may run its own commands, a yes of its own.
      return c.json({ ...extensionCardsTrust(id), drawing: cardsTrusted(drawingOwner(id)) }, 200, NO_STORE);
    }),
  );
  // The state Sova keeps for a view's card (§chat.transcript-cards/view-api, "Keep state").
  app.post(
    "/api/session-cards/state",
    handle(async (c) => {
      const b = await body(c);
      const path = sessionPath(b.path);
      await setCardState(path, b.card, b.state === undefined ? null : b.state);
      return c.json({ ok: true }, 200, NO_STORE);
    }),
  );
  // A view's command (§chat.transcript-cards/view-api, "Run any of Sova's commands"): the page's, for
  // its card's view, on this machine's own door only; any command, reads included, only once the
  // card's owner (project or extension) is trusted. Recorded as run by `card:<type>`.
  app.post(
    "/api/session-cards/run",
    handle(async (c) => {
      if ((c.env as { meshPeer?: unknown } | undefined)?.meshPeer) throw new CardRefusal("A card's commands run only from this machine's own page.", 403);
      if (c.req.header(TOKEN_HEADER) !== undefined) throw new CardRefusal("Only a card's view in the page runs commands as the card.", 403);
      const b = await body(c);
      const path = sessionPath(b.path);
      await notInTerminal(path);
      const type = (await sessionCardsAt(path)).cards.find((x) => x.id === b.card)?.type ?? "unknown";
      const run = await runCardCommand(path, b.card, b.command, b.params, (row) =>
        commandAudit.note({ at: new Date().toISOString(), caller: `card:${type}`, command: row.command, method: row.method, route: row.route, status: row.status }),
        askedThrough(c),
      );
      return c.json(run, 200, NO_STORE);
    }),
  );
  app.get(
    "/api/session-cards",
    handle(async (c) => c.json((await sessionCardsAt(sessionPath(c.req.query("path")))) satisfies SessionCardsAnswer, 200, NO_STORE)),
  );
  // Raise a card, give an open one a new revision of its data, or mark it done (§chat.transcript-cards/raise-command).
  app.post(
    "/api/session-cards/post",
    handle(async (c) => {
      const b = await body(c);
      const path = sessionPath(b.path);
      for (const k of ["type", "key", "card"] as const) if (b[k] !== undefined && typeof b[k] !== "string") throw new CardRefusal(`${k} must be a string`, 400);
      if (b.done !== undefined && typeof b.done !== "boolean") throw new CardRefusal("done must be true or false", 400);
      await notInTerminal(path);
      const who = await callerOf(c);
      const card = await raiseCard({
        path,
        type: b.type,
        data: b.data,
        ...(b.key !== undefined ? { key: b.key } : {}),
        ...(b.card !== undefined ? { card: b.card } : {}),
        ...(b.done !== undefined ? { done: b.done } : {}),
        by: who,
      });
      return c.json({ card }, 200, NO_STORE);
    }),
  );
  // An answer, as a press on the card would give it (§chat.transcript-cards/answering); `sent`: a gathered
  // pick recorded once the message carrying it went out.
  app.post(
    "/api/session-cards/answer",
    handle(async (c) => {
      // Read before the JSON is: a proven click is bound to these exact bytes.
      const raw = await c.req.text();
      const b = await body(c);
      const path = sessionPath(b.path);
      await notInTerminal(path);
      if (b.sent !== undefined && typeof b.sent !== "boolean") throw new CardRefusal("sent is true or false", 400);
      if (typeof b.card !== "string") throw new CardRefusal("card must be a string naming a card of the session (cd_N)", 400);
      const who = await answererOf(c, raw);
      // It may be the user's own: saved as anyone else's, it would close the card on them. So nothing is, and they press again.
      if (!who) return c.json(yourClickBody(b.sent === true ? "cardAnswerSent" : "cardAnswer", "local"), 409, NO_STORE);
      const card = await answerCard({ path, card: b.card, answer: b.answer, by: who, via: b.sent === true ? "send" : "at-once", env: askedThrough(c), ...(who !== "you" && who.kind === "extension" ? { extensionKey: who.id } : {}) });
      return c.json({ card }, 200, NO_STORE);
    }),
  );
  // The project page's list of its card folders, broken ones with what is wrong, and its cards' trust.
  app.get(
    "/api/projects/:pid/cards",
    handle(async (c) => {
      const project = readProject(c.req.param("pid") ?? "");
      return c.json((await projectCards(project.root)) satisfies ProjectCardsAnswer, 200, NO_STORE);
    }),
  );
  // Trust a project's cards to act, or stop: a trust grant, never a catalogue command (§chat.transcript-cards/trust).
  app.post(
    "/api/session-cards/trust",
    handle(async (c) => {
      const b = await body(c);
      if (typeof b.owner !== "string" || typeof b.on !== "boolean") throw new CardRefusal("owner names whose cards, and on is true or false", 400);
      // Only the widening closes (§app.access/your-click): stopping trusting stays open.
      if (b.on) {
        const notYou = yourClickRefusal(c, b.owner.startsWith("list-top:") ? { drawingOf: ownerName(b.owner) } : { cardsOf: ownerName(b.owner) });
        if (notYou) return notYou;
      }
      setCardsTrusted(b.owner, b.on);
      return c.json({ owner: b.owner, trusted: b.on }, 200, NO_STORE);
    }),
  );
}
