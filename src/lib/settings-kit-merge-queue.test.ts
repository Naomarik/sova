import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { MergeQueueSettings, MergeSettingsChange, ModelChoice, ScanLevel } from "../../shared/merge-queue-settings";
import type { MergeQueueView } from "../../shared/merge-queue";
import type { Transport } from "../../shared/settings-kit";
import { plainCells } from "./settings-kit/cells";
import { createForm } from "./settings-kit/form";
import { createHeld } from "./settings-kit/held";
import { checkParts, factSourceTag, sourceTagOf } from "./merge-queue-form";
import { confirmKeyDown } from "./merge-queue-keys";
import { PLACES } from "../../shared/settings/stores";
import { MERGE_QUEUE } from "../../shared/settings/merge-queue";
import { MERGE_QUEUE_COMPUTER_FORM, MERGE_QUEUE_PROJECT_FORM, MERGE_QUEUE_SWITCH_FORM, scopedTransport } from "./settings-forms/merge-queue";
import { createMergeQueueLive } from "./merge-queue-screen";
import { noteMergeChanged } from "./merge-queue-client";
import * as St from "./merge-queue-state";
import { askingNow, landErrorNow, landPickedNow, landStatusNow, lastSaveNow, resetMergeQueueState, setupErrorNow, setupOpenedNow, switchOutcomeNow, switchRefusedNow, viewNow } from "./merge-queue-state";
import * as StL from "./merge-queue-state-lazy";
import { gatedForms, heldEdits, joinHold, resetAllDrafts, saveAllDrafts } from "./settings-draft";
import "./settings-kit/all-declarations.test.helper";
import type { ActionPartSpec } from "../../shared/settings/declare";
import { createActionPart } from "./settings-kit/actions";
import { partLabelProblems } from "./settings-kit/r1.test.helper";
import { buildIndex } from "./settings/search";
import { PAGES } from "./settings/pages";
const SHA = "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b";
const check = (id: string, optional = false) => ({ id, label: id[0]!.toUpperCase() + id.slice(1), timeoutSec: 600, rerun: false, optional });
const OPUS = { model: "claude-code-cli/claude-opus-5-5", thinking: "medium" };

function settingsOf(over: Partial<MergeQueueSettings> = {}): MergeQueueSettings {
  const base: MergeQueueSettings = {
    at: SHA,
    projectFileDiffers: false,
    landing: {
      target: "master",
      push: false,
      names: { setUp: true, count: 14 },
      scan: { effective: "names-and-secrets", from: "default" },
    },
    checks: { mode: "declared", list: [check("unit", false), check("e2e", true)] },
    setup: { steps: [{ id: "install" }] },
    review: {
      on: true,
      kit: ".sova/playbook-config/review",
      files: ["PLAYBOOK.md"],
      model: { picked: null, effective: OPUS },
      canTurnOn: true,
    },
    thread: { model: { picked: null, effective: OPUS }, playbooks: [] },
    fixed: { reviewTimeoutMin: 20, reviewTries: 2, setupRetrySec: 60, threadMaxAgeH: 24, threadMaxContext: 0.5, checkMaxMin: 30, mergeCopy: "/w/sova-merge" },
    how: { effective: "local", from: "project", project: "local" },
    ...over,
  };
  return base;
}

interface Project {
  id: string;
  name: string;
  root: string;
}
const PROJECTS: Project[] = [
  { id: "prj_1", name: "Proof", root: "/w/proj" },
  { id: "prj_2", name: "Other", root: "/w/other" },
];

interface WorldOpts {
  settings?: Partial<MergeQueueSettings>;
  needsConfirm?: boolean;
  readFails?: string;
  projectsRefusal?: string;
  saveRefusal?: string;
  saveWaiting?: boolean;
  modelsRefusal?: string;
  landRefusal?: string;
  switchRefusal?: string;
  setupRefusal?: string;
  projects?: Project[];
}

