// The page's routes for a chat's designs. Every one names the parent chat by `?path=`. Nothing here
// starts a turn in the main chat or writes to its context.
import { existsSync } from "node:fs";
import type { Context, Hono } from "hono";
import { DESIGN_ASK_ABOVE, designEffortReason, isDesignLabel, type DesignBoxDraft, type DesignRun, type DesignSendAnswer, type DesignTakeBackAnswer } from "../../shared/design";
import { DESIGN_RUN } from "../harness/state-kinds";
import { chatHandle, acquireChatHandle } from "../chat-handle";
import { notPage, personWatching } from "../page-only";
import { resolveSessionPath } from "../paths";
import { idOf } from "../sessions-index";
import { boxDraft, saveBoxDraft } from "./box-drafts";
import { BriefRefused, startBrief, startCoordinator } from "./coordinator";
import { mountCoordinatorRoutes } from "./coordinator-routes";
import { mountDesignLiveRoutes } from "./live-route";
import { mountDesignAssetRoutes } from "./asset-routes";
import { showAssets } from "./assets";
import { mountDescribeRoutes } from "./describe-routes";
import { deleteDesign, DesignLimitError, DesignRefused, designCount, postDesign, removeDesign, restoreDesign, retryDesign, stopDesign, takeBackDesign, type DesignParent } from "./batch";
import { readHistory } from "./history";
import { TAKEN_BACK_NOT } from "./routes-words";
import { designView, livePage } from "./live";
import { estimateForRun, launchEffortField } from "./setup";
import { commitSetup, hideSection, SetupRefused } from "./setup-change";
import { COORDINATOR_LANE } from "./waiting";
import { changeDesigns, designOf, readDesigns, readPage, readStill, runOf } from "./store";

const BAD_PATH = "Invalid or missing ?path= (must be a .jsonl under the pi sessions dir)";
const ONLY_YOUR_IMAGES = "Only your own message box in Sova's page can attach images.";
const ONLY_YOUR_BOX = "What a Lookbook message box holds unsent is only for your own page in Sova.";
const MAX_BOX_CHARS = 1_000_000;
const ONLY_YOUR_CLICK = "Only your own click on the Lookbook's brief in Sova's page starts the designs.";

function parentOf(c: Context): DesignParent | null {
  const path = resolveSessionPath(c.req.query("path"));
  if (!path || !existsSync(path)) return null;
  return { sessionId: idOf(path), path };
}

