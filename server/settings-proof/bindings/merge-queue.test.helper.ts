/**
 * Settings → Merge Queue, proven (shared/settings/merge-queue.ts) on one served Git project with an origin: the server's
 * own queue (server/merge-queue/wire.ts startMergeQueue, as server/index.ts starts it) and its real runs, on a project
 * whose definition declares no checks, so a landing runs only Git (merge copy, merge, docs, the private names and
 * secrets scan, the push) in this process. Each value is saved as its control saves it: the project file's through its
 * own confirm (Save to <target>: POST …/settings {changes, confirm: true}) or its own Save to Project File (PUT …/scan,
 * where "project"), which commit it to the target; this computer's through its row's route. The place is the next
 * landing, Landed as the page lands a branch (POST /api/project-services/merge.add): what it did to the target, its
 * commits and its run's steps. Product modules are imported when a place first acts, after the test file set the
 * scratch agent dir. Test code only.
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ActionBinding, ProofEnv, Route, SettingBinding } from "../engine.test.helper";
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
}
let world: Promise<World> | null = null;
/** The project's id once the world is made, for the routes the parts name. */
let projectId = "<project>";
const mq = (tail: string) => `/api/merge-queue/projects/${projectId}${tail}`;

/**
 * The world, made once per test file: a Git project with an origin (its target pushed), its private names answered
 * (none), registered on the Projects list, and the server's queues started on this scratch state. pi's default model is
 * the proof's own, so "same as new chats" opens on a known model. Its folder and key are what the stores need.
 */
export async function mergeQueueWorld(env: ProofEnv): Promise<Partial<StoreFiles>> {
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
    return { repo, id };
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
  writeFileSync(file, defText(def));
  if (sh(w.repo.root, "status", "--porcelain", "--", ".sova/project.json")) w.repo.commitOn(w.repo.root, {}, "Proof: the project file as the setting starts");
  sh(w.repo.root, "push", "-q", "origin", w.repo.target);
  await env.request(mq("/switch"), json("POST", { on: true }));
  // A commit made outside the queue pauses it until it is resumed, as the operator resumes it.
  await verb(env, "merge.resume");
  await env.request(mq("/land-how/override"), { method: "DELETE" });
  await env.request(mq("/scan/override"), { method: "DELETE" });
  await env.request(mq("/models"), json("PUT", { review: null, thread: null }));
}

/** What a landing did, as the target, its commits and its run show it. */
export interface Landing {
  /** The entry's state once it settled; or the Land press's refusal. */
  state: string;
  /** Landed as one commit (the target's new commit has one parent). */
  oneCommit?: boolean;
  /** The run's private names and secrets scan: what it matched, or none run. */
  scan?: "names and secrets" | "secrets only" | "none";
  /** The target pushed to origin after the landing. */
  pushed?: boolean;
}