function makeWorld(opts: WorldOpts = {}) {
  const projects = opts.projects ?? PROJECTS;
  const byRoot = new Map<string, MergeQueueSettings>();
  for (const p of projects) byRoot.set(p.root, settingsOf(p.id === projects[0]?.id ? opts.settings : { ...opts.settings, at: SHA, landing: { ...settingsOf(opts.settings).landing, target: "main" } }));
  let off = false;
  let readFailure = opts.readFails ?? null;
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const applied: MergeSettingsChange[] = [];
  const applyChanges = (root: string, ch: MergeSettingsChange): void => {
    const s = byRoot.get(root)!;
    applied.push(ch);
    if (ch.land !== undefined) s.how = { ...(s.how ?? {}), effective: ch.land, from: "project", project: ch.land } as MergeQueueSettings["how"];
    if (ch.squash !== undefined) s.squash = ch.squash;
    if (ch.push !== undefined) s.landing.push = ch.push;
    if (ch.deleteBranches !== undefined) s.deleteBranches = ch.deleteBranches;
    if (ch.reuse !== undefined) s.reuse = ch.reuse;
    if (ch.review !== undefined) s.review = { ...s.review, on: ch.review };
    if (ch.scan !== undefined) s.landing.scan = { ...s.landing.scan, effective: ch.scan, from: "project", project: ch.scan };
    if (ch.checks) {
      s.checks = {
        mode: "declared",
        list: s.checks.list.map((c) => ({ ...c, ...(ch.checks![c.id] ?? {}) })),
      };
    }
  };
  const t: Transport = async (path, init) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method, path, ...(body !== undefined ? { body } : {}) });
    if (path === "/api/projects") {
      if (opts.projectsRefusal) return Response.json({ error: opts.projectsRefusal }, { status: 500 });
      return Response.json({ projects });
    }
    if (path === "/api/project-services/merge.status" && method === "POST") {
      if (readFailure) return Response.json({ error: readFailure }, { status: 500 });
      const root = String(body?.project ?? "");
      const project = projects.find((p) => p.root === root) ?? projects[0]!;
      const settings = byRoot.get(project.root) ?? settingsOf(opts.settings);
      const view: MergeQueueView = {
        project: project.id,
        root: project.root,
        target: settings.landing.target,
        batch: 1,
        state: "idle",
        checks: "declared",
        review: true,
        served: true,
        ...(off ? { off: true as const } : {}),
        checking: [],
        waiting: [],
        needsYou: [],
        needsFix: [],
        recent: [],
        heads: { target: SHA, hasOrigin: true },
        at: SHA,
        settings,
      };
      return Response.json({ v: 1, verb: "merge.status", project: root, ok: true, merge: { view } });
    }
    const mq = /^\/api\/merge-queue\/projects\/([^/]+)\/(.+)$/.exec(path);
    if (mq) {
      const root = projects.find((p) => p.id === mq[1])?.root ?? projects[0]!.root;
      const s = byRoot.get(root)!;
      const tail = mq[2]!;
      if (tail === "settings" && method === "POST") {
        if (opts.saveRefusal) return Response.json({ error: { code: "invalid-request", message: opts.saveRefusal } }, { status: 400 });
        if (body?.confirm !== true) return Response.json({ error: { code: "needs-confirm", message: "a settings save lands one commit on the target: confirm it (confirm: true)" } }, { status: 409 });
        if (opts.saveWaiting) return Response.json({ state: "waiting" });
        applyChanges(root, body.changes as MergeSettingsChange);
        return Response.json({ state: "saved", commit: "0123456789abcdef", pushed: false });
      }
      if (tail === "settings/pending" && method === "DELETE") {
        delete s.pendingSave;
        return Response.json({ cancelled: true });
      }
      if (tail === "land-how" && method === "PUT") {
        if (opts.landRefusal) return Response.json({ error: { code: "invalid-request", message: opts.landRefusal } }, { status: 400 });
        s.how = fromComputer(s.how, String(body?.how));
        return Response.json({ state: "saved" });
      }
      if (tail === "land-how/override" && method === "DELETE") {
        s.how = withoutComputer(s.how);
        return Response.json({ ok: true });
      }
      if (tail === "scan" && method === "PUT") {
        const level = body?.level as ScanLevel;
        if (body?.where === "computer") s.landing.scan = { ...s.landing.scan, effective: level, from: "computer", computer: level };
        else s.landing.scan = { ...s.landing.scan, effective: level, from: "project", project: level };
        return Response.json({ state: "saved" });
      }
      if (tail === "scan/override" && method === "DELETE") {
        s.landing.scan = { effective: s.landing.scan.project ?? "names-and-secrets", from: s.landing.scan.project ? "project" : "default", ...(s.landing.scan.project ? { project: s.landing.scan.project } : {}) };
        return Response.json({ ok: true });
      }
      if (tail === "models" && method === "PUT") {
        if (opts.modelsRefusal) return Response.json({ error: { code: "invalid-request", message: opts.modelsRefusal } }, { status: 400 });
        const pick = (v: unknown): ModelChoice | null => (v && typeof v === "object" ? (v as ModelChoice) : null);
        if ("review" in (body ?? {})) {
          const p = pick(body!.review);
          s.review = { ...s.review, model: { picked: p, effective: p ?? OPUS } };
        }
        if ("thread" in (body ?? {})) {
          const p = pick(body!.thread);
          s.thread = { ...s.thread, model: { picked: p, effective: p ?? OPUS } };
        }
        return Response.json({});
      }
      if (tail === "switch" && method === "POST") {
        if (opts.switchRefusal) return Response.json({ error: { code: "busy", message: opts.switchRefusal } }, { status: 409 });
        if (opts.needsConfirm && body?.on === false && body?.confirm !== true) {
          return Response.json({ error: { code: "needs-confirm", message: "1 in line: turning off removes it", inLine: { waiting: 1, checking: 0, branches: ["feat/x"] } } }, { status: 409 });
        }
        off = body?.on === true ? false : true;
        if (off) delete s.pendingSave;
        return Response.json({ on: body?.on === true, changed: true, ...(off ? { removed: 2 } : {}) });
      }
    }
    const setup = /^\/api\/projects\/([^/]+)\/setup$/.exec(path);
    if (setup && method === "POST") {
      if (opts.setupRefusal) return Response.json({ error: opts.setupRefusal }, { status: 400 });
      return Response.json({ sessionId: "sess", path: "/p/sess.jsonl", reopened: true });
    }
    return Response.json({ error: "no route" }, { status: 404 });
  };
  return { t, calls, applied, settings: (root = projects[0]!.root) => byRoot.get(root)!, off: () => off, projects, setReadFails: (v: string | null) => void (readFailure = v) };
}

function fromComputer(setting: MergeQueueSettings["how"], how: string): MergeQueueSettings["how"] {
  const project = setting?.project;
  return { effective: how as never, from: "computer", computer: how as never, ...(project ? { project } : {}) };
}
function withoutComputer(setting: MergeQueueSettings["how"]): MergeQueueSettings["how"] {
  const project = setting?.project;
  return { effective: project ?? "local", from: project ? "project" : "default", ...(project ? { project } : {}) };
}

function live(w: ReturnType<typeof makeWorld>, extra: { closeSettings?: () => void; navigate?: (h: string) => void; announce?: (t: string) => void; notify?: () => void; join?: typeof joinHold } = {}) {
  const notes: string[] = [];
  const l = createMergeQueueLive({
    transport: w.t,
    cells: plainCells,
    closeSettings: extra.closeSettings ?? (() => notes.push("closed")),
    navigate: extra.navigate ?? ((h) => notes.push(`go ${h}`)),
    announce: extra.announce ?? ((t) => notes.push(t)),
    notify: extra.notify ?? (() => notes.push("changed")),
    join: extra.join ?? (() => () => {}),
  });
  return { l, notes };
}

beforeEach(() => {
  resetMergeQueueState();
  resetAllDrafts();
});

