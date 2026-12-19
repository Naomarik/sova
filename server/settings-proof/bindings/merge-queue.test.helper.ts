/**
 * Settings → Merge Queue, proven (shared/settings/merge-queue.ts) on one served Git project with an origin: the server's
 * own queue (server/merge-queue/wire.ts startMergeQueue, as server/index.ts starts it), on a project whose definition
 * declares no checks. Each value is saved as its control saves it: the project file's through its own confirm (Save to
 * <target>: POST …/settings {changes, confirm: true}) or its own Save to Project File (PUT …/scan, where "project"), which
 * commit it to the target; this computer's through its row's route. A landing's choices are observed where the queue
 * plans them, from the target's project file as the queue reads it (the seam list's merge-queue row): one commit per
 * branch (run.ts squashes), the scan and the push (names-step.ts scanPlanned over scan-level.ts); the switch at the Land
 * press (POST /api/project-services/merge.add) with the queue paused, so nothing runs; the cleanup at its own step. One
 * real landing (the test file's last test) shows a run doing what its plan says. Product modules are imported when a
 * place first acts, after the test file set the scratch agent dir. Test code only.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { dirname, join } from "node:path";
import type { ActionBinding, ProofEnv, Route, SettingBinding } from "../engine.test.helper";
import type { FormSpec, Transport } from "../../../shared/settings-kit";
import type { StoreFiles } from "../store-io.test.helper";
import { json, PROOF_PI_BASE, PROOF_PI_MODEL, PROOF_PI_OTHER } from "../harness.test.helper";

/** The project's definition before each setting is proven: no checks, so a landing runs only Git. */
const BASE_DEF = { version: 1, merge: { checks: "none" } } as const;
const defText = (def: unknown) => `${JSON.stringify(def, null, 2)}\n`;

type Repo = import("../../merge-queue/testing/queue-kit").Repo;
interface World {
  repo: Repo;
  /** The project's id on the Projects list. */
  id: string;
  /** A branch with work of its own, Landed by each press the switch's proof makes (taken out of line after). */
  branch: string;
}
let world: Promise<World> | null = null;
/** The proof's world as the screen's proof made it, for the real landing. */
let worldEnv: ProofEnv | null = null;
/** The project's id once the world is made, for the routes the parts name. */
let projectId = "<project>";
const mq = (tail: string) => `/api/merge-queue/projects/${projectId}${tail}`;
const asResponse = (a: { ok: true } | { ok: false; outcome: string; message: string; status?: number }): Response =>
  a.ok
    ? new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } })
    : new Response(JSON.stringify({ error: { code: a.outcome === "refused" ? "invalid-request" : "failed", message: a.message } }), {
        status: a.outcome === "refused" ? (a.status ?? 400) : 500,
        headers: { "content-type": "application/json" },
      });

/**
 * Saves one value the way the screen does: its own form write (writeProject, writeComputer or writeSwitch) with only
 * the transport replaced by the proof app. The read the form makes first goes through the same transport.
 */
async function ownSave(env: ProofEnv, which: "project" | "computer" | "switch", id: string, value: unknown): Promise<Response> {
  const w = await world!;
  const { scopedTransport, MERGE_QUEUE_PROJECT_FORM, MERGE_QUEUE_COMPUTER_FORM, MERGE_QUEUE_SWITCH_FORM } = await import("../../../src/lib/settings-forms/merge-queue");
  const spec = which === "project" ? MERGE_QUEUE_PROJECT_FORM : which === "computer" ? MERGE_QUEUE_COMPUTER_FORM : MERGE_QUEUE_SWITCH_FORM;
  const raw: Transport = (path, init) => env.request(path, init as RequestInit);
  // A value the form's projection already shows leaves the write with no changes (the page sends nothing); the proof
  // wants the store to hold the value itself (push true beside an absent push, scan's default spelled out), so pass a
  // differing projection to the page's own diff for that value only. A non-boolean push is what only the server route
  // has to refuse: the page's switch never sends one.
  if (which === "project" && id === "merge-queue.push" && typeof value !== "boolean") return env.request(mq("/settings"), json("POST", { changes: { push: value }, confirm: true }));
  let lastFailure: Response | null = null;
  const t: Transport = scopedTransport({ id: projectId, root: w.repo.root }, async (path, init) => {
    const res = await raw(path, init);
    if (!res.ok) lastFailure = res.clone();
    return res;
  });
  const anySpec = spec as FormSpec<any>;
  const fresh = await anySpec.read(t);
  const next = { ...(fresh.values as Record<string, unknown>), [id]: value };
  let compared = fresh;
  if (isDeepStrictEqual(next[id], (fresh.values as Record<string, unknown>)[id])) {
    const other =
      id === "merge-queue.push"
        ? value === true
          ? false
          : true
        : id === "merge-queue.scan"
          ? value === "off"
            ? "secrets-only"
            : "off"
          : id === "merge-queue.land"
            ? value === "local"
              ? "push-branch"
              : "local"
            : (fresh.values as Record<string, unknown>)[id];
    compared = { ...fresh, values: { ...(fresh.values as Record<string, unknown>), [id]: other } } as typeof fresh;
  }
  const answer = await anySpec.write(t, next as never, compared);
  if (answer.ok) return asResponse(answer);
  return lastFailure ?? asResponse(answer);
}