let landings = 0;
const SETTLED = ["landed", "cancelled", "needs-fix", "pushed", "closed", "requested", "behaviour-differs", "review-flagged", "unattributed", "drafts-changed", "request-review", "needs-user"];
/** A branch of two commits, Landed as the page lands one, and what its landing did. */
async function landing(env: ProofEnv): Promise<Landing> {
  return (await landed(env)).landing;
}
/** As `landing`, with the branch and its worktree. */
async function landed(env: ProofEnv): Promise<{ landing: Landing; branch: string; path: string }> {
  const w = await world!;
  const [{ sh, until }, { mergeQueues }, { SCAN_STEP_ID }] = await Promise.all([import("../../merge-queue/testing/queue-kit"), import("../../merge-queue/wire"), import("../../merge-queue/names-step")]);
  const n = ++landings;
  const branch = `proof/landing-${n}`;
  const wt = w.repo.branch(branch, { [`landing-${n}.txt`]: "one\n" });
  w.repo.commitOn(wt.path, { [`landing-${n}-more.txt`]: "two\n" }, "And more");
  const res = await verb(env, "merge.add", { branch, commit: w.repo.head(branch) });
  const out = (await res.json()) as { merge?: { entry?: { id: string } }; error?: { message: string } };
  if (!out.merge?.entry) return { landing: { state: `refused: ${out.error?.message ?? res.status}` }, branch, path: wt.path };
  const id = out.merge.entry.id;
  const q = await mergeQueues()!.get(w.repo.root);
  const e = await until(() => {
    const x = q.entry(id);
    return x && SETTLED.includes(x.state) && x.landed?.pushed !== "pending" ? x : null;
  }, `${branch} settled`);
  const run = e.run ? q.store.readRun(e.run) : null;
  const scan = run?.steps.find((s) => s.id === SCAN_STEP_ID);
  const tip = e.landed?.sha;
  const landing: Landing = {
    state: e.state,
    ...(tip ? { oneCommit: sh(w.repo.root, "rev-list", "--parents", "-n", "1", tip).split(" ").length === 2 } : {}),
    scan: !scan ? "none" : /: private names and secrets,/.test(scan.why ?? "") ? "names and secrets" : /: secrets \(/.test(scan.why ?? "") ? "secrets only" : (scan.why as never),
    ...(tip ? { pushed: sh(w.repo.root, "ls-remote", "origin", `refs/heads/${w.repo.target}`).startsWith(tip) } : {}),
  };
  return { landing, branch, path: wt.path };
}

/**
 * A landed branch's worktree, cleaned up as the automatic cleanup pass cleans one (worktree-retire.ts retirePass calls
 * retireTree for each tree it finds done, at its head), once a brand-new folder's grace is past: whether its folder went,
 * and its branch with it.
 */
async function cleanedUp(env: ProofEnv): Promise<{ folder: string; branch: string }> {
  const w = await world!;
  const { landing: l, branch, path } = await landed(env);
  if (l.state !== "landed") throw new Error(`the branch didn't land: ${l.state}`);
  const [{ retireTree, realRetireDeps, NEW_TREE_GRACE_MS }, { sh }] = await Promise.all([import("../../worktree-retire"), import("../../merge-queue/testing/queue-kit")]);
  const later = Date.now() + NEW_TREE_GRACE_MS + 60_000;
  const out = await retireTree({ ...realRetireDeps(), now: () => later }, w.repo.root, path, { expectHead: sh(path, "rev-parse", "HEAD") });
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
const pressSave = (env: ProofEnv, body: Record<string, unknown> = { changes: SAVED_CHANGE, confirm: true }) => env.request(mq("/settings"), json("POST", body));

export const MERGE_QUEUE_BINDINGS = {
  "merge-queue.on": {
    // The switch as the page sends it; turning it off with work in line asks first (the confirmation below).
    save: (v: boolean, env) => env.request(mq("/switch"), json("POST", { on: v })),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/served.ts ServedRule isOff (the Land press, merge.add, gated by it) → whether a branch Landed now lands",
          observe: async (env) => (await landing(env)).state,
          expect: (v: boolean) => (v ? "landed" : "refused: The merge queue is off for this project: turn it on in Settings → Merge Queue first."),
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
        const branch = `proof/in-line-${++landings}`;
        w.repo.branch(branch, { [`in-line-${landings}.txt`]: "one\n" });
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
    parts: { "turn-off": { by: "value", value: false, note: "Turn Off Queue, the question's own press, saves off (POST …/switch, confirm: true), proven as the accepted confirmation, and off as every other value is" } },
  },
  "merge-queue.squash": {
    save: saveProject("squash"),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/run.ts squashes (the landing's run lands it, from the target's project file) → whether a branch of two commits lands as one",
          observe: async (env) => (({ state, oneCommit }) => ({ state, oneCommit }))(await landing(env)),
          expect: (v: boolean) => ({ state: "landed", oneCommit: v }),
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
      ],
    },
  },
  "merge-queue.delete-branches": {
    save: saveProject("deleteBranches"),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/worktree-retire.ts retireTree (the automatic cleanup's step for a landed branch's worktree) → whether the branch goes with its folder",
          observe: cleanedUp,
          expect: (v: boolean) => ({ folder: "removed", branch: v ? "deleted" : "kept" }),
          opened: { none: "each cleanup reads the project file at the target's head as it removes a folder, and records the branch's fate before it starts: one done before the save is done" },
        },
        ONCE_MERGED,
      ],
    },
  },
  "merge-queue.scan": {
    // Its own Save to Project File: one commit on the target.
    save: (v: string, env) => env.request(mq("/scan"), json("PUT", { level: v, where: "project" })),
    prepare: (env) => fresh(env),
    places: {
      "merge-queue": [
        {
          seam: "server/merge-queue/scan-level.ts scanLevelOf (the queue's run start) → the landing's private names and secrets scan, and whether it pushes",
          observe: async (env) => (({ scan, pushed }) => ({ scan, pushed }))(await landing(env)),
          expect: (v: string) => ({ scan: v === "names-and-secrets" ? "names and secrets" : v === "secrets-only" ? "secrets only" : "none", pushed: true }),
          opened: LANDING_OPENED,
        },
        ONCE_MERGED,
      ],
    },
    parts: { save: { by: "save", get route() { return `PUT ${mq("/scan")}` as Route; }, note: "Save to Project File: every value proven went through it" } },
  },
  "merge-queue.review-model": {
    save: saveModel("review"),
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
    save: saveModel("thread"),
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

export const MERGE_QUEUE_ACTIONS = {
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
    confirm: { pending: "its question (what will be saved, where, and when it applies) is built in the component: move it into src/lib to prove it" },
    parts: {
      commit: { by: "press", get route() { return `POST ${mq("/settings")}` as Route; }, note: "Save to <target> in the confirm group sends the save" },
      "when-it-finishes": { pending: "a save while a branch is being checked waits behind it: needs a run held open" },
      "open-pr": { pending: "a hosted project's save opens a pull request: needs a host stand-in" },
      "open-mr": { pending: "a hosted project's save opens a merge request: needs a host stand-in" },
      "push-branch": { pending: "a project that lands by pushing its branch pushes the settings change as a branch: next" },
      "cancel-waiting": { pending: "Cancel Save drops a waiting save: needs a run held open" },
    },
  },
} satisfies Record<string, ActionBinding>;