test("source tags derive from the declared store: This host for the host stores, Project file, Set by Sova for probes", () => {
  for (const id of ["merge-queue.on", "merge-queue.land-here", "merge-queue.scan-here", "merge-queue.review-model", "merge-queue.thread-model"]) {
    assert.equal(sourceTagOf(id), PLACES.host, `${id} reads the host place word`);
    assert.equal(sourceTagOf(id), "This host");
  }
  assert.equal(sourceTagOf("merge-queue.squash"), "Project file");
  assert.equal(factSourceTag(MERGE_QUEUE["merge-queue.fixed"]), "Set by Sova");
  assert.equal(factSourceTag(MERGE_QUEUE["merge-queue.source"]), "Project file");
});

test("the three forms share one queue read on open: 2 requests (projects, merge.status), the values read", async () => {
  const w = makeWorld();
  const { l } = live(w);
  await l.open("prj_1");
  assert.deepEqual(
    w.calls.map((c) => `${c.method} ${c.path}`),
    ["GET /api/projects", "POST /api/project-services/merge.status"],
    "one projects read and one shared queue read",
  );
  const f = l.forms();
  assert.equal(f.projectForm.loaded(), true);
  assert.equal(f.projectForm.field("merge-queue.land").value(), "local");
  assert.equal(f.projectForm.field("merge-queue.squash").value(), false);
  assert.equal(f.projectForm.field("merge-queue.review").value(), true);
  assert.equal(f.computerForm.field("merge-queue.land-here").value(), null);
  assert.equal(f.computerForm.field("merge-queue.review-model").value(), null);
  assert.equal(f.switchForm.field("merge-queue.on").value(), true);
  l.dispose();
});

test("the project-file form sends only the changed values through its own confirm, then shows the outcome", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  const held = createHeld(f.projectForm);
  assert.equal(held.begin(), true, "the confirm opens over a valid change");
  const out = await held.confirm();
  assert.deepEqual(out, { status: "saved", notes: [] });
  const post = w.calls.find((c) => c.path.endsWith("/settings") && c.method === "POST");
  assert.deepEqual(post?.body, { changes: { squash: true }, confirm: true }, "only the changed value, confirmed");
  assert.equal(f.projectForm.dirty(), false);
  assert.equal(lastSaveNow()?.text, "Saved to master as 0123456.");
  l.dispose();
});

test("a refused project-file save keeps the edits in the server's words and shows its banner title", async () => {
  const w = makeWorld({ saveRefusal: "Commit or discard the edit in the project folder first. Nothing was saved." });
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  const held = createHeld(f.projectForm);
  held.begin();
  const out = await held.confirm();
  assert.equal(out.status, "refused");
  assert.equal((out as { message: string }).message, "Commit or discard the edit in the project folder first. Nothing was saved.");
  assert.equal(f.projectForm.dirty(), true, "the edit waits");
  assert.equal(f.projectForm.error()?.message, "Commit or discard the edit in the project folder first. Nothing was saved.");
  assert.equal(lastSaveNow(), null, "nothing landed");
  l.dispose();
});

test("a time limit that isn't whole minutes stays typed and holds the confirm", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  const rows = f.projectForm.field("merge-queue.checks").value() as { id: string; label: string; timeoutSec: number; rerun: boolean; optional: boolean }[];
  const parts = checkParts(rows[0]!);
  const minutes = f.projectForm.part("merge-queue.checks", parts.minutes);
  minutes.input("1e");
  assert.equal(minutes.text(), "1e", "kept exactly as typed");
  assert.equal(minutes.problem(), "Unit: the time limit in minutes must be a whole number from 1 to 30.");
  assert.match(f.projectForm.problem() ?? "", /time limit in minutes must be a whole number from 1 to 30/);
  const held = createHeld(f.projectForm);
  assert.equal(held.waits(), "invalid");
  assert.equal(held.begin(), false, "the confirm never opens over an invalid box");
  await assert.rejects(held.confirm(), /confirm isn't open/);
  assert.equal(w.calls.some((c) => c.method === "POST" && c.path.endsWith("/settings")), false, "nothing was sent");
  l.dispose();
});

test("the this-computer form saves an override at once; Clear Override removes it with its status", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.computerForm.field("merge-queue.land-here").pick("push-branch");
  const out = await f.computerForm.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(w.calls.find((c) => c.path.endsWith("/land-how") && c.method === "PUT")?.body, { how: "push-branch", where: "computer" });
  assert.equal(w.settings().how?.computer, "push-branch");
  assert.equal(viewNow()?.settings?.how?.from, "computer", "the view re-read after the save");
  await l.clearLandOverride();
  assert.equal(w.calls.some((c) => c.path.endsWith("/land-how/override") && c.method === "DELETE"), true);
  assert.match(landStatusNow() ?? "", /^Cleared this computer's choice\. The project's Merge locally applies from the next Land\.$/);
  l.dispose();
});

test("a model pick saves at once; Use New-Chat Model clears it", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.computerForm.field("merge-queue.review-model").pick({ model: "zai/glm-5.3", thinking: "high" });
  const out = await f.computerForm.save();
  assert.equal(out.status, "saved");
  assert.deepEqual(w.calls.find((c) => c.path.endsWith("/models") && c.method === "PUT")?.body, { review: { model: "zai/glm-5.3", thinking: "high" } });
  assert.deepEqual(viewNow()?.settings?.review.model.picked, { model: "zai/glm-5.3", thinking: "high" });
  await l.useNewChatModel("review");
  const puts = w.calls.filter((c) => c.path.endsWith("/models") && c.method === "PUT");
  assert.deepEqual(puts[puts.length - 1]?.body, { review: null });
  assert.equal(viewNow()?.settings?.review.model.picked, null, "Same as new chats again");
  l.dispose();
});