/**
 * The world, made once per test file: a Git project with an origin (its target pushed), its private names answered
 * (none), registered on the Projects list, and the server's queues started on this scratch state. pi's default model is
 * the proof's own, so "same as new chats" opens on a known model. Its folder and key are what the stores need.
 */
export async function mergeQueueWorld(env: ProofEnv): Promise<Partial<StoreFiles>> {
  worldEnv = env;
  world ??= (async () => {
    const { makeRepo, sh } = await import("../../merge-queue/testing/queue-kit");
    const repo = makeRepo({ prefix: "sova-proof-mq-" });
    repo.commitOn(repo.root, { ".sova/project.json": defText(BASE_DEF) }, "Declare no checks");
    sh(repo.root, "push", "-q", "origin", repo.target);
    writeFileSync(join(env.agentDir, "settings.json"), JSON.stringify({ defaultProvider: PROOF_PI_BASE.split("/")[0], defaultModel: PROOF_PI_BASE.split("/")[1], defaultThinkingLevel: "off", retry: { enabled: false } }));
    const made = await env.request("/api/projects", json("POST", { root: repo.root, name: "Proof Queue" }));
    const id = ((await made.json()) as { project?: { id: string } }).project?.id;
    if (!id) throw new Error(`registering the project: ${made.status}`);
    const [{ projectKey }, { stateRoot }] = await Promise.all([import("../../merge-queue/store"), import("../../state-root")]);
    const names = join(stateRoot(), "merge-queue", projectKey(repo.root), "names.json");
    mkdirSync(dirname(names), { recursive: true });
    writeFileSync(names, JSON.stringify({ v: 1, privateNames: [] }));
    // The merge thread isn't started here: nothing a landing does with no checks asks it anything.
    (await import("../../merge-queue/thread")).setMergeThread({ notify: () => undefined, isThreadChat: () => false, record: () => undefined, history: () => [] } as never);
    await (await import("../../merge-queue/wire")).startMergeQueue();
    projectId = id;
    const branch = "proof/work";
    repo.branch(branch, { "work.txt": "one\n" });
    return { repo, id, branch };
  })();
  const w = await world;
  const { projectKey } = await import("../../merge-queue/store");
  return { project: w.repo.root, projectKey: projectKey(w.repo.root) };
}

/** Stops the queues the world started (the test file's `after`). */
export async function stopMergeQueueWorld(): Promise<void> {
  if (!world) return;
  const w = await world;
  await (await import("../../merge-queue/wire")).stopMergeQueue();
  w.repo.done();
}

const verb = async (env: ProofEnv, name: string, body: Record<string, unknown> = {}) => env.request(`/api/project-services/${name}`, json("POST", { project: (await world!).repo.root, ...body }));

/**
 * Before each setting: the queue on and running, nothing of this computer's over the project's choices, and the
 * project file `def` (default: no checks) on the target, committed and pushed, its folder the same.
 */
async function fresh(env: ProofEnv, def: unknown = BASE_DEF): Promise<void> {
  const w = await world!;
  const { sh } = await import("../../merge-queue/testing/queue-kit");
  const file = join(w.repo.root, ".sova", "project.json");
  mkdirSync(dirname(file), { recursive: true });
  const text = defText(def);
  const want = text.trim();
  const onDisk = existsSync(file) ? readFileSync(file, "utf8") : null;
  let moved = false;
  if (onDisk !== text) writeFileSync(file, text);
  // Put the target's project file at `def` when it isn't there yet: one commit outside the queue.
  let targetText: string | null = null;
  try {
    targetText = sh(w.repo.root, "show", `${w.repo.target}:.sova/project.json`).trim();
  } catch {
    targetText = null;
  }
  if (targetText !== want) {
    if (sh(w.repo.root, "status", "--porcelain", "--", ".sova/project.json")) w.repo.commitOn(w.repo.root, {}, "Proof: the project file as the setting starts");
    sh(w.repo.root, "push", "-q", "origin", w.repo.target);
    moved = true;
  }
  const { queueSwitchInForce } = await import("../../merge-queue/switch");
  if (!queueSwitchInForce(w.repo.root)["merge-queue.on"].value) await env.request(mq("/switch"), json("POST", { on: true }));
  // A commit made outside the queue holds its next save until the operator pauses and resumes it, which accepts the move.
  if (moved) {
    await verb(env, "merge.pause", { why: "proof" });
    await verb(env, "merge.resume");
  }
  const [{ readOverride }, { readScanOverride }, { readModels }] = await Promise.all([
    import("../../merge-queue/strategy"),
    import("../../merge-queue/scan-level"),
    import("../../merge-queue/models"),
  ]);
  const qdir = await queueDir();
  if (readOverride(qdir)) await env.request(mq("/land-how/override"), { method: "DELETE" });
  if (readScanOverride(qdir)) await env.request(mq("/scan/override"), { method: "DELETE" });
  const models = readModels(qdir);
  if (models.review || models.thread) await env.request(mq("/models"), json("PUT", { review: null, thread: null }));
}