const body = async (c: Context): Promise<Record<string, unknown>> => {
  try {
    const v = await c.req.json();
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function mountDesignRoutes(app: Hono): void {
  // First: `/api/design/coordinator/...` would otherwise read as a design's own routes.
  mountCoordinatorRoutes(app);
  mountDesignLiveRoutes(app, parentOf);
  mountDesignAssetRoutes(app, parentOf);
  mountDescribeRoutes(app, parentOf);
  app.get("/api/design", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    return c.json(designView(p.sessionId), 200, { "Cache-Control": "no-store" });
  });

  // What a message box holds, unsent (box-drafts.ts): `box` is "coordinator" or a design's label. Words not yet said are
  // the person's alone, so only their page reads or writes them, on this computer or another of theirs.
  const boxOf = (c: Context): { sessionId: string; box: string } | Response => {
    if (!personWatching(c)) return c.json({ error: ONLY_YOUR_BOX }, 403);
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const box = c.req.query("box") ?? "";
    if (box === COORDINATOR_LANE ? !readDesigns(p.sessionId).coordinator : !isDesignLabel(box) || !designOf(p.sessionId, box)) return c.json({ error: "No such message box in this chat." }, 404);
    return { sessionId: p.sessionId, box };
  };
  app.get("/api/design/box-draft", (c) => {
    const at = boxOf(c);
    return at instanceof Response ? at : c.json(boxDraft(at.sessionId, at.box) satisfies DesignBoxDraft, 200, { "Cache-Control": "no-store" });
  });
  app.put("/api/design/box-draft", async (c) => {
    const at = boxOf(c);
    if (at instanceof Response) return at;
    const b = await body(c);
    if (typeof b.text !== "string" || b.text.length > MAX_BOX_CHARS) return c.json({ error: "A draft needs its text, up to a million characters." }, 400);
    saveBoxDraft(at.sessionId, at.box, b.text, b.attachments);
    return c.json({ ok: true });
  });

  // What each design was told and done to, in time order: never a page's code.
  app.get("/api/design/history", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    return c.json(readHistory(p.sessionId), 200, { "Cache-Control": "no-store" });
  });

  app.patch("/api/design/runs/:run/setup", async (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const sent = await body(c);
    if (typeof sent.brief !== "string" || !Array.isArray(sent.models) || !Array.isArray(sent.directions)) return c.json({ error: "Expected a whole Setup { brief, models, directions }." }, 400);
    // The whole card as the user sees it: the latest change wins.
    try {
      // baseSetupAt: the card the save was made from; absent (a script), the save applies as it is.
      if (sent.baseSetupAt !== undefined && typeof sent.baseSetupAt !== "string") return c.json({ error: "baseSetupAt is the run's setupAt (else createdAt) the card was made from." }, 400);
      commitSetup(p.sessionId, c.req.param("run"), () => ({ setup: sent }), typeof sent.baseSetupAt === "string" ? { base: sent.baseSetupAt } : {});
    } catch (err) {
      if (err instanceof SetupRefused) return c.json({ error: err.message, ...(err.stale ? { stale: true, run: err.stale, view: designView(p.sessionId) } : {}) }, err.status);
      throw err;
    }
    return c.json(designView(p.sessionId));
  });

  // Hide or Show a provider's section on the card: remembered for every later card, the chat's included.
  app.post("/api/design/runs/:run/hidden", async (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const b = await body(c);
    if (typeof b.section !== "string" || !b.section || b.section.length > 64 || typeof b.hidden !== "boolean") return c.json({ error: "Expected { section, hidden }." }, 400);
    try {
      hideSection(p.sessionId, c.req.param("run"), b.section, b.hidden);
    } catch (err) {
      if (err instanceof SetupRefused) return c.json({ error: err.message }, err.status);
      throw err;
    }
    return c.json(designView(p.sessionId));
  });

  app.post("/api/design/runs/:run/start", async (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const run = runOf(p.sessionId, c.req.param("run"));
    const runId = c.req.param("run");
    if (!run) return c.json({ error: "No such design run." }, 404);
    if (run.phase !== "setup") return c.json({ error: "This run has already started." }, 409);
    // The spending question waits for Start on the brief, when the plan is known.
    if (!designCount(run.setup)) return c.json({ error: "Pick at least one model and one style first." }, 400);
    // Effort is never filled in for the user: each ticked designer's is picked before the Creative Director starts.
    const effort = designEffortReason(run.setup);
    if (effort) return c.json({ error: effort.sentence, refs: effort.refs }, 400);
    const started = runOf(p.sessionId, runId)!;
    try {
      await startCoordinator(p, started, cwdOf(p));
    } catch (err) {
      return c.json({ error: message(err) }, 500);
    }
    return c.json(designView(p.sessionId));
  });

  app.post("/api/design/runs/:run/brief/start", async (c) => {
    if (notPage(c)) return c.json({ error: ONLY_YOUR_CLICK }, 403);
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const b = await body(c);
    // A page from an older Sova sends `confirmSpend: true`, which names no number: it confirms nothing, so it is asked again.
    if (typeof b.rev !== "number" || (b.confirmDesigns !== undefined && !Number.isSafeInteger(b.confirmDesigns))) return c.json({ error: "Expected { rev, confirmDesigns? }." }, 400);
    const runId = c.req.param("run");
    try {
      await startBrief(p, runId, { rev: b.rev, ...(b.confirmDesigns === undefined ? {} : { confirmDesigns: b.confirmDesigns as number }) });
      // The run's mark on the chat's own file; best effort, the store is what the card reads.
      void recordRun(p, runId).catch((err) => console.warn(`[design] the run's record was not written: ${message(err)}`));
      return c.json(designView(p.sessionId));
    } catch (err) {
      if (err instanceof DesignLimitError) {
        const run = runOf(p.sessionId, runId);
        return c.json({ error: err.message, ...(run ? { needsConfirm: true, designs: err.designs, askAbove: DESIGN_ASK_ABOVE, ...priced(run) } : {}) }, 409);
      }
      if (err instanceof BriefRefused) return c.json({ error: err.message, ...err.detail }, 409);
      return c.json({ error: message(err) }, 500);
    }
  });

  const send = (name: "message" | "refine") =>
    app.post(`/api/design/:label/${name}`, async (c) => {
      const p = parentOf(c);
      if (!p) return c.json({ error: BAD_PATH }, 400);
      const b = await body(c);
      if (typeof b.text !== "string" || typeof b.key !== "string" || !b.key || (b.quick !== undefined && !(Array.isArray(b.quick) && b.quick.every((q) => typeof q === "string")))) return c.json({ error: "Expected { text, key, quick? }: text and key are strings, quick a list of strings." }, 400);
      const text = b.text.trim();
      const key = b.key;
      const quick = (b.quick as string[] | undefined) ?? [];
      // A message's own images; a Refine looks at its page and takes none.
      const images = name === "message" && Array.isArray(b.images) ? b.images.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
      if (images.length && notPage(c)) return c.json({ error: ONLY_YOUR_IMAGES }, 403);
      if (!text && !quick.length && !images.length) return c.json({ error: "Say what to change." }, 400);
      const label = c.req.param("label");
      if (!isDesignLabel(label) || !designOf(p.sessionId, label)) return c.json({ error: `No design ${label} in this chat.` }, 404);
      try {
        const words = name === "refine" ? refineMessage(text, quick) : text;
        const asked = [...quick, ...(text ? [text] : [])].join("\n");
        const { entry } = postDesign(p, label, { text: words, key, by: "user", version: name === "refine" ? "refine" : "chat", ...(name === "refine" ? { historyText: asked, refine: { quick, text } } : {}), ...(images.length ? { paths: images } : {}) });
        return c.json({ ...(entry ? { waiting: entry } : {}) } satisfies DesignSendAnswer);
      } catch (err) {
        return c.json({ error: message(err) }, err instanceof DesignRefused ? 409 : 502);
      }
    });
  send("message");
  send("refine");

  // Take a waiting message back, or acknowledge one that wasn't delivered: only one caller ever gets it.
  app.delete("/api/design/:label/waiting/:key", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const label = c.req.param("label");
    if (!isDesignLabel(label) || !designOf(p.sessionId, label)) return c.json({ error: `No design ${label} in this chat.` }, 404);
    const out = takeBackDesign(p, label, c.req.param("key"));
    return typeof out === "object" ? c.json(out satisfies DesignTakeBackAnswer) : c.json({ error: TAKEN_BACK_NOT[out] }, out === "handed" ? 409 : 404);
  });

  app.post("/api/design/:label/retry", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const label = c.req.param("label");
    if (!isDesignLabel(label) || !designOf(p.sessionId, label)) return c.json({ error: `No design ${label} in this chat.` }, 404);
    try {
      retryDesign(p, label);
      return c.json(designView(p.sessionId));
    } catch (err) {
      return c.json({ error: message(err) }, 409);
    }
  });

  // The person's Stop, Remove and Restore (the card's More menu, a script): each answers the view, or 409 with why not.
  for (const [name, act] of [["stop", stopDesign], ["remove", removeDesign], ["restore", restoreDesign]] as const)
    app.post(`/api/design/:label/${name}`, (c) => {
      const p = parentOf(c);
      if (!p) return c.json({ error: BAD_PATH }, 400);
      const label = c.req.param("label");
      if (!isDesignLabel(label) || !designOf(p.sessionId, label)) return c.json({ error: `No design ${label} in this chat.` }, 404);
      try {
        act(p, label, "user");
        return c.json(designView(p.sessionId));
      } catch (err) {
        return c.json({ error: message(err) }, 409);
      }
    });

  app.delete("/api/design/:label", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const label = c.req.param("label");
    if (!isDesignLabel(label) || !designOf(p.sessionId, label)) return c.json({ error: `No design ${label} in this chat.` }, 404);
    deleteDesign(p, label);
    saveBoxDraft(p.sessionId, label, "", []);
    return c.json(designView(p.sessionId));
  });

  app.get("/api/design/:label/page", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const label = c.req.param("label");
    const v = c.req.query("v");
    const n = v === undefined ? undefined : Number(v);
    if (n !== undefined && (!Number.isInteger(n) || n < 1)) return c.json({ error: "?v= must be a version number" }, 400);
    // ?still=<n>: what a stopped design had written, kept as a still; never with ?v=.
    const s = c.req.query("still");
    const still = s === undefined ? undefined : Number(s);
    if (still !== undefined && (!Number.isInteger(still) || still < 1 || n !== undefined)) return c.json({ error: "?still= must be a still's number, without ?v=." }, 400);
    const stored = still !== undefined ? readStill(p.sessionId, label, still) : readPage(p.sessionId, label, n);
    if (stored === null) return c.json({ error: "No such page." }, 404);
    const images = c.req.query("images");
    if (images !== undefined && images !== "small" && images !== "full") return c.json({ error: "?images= must be small or full." }, 400);
    // Only drawing asks for pictures; every other reader, a model's included, gets the page as it was written, names and all.
    const page = images ? showAssets(p.sessionId, stored, images) : stored;
    // As text, never as a page of Sova's origin: the web app seals it in its own frames.
    return c.text(page, 200, { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" });
  });

  app.get("/api/design/:label/live", (c) => {
    const p = parentOf(c);
    if (!p) return c.json({ error: BAD_PATH }, 400);
    const live = livePage(p.sessionId, c.req.param("label"));
    return live ? c.json(live, 200, { "Cache-Control": "no-store" }) : c.json({ error: "Nothing is being written." }, 404);
  });
}