test("the queue switch: turning off with work in line opens its confirm; Turn Off Queue sends it confirmed", async () => {
  const w = makeWorld({ needsConfirm: true });
  const { l } = await openLive(w);
  const f = l.forms();
  f.switchForm.field("merge-queue.on").pick(false);
  const first = await f.switchForm.save();
  assert.equal(first.status, "saved");
  assert.deepEqual(askingNow(), { waiting: 1, checking: 0, branches: ["feat/x"] }, "the confirm opens with what is in line");
  assert.equal(f.switchForm.field("merge-queue.on").value(), true, "the switch stays on until confirmed");
  assert.equal(f.switchForm.error(), null, "no failed-save banner");
  await l.confirmSwitchOff();
  assert.deepEqual(w.calls.filter((c) => c.path.endsWith("/switch")).map((c) => c.body), [{ on: false }, { on: false, confirm: true }]);
  assert.equal(askingNow(), null);
  assert.equal(switchOutcomeNow(), "Turned the merge queue off and took 2 branches out of line.");
  assert.equal(f.switchForm.field("merge-queue.on").value(), false, "the row follows the view after the switch");
  l.dispose();
});

test("the queue switch's turn-off confirm: Escape cancels it without closing Settings", () => {
  let cancelled = 0;
  const key = (k: string, defaultPrevented = false) => {
    const e = { key: k, defaultPrevented, prevented: 0, stopped: 0, preventDefault() { this.prevented++; }, stopPropagation() { this.stopped++; } };
    confirmKeyDown(e, () => cancelled++);
    return e;
  };
  const esc = key("Escape");
  assert.equal(cancelled, 1, "Escape cancels the confirm");
  assert.equal(esc.prevented, 1, "the dialog's own Escape (which closes Settings) is prevented");
  assert.equal(esc.stopped, 1, "the key doesn't reach the dialog");
  key("Enter");
  key("Escape", true);
  assert.equal(cancelled, 1, "only a plain Escape cancels");
});

test("the setup chat: posts from settings, announces, closes Settings and opens the chat; a refusal shows beside the button", async () => {
  const w = makeWorld();
  const { l, notes } = await openLive(w);
  await l.openSetupChat();
  assert.deepEqual(w.calls.find((c) => c.path.endsWith("/setup")), { method: "POST", path: "/api/projects/prj_1/setup", body: { from: "settings" } });
  assert.equal(setupOpenedNow(), "Opened the setup chat.");
  assert.ok(notes.includes("Opened the setup chat."));
  assert.ok(notes.includes("closed"));
  assert.ok(notes.some((n) => n.startsWith("go ")), "opens the chat");
  l.dispose();
  const w2 = makeWorld({ setupRefusal: "The setup chat can't open now." });
  const second = await openLive(w2);
  await second.l.openSetupChat();
  assert.equal(setupErrorNow(), "The setup chat can't open now.");
  assert.equal(second.l.forms().projectForm.loaded(), true);
  second.l.dispose();
});

test("landing: Save on This Computer saves the override; Save to Project File stages the choice and opens the confirm", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  l.pickLand("push-branch");
  assert.equal(landPickedNow(), "push-branch");
  l.setLandWhere("computer");
  await l.saveLandComputer();
  assert.equal(landPickedNow(), null, "the pending choice closes");
  assert.equal(landStatusNow(), "Push branch only on this computer, from the next Land.");
  assert.equal(w.settings().how?.computer, "push-branch");
  l.pickLand("github-pr");
  l.setLandWhere("project");
  await l.saveLandProject();
  const f = l.forms();
  assert.equal(f.projectForm.field("merge-queue.land").value(), "github-pr");
  assert.equal(createHeld(f.projectForm).confirming(), true, "the screen's own confirm opens");
  l.cancelConfirm();
  assert.equal(createHeld(f.projectForm).confirming(), false);
  assert.equal(f.projectForm.dirty(), true, "Cancel keeps the edit");
  l.dispose();
});

test("scan: Save on This Computer saves the override; Save to Project File stages the scan into the project file", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  l.pickScan("secrets-only");
  l.setScanWhere("computer");
  await l.saveScanComputer();
  assert.equal(w.settings().landing.scan.computer, "secrets-only");
  assert.equal(landStatusNow(), null);
  l.pickScan("off");
  l.setScanWhere("project");
  await l.saveScanProject();
  const f = l.forms();
  assert.equal(f.projectForm.field("merge-queue.scan").value(), "off");
  assert.equal(createHeld(f.projectForm).confirming(), true);
  l.dispose();
});

test("the project-file edit is one held edit: it stays across tabs, holds the close, and Save Changes never writes it", async () => {
  const w = makeWorld();
  const { l } = live(w, { join: joinHold });
  await l.open("prj_1");
  const f = l.forms();
  assert.deepEqual(heldEdits(), [], "nothing held before an edit");
  f.projectForm.field("merge-queue.squash").pick(true);
  assert.deepEqual(heldEdits().map((h) => [h.tab, h.label]), [["merge-queue", "Merge Queue"]], "the close-hold counts it");
  assert.equal(gatedForms().some((g) => g.label === "Merge Queue"), false, "Save Changes never offers it");
  await saveAllDrafts();
  assert.equal(w.calls.some((c) => c.method === "POST" && c.path.endsWith("/settings")), false, "Save Changes wrote nothing");
  resetAllDrafts();
  assert.equal(f.projectForm.dirty(), false, "Discard and Close drops the edit");
  assert.deepEqual(heldEdits(), []);
  l.dispose();
});

test("a newer read of the target keeps the staged edits and moves every field left alone; a save writes only the changes", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  // The target moves meanwhile: review is turned off and the checks' time limit changes; push stays false.
  const s = w.settings();
  s.review = { ...s.review, on: false };
  s.checks = { mode: "declared", list: [{ ...s.checks.list[0]!, timeoutSec: 1500 }, s.checks.list[1]!] };
  await f.projectForm.load();
  assert.equal(f.projectForm.field("merge-queue.squash").value(), true, "the staged edit stays");
  assert.equal(f.projectForm.field("merge-queue.review").value(), false, "an untouched field follows the newer read");
  assert.equal((f.projectForm.field("merge-queue.checks").value() as { timeoutSec: number }[])[0]!.timeoutSec, 1500);
  const held = createHeld(f.projectForm);
  held.begin();
  await held.confirm();
  const post = w.calls.find((c) => c.method === "POST" && c.path.endsWith("/settings"));
  assert.deepEqual(post?.body, { changes: { squash: true }, confirm: true }, "only the staged change; no untouched push or review");
});