/** What a landing did, as the target, its commits and its run show it. */
export interface Landing {
  /** The entry's state once it settled. */
  state: string;
  /** Landed as one commit (the target's new commit has one parent). */
  oneCommit?: boolean;
  /** The run's private names and secrets scan: what it matched, or none run. */
  scan?: "names and secrets" | "secrets only" | "none";
  /** The target pushed to origin after the landing. */
  pushed?: boolean;
  /** The landed tree's work file at the landed commit, read from the target (carries the proof's nonce). */
  workMore?: string;
}
const SETTLED = ["landed", "cancelled", "needs-fix", "pushed", "closed", "requested", "behaviour-differs", "review-flagged", "unattributed", "drafts-changed", "request-review", "needs-user"];
/** The fresh nonce the next real landing carries into the landed tree (set by the proof hook for this run). */
let landingNonce = "";
/** Sets the nonce the next real landing writes into the landed tree; the proof's hook reads it back from there. */
export function setLandingNonce(nonce: string): void {
  landingNonce = nonce;
}
/** The world's branch, given one more commit and Landed as the page lands one, and what its landing did (a real run). */
async function landing(env: ProofEnv): Promise<Landing> {
  const w = await world!;
  const [{ sh, until }, { mergeQueues }, { SCAN_STEP_ID }] = await Promise.all([import("../../merge-queue/testing/queue-kit"), import("../../merge-queue/wire"), import("../../merge-queue/names-step")]);
  const wt = sh(w.repo.root, "worktree", "list", "--porcelain").match(new RegExp(`^worktree (.*)\\nHEAD .*\\nbranch refs/heads/${w.branch}$`, "m"))![1]!;
  w.repo.commitOn(wt, { "work-more.txt": `two\nproof-nonce:${landingNonce || "none"}\n` }, "And more");
  const res = await verb(env, "merge.add", { branch: w.branch, commit: w.repo.head(w.branch) });
  const id = ((await res.json()) as { merge?: { entry?: { id: string } } }).merge?.entry?.id;
  if (!id) throw new Error(`Land was refused: ${res.status}`);
  const q = await mergeQueues()!.get(w.repo.root);
  const e = await until(() => {
    const x = q.entry(id);
    return x && SETTLED.includes(x.state) && x.landed?.pushed !== "pending" ? x : null;
  }, "the landing settled");
  const scan = (e.run ? q.store.readRun(e.run) : null)?.steps.find((s) => s.id === SCAN_STEP_ID);
  const tip = e.landed?.sha;
  return {
    state: e.state,
    ...(tip ? { oneCommit: sh(w.repo.root, "rev-list", "--parents", "-n", "1", tip).split(" ").length === 2 } : {}),
    scan: !scan ? "none" : /: private names and secrets,/.test(scan.why ?? "") ? "names and secrets" : /: secrets \(/.test(scan.why ?? "") ? "secrets only" : (scan.why as never),
    ...(tip ? { pushed: sh(w.repo.root, "ls-remote", "origin", `refs/heads/${w.repo.target}`).startsWith(tip) } : {}),
    ...(tip ? { workMore: sh(w.repo.root, "show", `${tip}:work-more.txt`) } : {}),
  };
}

/**
 * One real landing, the run doing what the queue planned: one commit per branch on and the scan at secrets only, saved
 * through their controls, and the world's branch Landed.
 */
export async function realLanding(): Promise<Landing> {
  const env = worldEnv!;
  await fresh(env);
  for (const res of [await ownSave(env, "project", "merge-queue.squash", true), await ownSave(env, "project", "merge-queue.scan", "secrets-only")]) if (!res.ok) throw new Error(`saving: ${res.status} ${await res.text()}`);
  return landing(env);
}

/** Whether the queue takes the world's branch into line now (the queue paused, so it waits there), or the press's refusal. */
async function landPress(env: ProofEnv): Promise<string> {
  const w = await world!;
  await verb(env, "merge.pause", { why: "proof" });
  const res = await verb(env, "merge.add", { branch: w.branch, commit: w.repo.head(w.branch) });
  const out = (await res.json()) as { merge?: { entry?: { id: string; state: string } }; error?: { message: string } };
  const e = out.merge?.entry;
  if (!e) return `refused: ${out.error?.message ?? res.status}`;
  await verb(env, "merge.cancel", { entry: e.id });
  return e.state === "queued" ? "in line" : e.state;
}

/** The target's project file as the queue reads it when a run starts (wire.ts passes it definitionAt at the target). */
async function targetDef(): Promise<import("../../../shared/project-contract").ProjectDef | null> {
  const w = await world!;
  const r = await (await import("../../project-services/deploy-recipe")).definitionAt(w.repo.root, w.repo.target);
  if (r.error) throw new Error(`the target's project file: ${r.error}`);
  return r.def;
}
/** Where the queue keeps this computer's choices for the project. */
async function queueDir(): Promise<string> {
  const w = await world!;
  const [{ projectKey }, { stateRoot }] = await Promise.all([import("../../merge-queue/store"), import("../../state-root")]);
  return join(stateRoot(), "merge-queue", projectKey(w.repo.root));
}
/** The scan a landing that merges locally plans (the queue's planRun): what it matches before the push, or none. */
async function plannedScan(): Promise<"names and secrets" | "secrets only" | "none"> {
  const [{ scanLevelOf }, { scanPlanned }] = await Promise.all([import("../../merge-queue/scan-level"), import("../../merge-queue/names-step")]);
  const def = await targetDef();
  const plan = scanPlanned({ def, how: "local", hasRemote: true, level: scanLevelOf(def?.merge?.scan, await queueDir()) });
  return !plan.run ? "none" : plan.secretsOnly ? "secrets only" : "names and secrets";
}
const scanWords = (v: string | null) => (v === "secrets-only" ? "secrets only" : v === "off" ? "none" : "names and secrets");

/**
 * A worktree whose branch is already on the target, cleaned up as the automatic cleanup pass cleans one (worktree-
 * retire.ts retirePass calls retireTree for each tree it finds done, at its head), once a brand-new folder's grace is
 * past: whether its folder went, and its branch with it.
 */
let cleanups = 0;
async function cleanedUp(): Promise<{ folder: string; branch: string }> {
  const w = await world!;
  const [{ retireTree, realRetireDeps, NEW_TREE_GRACE_MS }, { sh }] = await Promise.all([import("../../worktree-retire"), import("../../merge-queue/testing/queue-kit")]);
  const branch = `proof/done-${++cleanups}`;
  const path = join(w.repo.scratch, ".worktrees", `proj-done-${cleanups}`);
  sh(w.repo.root, "worktree", "add", "-q", "-b", branch, path, w.repo.target);
  const later = Date.now() + NEW_TREE_GRACE_MS + 60_000;
  const out = await retireTree({ ...realRetireDeps(), now: () => later }, w.repo.root, path, { expectHead: w.repo.head(branch) });
  if (out.state !== "retired") throw new Error(`the cleanup didn't remove it: ${JSON.stringify(out)}`);
  return { folder: existsSync(path) ? "kept" : "removed", branch: sh(w.repo.root, "branch", "--list", branch) ? "kept" : "deleted" };
}

/** A project-file value saved through Save to <target>'s own confirm: one commit on the target. */
const saveProject = (key: string) => (v: unknown, env: ProofEnv) => env.request(mq("/settings"), json("POST", { changes: { [key]: v }, confirm: true }));

/** A chat of the queue's own, started as the queue starts it with the model its role's pick opens on, and what it runs on. */
async function queueChat(env: ProofEnv, role: "review" | "thread"): Promise<string> {
  const w = await world!;
  const [{ createChat, THREAD_PROFILE }, { startingModel }, { reviewerModel, REVIEWER_PROFILE }] = await Promise.all([import("../../merge-queue/thread"), import("../../merge-queue/models"), import("../../merge-queue/reviewer")]);
  const opening = role === "thread" ? await startingModel(w.repo.root, "thread") : (await reviewerModel(w.repo.root, undefined)).opening;
  const made = await createChat(env.request, w.repo.root, role === "thread" ? THREAD_PROFILE : REVIEWER_PROFILE, "", `Proof ${role}`, opening);
  if (!made.ok) throw new Error(`the ${role} chat: ${made.error}`);
  return made.path;
}
/** The model and effort a chat runs on, read from the chat. */
async function runsOn(path: string): Promise<{ model: string; thinking: string }> {
  const m = (await (await import("../../chat-handle")).acquireChatHandle(path)).mirror;
  return { model: m.model?.ref ?? "(none)", thinking: m.thinking ?? "(none)" };
}
/** Kept open, as a page showing it keeps it. */
async function hold(path: string): Promise<string> {
  (await (await import("../../chat-manager")).acquireChat(path)).attach({ send: () => {} } as never);
  return path;
}
type Pick = { model: string; thinking?: string } | null;
const MODEL_PICKS: readonly Pick[] = [{ model: PROOF_PI_MODEL, thinking: "high" }, { model: PROOF_PI_OTHER, thinking: "low" }, null];
/** What a chat opens on: the pick, else the new-chat default (pi's, in the world's settings.json). */
const opensOn = (v: Pick) => (v ? { model: v.model, thinking: v.thinking ?? "off" } : { model: PROOF_PI_BASE, thinking: "off" });
const saveModel = (role: "review" | "thread") => (v: Pick, env: ProofEnv) => env.request(mq("/models"), json("PUT", { [role]: v }));

/** A landing reads the project file, or this computer's choice, when its run starts: nothing older lands with it. */
const LANDING_OPENED = { none: "a landing reads it when its run starts: a landing run before the save is done, and a branch Landed before it lands with what is saved when its run starts" };
const ONCE_MERGED = { pending: "a hosted project's save opens a pull or merge request: needs a host stand-in", by: "server/merge-queue/settings-routes.ts" };

/** The target's project file as its head holds it (its merge section), and how many commits it gained since `from`. */
async function onTarget(from: string): Promise<{ merge: unknown; commits: number }> {
  const w = await world!;
  const { sh } = await import("../../merge-queue/testing/queue-kit");
  const def = JSON.parse(sh(w.repo.root, "show", `${w.repo.target}:.sova/project.json`)) as { merge?: unknown };
  return { merge: def.merge, commits: Number(sh(w.repo.root, "rev-list", "--count", `${from}..${w.repo.target}`)) };
}
/** Save to <target>, confirmed, with one change: one commit per branch on. */
const SAVED_CHANGE = { squash: true };
const pressSave = (env: ProofEnv, body?: Record<string, unknown>) =>
  body === undefined ? ownSave(env, "project", "merge-queue.squash", true) : env.request(mq("/settings"), json("POST", body));

/**
 * The three proof files' partition of Merge Queue's proven settings and actions (settings-proof/merge-queue.test.ts,
 * merge-queue-settings.test.ts, merge-queue-landing.test.ts pass their list as `proveScreen`'s `only`). PARTS splits
 * one setting's contexts across files; Merge Queue's proven settings each have one context, so the split is by
 * setting and merge-queue.test.ts asserts this union is exactly every proven merge-queue setting and action (no gaps,
 * no overlaps) — a new setting cannot go unproven.
 */
export const MERGE_QUEUE_PROOF_PARTS = {
  "merge-queue": ["merge-queue.on", "merge-queue.review-model", "merge-queue.thread-model", "merge-queue.setup-chat"],
  "merge-queue-settings": ["merge-queue.land-here", "merge-queue.squash", "merge-queue.push", "merge-queue.scan-here", "merge-queue.reuse", "merge-queue.review"],
  "merge-queue-landing": ["merge-queue.delete-branches", "merge-queue.scan", "merge-queue.save-project"],
} as const;

export const MERGE_QUEUE_BINDINGS = {
  "merge-queue.on": {
    // The switch as the page sends it (the page's own writeSwitch); turning it off with work in line asks first (the confirmation below).
    save: (v: boolean, env) => ownSave(env, "switch", "merge-queue.on", v),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/served.ts ServedRule isOff (the Land press, merge.add, gated by it) → whether a branch Landed now goes into line",
          observe: landPress,
          expect: (v: boolean) => (v ? "in line" : "refused: The merge queue is off for this project: turn it on in Settings → Merge Queue first."),
          opened: { none: "each Land press asks the switch as it comes; a branch in line when it turns off is taken out at the confirmed press, and turning it on puts nothing back" },
        },
        { pending: "a release in flight waits for the queue's line only while it is on: needs a release started", by: "server/project-services/release-wire.ts" },
      ],
    },
    confirm: {
      seam: "src/lib/queue-switch.ts switchRefusal and turnOffWords (the switch's 409 needs-confirm, read as the page reads it, with one branch in line) → the question asked; then Turn Off Queue (confirm: true) or Cancel",
      step: async (answer, env) => {
        const { switchRefusal, turnOffWords } = await import("../../../src/lib/queue-switch");
        const w = await world!;
        // One branch waiting in line: the queue paused, a branch Landed.
        await env.request(mq("/switch"), json("POST", { on: true }));
        await verb(env, "merge.pause", { why: "proof" });
        const branch = w.branch;
        await verb(env, "merge.add", { branch, commit: w.repo.head(branch) });
        const first = await env.request(mq("/switch"), json("POST", { on: false }));
        const no = first.ok ? null : switchRefusal({ body: await first.json() });
        const asked = no?.kind === "confirm" ? turnOffWords(no.inLine).title : null;
        if (answer && no?.kind === "confirm") await env.request(mq("/switch"), json("POST", { on: false, confirm: true }));
        const { mergeQueues } = await import("../../merge-queue/wire");
        const still = (await mergeQueues()!.peek(w.repo.root))?.entries().some((e) => e.branch === branch && e.state === "queued") ?? false;
        // Sent: the queue went off and the branch left the line. Declined: back as it stood before this step (off).
        const sent = !still;
        if (!answer) await env.request(mq("/switch"), json("POST", { on: false, confirm: true }));
        return { asked, sent };
      },
    },
    parts: { "turn-off": { by: "value", value: false, get route() { return `POST ${mq("/switch")}` as Route; }, note: "Turn Off Queue, the question's own press, saves off (POST …/switch, confirm: true), proven as the accepted confirmation, and off as every other value is" } },
  },
  "merge-queue.squash": {
    save: (v: boolean, env) => ownSave(env, "project", "merge-queue.squash", v),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/run.ts squashes (the run's plan, over the target's project file as the queue reads it) → whether a branch merged locally lands as one commit",
          observe: async () => (await import("../../merge-queue/run")).squashes(await targetDef(), { entry: { approval: { by: "land-button", at: "", commit: "" } } as never }),
          expect: (v: boolean) => v,
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
      ],
    },
  },
  "merge-queue.delete-branches": {
    save: (v: boolean, env) => ownSave(env, "project", "merge-queue.delete-branches", v),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/worktree-retire.ts retireTree (the automatic cleanup's step for a landed branch's worktree) → whether the branch goes with its folder",
          observe: () => cleanedUp(),
          expect: (v: boolean) => ({ folder: "removed", branch: v ? "deleted" : "kept" }),
          opened: { none: "each cleanup reads the project file at the target's head as it removes a folder, and records the branch's fate before it starts: one done before the save is done" },
        },
        ONCE_MERGED,
      ],
    },
  },
  "merge-queue.scan": {
    // Its own save through the screen's own confirm (writeProject): one commit on the target.
    save: (v: string, env) => ownSave(env, "project", "merge-queue.scan", v),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/scan-level.ts scanLevelOf with names-step.ts scanPlanned (the run's plan, over the target's project file as the queue reads it) → the scan a landing runs before it pushes",
          observe: plannedScan,
          expect: scanWords,
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
      ],
    },
    parts: { save: { by: "save", get route() { return `POST ${mq("/settings")}` as Route; }, note: "Save to Project File: every value proven went through it" } },
  },
  "merge-queue.scan-here": {
    save: (v: string | null, env) => ownSave(env, "computer", "merge-queue.scan-here", v),
    // The project's own choice is secrets only, so this computer's is seen to win over it, and Clear Override to give it back.
    prepare: (env) => fresh(env, { ...BASE_DEF, merge: { ...BASE_DEF.merge, scan: "secrets-only" } }),
    values: [null],
    places: {
      "merge-queue": {
        seam: "server/merge-queue/scan-level.ts scanLevelOf with names-step.ts scanPlanned (this computer's choice over the project's, in the run's plan) → the scan a landing runs before it pushes",
        observe: plannedScan,
        expect: (v: string | null) => scanWords(v ?? "secrets-only"),
        opened: LANDING_OPENED,
      },
    },
    parts: {
      save: { by: "save", get route() { return `PUT ${mq("/scan")}` as Route; }, note: "Save on This Computer: every value but Clear Override's goes through it" },
      clear: { by: "value", value: null, get route() { return `DELETE ${mq("/scan/override")}` as Route; }, note: "Clear Override (DELETE …/scan/override): the project's own choice again, proven as the value null" },
    },
  },
  "merge-queue.push": {
    save: (v: boolean | null, env) => ownSave(env, "project", "merge-queue.push", v),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/names-step.ts scanPlanned (the run's plan, over the target's project file as the queue reads it) → whether a landing merged locally is scanned for the push it makes, or pushes nothing",
          observe: plannedScan,
          // Not set: it pushes, the project having an origin.
          expect: (v: boolean | null) => (v === false ? "none" : "names and secrets"),
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
        { pending: "a release's push of its tag: needs a release started", by: "server/merge-queue/release-git.ts" },
      ],
    },
  },
  "merge-queue.land-here": {
    save: (v: string | null, env) => ownSave(env, "computer", "merge-queue.land-here", v),
    // The project's own choice is to push the branch only, so this computer's is seen to win over it, and Clear Override to give it back.
    prepare: (env) => fresh(env, { ...BASE_DEF, merge: { ...BASE_DEF.merge, land: "push-branch" } }),
    values: [null],
    // The world's origin is a folder on this computer, on no host: a request strategy is refused where it's picked.
    refusedHere: (["github-pr", "gitlab-mr"] as const).map((value) => ({ value, error: /^\{"error":\{"code":"invalid-request","message":"How it lands wasn't saved: origin isn't on (GitHub|GitLab), so Sova can't open a (pull|merge) request there\./, why: "origin isn't on that host" })),
    places: {
      "merge-queue": {
        seam: "server/merge-queue/strategy.ts effectiveHow (this computer's choice over the target's project file, as the queue reads them at a run's start) → how a tested branch lands",
        observe: async () => (await import("../../merge-queue/strategy")).effectiveHow((await targetDef())?.merge?.land, await queueDir()).effective,
        expect: (v: string | null) => v ?? "push-branch",
        opened: LANDING_OPENED,
      },
    },
    parts: {
      save: { by: "save", get route() { return `PUT ${mq("/land-how")}` as Route; }, note: "This computer only's save: every value but Clear Override's goes through it" },
      clear: { by: "value", value: null, get route() { return `DELETE ${mq("/land-how/override")}` as Route; }, note: "Clear Override (DELETE …/land-how/override): the project's own choice again, proven as the value null" },
    },
  },
  "merge-queue.reuse": {
    save: (v: boolean, env) => ownSave(env, "project", "merge-queue.reuse", v),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/checks.ts freshOf with reuseEnvOf (what each check's process is told, run.ts runCheck, over the target's project file as the queue reads it) → whether a check may reuse passes from identical code",
          observe: async () => {
            const { freshOf, reuseEnvOf } = await import("../../merge-queue/checks");
            return reuseEnvOf(freshOf(await targetDef(), {}));
          },
          expect: (v: boolean) => (v === false ? { SOVA_FRESH: "1" } : { SOVA_REUSE_SAMPLE: "0.05" }),
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
      ],
    },
  },
  "merge-queue.review": {
    save: (v: boolean, env) => ownSave(env, "project", "merge-queue.review", v),
    // A review kit on the target: turning the review on names its folder (server/merge-queue/settings-edit.ts).
    prepare: async (env) => {
      await fresh(env);
      const w = await world!;
      const { sh } = await import("../../merge-queue/testing/queue-kit");
      if (!existsSync(join(w.repo.root, ".sova", "playbook-config", "review", "PLAYBOOK.md"))) {
        w.repo.commitOn(w.repo.root, { ".sova/playbook-config/review/PLAYBOOK.md": "---\ntitle: Review\n---\nReview the landing.\n" }, "A review kit");
        sh(w.repo.root, "push", "-q", "origin", w.repo.target);
        await verb(env, "merge.pause", { why: "proof" });
        await verb(env, "merge.resume");
      }
    },
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/queue.ts declared (the target's project file at its head, as a run starts with it) → the run's input, server/merge-queue/run.ts review: whether the landing starts its review step",
          observe: async () => {
            const w = await world!;
            const { mergeQueues } = await import("../../merge-queue/wire");
            return (await (await mergeQueues()!.get(w.repo.root)).declared()).review;
          },
          expect: (v: boolean) => v,
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
      ],
    },
  },
  "merge-queue.review-model": {
    save: (v: Pick, env) => ownSave(env, "computer", "merge-queue.review-model", v),
    prepare: (env) => fresh(env),
    values: MODEL_PICKS,
    places: {
      "merge-queue": {
        seam: "server/merge-queue/reviewer.ts reviewerModel (the review step's start, no kit model) → the model and effort the reviewer's chat runs on",
        observe: async (env) => runsOn(await queueChat(env, "review")),
        expect: opensOn,
        // A review already running keeps its reviewer's chat, on what it started on.
        opened: { take: async (env) => hold(await queueChat(env, "review")), observe: async (h) => runsOn(h as string) },
      },
    },
  },
  "merge-queue.thread-model": {
    save: (v: Pick, env) => ownSave(env, "computer", "merge-queue.thread-model", v),
    prepare: (env) => fresh(env),
    values: MODEL_PICKS,
    places: {
      "merge-queue": {
        seam: "server/merge-queue/thread.ts createChat with startingModel (a fresh merge thread) → the model and effort the merge thread runs on",
        observe: async (env) => runsOn(await queueChat(env, "thread")),
        expect: opensOn,
        // A thread already running keeps its model until it is replaced by a fresh one.
        opened: { take: async (env) => hold(await queueChat(env, "thread")), observe: async (h) => runsOn(h as string) },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

/** The project's setup chat as Settings shows it (GET /api/projects/<id>/setup), and where it works: its first record's folder. */
async function setupChat(env: ProofEnv): Promise<{ chat: string | null; inItsOwnWorktree?: boolean }> {
  const s = (await (await env.request(`/api/projects/${projectId}/setup`)).json()) as { chat: { title: string; path: string } | null };
  if (!s.chat) return { chat: null };
  const head = JSON.parse(readFileSync(s.chat.path, "utf8").split("\n")[0]!) as { cwd?: string };
  return { chat: s.chat.title, inItsOwnWorktree: /[/]\.worktrees[/]proj-setup-/.test(head.cwd ?? "") };
}
/** No setup chat open: one left by an earlier press is archived, as its chat's Archive does. */
async function noSetupChat(env: ProofEnv): Promise<void> {
  const s = (await (await env.request(`/api/projects/${projectId}/setup`)).json()) as { chat: { path: string } | null };
  if (s.chat) await env.request("/api/sessions/archive", json("POST", { path: s.chat.path, archived: true }));
}

export const MERGE_QUEUE_ACTIONS = {
  "merge-queue.setup-chat": {
    // Set Up with a Chat, on a host whose offered models don't include the playbook's: the model picked with it.
    press: (env) => env.request(`/api/projects/${projectId}/setup`, json("POST", { model: PROOF_PI_MODEL })),
    prepare: (env) => fresh(env),
    places: {
      "new-chats": {
        seam: "server/projects/setup-chat.ts (Set Up with a Chat, POST …/setup) → the project's setup chat, started in a worktree of its own",
        arrange: noSetupChat,
        observe: async (_h, env) => setupChat(env),
        before: { chat: null },
        after: { chat: "Setup · proj", inItsOwnWorktree: true },
      },
    },
    refusals: [{ what: "a start from a place that isn't one", send: (env) => env.request(`/api/projects/${projectId}/setup`, json("POST", { model: PROOF_PI_MODEL, from: "nowhere" })), error: "from is one of" }],
  },
  "merge-queue.save-project": {
    // The confirm group's Save to <target>: the staged changes, confirmed.
    press: (env) => pressSave(env),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": {
        seam: "server/merge-queue/settings-routes.ts POST …/settings (the queue's saveSettings) → the project file on the target's head, one commit more",
        arrange: async (env) => {
          await fresh(env);
          return (await world!).repo.head();
        },
        observe: async (h) => onTarget(h as string),
        before: { merge: BASE_DEF.merge, commits: 0 },
        after: { merge: { ...BASE_DEF.merge, ...SAVED_CHANGE }, commits: 1 },
      },
    },
    refusals: [
      { what: "a save not confirmed", send: (env) => pressSave(env, { changes: SAVED_CHANGE }), error: "a settings save lands one commit on the target: confirm it (confirm: true)" },
      { what: "a key the screen doesn't change", send: (env) => pressSave(env, { changes: { target: "main" }, confirm: true }), error: "can't be changed here (push, review, land, reuse, deleteBranches, squash, scan and each check's timeout, rerun and optional can)" },
      {
        what: "a save while the queue is off",
        send: async (env) => {
          await env.request(mq("/switch"), json("POST", { on: false }));
          const res = await pressSave(env);
          await env.request(mq("/switch"), json("POST", { on: true }));
          return res;
        },
        error: "The merge queue is off for this project: turn it on in Settings → Merge Queue first.",
      },
      {
        what: "a save while the project file has an uncommitted edit",
        send: async (env) => {
          const file = join((await world!).repo.root, ".sova", "project.json");
          writeFileSync(file, defText({ ...BASE_DEF, merge: { ...BASE_DEF.merge, reuse: false } }));
          const res = await pressSave(env);
          writeFileSync(file, defText(BASE_DEF));
          return res;
        },
        error: /^\{"error":\{"code":"dirty"/,
      },
    ],
    confirm: {
      seam: "src/lib/merge-queue-settings.ts saveConfirmWords (the confirm group's question for the change staged, from the settings the screen read) → Cancel, or Save to <target>",
      step: async (answer, env) => {
        const [{ saveConfirmWords, pushes }] = await Promise.all([import("../../../src/lib/merge-queue-settings")]);
        const s = (await (await env.request(mq("/settings"))).json()) as import("../../../shared/merge-queue-settings").MergeQueueSettings;
        // The screen shows the question it built, above Cancel and its press.
        const built = saveConfirmWords(SAVED_CHANGE, s, { running: false, pushesAfter: pushes(s, true) }).question;
        if (!answer) return { asked: built, sent: false, built };
        return { asked: built, sent: (await pressSave(env)).ok, built };
      },
    },
    parts: {
      commit: { by: "confirm", note: "Save to <target>, the confirm group's own press, sends the save: the accepted confirmation" },
      "when-it-finishes": { pending: "a save while a branch is being checked waits behind it: needs a run held open" },
      "open-pr": { pending: "a hosted project's save opens a pull request: needs a host stand-in" },
      "open-mr": { pending: "a hosted project's save opens a merge request: needs a host stand-in" },
      "push-branch": { pending: "a project that lands by pushing its branch pushes the settings change as a branch: next" },
      "cancel-waiting": { pending: "Cancel Save drops a waiting save: needs a run held open" },
    },
  },
} satisfies Record<string, ActionBinding>;