// One figure for a run, from the run: the same code the brief's opening and a Setup change use.
const priced = (run: DesignRun) => {
  const estimateUsd_ = estimateForRun(run);
  return estimateUsd_ === null ? {} : { estimateUsd: estimateUsd_ };
};

const cwdOf = (p: DesignParent): string => readDesigns(p.sessionId).cwd ?? chatHandle(p.path)?.mirror.cwd ?? "";

async function recordRun(p: DesignParent, runId: string): Promise<void> {
  const run = runOf(p.sessionId, runId);
  if (!run) return;
  await (await acquireChatHandle(p.path)).appendState(DESIGN_RUN, {
    v: 1,
    runId,
    at: run.updatedAt,
    // What was chosen, never the whole model list.
    setup: { brief: run.setup.brief, models: run.setup.models.filter((m) => m.design).map((m) => m.ref), efforts: Object.fromEntries(run.setup.models.filter((m) => m.design).flatMap((m) => { const e = launchEffortField(m).effort; return [[m.ref, e === undefined ? "low" : e]]; })), ...(run.leftOut?.length ? { leftOut: run.leftOut.map((l) => ({ section: l.section, why: l.why })) } : {}), ...(run.hiddenSections?.length ? { hiddenSections: run.hiddenSections } : {}), ...(run.imagesLeftOut?.length ? { imagesLeftOut: run.imagesLeftOut } : {}), coordinator: run.setup.models.find((m) => m.coordinator)?.ref ?? null, directions: run.setup.directions.filter((d) => d.on).map((d) => d.name), layouts: (run.setup.layouts ?? []).filter((d) => d.on).map((d) => d.name), combine: run.setup.combine ?? "pair", ...(run.setup.pairSeed ? { pairSeed: run.setup.pairSeed } : {}) },
  });
}

/** What Refine hands a design's session: the person's words, and how far to go. */
export function refineMessage(text: string, quick: string[]): string {
  const asks = [...quick, ...(text ? [text] : [])];
  return `Refine your page.\n\n${asks.join("\n")}\n\nOpen it with design_look at desktop and at phone width, look at what is really on screen, and fix what you find. At most two rounds of looking and fixing, then design_hand_in.`;
}