test("q10 (1): a save choosing a pull request for an origin not on GitHub is refused at once in Sova's words", async () => {
  const refusal = "How it lands wasn't saved: origin isn't on GitHub, so Sova can't open a pull request there. Keep Merge locally or Push branch only, or point origin at GitHub first.";
  const w = makeWorld({ landRefusal: refusal, saveRefusal: refusal });
  const { l } = await openLive(w);
  l.pickLand("github-pr");
  l.setLandWhere("computer");
  await l.saveLandComputer();
  assert.equal(landErrorNow(), refusal, "the refusal is shown in Sova's words, never raw JSON");
  assert.equal(l.forms().computerForm.field("merge-queue.land-here").value(), null, "the choice goes back to what was saved");
  l.pickLand("github-pr");
  l.setLandWhere("project");
  await l.saveLandProject();
  const f = l.forms();
  const held = createHeld(f.projectForm);
  held.begin();
  const out = await held.confirm();
  assert.equal(out.status, "refused");
  assert.equal((out as { message: string }).message, refusal);
  assert.equal(f.projectForm.dirty(), true, "the method stays staged, nothing committed");
  l.dispose();
});

test("q10 (2): switching a saved method that can't be served back to Merge locally is allowed and commits", async () => {
  const w = makeWorld({ settings: { how: { effective: "github-pr", from: "project", project: "github-pr" } } });
  const { l } = await openLive(w);
  const f = l.forms();
  assert.equal(f.projectForm.field("merge-queue.land").value(), "github-pr");
  f.projectForm.field("merge-queue.land").pick("local");
  const held = createHeld(f.projectForm);
  assert.equal(held.begin(), true);
  const out = await held.confirm();
  assert.equal(out.status, "saved");
  assert.deepEqual(w.applied, [{ land: "local" }]);
  assert.equal(w.settings().how?.effective, "local");
  assert.equal(f.projectForm.dirty(), false);
});

test("a failed immediate save's reason survives a re-read of the screen", async () => {
  const refusal = "How it lands wasn't saved: origin isn't on GitHub, so Sova can't open a pull request there. Keep Merge locally or Push branch only, or point origin at GitHub first.";
  const w = makeWorld({ landRefusal: refusal });
  const { l } = await openLive(w);
  l.pickLand("github-pr");
  l.setLandWhere("computer");
  await l.saveLandComputer();
  assert.equal(landErrorNow(), refusal);
  await l.reload();
  assert.equal(landErrorNow(), refusal, "a re-read doesn't clear the failed action's reason");
  l.dispose();
});

test("reopening the screen clears temporary state, keeps the project's staged edits, and re-reads the queue", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  l.pickLand("push-branch");
  l.setLandWhere("project");
  await l.openSetupChat();
  l.toggleFolder("review");
  l.toggleModelPicker("review");
  const before = w.calls.length;
  await l.open("prj_1");
  assert.equal(landPickedNow(), null, "the pending choice is gone");
  assert.equal(setupOpenedNow(), null, "the last announcement is gone");
  assert.deepEqual(w.calls.slice(before).map((c) => `${c.method} ${c.path}`), ["GET /api/projects", "POST /api/project-services/merge.status"], "the screen reads afresh on reopen as today");
  assert.equal(f.projectForm.field("merge-queue.squash").value(), true, "the staged edit stays across tabs");
  l.dispose();
});

test("switching projects asks first over staged edits; Discard and Switch drops them and reads the new project", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  await l.pickProject("prj_2");
  assert.deepEqual(w.calls.filter((c) => c.path === "/api/project-services/merge.status").map((c) => c.body), [{ project: "/w/proj" }], "nothing switched yet");
  l.keepEditing();
  await l.pickProject("prj_2");
  await l.discardAndSwitch();
  const reads = w.calls.filter((c) => c.path === "/api/project-services/merge.status");
  assert.deepEqual(reads[reads.length - 1]?.body, { project: "/w/other" }, "the other project is read");
  const g = l.forms();
  assert.notEqual(g.projectForm, f.projectForm, "the other project has its own forms");
  assert.equal(g.projectForm.dirty(), false, "the dropped edit is gone");
  assert.equal(g.projectForm.field("merge-queue.land").value(), "local");
  l.dispose();
});

test("an unreadable project list or queue shows its failure, not a stuck screen", async () => {
  const w = makeWorld({ projectsRefusal: "The Sova server isn't reachable." });
  const { l } = await openLive(w, "prj_1", true);
  assert.equal(w.calls.some((c) => c.path === "/api/project-services/merge.status"), false);
  l.dispose();
  const w2 = makeWorld({ readFails: "The queue gave no answer." });
  const second = live(w2);
  await second.l.open("prj_1");
  assert.match(second.l.forms().projectForm.loadError() ?? "", /The queue gave no answer/);
  assert.equal(second.l.forms().projectForm.loaded(), false);
  second.l.dispose();
});

test("the cancel-waiting save says its outcome and reloads the unlocked screen", async () => {
  const w = makeWorld();
  const s = w.settings();
  s.pendingSave = { at: SHA, changes: { squash: true } };
  const { l } = await openLive(w);
  assert.equal(l.forms().projectForm.field("merge-queue.squash").disabled(), "A save is waiting for the current branch.");
  await l.cancelPendingSave();
  assert.equal(w.calls.some((c) => c.method === "DELETE" && c.path.endsWith("/settings/pending")), true);
  assert.equal(w.settings().pendingSave, undefined);
  assert.equal(lastSaveNow()?.text, "Cancelled the waiting save. Nothing changed.");
  assert.equal(l.forms().projectForm.field("merge-queue.squash").disabled(), null, "the controls unlock after the reload");
  l.dispose();
});

test("the discard button drops the project edits and closes the confirm", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  const held = createHeld(f.projectForm);
  held.begin();
  assert.equal(held.confirming(), true);
  l.discardProject();
  assert.equal(f.projectForm.dirty(), false);
  assert.equal(held.confirming(), false);
  assert.equal(lastSaveNow(), null);
  l.dispose();
});

const waitFor = async (what: string, cond: () => boolean, ms = 1500): Promise<void> => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail(`${what}: never happened`);
};

test("the live own-confirm save sends one POST with today's body through its confirm", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  await l.saveTrigger.press(() => Promise.resolve(true));
  assert.equal(createHeld(f.projectForm).confirming(), true, "the trigger opens the screen's own confirm");
  await l.confirmProjectSave();
  const posts = w.calls.filter((c) => c.method === "POST" && c.path === "/api/merge-queue/projects/prj_1/settings");
  assert.equal(posts.length, 1, "confirming sends one settings save");
  assert.deepEqual(posts[0]?.body, { changes: { squash: true }, confirm: true }, "today's body: only the changed values, confirmed");
  assert.equal(f.projectForm.dirty(), false, "the edit committed");
  assert.equal(lastSaveNow()?.text, "Saved to master as 0123456.");
  assert.equal(St.saveErrorNow(), null);
  l.dispose();
});

test("the live own-confirm save: a refusal shows its reason in Sova's words, keeps the edits and the confirm", async () => {
  const refusal = "Commit or discard the edit in the project folder first. Nothing was saved.";
  const w = makeWorld({ saveRefusal: refusal });
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  await l.saveTrigger.press(() => Promise.resolve(true));
  await l.confirmProjectSave();
  assert.equal(f.projectForm.error()?.message, refusal, "the form carries the server's words");
  assert.equal(St.saveErrorNow(), refusal, "the screen keeps the reason");
  assert.equal(f.projectForm.dirty(), true, "nothing committed");
  assert.equal(createHeld(f.projectForm).confirming(), true, "the confirm stays open over the refused edit");
  l.dispose();
});

test("the live own-confirm save: a save waiting behind a checking branch reports the waiting words", async () => {
  const w = makeWorld({ saveWaiting: true });
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  await l.saveTrigger.press(() => Promise.resolve(true));
  await l.confirmProjectSave();
  assert.equal(lastSaveNow()?.text, "Saves when the current branch finishes.");
  assert.equal(f.projectForm.dirty(), false);
  l.dispose();
});

test("a queue change re-reads the open screen and rebases staged edits; leaving and closing stop it", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  const s = w.settings();
  s.review = { ...s.review, on: false };
  s.checks = { mode: "declared", list: [{ ...s.checks.list[0]!, timeoutSec: 1500 }, s.checks.list[1]!] };
  const reads = () => w.calls.filter((c) => c.method === "POST" && c.path === "/api/project-services/merge.status").length;
  const before = reads();
  noteMergeChanged();
  await waitFor("a queue change re-reads merge.status", () => reads() > before && f.projectForm.field("merge-queue.review").value() === false);
  assert.equal(f.projectForm.field("merge-queue.squash").value(), true, "the staged edit stays");
  assert.equal((f.projectForm.field("merge-queue.checks").value() as { timeoutSec: number }[])[0]!.timeoutSec, 1500);
  l.leave();
  const afterLeave = reads();
  noteMergeChanged();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(reads(), afterLeave, "leaving the screen unsubscribes");
  await l.open("prj_1");
  l.dispose();
  const afterDispose = reads();
  noteMergeChanged();
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(reads(), afterDispose, "disposing unsubscribes");
});

test("a failed project-file save's reason survives a re-read in Sova's words; discarding clears it", async () => {
  const refusal = "Commit or discard the edit in the project folder first. Nothing was saved.";
  const w = makeWorld({ saveRefusal: refusal });
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  await l.saveTrigger.press(() => Promise.resolve(true));
  await l.confirmProjectSave();
  assert.equal(St.saveErrorNow(), refusal);
  await l.reload();
  assert.equal(f.projectForm.error(), null, "the form's own error clears on a successful re-read");
  assert.equal(St.saveErrorNow(), refusal, "the reason survives the re-read");
  l.discardProject();
  assert.equal(St.saveErrorNow(), null, "discarding clears it");
  l.dispose();
});

test("a failed model pick's reason survives a re-read; opening the picker clears it", async () => {
  const refusal = "The model is turned off in Settings → Models.";
  const w = makeWorld({ modelsRefusal: refusal });
  const { l } = await openLive(w);
  const f = l.forms();
  f.computerForm.field("merge-queue.review-model").pick({ model: "zai/glm-5.3", thinking: "high" });
  const out = await f.computerForm.save();
  assert.equal(out.status, "refused");
  await l.reload();
  assert.deepEqual(St.modelErrorNow(), { which: "review", message: refusal }, "the reason survives the re-read");
  l.toggleModelPicker("review");
  assert.equal(St.modelErrorNow(), null, "a new action clears it");
  l.dispose();
});

test("every temporary state resets on reopening, leaving and switching projects; staged edits stay across tabs", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  const dirty = (): void => {
    St.setAskSwitch("prj_2");
    St.setAsking({ waiting: 1, checking: 0, branches: ["feat/x"] });
    St.setLandWhere("project");
    St.setLandPicked("push-branch");
    St.setLandStatus("land status");
    St.setLandError("land error");
    St.setScanWhere("project");
    St.setScanPicked("off");
    St.setScanStatus("scan status");
    St.setScanError("scan error");
    St.setShowAllChecks(true);
    St.setFolder("review");
    St.setModelChoosing("review");
    St.setModelError({ which: "review", message: "model error" });
    St.setLastSave({ text: "last save" });
    StL.setBusy(true);
    StL.setConfirmBusy(true);
    StL.setSwitchBusy(true);
    StL.setSwitchOutcome("switch outcome");
    StL.setSwitchRefused("switch refused");
    StL.setSetupRunning(true);
    StL.setSetupOpened("setup opened");
    StL.setSetupError("setup error");
    StL.setSaveError("save error");
    StL.setPendingBusy(true);
    StL.setPendingError("pending error");
  };
  const clean = (): void => {
    assert.equal(St.askSwitchNow(), null, "askSwitch");
    assert.equal(St.askingNow(), null, "asking");
    assert.equal(St.landWhereNow(), "computer", "landWhere");
    assert.equal(St.landPickedNow(), null, "landPicked");
    assert.equal(St.landStatusNow(), null, "landStatus");
    assert.equal(St.landErrorNow(), null, "landError");
    assert.equal(St.scanWhereNow(), "computer", "scanWhere");
    assert.equal(St.scanPickedNow(), null, "scanPicked");
    assert.equal(St.scanStatusNow(), null, "scanStatus");
    assert.equal(St.scanErrorNow(), null, "scanError");
    assert.equal(St.showAllChecksNow(), false, "showAllChecks");
    assert.equal(St.folderNow(), null, "folder");
    assert.equal(St.modelChoosingNow(), null, "modelChoosing");
    assert.equal(St.modelErrorNow(), null, "modelError");
    assert.equal(St.lastSaveNow(), null, "lastSave");
    assert.equal(St.busyNow(), false, "busy");
    assert.equal(St.confirmBusyNow(), false, "confirmBusy");
    assert.equal(StL.switchBusyNow(), false, "switchBusy");
    assert.equal(St.switchOutcomeNow(), null, "switchOutcome");
    assert.equal(St.switchRefusedNow(), null, "switchRefused");
    assert.equal(St.setupRunningNow(), false, "setupRunning");
    assert.equal(St.setupOpenedNow(), null, "setupOpened");
    assert.equal(St.setupErrorNow(), null, "setupError");
    assert.equal(St.saveErrorNow(), null, "saveError");
    assert.equal(St.pendingBusyNow(), false, "pendingBusy");
    assert.equal(St.pendingErrorNow(), null, "pendingError");
  };
  dirty();
  await l.open("prj_1");
  clean();
  assert.equal(l.forms().projectForm.field("merge-queue.squash").value(), true, "reopening keeps the staged edit");
  dirty();
  l.leave();
  clean();
  assert.equal(l.forms().projectForm.field("merge-queue.squash").value(), true, "leaving keeps the staged edit");
  dirty();
  l.keepEditing();
  await l.open("prj_1");
  dirty();
  await l.pickProject("prj_2");
  await l.discardAndSwitch();
  clean();
  assert.equal(l.forms().projectForm.field("merge-queue.squash").value(), false, "the other project starts clean");
  l.dispose();
});

test("one write and one re-read per save, and a project switch reads only the queue", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  const since = (n: number) => w.calls.slice(n).map((c) => `${c.method} ${c.path}`);
  const status = "POST /api/project-services/merge.status";
  const oneWriteThenReRead = (calls: readonly string[], write: string, what: string) => {
    assert.deepEqual(calls.filter((c) => c !== status && c !== write), [], `${what}: no other request`);
    assert.equal(calls.filter((c) => c === write).length, 1, `${what}: exactly one write`);
    assert.equal(calls.filter((c) => c === status).length, 1, `${what}: the queue is read again once`);
    assert.ok(calls.indexOf(write) < calls.indexOf(status), `${what}: the re-read follows the write`);
  };
  // Save on This Computer: the write, then the one re-read.
  let at = w.calls.length;
  l.pickLand("push-branch");
  l.setLandWhere("computer");
  await l.saveLandComputer();
  oneWriteThenReRead(since(at), "PUT /api/merge-queue/projects/prj_1/land-how", "Save on This Computer");
  // Clear Override: the delete, then the one re-read.
  at = w.calls.length;
  await l.clearLandOverride();
  oneWriteThenReRead(since(at), "DELETE /api/merge-queue/projects/prj_1/land-how/override", "Clear Override");
  // The own-confirm project save: the confirmed write, then the one re-read.
  const f = l.forms();
  f.projectForm.field("merge-queue.squash").pick(true);
  await l.saveTrigger.press(() => Promise.resolve(true));
  at = w.calls.length;
  await l.confirmProjectSave();
  oneWriteThenReRead(since(at), "POST /api/merge-queue/projects/prj_1/settings", "Confirm the save");
  // Switching projects with nothing staged reads only the other project's queue (the list is already loaded).
  at = w.calls.length;
  await l.pickProject("prj_2");
  assert.deepEqual(since(at), [status], "project switch: only the queue read, no list reload");
  l.dispose();
});

test("no projects and a projects read failure read no queue and leave no forms waiting", async () => {
  const w = makeWorld({ projects: [] });
  const { l } = live(w);
  await l.open("prj_1");
  assert.equal(w.calls.some((c) => c.path === "/api/project-services/merge.status"), false, "no project: no queue read");
  assert.equal(St.currentProjectNow(), null);
  l.dispose();
  const w2 = makeWorld({ projectsRefusal: "The Sova server isn't reachable." });
  const second = live(w2);
  await second.l.open("prj_1");
  assert.equal(w2.calls.some((c) => c.path === "/api/project-services/merge.status"), false, "projects failed: no queue read");
  assert.equal(St.projectsErrorNow(), "The Sova server isn't reachable.");
  second.l.dispose();
});

test("a failed reload read marks the forms failed without throwing", async () => {
  const w = makeWorld();
  const { l } = await openLive(w);
  w.setReadFails("boom-reload-raw");
  await l.reload();
  assert.equal(l.forms().projectForm.loaded(), true, "the forms keep their last read");
  assert.equal(l.forms().projectForm.loadError(), "boom-reload-raw");
  assert.equal(St.queueErrorNow(), "boom-reload-raw");
  l.dispose();
});

async function openLive(w: ReturnType<typeof makeWorld>, projectId = "prj_1", expectProjectsFail = false) {
  const made = live(w);
  await made.l.open(projectId);
  if (!expectProjectsFail) assert.equal(made.l.forms().projectForm.loaded(), true, "the forms read the queue view");
  return made;
}

// ── item 143: Merge Queue's parts ──
{
const noTransport: Transport = async () => Response.json({});
const saved = async () => ({ status: "saved" as const, notes: [] });
const part = (id: keyof typeof MERGE_QUEUE, key: string): ActionPartSpec => {
  const p = (MERGE_QUEUE[id] as { parts?: readonly ActionPartSpec[] }).parts?.find((x) => x.key === key);
  assert.ok(p, `${id} declares part ${key}`);
  return p;
};
const keys = (id: keyof typeof MERGE_QUEUE): string[] => ((MERGE_QUEUE[id] as { parts?: readonly ActionPartSpec[] }).parts ?? []).map((p) => p.key);

test("item 143: the six parts with today's words, find: false where shown only in a passing state or as a method variant", () => {
  // (1)(2) Save on This Computer and Clear Override on both override editors (today:
  // MergeQueueLandHow.tsx:120,84 and MergeQueueScan.tsx:113,80; single-state parts, labels repeated across the two).
  for (const id of ["merge-queue.land-here", "merge-queue.scan-here"] as const) {
    assert.deepEqual(keys(id), ["save", "clear"]);
    assert.deepEqual(part(id, "save"), { key: "save", label: "Save on This Computer", find: false });
    assert.deepEqual(part(id, "clear"), { key: "clear", label: "Clear Override", find: false });
  }
  // (3) Turn Off Queue on the queue switch (today: queue-switch.ts:55, busy QueueSwitch.tsx:79), shown only in the
  // 409 needs-confirm panel.
  assert.deepEqual(keys("merge-queue.on"), ["turn-off"]);
  assert.deepEqual(part("merge-queue.on", "turn-off"), { key: "turn-off", label: "Turn Off Queue", find: false });
  // (4) Use New-Chat Model on both model rows (today: MergeQueueSettings.tsx:682), shown only with an explicit pick.
  for (const id of ["merge-queue.review-model", "merge-queue.thread-model"] as const) {
    assert.deepEqual(keys(id), ["use-new-chat-model"]);
    assert.deepEqual(part(id, "use-new-chat-model"), { key: "use-new-chat-model", label: "Use New-Chat Model", find: false });
  }
  // (5)(6) The save button's words by method and state (today: merge-queue-settings.ts:164,181; MergeQueueSettings.tsx:281,
  // 633, 359): commit is the local project's own verb (a 142 label template, findable); the other methods' verbs, the
  // waiting words and Cancel Save are variants or passing states (find: false).
  assert.deepEqual(keys("merge-queue.save-project"), ["commit", "when-it-finishes", "open-pr", "open-mr", "push-branch", "cancel-waiting"]);
  assert.deepEqual(part("merge-queue.save-project", "commit"), { key: "commit", label: "Save to {target}" });
  for (const [key, label] of [
    ["when-it-finishes", "Save When It Finishes"],
    ["open-pr", "Open a PR"],
    ["open-mr", "Open an MR"],
    ["push-branch", "Push a Branch"],
    ["cancel-waiting", "Cancel Save"],
  ] as const) {
    assert.deepEqual(part("merge-queue.save-project", key), { key, label, find: false });
  }
});

test("item 143: the find table lists only the findable save verb (filled from the template) and no find: false part", async () => {
  const { FIND_ROWS } = await import("./settings/find-table.generated");
  const ids = FIND_ROWS.map((r) => r[0]).filter((id) => id.startsWith("merge-queue."));
  assert.ok(ids.includes("merge-queue.save-project#commit"));
  for (const gone of [
    "merge-queue.land-here#save",
    "merge-queue.land-here#clear",
    "merge-queue.scan-here#save",
    "merge-queue.scan-here#clear",
    "merge-queue.on#turn-off",
    "merge-queue.review-model#use-new-chat-model",
    "merge-queue.thread-model#use-new-chat-model",
    "merge-queue.save-project#when-it-finishes",
    "merge-queue.save-project#open-pr",
    "merge-queue.save-project#open-mr",
    "merge-queue.save-project#push-branch",
    "merge-queue.save-project#cancel-waiting",
  ]) {
    assert.ok(!ids.includes(gone), `${gone} has no find row (find: false)`);
  }
  const listed = buildIndex(PAGES, { visibility: () => ({ shown: true, available: true }) });
  assert.ok(listed.some((e) => e.id === "merge-queue.save-project#commit"));
  for (const gone of ids.filter((id) => id.includes("#") && id !== "merge-queue.save-project#commit")) assert.ok(!listed.some((e) => e.id === gone), `${gone} isn't listed`);
  // The commit part's label is a template filled through 142's values: "Save to master".
  const commit = createActionPart(MERGE_QUEUE["merge-queue.save-project"], "commit", saved, noTransport, plainCells, { values: { target: "master" } });
  assert.equal(commit.decl.label, "Save to master");
});

test("item 143: the widened 127 rule stays strict: a findable part with a repeated label is red; find: false parts are not listed", async () => {
  // The rule itself is held in src/lib/settings/search.test.ts (name and messages widened); here the new parts pass it
  // and R1's part-label check reads the declared words (the filled template for commit).
  const decls = [MERGE_QUEUE["merge-queue.save-project"]];
  const btn = (mark: string, label: string, busy = false) =>
    `<div class="field row-button" data-row="${mark}" data-item="${mark}"><div class="cluster"><button type="button" class="button"${busy ? ' aria-busy="true"' : ""}>${label}</button></div></div>`;
  for (const [mark, label] of [
    ["merge-queue.save-project#commit", "Save to master"],
    ["merge-queue.save-project#when-it-finishes", "Save When It Finishes"],
    ["merge-queue.save-project#open-pr", "Open a PR"],
    ["merge-queue.save-project#open-mr", "Open an MR"],
    ["merge-queue.save-project#push-branch", "Push a Branch"],
    ["merge-queue.save-project#cancel-waiting", "Cancel Save"],
  ] as const) {
    assert.deepEqual(partLabelProblems("merge-queue", [btn(mark, label)], decls), [], `${mark}: "${label}"`);
  }
  assert.equal(partLabelProblems("merge-queue", [btn("merge-queue.save-project#open-pr", "Save to master")], decls).length, 1);
  assert.deepEqual(partLabelProblems("merge-queue", [btn("merge-queue.save-project#commit", "Saving…", true)], decls), [], "a busy button may show its busy word");
});
}
