/**
 * The project contract (§app/project-services): `.sova/project.json`, its strict parse, the
 * template language, and the one result shape every verb answers. Pure: no imports, no fs, so the
 * server, the CLI and a later web page read it alike (the owner's read point mergeDefInForce takes
 * node's fs and path from process.getBuiltinModule at call time, so the browser bundle stays free of
 * them). Never in shared/protocol.ts.
 */

// ---- verbs, codes, exit classes (§app.project-services/result) ---------------------------------

export const VERBS = ["create", "up", "down", "apply", "status", "logs", "reset", "teardown", "doctor", "conform", "test", "share", "revoke"] as const;
export type Verb = (typeof VERBS)[number];
/** The deploy verbs (§app.project-services/deploy): a target of the definition's `deploy`, never an instance. */
export const DEPLOY_VERBS = ["deploy.check", "deploy.plan", "deploy.run", "deploy.status", "deploy.logs", "deploy.rollback", "deploy.request"] as const;
export type DeployVerb = (typeof DEPLOY_VERBS)[number];
/** The merge queue's verbs (shared/merge-queue.ts): a project's queue, its entries and runs, never an instance. */
export const MERGE_VERBS = ["merge.status", "merge.logs", "merge.add", "merge.cancel", "merge.pause", "merge.resume", "merge.note", "merge.extend", "merge.resolve", "merge.answer", "merge.review", "merge.retry", "merge.setup", "merge.ask", "merge.reply", "merge.fresh", "merge.clear", "merge.hold", "merge.try", "merge.restart", "merge.live", "merge.test", "merge.names", "merge.rule", "merge.respond", "merge.stop-try", "merge.events", "merge.history", "merge.add-set"] as const;
export type MergeVerb = (typeof MERGE_VERBS)[number];
/** The merge verbs that change nothing. */
export const MERGE_READ_VERBS: readonly MergeVerb[] = ["merge.status", "merge.logs", "merge.live", "merge.events", "merge.history"];
/** The release verbs (shared/release.ts): a project's release in progress and its history, never an instance. */
export const RELEASE_VERBS = ["release.status", "release.logs", "release.request", "release.start", "release.step", "release.notes", "release.continue", "release.retry", "release.publish", "release.abandon", "release.withdraw", "release.note"] as const;
export type ReleaseVerb = (typeof RELEASE_VERBS)[number];
/** The release verbs that change nothing. */
export const RELEASE_READ_VERBS: readonly ReleaseVerb[] = ["release.status", "release.logs"];
/** The release verbs only the project's release chat calls, through its own tool; never from the operator's route. */
export const RELEASE_THREAD_VERBS: readonly ReleaseVerb[] = ["release.step", "release.notes"];
export type AnyVerb = Verb | DeployVerb | MergeVerb | ReleaseVerb;
export const isDeployVerb = (v: unknown): v is DeployVerb => (DEPLOY_VERBS as readonly unknown[]).includes(v);
export const isMergeVerb = (v: unknown): v is MergeVerb => (MERGE_VERBS as readonly unknown[]).includes(v);
export const isReleaseVerb = (v: unknown): v is ReleaseVerb => (RELEASE_VERBS as readonly unknown[]).includes(v);
export const isVerb = (v: unknown): v is AnyVerb => (VERBS as readonly unknown[]).includes(v) || isDeployVerb(v) || isMergeVerb(v) || isReleaseVerb(v);
/** Verbs that change nothing and take no lock. */
export const READ_VERBS: readonly Verb[] = ["status", "logs", "doctor"];
/** The deploy verbs anyone with the project in scope may call: they read (§app.project-services/deploy-callers). */
export const DEPLOY_READ_VERBS: readonly DeployVerb[] = ["deploy.status", "deploy.logs", "deploy.check"];

// ---- a verb's params (§app.project-commands/verb-params) ------------------------------------------

/** A verb param's type on the command line (`list`: comma-separated there, an array on the wire); the tools' schema type follows from it. */
/** `map`: an object of strings by name (the tools only, never the command line). */
export type VerbParamType = "string" | "path" | "integer" | "boolean" | "list" | "map";

/**
 * One param a verb's request body may carry, written once for every caller: the agents' tools
 * (server/project-services/tools.ts) and the command catalogue's `project.verb.*` entries
 * (shared/commands/projects.ts), the operator's command line.
 */
export interface VerbParam {
  /** The body key the engine reads. */
  wire: string;
  type: VerbParamType;
  /** On the tools `project_verbs` and `sova_project_verbs`: its name there, what the model is told, and its bounds. Absent: not on the tools. */
  tool?: {
    name: string;
    description: string;
    /** What the Overseers' tool says instead, when it differs. */
    overseerDescription?: string;
    minimum?: number;
    maximum?: number;
    maxItems?: number;
  };
  /** On the command line: its flag and description, and its default for a deploy verb. Absent: not there. */
  cli?: { flag: string; description: string; deployDefault?: string };
  /** Only the merge verbs take it: on the merge thread's tool, never the generic project tools. */
  mergeOnly?: true;
  /** Only the release verbs take it: on the release chat's tool, never the generic project tools. */
  releaseOnly?: true;
}

export const VERB_PARAMS: readonly VerbParam[] = [
  { wire: "project", type: "path", tool: { name: "project", description: "The project: an absolute path inside it (default: this session's project)." }, cli: { flag: "project", description: "The project's root", deployDefault: "." } },
  { wire: "instance", type: "string", tool: { name: "instance", description: "An instance id (from status)." }, cli: { flag: "instance", description: "An instance id" } },
  { wire: "checkout", type: "path", tool: { name: "checkout", description: "create/up: an existing worktree (absolute path) to run as an instance." }, cli: { flag: "checkout", description: "A checkout's path" } },
  { wire: "branch", type: "string", tool: { name: "branch", description: "create/up: a branch; Sova adds a worktree for it (new branches start at `from`). merge.try: the branch whose head to dry-run (default your own); merge.stop-try stops the dry run it started (by its run)." }, cli: { flag: "branch", description: "A branch name" } },
  { wire: "from", type: "string", tool: { name: "from", description: "create/up with a new branch: the commit it starts at (default the main checkout's HEAD)." }, cli: { flag: "from", description: "The ref a new branch starts from" } },
  { wire: "slot", type: "integer", cli: { flag: "slot", description: "A slot number" } },
  { wire: "services", type: "list", tool: { name: "services", description: "up/down/apply/logs: only these services." }, cli: { flag: "services", description: "Service names, comma-separated" } },
  { wire: "restart", type: "boolean", tool: { name: "restart", description: "apply: restart instead of each service's reload." }, cli: { flag: "restart", description: "Restart what runs" } },
  { wire: "lines", type: "integer", tool: { name: "lines", description: "logs: how many lines (default 100).", minimum: 1, maximum: 500 }, cli: { flag: "lines", description: "How many log lines" } },
  { wire: "keepData", type: "boolean", tool: { name: "keep_data", description: "teardown: keep the data resources." }, cli: { flag: "keep-data", description: "Keep the instance's data" } },
  { wire: "resources", type: "list", tool: { name: "resources", description: "reset: only these data resources." }, cli: { flag: "resources", description: "Resource names, comma-separated" } },
  { wire: "ref", type: "string", tool: { name: "ref", description: "conform: the branch or commit whose definition to prove (default the main checkout's HEAD)." }, cli: { flag: "ref", description: "A git ref" } },
  { wire: "select", type: "list", tool: { name: "select", description: "test: selectors appended to the project's test command (files, namespaces, test names); none runs the whole suite. merge.extend: part of a pick: the selectors the picked check runs with (a slow test group, files, tours: the pick's select); a pick of a check that declares needsSelect is refused without one.", maxItems: 50 }, cli: { flag: "select", description: "Test selectors, comma-separated" } },
  { wire: "endpoint", type: "string", tool: { name: "endpoint", description: 'share/revoke: the endpoint, "<service>.<port>", one of the definition\'s share.endpoints.' }, cli: { flag: "endpoint", description: "A service endpoint, service.port" } },
  { wire: "days", type: "integer", tool: { name: "days", description: "share: how many days the link lasts (default 1, at most 7 or the definition's share.maxDays).", minimum: 1, maximum: 7 }, cli: { flag: "days", description: "How many days a share link lasts" } },
  { wire: "link", type: "string", tool: { name: "link", description: "revoke: one share link, by its id (pv_…)." }, cli: { flag: "link", description: "A share link id" } },
  { wire: "target", type: "string", tool: { name: "target", description: "deploy.*: the deploy target, by name (deploy.status lists them)." }, cli: { flag: "target", description: "A deploy target" } },
  { wire: "commit", type: "string", tool: { name: "commit", description: "deploy.plan/deploy.request: the commit to ship (default the target branch's tip); merge.try: the commit to dry-run." }, cli: { flag: "commit", description: "A commit" } },
  { wire: "plan", type: "string", tool: { name: "plan", description: "deploy.run: a plan's id (pl_…); only the operator runs one." }, cli: { flag: "plan", description: "A plan id" } },
  { wire: "deploy", type: "string", tool: { name: "deploy", description: "deploy.logs: one deploy, by its id (dp_…; default the target's latest)." }, cli: { flag: "deploy", description: "A deploy id" } },
  {
    wire: "why",
    type: "string",
    tool: {
      name: "why",
      description: "deploy.request (and onboard): why, one line for the operator.",
      overseerDescription: "onboard: why the playbook runs now; deploy.request: why to ship now (one line, for the operator).",
    },
    cli: { flag: "why", description: "Why" },
  },
  // The merge verbs' own keys (shared/merge-queue.ts). On no generic tool: the merge thread's tool lists them.
  { wire: "entry", type: "string", mergeOnly: true, tool: { name: "entry", description: "merge.*: a queue entry, by its id (mq_…; merge.status lists them)." }, cli: { flag: "entry", description: "A merge queue entry id" } },
  { wire: "run", type: "string", mergeOnly: true, tool: { name: "run", description: "merge.logs/merge.review: a run, by its id (mr_…)." }, cli: { flag: "run", description: "A merge run id" } },
  { wire: "before", type: "integer", mergeOnly: true, tool: { name: "before", description: "merge.events: only events older than this seq (page back: the previous page's last seq).", minimum: 1 }, cli: { flag: "before", description: "merge.events: events older than this seq" } },
  { wire: "since", type: "string", mergeOnly: true, tool: { name: "since", description: "merge.history: the period's start, an ISO date (2026-12-01) or date-time (default 30 days before until)." }, cli: { flag: "since", description: "merge.history: the period's start (ISO date)" } },
  { wire: "until", type: "string", mergeOnly: true, tool: { name: "until", description: "merge.history: the period's end, an ISO date or date-time, not included (default now)." }, cli: { flag: "until", description: "merge.history: the period's end (ISO date)" } },
  { wire: "step", type: "string", mergeOnly: true, tool: { name: "step", description: "merge.logs: one step of the run, by its id (default every step's tail)." }, cli: { flag: "step", description: "A run step id" } },
  { wire: "note", type: "string", mergeOnly: true, tool: { name: "note", description: "merge.note (and every merge verb the merge thread calls): the entry's note, short free text shown on its row (at most 300 characters; empty clears it)." }, cli: { flag: "note", description: "A note on the entry" } },
  { wire: "withoutSpecs", type: "boolean", mergeOnly: true, cli: { flag: "without-specs", description: "Land without its spec drafts" } },
  { wire: "withoutReview", type: "boolean", mergeOnly: true, cli: { flag: "without-review", description: "Land without the review step" } },
  { wire: "strict", type: "boolean", mergeOnly: true, cli: { flag: "strict", description: "merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it)" } },
  // merge.add-set (Land All in the Worktrees box): the user's own click only, on no agent's tool.
  { wire: "checkouts", type: "list", mergeOnly: true, cli: { flag: "checkouts", description: "merge.add-set: the worktrees to land, comma-separated, in the order they land" } },
  { wire: "commits", type: "list", mergeOnly: true, cli: { flag: "commits", description: "merge.add-set: the commit each worktree lands at, in the same order (default each head)" } },
  { wire: "chat", type: "string", mergeOnly: true, cli: { flag: "chat", description: "The chat the approval was given in" } },
  { wire: "via", type: "string", mergeOnly: true, cli: { flag: "via", description: "merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed \"open a PR\")" } },
  { wire: "checks", type: "list", mergeOnly: true, tool: { name: "checks", description: "merge.extend {entry, checks, why, select}: check ids from the project's merge section to add to this entry's run (never removes one); send each pick's select with it; merge.try: release check ids to run although unchanged." }, cli: { flag: "checks", description: "Check ids, comma-separated" } },
  { wire: "verdict", type: "string", mergeOnly: true, tool: { name: "verdict", description: "merge.resolve: no-behaviour-change (contents: the merged files) | chat-fixes (the branch's chat fixes it; your diagnosis in proposal; no contents) | needs-user (the user decides; question in text, choices; no contents); merge.review: ok | notes | blocking." }, cli: { flag: "verdict", description: "A verdict" } },
  { wire: "files", type: "list", mergeOnly: true, tool: { name: "files", description: "merge.resolve: the conflicted files the judgement covers." }, cli: { flag: "files", description: "Files, comma-separated" } },
  { wire: "ours", type: "string", mergeOnly: true, tool: { name: "ours", description: "merge.resolve: what the target's side does, in plain words." }, cli: { flag: "ours", description: "The target's side, in plain words" } },
  { wire: "theirs", type: "string", mergeOnly: true, tool: { name: "theirs", description: "merge.resolve: what the branch's side does, in plain words." }, cli: { flag: "theirs", description: "The branch's side, in plain words" } },
  { wire: "proposal", type: "string", mergeOnly: true, tool: { name: "proposal", description: "merge.resolve: what the resolution does, in plain words." }, cli: { flag: "proposal", description: "The proposed resolution, in plain words" } },
  {
    wire: "answer",
    type: "string",
    mergeOnly: true,
    tool: { name: "answer", description: "merge.respond (the branch's chat, answering a merge queue request by its id): fixed | needs-you | cant." },
    cli: { flag: "answer", description: "merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant" },
  },
  { wire: "request", type: "string", mergeOnly: true, tool: { name: "request", description: "merge.respond / merge.rule: a merge queue request, by its id (rq_…, in the merge queue's note)." }, cli: { flag: "request", description: "A merge queue request id" } },
  { wire: "drafts", type: "boolean", mergeOnly: true, tool: { name: "drafts", description: "merge.respond with fixed: you changed the branch's spec drafts (that needs no commit)." }, cli: { flag: "drafts", description: "merge.respond: the fix changed spec drafts" } },
  {
    wire: "ruling",
    type: "string",
    mergeOnly: true,
    tool: {
      name: "ruling",
      description:
        "merge.rule (the merge thread's): chat-fixes (text: your diagnosis, sent to the branch's chat) | try-again (back in line; after a chat's Can't, text: the other approach, once) | check-again (after a chat's Can't that nothing on the branch needs fixing, text: why you agree: back in line as it is, counting one try) | needs-user (text: the question, choices: its options; only for what is the user's) | checked | beyond (a chat's fix, by its request: only what was asked, or text: what more it changes).",
    },
    cli: { flag: "ruling", description: "merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond" },
  },
  { wire: "choices", type: "list", mergeOnly: true, tool: { name: "choices", description: "merge.rule / merge.resolve with needs-user, merge.respond with needs-you: the options for the user, short, at most 4 (each fills the chat's message box when picked)." }, cli: { flag: "choices", description: "Choices, comma-separated" } },
  { wire: "command", type: "string", mergeOnly: true, cli: { flag: "command", description: "merge.setup: the project's one test command" } },
  { wire: "commands", type: "list", mergeOnly: true, cli: { flag: "commands", description: "merge.setup: its checks, each \"Label: command\", comma-separated" } },
  { wire: "none", type: "boolean", mergeOnly: true, cli: { flag: "none", description: "merge.setup: the project has no automated tests" } },
  { wire: "takesMin", type: "integer", mergeOnly: true, cli: { flag: "takes-min", description: "merge.setup: about how many minutes the tests take" } },
  { wire: "requires", type: "list", mergeOnly: true, cli: { flag: "requires", description: "merge.setup: services that must start first, comma-separated" } },
  { wire: "dryRun", type: "boolean", mergeOnly: true, cli: { flag: "dry-run", description: "merge.setup: run the checks on the target in the merge copy, saving nothing" } },
  { wire: "text", type: "string", mergeOnly: true, tool: { name: "text", description: "merge.review: the reviewer's notes, short; merge.ask: the merge thread's question for the user; merge.reply: the user's answer, in their words; merge.respond: what you changed (fixed), the question for your user (needs-you) or why you can't (cant); release.notes: the release notes, in full." }, cli: { flag: "text", description: "Text" } },
  { wire: "action", type: "string", mergeOnly: true, tool: { name: "action", description: "merge.hold (the merge thread's): set | clear. set holds every new run for 5 minutes (set again renews it); a run already checking goes on." }, cli: { flag: "action", description: "merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches)" } },
  // The user's own click only (merge.answer allow, merge.names allow): on no agent's tool.
  { wire: "matches", type: "list", mergeOnly: true, cli: { flag: "matches", description: "merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown)" } },
  { wire: "ask", type: "string", mergeOnly: true, tool: { name: "ask", description: "merge.reply (the user's page only): the merge thread's question the user answers, by its id (ak_…)." }, cli: { flag: "ask", description: "A merge thread question id" } },
  { wire: "contents", type: "map", mergeOnly: true, tool: { name: "contents", description: "merge.resolve, verdict no-behaviour-change only: each conflicted file's merged text, by its path in the repository; Sova merges the approved commit in the entry's scratch copy, writes these files and commits the resolution there. chat-fixes and needs-user carry none." } },
  // The release verbs' own keys (shared/release.ts). On no generic tool: the release chat's tool lists them.
  { wire: "release", type: "string", releaseOnly: true, tool: { name: "release", description: "release.*: a release, by its id (rl_…; default the open one)." }, cli: { flag: "release", description: "A release id" } },
  { wire: "state", type: "string", releaseOnly: true, tool: { name: "state", description: "release.step: running | done | failed | skipped | held." }, cli: { flag: "state", description: "A step's state" } },
  { wire: "summary", type: "string", releaseOnly: true, tool: { name: "summary", description: "release.step: the step's result in one line (at most 300 characters)." }, cli: { flag: "summary", description: "A step's one-line summary" } },
  { wire: "detail", type: "string", releaseOnly: true, tool: { name: "detail", description: "release.step: what the step did, in full (optional)." }, cli: { flag: "detail", description: "A step's detail" } },
  {
    wire: "facts",
    type: "list",
    releaseOnly: true,
    tool: { name: "facts", description: "release.step: facts Sova checks, each key=value: version, commit, branch, url, artifact (a path), sha256, size.", maxItems: 10 },
    cli: { flag: "facts", description: "A step's facts, key=value, comma-separated" },
  },
  { wire: "tag", type: "string", releaseOnly: true, tool: { name: "tag", description: "release.withdraw: the published release, by its numbered tag (instead of its id)." }, cli: { flag: "tag", description: "A release's numbered tag" } },
  { wire: "overrideTests", type: "string", cli: { flag: "override-tests", description: "Why the tests are overridden" } },
  { wire: "overrideDirty", type: "string", cli: { flag: "override-dirty", description: "Why a dirty tree is overridden" } },
  { wire: "confirm", type: "boolean", cli: { flag: "confirm", description: "The operator's confirm" } },
  { wire: "dismiss", type: "boolean", cli: { flag: "dismiss", description: "Dismiss the request" } },
];

/** The flags each kind of verb takes on the command line, in the order they are listed there. */
export const VERB_FLAGS: { readonly instance: readonly string[]; readonly deploy: readonly string[]; readonly merge: readonly string[]; readonly release: readonly string[] } = {
  release: ["project", "release", "tag", "step", "state", "summary", "detail", "facts", "text", "commit", "why", "lines", "confirm", "dismiss"],
  instance: ["project", "instance", "checkout", "branch", "from", "slot", "services", "restart", "lines", "keep-data", "resources", "ref", "select", "endpoint", "days", "link", "confirm"],
  deploy: ["project", "target", "commit", "ref", "plan", "deploy", "why", "lines", "override-tests", "override-dirty", "confirm", "dismiss"],
  merge: ["project", "branch", "checkout", "commit", "entry", "run", "step", "lines", "before", "since", "until", "note", "without-specs", "without-review", "strict", "checkouts", "commits", "chat", "via", "checks", "select", "why", "verdict", "files", "ours", "theirs", "proposal", "answer", "text", "command", "commands", "none", "takes-min", "requires", "dry-run", "ask", "action", "request", "drafts", "ruling", "choices", "matches"],
};

export const ERROR_CODES = [
  "not-found",
  "invalid-request",
  "invalid-definition",
  "not-conformant",
  "cap-reached",
  "slots-blocked",
  "port-held",
  "not-ready",
  "start-failed",
  "hook-failed",
  "tests-failed",
  "dirty-worktree",
  "busy",
  "unsupported",
  "refused-slot0",
  "share-denied",
  "forbidden",
  "needs-confirm",
  "deploy-refused",
  "needs-override",
  "deploy-failed",
  "verify-failed",
  "release-refused",
  "refused-archived",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export type ExitClass = 0 | 1 | 2 | 3 | 4;
const EXIT: Record<ErrorCode, ExitClass> = {
  "not-ready": 1,
  "start-failed": 1,
  "hook-failed": 1,
  "tests-failed": 1,
  "deploy-failed": 1,
  "verify-failed": 1,
  "not-conformant": 2,
  "cap-reached": 2,
  "slots-blocked": 2,
  "port-held": 2,
  "dirty-worktree": 2,
  unsupported: 2,
  "refused-slot0": 2,
  "share-denied": 2,
  forbidden: 2,
  "needs-confirm": 2,
  "deploy-refused": 2,
  "release-refused": 2,
  "refused-archived": 2,
  "needs-override": 2,
  "invalid-request": 3,
  "invalid-definition": 3,
  "not-found": 3,
  busy: 4,
};
/** The CLI's exit code for a result: 0 unless it carries an error. */
export const exitOf = (r: { error?: { code: ErrorCode } | undefined }): ExitClass => (r.error ? EXIT[r.error.code] : 0);
/** The route's HTTP status for a result. */
export function httpStatusOf(r: { error?: { code: ErrorCode } | undefined }): number {
  if (!r.error) return 200;
  if (r.error.code === "not-found") return 404;
  return ({ 0: 200, 1: 502, 2: 409, 3: 400, 4: 423 } as const)[EXIT[r.error.code]];
}

// ---- the declaration (§app.project-services/contract) ------------------------------------------

export type Argv = string[];
export type PortDecl = { base: number; stride: number } | { fixed: number };
export type ReadyDecl = { tcp: string; timeout: number } | { http: string; path: string; timeout: number };
export type ReloadDecl = "restart" | "none" | { signal: "HUP" | "USR1" | "USR2" | "INT" | "TERM" } | { cmd: Argv };
export interface StepDecl {
  id: string;
  run: Argv;
  inputs: string[];
  timeout: number;
}
export interface ServiceDecl {
  name: string;
  /** Exactly one of `cmd` and `static`. */
  cmd?: Argv;
  static?: string;
  cwd: string;
  env: Record<string, string>;
  ports: Record<string, PortDecl>;
  requires: string[];
  ready?: ReadyDecl;
  reload: ReloadDecl;
  build?: Omit<StepDecl, "id">;
  scope: "checkout" | "shared";
  container?: { name: string; engine: "docker" | "podman" };
  /** `on-demand`: `up` leaves it stopped unless named or required (§app.project-services/up). */
  start: "up" | "on-demand";
  /** How a builder uses it (a template, no `${host.…}`), for the instance note; outside the hash. */
  about?: string;
  /** How it is isolated and why: a record for the reader, never applied; outside the hash. */
  isolation?: IsolationDecl;
  /** In slot 0, this systemd unit Sova did not start, on these fixed ports (§app.project-services/adopt); inside the hash. */
  adopt?: AdoptDecl;
  /** `reload`: apply it on the main checkout's copy whenever main's HEAD moves, while it runs there (§app.project-services/on-merge); inside the hash. */
  onMerge?: "reload";
}
/** `unit` a whole `.service` name, never Sova's own; `ports` every port of the service, fixed. */
export interface AdoptDecl {
  unit: string;
  ports: Record<string, number>;
}
export const ISOLATION_METHODS = ["ports", "names", "process", "container", "netns", "shared"] as const;
export interface IsolationDecl {
  method: (typeof ISOLATION_METHODS)[number];
  why: string;
}
/** The project's test command (§app.project-services/test). */
export interface TestDecl {
  run: Argv;
  requires: string[];
  timeout: number;
  /** A small selection, green on the main checkout, that conformance runs. */
  smoke: string[];
}
/** `sensitive`: its copies hold data derived from production, so no instance holding it is ever shared; inside the hash. */
export type DataDecl =
  | { name: string; kind: "dir"; path?: string; from: string; sensitive?: true }
  | { name: string; kind: "hook"; provision: Argv; deprovision: Argv; timeout: number; sensitive?: true };
export interface ProjectDef {
  version: 1;
  slots: { cap: number };
  host: string[];
  setup: StepDecl[];
  /** In declaration order. */
  data: DataDecl[];
  /** In declaration order. */
  services: ServiceDecl[];
  hooks: { probe?: { run: Argv; timeout: number } };
  test?: TestDecl;
  /** What a running copy may share (§app.project-services/share); absent: nothing. Inside the hash. */
  share?: ShareDecl;
  /** The entry point: where a person opens the app. Exposes nothing, so outside the hash. */
  open?: OpenDecl;
  /** How it ships (§app.project-services/deploy): outside the definition's hash, under its own (deployHash). */
  deploy?: DeployDecl;
  /** The checkout files the definition was written from; their change at HEAD is drift. Outside the hash. */
  sources?: string[];
  /** How the merge queue lands branches (its checks): outside the definition's hash. */
  merge?: MergeDecl;
  /** How the project releases (shared/release.ts): absent means releases are not set up. Outside the definition's hash. */
  release?: ReleaseDecl;
}

/** How a reported version is checked: `semver` X.Y.Z (with an optional -pre), `calver` YYYY.MM[.DD][.N], `none` any tag-safe word. */
export const RELEASE_SCHEMES = ["semver", "calver", "none"] as const;
export type ReleaseScheme = (typeof RELEASE_SCHEMES)[number];
/** The definition's `release` section: a pointer to the project's release playbook plus the facts Sova acts on itself
 *  (the tag it makes, the channels it moves, the gating checks). `checks`: the release-only checks the queue runs on the
 *  release entry after the merge required set, resolved (a merge check by id, or one declared here); `checkIds` in
 *  declaration order. `commit: false`: tag-only, no release commit. `quietMin`: minutes without a report from the
 *  release chat while master is frozen before Sova says so. */
export interface ReleaseDecl {
  playbook: string;
  tag: string;
  scheme: ReleaseScheme;
  channels: string[];
  commit: boolean;
  checks: MergeCheckDecl[];
  checkIds: string[];
  quietMin: number;
}
export const RELEASE_TAG_DEFAULT = "v${version}";
export const RELEASE_CHANNELS_MAX = 3;
export const RELEASE_CHECKS_MAX = 20;
export const RELEASE_QUIET_DEFAULT = 30;
export const RELEASE_QUIET_MIN = 5;
export const RELEASE_QUIET_MAX = 1440;

/** One check the merge queue runs on a merged commit, in declaration order. `run` may use the definition's template
 *  variables and `${merge.base}`, `${merge.tip}`, `${merge.target}`. `rerun`: its failures name test files, and
 *  `run` + those files reruns only them (attribution). `requires`: services brought up in the merge copy first.
 *  `optional`: not part of the required set; runs only when the merge thread picks it. `needsSelect`: a pick of it
 *  (merge.extend) must name its select (a group, files, walkthroughs); one that names none is refused. */
export interface MergeCheckDecl {
  id: string;
  label: string;
  run: Argv;
  timeout: number;
  rerun: boolean;
  requires: string[];
  optional?: true;
  needsSelect?: true;
  /** A leak scan of the project's own (Sova's "Leak scan"): left out of every run while the project's private names
   *  and secrets scan is off on this computer (merge.scan, server/merge-queue/scan-level.ts), as the built-in step is. */
  leakScan?: true;
  /** Takes one selection per run: folder rules hitting it with different selections run it once per selection,
   *  instead of once with every selection joined. */
  perSelector?: true;
  /** The folder it runs in, relative to the repository root (a package of a multi-package repository); absent: the
   *  root. Its report's files, its `select` and its reruns' files are read from there. */
  cwd?: string;
  /** Variables of its own, over what Sova gives every check (never a SOVA_* name); values may use the templates. */
  env?: Record<string, string>;
  /** The test report its runner writes, read when it writes no SOVA_OUT: a JUnit XML file or folder, or TAP in a file
   *  or on its own output (`"stdout"`); a path relative to `cwd`. */
  report?: { junit: string } | { tap: string };
  /** How to rerun one failing test by name: argv appended once per failing test, `${test}` its name (pytest
   *  `["-k", "${test}"]`, node/bun `["--test-name-pattern", "${test}"]`). Absent: reruns name files only. */
  rerunTest?: Argv;
}
/** The definition's `merge` section. `checks`: the required set, `"none"` (declared: no automated tests), or absent
 *  (the queue falls back to `test.run`, else the project isn't set up). `target`: the branch it lands on (absent: the
 *  main checkout's). `push`: absent means push when an `origin` remote exists. `install`: run in the merge copy when
 *  a merged branch changes one of its `inputs` (an offline install). `review`: the review kit's folder. `land`: how a
 *  branch lands (al_3; absent: merged locally; this computer's own choice wins over it). `request`: the request skill
 *  folder (how a pull or merge request's title and description are written, and their checks). `reuse`: false runs
 *  every check in full (SOVA_FRESH=1); absent or true lets a check's runner reuse passes from identical code. */
export interface MergeDecl {
  target?: string;
  push?: boolean;
  checks?: MergeCheckDecl[] | "none";
  install?: { run: Argv; inputs: string[]; timeout: number };
  review?: string;
  land?: import("./merge-queue").LandHow;
  request?: string;
  reuse?: boolean;
  /** The queue's "Private names and secrets" scan (§app.merge-queue/names-step): "secrets-only" matches no private
   *  names and nothing waits for the names interview; "off" skips the scan everywhere it runs. Absent: names and
   *  secrets. This computer's own choice wins over it (server/merge-queue/scan-level.ts). */
  scan?: (typeof MERGE_SCAN_LEVELS)[number];
  /** Automatic cleanup deletes a landed branch as well as its folder (§chat.worktrees/retirement). Absent: false. */
  deleteBranches?: boolean;
  /** The reviewer may fix what it finds itself (a shell and edit tools, in a folder of its own at the branch's commit):
   *  its fix is committed on the branch and goes the way a chat's fix goes (the merge thread checks it, the checks run
   *  again, the approval is re-pinned). Read from the target's definition only. Absent: false (a read-only reviewer). */
  reviewFixes?: boolean;
  /** Folder rules: when one of `paths` changes, the run adds `check` (with `select`). Sova applies them itself at the
   *  start of each run, read from the branch being landed. Needs `checks` to be a list. */
  rules?: MergeRuleDecl[];
  /** The remote the queue fetches from and pushes to; absent: `origin`. */
  remote?: string;
  /** Landing by merging locally: the branch lands as one commit on the target (a squash) instead of a merge commit. */
  squash?: boolean;
  /** Files the project regenerates (§app.merge-queue/regenerate): when EVERY file a merge conflicts in (spec drafts
   *  aside) matches `paths`, the run takes the target's side of them, finishes the merge, runs setup and the install as
   *  usual, then `run` with the conflicted paths (appended, and in SOVA_REGENERATE_PATHS), and keeps the result only
   *  when nothing outside `paths` changed. Read from the target's definition only. Absent: every conflict goes the
   *  usual way. */
  regenerate?: { paths: string[]; run: Argv; timeout: number };
}
/** At most this many globs in `merge.regenerate.paths`. */
export const REGENERATE_PATHS_MAX = 50;

/** One folder rule: a changed path matching one of `paths` (globs relative to the repository root: `**` any depth,
 *  `*` within a folder, `?` one character) adds the merge check `check` to the run, narrowed by `select` (appended to
 *  its command), with `why` shown beside it. A check that declares `needsSelect` must be given a `select`. */
export interface MergeRuleDecl {
  paths: string[];
  check: string;
  select?: string[];
  why: string;
}
export const MERGE_RULES_MAX = 100;

/** The endpoints a copy may share (`"<service>.<port>"`, checkout services only; none when absent), at most `maxDays` per link, and whether at all. */
export interface ShareDecl {
  endpoints: string[];
  /** 1–SHARE_DAYS_MAX; absent: SHARE_DAYS_MAX. */
  maxDays?: number;
  /** false: never shared, whatever is listed. */
  allow?: false;
}
/** The project's entry point (§app.project-services/contract): a checkout service's declared port (`"<service>.<port>"`) and the page's path there ("/" when absent). */
export interface OpenDecl {
  endpoint: string;
  path: string;
}
/** One deploy step: an argv run in the deploy's fresh checkout, in order (§app.project-services/deploy). */
export interface DeployStepDecl {
  id: string;
  run: Argv;
  timeout: number;
}
/** How a target is undone: its own steps, the last verified commit deployed again, or nothing, with the operator's reason. */
export type DeployRollbackDecl = { steps: DeployStepDecl[] } | "redeploy-previous" | { none: string };
export const CREDENTIAL_KINDS = ["env", "ssh", "tool-login"] as const;
/** A credential by name only: `env` a host variable's value (never in the repo), `ssh` and `tool-login` the tool's own store, which Sova never reads. */
export interface DeployCredentialDecl {
  name: string;
  kind: (typeof CREDENTIAL_KINDS)[number];
  /** Run at plan: exit 0 means the credential works. */
  check: Argv;
}
export interface DeployVerifyDecl {
  /** An http(s) URL (a template). */
  http: string;
  /** The status a healthy answer has. */
  expect: number;
  timeout: number;
}
export const DEPLOY_TESTS = ["smoke", "full", "none"] as const;
export interface DeployTargetDecl {
  name: string;
  about: string;
  /** The branch a commit must be on to ship here; absent: the main checkout's branch. */
  branch?: string;
  build: DeployStepDecl[];
  steps: DeployStepDecl[];
  /** Read-only steps run at plan (a dry run, a terraform plan). */
  plan: DeployStepDecl[];
  verify?: DeployVerifyDecl;
  rollback: DeployRollbackDecl;
  credentials: DeployCredentialDecl[];
  requires: { tests: (typeof DEPLOY_TESTS)[number] };
  /** `"only"`: only a published, not withdrawn, numbered release's commit ships here. Absent: any commit on its branch. */
  releases?: "only";
}
export interface DeployDecl {
  /** In declaration order. */
  targets: DeployTargetDecl[];
}
export const DEPLOY_TIMEOUT_DEFAULT = 600;
export const DEPLOY_VERIFY_TIMEOUT_DEFAULT = 30;
export const DEPLOY_TARGETS_MAX = 10;
export const DEPLOY_STEPS_MAX = 30;
/** The variables a deploy step reads besides `${host.NAME}`: the commit shipped, the target, the deploy's checkout and the target's branch. */
export const DEPLOY_VARS = ["commit", "target", "checkout", "branch"] as const;
export const OPEN_PATH_MAX = 200;
/** An instance link lasts 1 day by default and at most 7 (§app.project-services/share). */
export const SHARE_DAYS_DEFAULT = 1;
export const SHARE_DAYS_MAX = 7;
export const SHARE_ENDPOINTS_MAX = 20;

export const CONTRACT_FILE = ".sova/project.json";
export const SLOT_CAP_DEFAULT = 4;
export const SLOT_CAP_MAX = 16;
/** Every copy's slot is one of 1 to COPY_SLOT_TOP, whatever the copy limit (§app.project-services/instances). */
export const COPY_SLOT_TOP = 16;
/** Conformance's scratch slots are searched from here up (shared/project-slots.ts slotLayoutOf). */
export const SCRATCH_FROM = COPY_SLOT_TOP + 1;
export const READY_TIMEOUT_DEFAULT = 60;
export const READY_TIMEOUT_MAX = 600;
export const HOOK_TIMEOUT_DEFAULT = 120;
export const HOOK_TIMEOUT_MAX = 1800;
export const TEST_TIMEOUT_DEFAULT = 600;
export const ABOUT_MAX = 200;
export const SOURCES_MAX = 50;
export const SELECTORS_MAX = 50;
/** A test selector: never empty, never a flag (§app.project-services/contract). */
export const SELECTOR = /^[A-Za-z0-9_][A-Za-z0-9_./:*-]{0,199}$/;
/** Why `v` is not a list of selectors, or null. */
export function selectorsProblem(v: unknown): string | null {
  if (!Array.isArray(v)) return "must be a list of selectors";
  if (v.length > SELECTORS_MAX) return `at most ${SELECTORS_MAX} selectors`;
  for (const x of v) if (typeof x !== "string" || !SELECTOR.test(x)) return `${JSON.stringify(x)} is not a selector (letters, digits and _ . / : * -, starting with a letter, digit or _, at most 200)`;
  return null;
}

const NAME = /^[a-z][a-z0-9-]{0,30}$/;
/** The variables Sova sets itself (§app.project-services/contract): a definition's env never names one. */
export const SOVA_ENV = ["SOVA_V", "SOVA_PROJECT", "SOVA_INSTANCE", "SOVA_SLOT", "SOVA_CHECKOUT", "SOVA_MAIN", "SOVA_BRANCH", "SOVA_DATA", "SOVA_VERB", "SOVA_STEP", "SOVA_OUT", "SOVA_TEST_SELECT"];
const sovaSets = (k: string) => SOVA_ENV.includes(k) || k.startsWith("SOVA_PORT_");
const ENV_NAME = /^[A-Z_][A-Z0-9_]*$/;
const SIGNALS = ["HUP", "USR1", "USR2", "INT", "TERM"] as const;

/** Erasable syntax only (no parameter properties): the CLI imports this file with Node's type stripping. */
export class DefinitionError extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "DefinitionError";
    this.path = path;
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Every key the declaration accepts, by where it sits (the parse refuses any other; the playbook's reference is pinned to these). */
export const DEFINITION_KEYS = {
  top: ["version", "slots", "host", "setup", "data", "services", "open", "hooks", "test", "share", "deploy", "sources", "merge", "release"],
  slots: ["cap"],
  step: ["id", "run", "inputs", "timeout"],
  service: ["cmd", "static", "cwd", "env", "ports", "requires", "ready", "reload", "build", "scope", "container", "start", "about", "isolation", "adopt", "onMerge"],
  port: [["base", "stride"], ["fixed"]],
  ready: [["tcp", "timeout"], ["http", "path", "timeout"]],
  reload: [["signal"], ["cmd"]],
  build: ["run", "inputs", "timeout"],
  container: ["name", "engine"],
  isolation: ["method", "why"],
  adopt: ["unit", "ports"],
  data: [["kind", "path", "from", "sensitive"], ["kind", "provision", "deprovision", "timeout", "sensitive"]],
  hooks: ["probe"],
  probe: ["run", "inputs", "timeout"],
  test: ["run", "requires", "timeout", "smoke"],
  share: ["endpoints", "maxDays", "allow"],
  open: ["endpoint", "path"],
  deploy: ["targets"],
  target: ["about", "branch", "build", "steps", "plan", "verify", "rollback", "credentials", "requires", "releases"],
  deployStep: ["id", "run", "timeout"],
  verify: ["http", "expect", "timeout"],
  rollback: [["steps"], ["none"]],
  credential: ["name", "kind", "check"],
  requires: ["tests"],
  merge: ["target", "push", "checks", "install", "review", "land", "request", "reuse", "deleteBranches", "rules", "remote", "squash", "reviewFixes", "scan", "regenerate"],
  mergeCheck: ["id", "label", "run", "timeout", "rerun", "requires", "optional", "needsSelect", "perSelector", "cwd", "env", "report", "rerunTest", "leakScan"],
  mergeReport: [["junit"], ["tap"]],
  mergeRule: ["paths", "check", "select", "why"],
  mergeInstall: ["run", "inputs", "timeout"],
  mergeRegenerate: ["paths", "run", "timeout"],
  release: ["playbook", "tag", "scheme", "channels", "commit", "checks", "quietMin"],
  releaseCheck: ["id", "label", "run", "timeout", "rerun", "requires", "leakScan"],
} as const;
const K = DEFINITION_KEYS;

function keysOnly(o: Obj, allowed: readonly string[], path: string): void {
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw new DefinitionError(`${path}.${k}`, "unknown key");
}
function obj(v: unknown, path: string): Obj {
  if (!isObj(v)) throw new DefinitionError(path, "must be an object");
  return v;
}
function name(v: string, path: string): string {
  if (!NAME.test(v)) throw new DefinitionError(path, "a name is lowercase letters, digits and hyphens, starting with a letter, at most 31 characters");
  return v;
}
function argv(v: unknown, path: string): Argv {
  if (!Array.isArray(v) || v.length === 0) throw new DefinitionError(path, "must be an argv: a non-empty array of strings (never a shell string)");
  return v.map((a, i) => {
    if (typeof a !== "string" || a === "") throw new DefinitionError(`${path}[${i}]`, "must be a non-empty string");
    return a;
  });
}
function int(v: unknown, path: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new DefinitionError(path, `must be an integer from ${min} to ${max}`);
  return v;
}
function timeout(v: unknown, path: string, dflt: number, max: number): number {
  return v === undefined ? dflt : int(v, path, 1, max);
}
/** A path relative to the checkout: no absolute path, no `..`, no dot-segment unless `dots`. */
function relPath(v: unknown, path: string, dots = false): string {
  if (typeof v !== "string" || v === "") throw new DefinitionError(path, "must be a relative path");
  if (v.startsWith("/") || v.includes("\\") || v.includes("\0")) throw new DefinitionError(path, "must be a relative path inside the checkout");
  const segs = v.split("/").filter((s) => s !== "" && s !== ".");
  for (const s of segs) {
    if (s === "..") throw new DefinitionError(path, "must stay inside the checkout (no ..)");
    if (!dots && s.startsWith(".")) throw new DefinitionError(path, "must not name a dot-folder or dot-file");
  }
  return segs.length ? segs.join("/") : ".";
}
function strList(v: unknown, path: string): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) throw new DefinitionError(path, "must be an array of strings");
  return v.map((x, i) => {
    if (typeof x !== "string" || x === "") throw new DefinitionError(`${path}[${i}]`, "must be a non-empty string");
    return x;
  });
}

function step(v: unknown, path: string, withId: boolean): StepDecl {
  const o = obj(v, path);
  keysOnly(o, withId ? K.step : K.build, path);
  const id = withId ? name(typeof o.id === "string" ? o.id : "", `${path}.id`) : "";
  return { id, run: argv(o.run, `${path}.run`), inputs: strList(o.inputs, `${path}.inputs`).map((p, i) => relPath(p, `${path}.inputs[${i}]`, true)), timeout: timeout(o.timeout, `${path}.timeout`, HOOK_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX) };
}

function port(v: unknown, path: string): PortDecl {
  const o = obj(v, path);
  if ("fixed" in o) {
    keysOnly(o, K.port[1], path);
    return { fixed: int(o.fixed, `${path}.fixed`, 1024, 65535) };
  }
  keysOnly(o, K.port[0], path);
  return { base: int(o.base, `${path}.base`, 1024, 65535), stride: o.stride === undefined ? 1 : int(o.stride, `${path}.stride`, 1, 1000) };
}

function ready(v: unknown, path: string, ports: Record<string, PortDecl>): ReadyDecl {
  const o = obj(v, path);
  const t = timeout(o.timeout, `${path}.timeout`, READY_TIMEOUT_DEFAULT, READY_TIMEOUT_MAX);
  const portName = (x: unknown, p: string) => {
    if (typeof x !== "string" || !(x in ports)) throw new DefinitionError(p, "must name one of the service's ports");
    return x;
  };
  if ("tcp" in o) {
    keysOnly(o, K.ready[0], path);
    return { tcp: portName(o.tcp, `${path}.tcp`), timeout: t };
  }
  if ("http" in o) {
    keysOnly(o, K.ready[1], path);
    const p = o.path === undefined ? "/" : o.path;
    if (typeof p !== "string" || !p.startsWith("/")) throw new DefinitionError(`${path}.path`, "must start with /");
    return { http: portName(o.http, `${path}.http`), path: p, timeout: t };
  }
  throw new DefinitionError(path, "must be {tcp: <port name>} or {http: <port name>, path?}");
}

function reload(v: unknown, path: string): ReloadDecl {
  if (v === undefined) return "restart";
  if (v === "restart" || v === "none") return v;
  const o = obj(v, path);
  if ("signal" in o) {
    keysOnly(o, K.reload[0], path);
    if (!(SIGNALS as readonly unknown[]).includes(o.signal)) throw new DefinitionError(`${path}.signal`, `must be one of ${SIGNALS.join(", ")}`);
    return { signal: o.signal as (typeof SIGNALS)[number] };
  }
  keysOnly(o, K.reload[1], path);
  return { cmd: argv(o.cmd, `${path}.cmd`) };
}

function service(nm: string, v: unknown, path: string): ServiceDecl {
  const o = obj(v, path);
  keysOnly(o, K.service, path);
  const hasCmd = o.cmd !== undefined;
  const hasStatic = o.static !== undefined;
  if (hasCmd === hasStatic) throw new DefinitionError(path, "needs exactly one of cmd (an argv) and static (a folder)");
  const ports: Record<string, PortDecl> = {};
  if (o.ports !== undefined) for (const [k, p] of Object.entries(obj(o.ports, `${path}.ports`))) ports[name(k, `${path}.ports.${k}`)] = port(p, `${path}.ports.${k}`);
  const env: Record<string, string> = {};
  if (o.env !== undefined)
    for (const [k, e] of Object.entries(obj(o.env, `${path}.env`))) {
      if (!ENV_NAME.test(k) || sovaSets(k)) throw new DefinitionError(`${path}.env.${k}`, "an env name is A-Z, 0-9 and _, and never one Sova sets itself (SOVA_V, SOVA_SLOT, SOVA_PORT_…)");
      if (typeof e !== "string") throw new DefinitionError(`${path}.env.${k}`, "must be a string");
      env[k] = e;
    }
  const scope = o.scope === undefined ? "checkout" : o.scope;
  if (scope !== "checkout" && scope !== "shared") throw new DefinitionError(`${path}.scope`, "must be checkout or shared");
  const out: ServiceDecl = {
    name: nm,
    cwd: o.cwd === undefined ? "." : relPath(o.cwd, `${path}.cwd`, true),
    env,
    ports,
    requires: strList(o.requires, `${path}.requires`),
    reload: reload(o.reload, `${path}.reload`),
    scope,
    start: "up",
  };
  if (o.start !== undefined) {
    if (o.start !== "up" && o.start !== "on-demand") throw new DefinitionError(`${path}.start`, 'must be "up" or "on-demand"');
    if (o.start === "on-demand" && scope === "shared") throw new DefinitionError(`${path}.start`, "a shared service starts with up");
    out.start = o.start;
  }
  if (o.about !== undefined) {
    if (typeof o.about !== "string" || !o.about.trim() || o.about.length > ABOUT_MAX) throw new DefinitionError(`${path}.about`, `must be a sentence of at most ${ABOUT_MAX} characters`);
    if (/\$\{host\./.test(o.about)) throw new DefinitionError(`${path}.about`, "may not read ${host.…}: the note is shown to sessions");
    out.about = o.about;
  }
  if (o.isolation !== undefined) {
    const i = obj(o.isolation, `${path}.isolation`);
    keysOnly(i, K.isolation, `${path}.isolation`);
    if (!(ISOLATION_METHODS as readonly unknown[]).includes(i.method)) throw new DefinitionError(`${path}.isolation.method`, `must be one of ${ISOLATION_METHODS.join(", ")}`);
    if (typeof i.why !== "string" || !i.why.trim() || i.why.length > ABOUT_MAX) throw new DefinitionError(`${path}.isolation.why`, `must be a sentence of at most ${ABOUT_MAX} characters`);
    out.isolation = { method: i.method as IsolationDecl["method"], why: i.why };
  }
  if (hasStatic) {
    out.static = relPath(o.static, `${path}.static`);
    if (Object.keys(ports).length !== 1) throw new DefinitionError(`${path}.ports`, "a static service has exactly one port");
    for (const k of ["cwd", "env", "build", "container", "ready"] as const) if (o[k] !== undefined) throw new DefinitionError(`${path}.${k}`, "a static service has nothing to run");
    if (o.reload !== undefined && o.reload !== "none") throw new DefinitionError(`${path}.reload`, "a static service's files are live: reload is none");
    if (scope === "shared") throw new DefinitionError(`${path}.scope`, "a static service belongs to its checkout");
    out.reload = "none";
  } else out.cmd = argv(o.cmd, `${path}.cmd`);
  if (o.ready !== undefined) out.ready = ready(o.ready, `${path}.ready`, ports);
  if (o.build !== undefined) {
    const b = step(o.build, `${path}.build`, false);
    out.build = { run: b.run, inputs: b.inputs, timeout: b.timeout };
  }
  if (o.container !== undefined) {
    const c = obj(o.container, `${path}.container`);
    keysOnly(c, K.container, `${path}.container`);
    if (typeof c.name !== "string" || !c.name) throw new DefinitionError(`${path}.container.name`, "must be a container name (a template)");
    const engine = c.engine === undefined ? "docker" : c.engine;
    if (engine !== "docker" && engine !== "podman") throw new DefinitionError(`${path}.container.engine`, "must be docker or podman");
    out.container = { name: c.name, engine };
  }
  if (scope === "shared")
    for (const [k, p] of Object.entries(ports)) if (!("fixed" in p)) throw new DefinitionError(`${path}.ports.${k}`, "a shared service's ports are fixed");
  if (o.adopt !== undefined) out.adopt = adopt(o.adopt, `${path}.adopt`, out);
  if (o.onMerge !== undefined) {
    if (o.onMerge !== "reload") throw new DefinitionError(`${path}.onMerge`, 'must be "reload"');
    if (hasStatic) throw new DefinitionError(`${path}.onMerge`, "a static service's files are live: nothing reloads on merge");
    if (scope === "shared") throw new DefinitionError(`${path}.onMerge`, "a shared service is no copy's: onMerge reloads the main checkout's own services");
    out.onMerge = "reload";
  }
  return out;
}

/** An adopted unit: a systemd service name that is not Sova's own, and a fixed port for each of the service's ports. */
const UNIT_NAME = /^[A-Za-z0-9@._:-]{1,200}\.service$/;
function adopt(v: unknown, path: string, s: ServiceDecl): AdoptDecl {
  const o = obj(v, path);
  keysOnly(o, K.adopt, path);
  if (s.static !== undefined || s.container || s.scope === "shared") throw new DefinitionError(path, "only a cmd checkout service (no container) adopts a unit");
  if (typeof o.unit !== "string" || !UNIT_NAME.test(o.unit)) throw new DefinitionError(`${path}.unit`, "must be a systemd user service name (<name>.service)");
  if (/^sova-(svc|hook|restart)-/.test(o.unit)) throw new DefinitionError(`${path}.unit`, "must be a unit Sova did not start (never sova-svc-…, sova-hook-…)");
  const p = obj(o.ports, `${path}.ports`);
  const ports: Record<string, number> = {};
  for (const k of Object.keys(p)) if (!(k in s.ports)) throw new DefinitionError(`${path}.ports.${k}`, "names no port of the service");
  for (const k of Object.keys(s.ports)) {
    if (p[k] === undefined) throw new DefinitionError(`${path}.ports`, `give the unit's port for ${k}`);
    ports[k] = int(p[k], `${path}.ports.${k}`, 1024, 65535);
  }
  return { unit: o.unit, ports };
}

/** `sensitive: true` kept; false (the default) dropped, so a definition hashes as it did without the key. */
function sensitive(o: Obj, path: string): { sensitive?: true } {
  if (o.sensitive === undefined || o.sensitive === false) return {};
  if (o.sensitive !== true) throw new DefinitionError(`${path}.sensitive`, "must be true or false");
  return { sensitive: true };
}

function data(nm: string, v: unknown, path: string): DataDecl {
  const o = obj(v, path);
  if (o.kind === "dir") {
    keysOnly(o, K.data[0], path);
    const from = o.from === undefined ? "empty" : o.from;
    if (typeof from !== "string" || !from) throw new DefinitionError(`${path}.from`, 'must be "empty" or a folder (a template)');
    return { name: nm, kind: "dir", ...(o.path !== undefined ? { path: relPath(o.path, `${path}.path`, true) } : {}), from, ...sensitive(o, path) };
  }
  if (o.kind === "hook") {
    keysOnly(o, K.data[1], path);
    return { name: nm, kind: "hook", provision: argv(o.provision, `${path}.provision`), deprovision: argv(o.deprovision, `${path}.deprovision`), timeout: timeout(o.timeout, `${path}.timeout`, HOOK_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX), ...sensitive(o, path) };
  }
  throw new DefinitionError(`${path}.kind`, 'must be "dir" or "hook"');
}

/** `share`: each endpoint a checkout service's declared port, once; `maxDays` 1–7; `allow: true` (the default) dropped, so it hashes as without. */
function shareDecl(v: unknown, services: readonly ServiceDecl[]): ShareDecl {
  const o = obj(v, "$.share");
  keysOnly(o, K.share, "$.share");
  if (o.endpoints !== undefined && !Array.isArray(o.endpoints)) throw new DefinitionError("$.share.endpoints", 'must be a list of "<service>.<port>"');
  const list: unknown[] = (o.endpoints as unknown[] | undefined) ?? [];
  if (list.length > SHARE_ENDPOINTS_MAX) throw new DefinitionError("$.share.endpoints", `at most ${SHARE_ENDPOINTS_MAX} endpoints`);
  const endpoints: string[] = [];
  for (const [i, e] of list.entries()) {
    const at = `$.share.endpoints[${i}]`;
    const m = typeof e === "string" ? /^([a-z][a-z0-9-]{0,30})\.([a-z][a-z0-9-]{0,30})$/.exec(e) : null;
    if (!m) throw new DefinitionError(at, 'must be "<service>.<port>"');
    const svc = services.find((s) => s.name === m[1]);
    if (!svc || !(m[2]! in svc.ports)) throw new DefinitionError(at, `names no declared port (${e as string})`);
    if (svc.scope === "shared") throw new DefinitionError(at, "a shared service is never shared: only a copy's own (checkout) services");
    if (endpoints.includes(e as string)) throw new DefinitionError(at, "each endpoint once");
    endpoints.push(e as string);
  }
  const out: ShareDecl = { endpoints };
  if (o.maxDays !== undefined) out.maxDays = int(o.maxDays, "$.share.maxDays", 1, SHARE_DAYS_MAX);
  if (o.allow !== undefined && o.allow !== true) {
    if (o.allow !== false) throw new DefinitionError("$.share.allow", "must be true or false");
    out.allow = false;
  }
  return out;
}

/** `open`: a checkout service's declared port and a path from `/` (no space, control character or backslash), "/" when absent. */
function openDecl(v: unknown, services: readonly ServiceDecl[]): OpenDecl {
  const o = obj(v, "$.open");
  keysOnly(o, K.open, "$.open");
  const m = typeof o.endpoint === "string" ? /^([a-z][a-z0-9-]{0,30})\.([a-z][a-z0-9-]{0,30})$/.exec(o.endpoint) : null;
  if (!m) throw new DefinitionError("$.open.endpoint", 'must be "<service>.<port>"');
  const svc = services.find((s) => s.name === m[1]);
  if (!svc || !(m[2]! in svc.ports)) throw new DefinitionError("$.open.endpoint", `names no declared port (${o.endpoint as string})`);
  if (svc.scope === "shared") throw new DefinitionError("$.open.endpoint", "a shared service is no copy's own: the entry is a checkout service's port");
  const path = o.path === undefined ? "/" : o.path;
  if (typeof path !== "string" || !path.startsWith("/") || path.length > OPEN_PATH_MAX || /[\s\\\u0000-\u001f\u007f]/.test(path))
    throw new DefinitionError("$.open.path", `must start with / (at most ${OPEN_PATH_MAX} characters, no spaces or backslashes)`);
  return { endpoint: o.endpoint as string, path };
}

/** Every `${…}` variable a definition's templates name, with where. */
function* templates(def: ProjectDef): Generator<[string, string]> {
  for (const s of def.setup) for (const [i, a] of s.run.entries()) yield [a, `setup.${s.id}.run[${i}]`];
  for (const d of def.data) {
    if (d.kind === "dir") {
      if (d.from !== "empty") yield [d.from, `data.${d.name}.from`];
    } else {
      for (const [i, a] of d.provision.entries()) yield [a, `data.${d.name}.provision[${i}]`];
      for (const [i, a] of d.deprovision.entries()) yield [a, `data.${d.name}.deprovision[${i}]`];
    }
  }
  for (const s of def.services) {
    const p = `services.${s.name}`;
    for (const [i, a] of (s.cmd ?? []).entries()) yield [a, `${p}.cmd[${i}]`];
    for (const [k, e] of Object.entries(s.env)) yield [e, `${p}.env.${k}`];
    if (typeof s.reload === "object" && "cmd" in s.reload) for (const [i, a] of s.reload.cmd.entries()) yield [a, `${p}.reload.cmd[${i}]`];
    for (const [i, a] of (s.build?.run ?? []).entries()) yield [a, `${p}.build.run[${i}]`];
    if (s.container) yield [s.container.name, `${p}.container.name`];
    if (s.about !== undefined) yield [s.about, `${p}.about`];
  }
  for (const [i, a] of (def.test?.run ?? []).entries()) yield [a, `test.run[${i}]`];
  for (const [i, a] of (def.hooks.probe?.run ?? []).entries()) yield [a, `hooks.probe.run[${i}]`];
}

// ---- deploy (§app.project-services/deploy) ------------------------------------------------------

const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,100}$/;
const CREDENTIAL_NAME = /^[A-Za-z0-9][A-Za-z0-9_.@-]{0,63}$/;

function deploySteps(v: unknown, path: string, min: number): DeployStepDecl[] {
  if (v === undefined && min === 0) return [];
  if (!Array.isArray(v) || v.length < min) throw new DefinitionError(path, min ? "must be a list of steps {id, run}, at least one" : "must be a list of steps {id, run}");
  if (v.length > DEPLOY_STEPS_MAX) throw new DefinitionError(path, `at most ${DEPLOY_STEPS_MAX} steps`);
  const out = v.map((x, i) => {
    const at = `${path}[${i}]`;
    const o = obj(x, at);
    keysOnly(o, K.deployStep, at);
    return { id: name(typeof o.id === "string" ? o.id : "", `${at}.id`), run: argv(o.run, `${at}.run`), timeout: timeout(o.timeout, `${at}.timeout`, DEPLOY_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX) };
  });
  if (new Set(out.map((s) => s.id)).size !== out.length) throw new DefinitionError(path, "step ids must be unique");
  return out;
}

function deployTarget(nm: string, v: unknown, path: string): DeployTargetDecl {
  const o = obj(v, path);
  keysOnly(o, K.target, path);
  if (typeof o.about !== "string" || !o.about.trim() || o.about.length > ABOUT_MAX || o.about.includes("${")) throw new DefinitionError(`${path}.about`, `must say what the target is, a sentence of at most ${ABOUT_MAX} characters with no template`);
  const out: DeployTargetDecl = {
    name: nm,
    about: o.about,
    build: deploySteps(o.build, `${path}.build`, 0),
    steps: deploySteps(o.steps, `${path}.steps`, 1),
    plan: deploySteps(o.plan, `${path}.plan`, 0),
    rollback: "redeploy-previous",
    credentials: [],
    requires: { tests: "smoke" },
  };
  if (o.branch !== undefined) {
    if (typeof o.branch !== "string" || !BRANCH.test(o.branch) || o.branch.includes("..")) throw new DefinitionError(`${path}.branch`, "must be a plain branch name");
    out.branch = o.branch;
  }
  if (o.verify !== undefined) {
    const vo = obj(o.verify, `${path}.verify`);
    keysOnly(vo, K.verify, `${path}.verify`);
    if (typeof vo.http !== "string" || !/^https?:\/\/\S+$/.test(vo.http)) throw new DefinitionError(`${path}.verify.http`, "must be an http:// or https:// URL (a template)");
    out.verify = { http: vo.http, expect: vo.expect === undefined ? 200 : int(vo.expect, `${path}.verify.expect`, 100, 599), timeout: timeout(vo.timeout, `${path}.verify.timeout`, DEPLOY_VERIFY_TIMEOUT_DEFAULT, READY_TIMEOUT_MAX) };
  }
  if (o.rollback === undefined) throw new DefinitionError(`${path}.rollback`, 'say how it is undone: {steps: [...]}, "redeploy-previous" or {none: "<why>"}');
  if (o.rollback !== "redeploy-previous") {
    const r = obj(o.rollback, `${path}.rollback`);
    if ("none" in r) {
      keysOnly(r, K.rollback[1], `${path}.rollback`);
      if (typeof r.none !== "string" || !r.none.trim() || r.none.length > ABOUT_MAX) throw new DefinitionError(`${path}.rollback.none`, `must be the reason it can't be undone, a sentence of at most ${ABOUT_MAX} characters`);
      out.rollback = { none: r.none };
    } else {
      keysOnly(r, K.rollback[0], `${path}.rollback`);
      out.rollback = { steps: deploySteps(r.steps, `${path}.rollback.steps`, 1) };
    }
  }
  if (o.credentials !== undefined) {
    if (!Array.isArray(o.credentials)) throw new DefinitionError(`${path}.credentials`, "must be a list of {name, kind, check}");
    out.credentials = o.credentials.map((x, i) => {
      const at = `${path}.credentials[${i}]`;
      const c = obj(x, at);
      keysOnly(c, K.credential, at);
      if (!(CREDENTIAL_KINDS as readonly unknown[]).includes(c.kind)) throw new DefinitionError(`${at}.kind`, `must be one of ${CREDENTIAL_KINDS.join(", ")}`);
      const kind = c.kind as DeployCredentialDecl["kind"];
      if (typeof c.name !== "string" || !(kind === "env" ? ENV_NAME.test(c.name) && !sovaSets(c.name) : CREDENTIAL_NAME.test(c.name)))
        throw new DefinitionError(`${at}.name`, kind === "env" ? "an env credential is a variable name (A-Z, 0-9 and _), never one Sova sets" : "must be a name (letters, digits and _ . @ -)");
      return { name: c.name, kind, check: argv(c.check, `${at}.check`) };
    });
    if (new Set(out.credentials.map((c) => c.name)).size !== out.credentials.length) throw new DefinitionError(`${path}.credentials`, "each credential once");
  }
  if (o.requires !== undefined) {
    const r = obj(o.requires, `${path}.requires`);
    keysOnly(r, K.requires, `${path}.requires`);
    if (!(DEPLOY_TESTS as readonly unknown[]).includes(r.tests)) throw new DefinitionError(`${path}.requires.tests`, `must be one of ${DEPLOY_TESTS.join(", ")}`);
    out.requires = { tests: r.tests as DeployTargetDecl["requires"]["tests"] };
  }
  if (o.releases !== undefined) {
    if (o.releases !== "only") throw new DefinitionError(`${path}.releases`, 'must be "only" (only a numbered release ships here), or absent');
    out.releases = "only";
  }
  return out;
}

function deployDecl(v: unknown, test: TestDecl | undefined): DeployDecl {
  const o = obj(v, "$.deploy");
  keysOnly(o, K.deploy, "$.deploy");
  const t = obj(o.targets, "$.deploy.targets");
  const targets = Object.entries(t).map(([k, x]) => deployTarget(name(k, `$.deploy.targets.${k}`), x, `$.deploy.targets.${k}`));
  if (!targets.length) throw new DefinitionError("$.deploy.targets", "declare at least one target");
  if (targets.length > DEPLOY_TARGETS_MAX) throw new DefinitionError("$.deploy.targets", `at most ${DEPLOY_TARGETS_MAX} targets`);
  for (const x of targets) if (x.requires.tests !== "none" && !test) throw new DefinitionError(`$.deploy.targets.${x.name}.requires.tests`, `requires ${x.requires.tests} tests, and the definition declares no test command`);
  return { targets };
}

/** Every step of a target, in the order they run, each with its key (`<list>.<id>`, a credential's `credentials.<name>`). */
export function deployStepsOf(t: DeployTargetDecl): { key: string; list: "credentials" | "plan" | "build" | "steps" | "rollback"; id: string; run: Argv }[] {
  return [
    ...t.credentials.map((c) => ({ key: `credentials.${c.name}`, list: "credentials" as const, id: c.name, run: c.check })),
    ...t.plan.map((s) => ({ key: `plan.${s.id}`, list: "plan" as const, id: s.id, run: s.run })),
    ...t.build.map((s) => ({ key: `build.${s.id}`, list: "build" as const, id: s.id, run: s.run })),
    ...t.steps.map((s) => ({ key: `steps.${s.id}`, list: "steps" as const, id: s.id, run: s.run })),
    ...(typeof t.rollback === "object" && "steps" in t.rollback ? t.rollback.steps.map((s) => ({ key: `rollback.${s.id}`, list: "rollback" as const, id: s.id, run: s.run })) : []),
  ];
}

/** The variables a deploy's templates may read. */
function deployVars(def: Pick<ProjectDef, "host">): Set<string> {
  const v = new Set<string>(DEPLOY_VARS);
  for (const h of def.host) v.add(`host.${h}`);
  return v;
}

/** Every template of the deploy section, with where. */
function* deployTemplates(d: DeployDecl): Generator<[string, string]> {
  for (const t of d.targets) {
    const p = `deploy.targets.${t.name}`;
    for (const s of deployStepsOf(t)) for (const [i, a] of s.run.entries()) yield [a, `${p}.${s.list === "credentials" ? `credentials.${s.id}.check` : `${s.list}.${s.id}.run`}[${i}]`];
    if (t.verify) yield [t.verify.http, `${p}.verify.http`];
  }
}

/** Parse `.sova/project.json`'s text. Throws DefinitionError naming the first problem's path. */
/** The variables a merge check's `run` may use beside the definition's own. */
export const MERGE_VARS = ["merge.base", "merge.tip", "merge.target"] as const;
/** A git remote's name as `merge.remote` takes it. */
const REMOTE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;
/** The remote the queue fetches from and pushes to: the project's `merge.remote`, else `origin`. */
export const remoteOf = (def: { merge?: { remote?: string } } | null | undefined): string => def?.merge?.remote ?? "origin";
/** `merge.land`'s values (shared/merge-queue.ts LandHow). */
export const MERGE_LAND_HOWS = ["local", "github-pr", "gitlab-mr", "push-branch"] as const;
/** `merge.scan`'s values (shared/merge-queue-settings.ts ScanLevel); absent reads "names-and-secrets". */
export const MERGE_SCAN_LEVELS = ["names-and-secrets", "secrets-only", "off"] as const;

function mergeDecl(v: unknown, services: readonly ServiceDecl[]): MergeDecl {
  const o = obj(v, "$.merge");
  keysOnly(o, K.merge, "$.merge");
  const out: MergeDecl = {};
  if (o.target !== undefined) {
    if (typeof o.target !== "string" || !BRANCH.test(o.target) || o.target.includes("..") || o.target.endsWith(".lock") || o.target.endsWith("/")) throw new DefinitionError("$.merge.target", "must be a branch name");
    out.target = o.target;
  }
  if (o.push !== undefined) {
    if (typeof o.push !== "boolean") throw new DefinitionError("$.merge.push", "must be true or false");
    out.push = o.push;
  }
  if (o.checks === "none") out.checks = "none";
  else if (o.checks !== undefined) {
    if (!Array.isArray(o.checks) || !o.checks.length) throw new DefinitionError("$.merge.checks", 'must be a non-empty list of checks, or "none" (no automated tests)');
    if (o.checks.length > 30) throw new DefinitionError("$.merge.checks", "at most 30 checks");
    out.checks = o.checks.map((c, i) => {
      const path = `$.merge.checks[${i}]`;
      const x = obj(c, path);
      keysOnly(x, K.mergeCheck, path);
      const id = name(typeof x.id === "string" ? x.id : "", `${path}.id`);
      if (x.label !== undefined && (typeof x.label !== "string" || !x.label.trim() || x.label.length > 60)) throw new DefinitionError(`${path}.label`, "must be a short label (1 to 60 characters)");
      if (x.rerun !== undefined && typeof x.rerun !== "boolean") throw new DefinitionError(`${path}.rerun`, "must be true or false");
      if (x.optional !== undefined && typeof x.optional !== "boolean") throw new DefinitionError(`${path}.optional`, "must be true or false");
      if (x.needsSelect !== undefined && typeof x.needsSelect !== "boolean") throw new DefinitionError(`${path}.needsSelect`, "must be true or false");
      if (x.perSelector !== undefined && typeof x.perSelector !== "boolean") throw new DefinitionError(`${path}.perSelector`, "must be true or false");
      if (x.leakScan !== undefined && typeof x.leakScan !== "boolean") throw new DefinitionError(`${path}.leakScan`, "must be true or false");
      const requires = strList(x.requires, `${path}.requires`);
      for (const r of requires) if (!services.some((s) => s.name === r)) throw new DefinitionError(`${path}.requires`, `names no service "${r}"`);
      const cwd = x.cwd === undefined ? "." : relPath(x.cwd, `${path}.cwd`, true);
      const env: Record<string, string> = {};
      if (x.env !== undefined)
        for (const [k, e] of Object.entries(obj(x.env, `${path}.env`))) {
          if (!ENV_NAME.test(k) || k.startsWith("SOVA_")) throw new DefinitionError(`${path}.env.${k}`, "an env name is A-Z, 0-9 and _, and never a SOVA_ one (Sova sets those itself)");
          if (typeof e !== "string") throw new DefinitionError(`${path}.env.${k}`, "must be a string");
          env[k] = e;
        }
      let report: MergeCheckDecl["report"];
      if (x.report !== undefined) {
        const r = obj(x.report, `${path}.report`);
        if ("junit" in r) {
          keysOnly(r, K.mergeReport[0], `${path}.report`);
          report = { junit: relPath(r.junit, `${path}.report.junit`, true) };
        } else if ("tap" in r) {
          keysOnly(r, K.mergeReport[1], `${path}.report`);
          report = { tap: r.tap === "stdout" ? "stdout" : relPath(r.tap, `${path}.report.tap`, true) };
        } else throw new DefinitionError(`${path}.report`, 'must be {junit: <file or folder>} or {tap: "stdout" | <file>}');
      }
      let rerunTest: Argv | undefined;
      if (x.rerunTest !== undefined) {
        rerunTest = argv(x.rerunTest, `${path}.rerunTest`);
        if (!rerunTest.some((a) => a.includes("${test}"))) throw new DefinitionError(`${path}.rerunTest`, "must hold ${test} (the failing test's name)");
      }
      return { id, label: typeof x.label === "string" ? x.label.trim() : id, run: argv(x.run, `${path}.run`), timeout: timeout(x.timeout, `${path}.timeout`, TEST_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX), rerun: x.rerun === true, requires, ...(x.optional === true ? { optional: true as const } : {}), ...(x.needsSelect === true ? { needsSelect: true as const } : {}), ...(x.perSelector === true ? { perSelector: true as const } : {}), ...(cwd !== "." ? { cwd } : {}), ...(Object.keys(env).length ? { env } : {}), ...(report ? { report } : {}), ...(rerunTest ? { rerunTest } : {}), ...(x.leakScan === true ? { leakScan: true as const } : {}) };
    });
    if (!out.checks.some((c) => !c.optional)) throw new DefinitionError("$.merge.checks", "at least one check is required (not optional)");
    if (new Set(out.checks.map((c) => c.id)).size !== out.checks.length) throw new DefinitionError("$.merge.checks", "check ids must be unique");
  }
  if (o.install !== undefined) {
    const x = obj(o.install, "$.merge.install");
    keysOnly(x, K.mergeInstall, "$.merge.install");
    const inputs = strList(x.inputs, "$.merge.install.inputs").map((p, i) => relPath(p, `$.merge.install.inputs[${i}]`, true));
    if (!inputs.length) throw new DefinitionError("$.merge.install.inputs", "name the files whose change needs the install (a lockfile)");
    out.install = { run: argv(x.run, "$.merge.install.run"), inputs, timeout: timeout(x.timeout, "$.merge.install.timeout", HOOK_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX) };
  }
  if (o.regenerate !== undefined) out.regenerate = regenerateDecl(o.regenerate, out.install);
  if (o.review !== undefined) out.review = relPath(o.review, "$.merge.review", true);
  if (o.land !== undefined) {
    if (typeof o.land !== "string" || !(MERGE_LAND_HOWS as readonly string[]).includes(o.land)) throw new DefinitionError("$.merge.land", `must be one of ${MERGE_LAND_HOWS.map((h) => `"${h}"`).join(", ")}`);
    out.land = o.land as (typeof MERGE_LAND_HOWS)[number];
  }
  if (o.request !== undefined) out.request = relPath(o.request, "$.merge.request", true);
  if (o.reuse !== undefined) {
    if (typeof o.reuse !== "boolean") throw new DefinitionError("$.merge.reuse", "must be true or false");
    out.reuse = o.reuse;
  }
  if (o.deleteBranches !== undefined) {
    if (typeof o.deleteBranches !== "boolean") throw new DefinitionError("$.merge.deleteBranches", "must be true or false");
    out.deleteBranches = o.deleteBranches;
  }
  if (o.reviewFixes !== undefined) {
    if (typeof o.reviewFixes !== "boolean") throw new DefinitionError("$.merge.reviewFixes", "must be true or false");
    if (o.reviewFixes && o.review === undefined) throw new DefinitionError("$.merge.reviewFixes", "needs a review kit (merge.review)");
    out.reviewFixes = o.reviewFixes;
  }
  if (o.rules !== undefined) out.rules = mergeRules(o.rules, out.checks);
  if (o.remote !== undefined) {
    if (typeof o.remote !== "string" || !REMOTE_NAME.test(o.remote) || o.remote.includes("..") || o.remote.endsWith(".lock")) throw new DefinitionError("$.merge.remote", "must be a remote's name (letters, digits and . _ -)");
    out.remote = o.remote;
  }
  if (o.squash !== undefined) {
    if (typeof o.squash !== "boolean") throw new DefinitionError("$.merge.squash", "must be true or false");
    out.squash = o.squash;
  }
  if (o.scan !== undefined) {
    if (typeof o.scan !== "string" || !(MERGE_SCAN_LEVELS as readonly string[]).includes(o.scan)) throw new DefinitionError("$.merge.scan", `must be one of ${MERGE_SCAN_LEVELS.map((h) => `"${h}"`).join(", ")}`);
    out.scan = o.scan as (typeof MERGE_SCAN_LEVELS)[number];
  }
  return out;
}

/** A repository path glob as a RegExp: `**` any depth (including none), `*` within one folder, `?` one character.
 *  The one reading of the merge section's path globs (folder rules, regenerated files). Pure. */
export function globRe(glob: string): RegExp {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]!;
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?";
        } else re += ".*";
      } else re += "[^/]*";
    } else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Whether `path` matches one of `globs`. */
export const globMatches = (globs: readonly string[], path: string): boolean => globs.some((g) => globRe(g).test(path));

/** `merge.regenerate`: globs of generated files and the one command that rebuilds them. A lockfile (an install input)
 *  is never one (the install runs offline, from what the target has), nor the definition itself. */
function regenerateDecl(v: unknown, install: MergeDecl["install"]): NonNullable<MergeDecl["regenerate"]> {
  const x = obj(v, "$.merge.regenerate");
  keysOnly(x, K.mergeRegenerate, "$.merge.regenerate");
  if (!Array.isArray(x.paths) || !x.paths.length) throw new DefinitionError("$.merge.regenerate.paths", "must be a non-empty list of path globs");
  if (x.paths.length > REGENERATE_PATHS_MAX) throw new DefinitionError("$.merge.regenerate.paths", `at most ${REGENERATE_PATHS_MAX} globs`);
  const paths = x.paths.map((p, i) => ruleGlob(p, `$.merge.regenerate.paths[${i}]`));
  for (const [i, g] of paths.entries()) {
    const re = globRe(g);
    const input = (install?.inputs ?? []).find((f) => re.test(f));
    if (input) throw new DefinitionError(`$.merge.regenerate.paths[${i}]`, `"${g}" matches ${input}, an install input: a lockfile is never regenerated (the install runs offline)`);
    if (re.test(CONTRACT_FILE)) throw new DefinitionError(`$.merge.regenerate.paths[${i}]`, `"${g}" matches the project definition (${CONTRACT_FILE}): name only the generated files`);
  }
  return { paths, run: argv(x.run, "$.merge.regenerate.run"), timeout: timeout(x.timeout, "$.merge.regenerate.timeout", HOOK_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX) };
}

/** A folder rule's path glob: relative to the repository root, inside it, no empty segment. */
function ruleGlob(v: unknown, path: string): string {
  if (typeof v !== "string" || !v.trim() || v.length > 300) throw new DefinitionError(path, "must be a path glob (1 to 300 characters)");
  if (v.startsWith("/") || v.includes("\\") || v.includes("\0")) throw new DefinitionError(path, "must be relative to the repository root");
  if (v.split("/").some((s) => s === ".." || s === "")) throw new DefinitionError(path, "must stay inside the repository (no .., no empty folder)");
  return v;
}

function mergeRules(v: unknown, checks: MergeDecl["checks"]): MergeRuleDecl[] {
  if (!Array.isArray(v)) throw new DefinitionError("$.merge.rules", "must be a list of rules {paths, check, select?, why}");
  if (v.length > MERGE_RULES_MAX) throw new DefinitionError("$.merge.rules", `at most ${MERGE_RULES_MAX} rules`);
  if (v.length && !Array.isArray(checks)) throw new DefinitionError("$.merge.rules", "rules name merge checks: declare merge.checks as a list first");
  const decls = Array.isArray(checks) ? checks : [];
  return v.map((r, i) => {
    const path = `$.merge.rules[${i}]`;
    const x = obj(r, path);
    keysOnly(x, K.mergeRule, path);
    if (!Array.isArray(x.paths) || !x.paths.length) throw new DefinitionError(`${path}.paths`, "must be a non-empty list of path globs");
    const paths = x.paths.map((p, j) => ruleGlob(p, `${path}.paths[${j}]`));
    if (typeof x.check !== "string" || !x.check) throw new DefinitionError(`${path}.check`, "must name a merge check by its id");
    const c = decls.find((d) => d.id === x.check);
    if (!c) throw new DefinitionError(`${path}.check`, `names no merge check "${x.check}"`);
    const select = strList(x.select, `${path}.select`);
    for (const [j, s] of select.entries()) if (s.startsWith("-")) throw new DefinitionError(`${path}.select[${j}]`, "a selector never starts with - (it would read as a flag)");
    if (c.needsSelect && !select.length) throw new DefinitionError(`${path}.select`, `"${c.id}" runs with a selection: name what it runs (its groups, files or walkthroughs)`);
    if (typeof x.why !== "string" || !x.why.trim() || x.why.length > 200) throw new DefinitionError(`${path}.why`, "say why, in one line (1 to 200 characters): it is shown beside the check");
    return { paths, check: c.id, ...(select.length ? { select } : {}), why: x.why.trim() };
  });
}

// ---- release (shared/release.ts) -----------------------------------------------------------------

/** A git tag name Sova makes or moves: no spaces, no `..`, no `@{`, no leading `-` or `/`, no trailing `.lock`, `/` or `.`. */
const TAG_NAME = /^[A-Za-z0-9][A-Za-z0-9._/+-]{0,100}$/;
export const isTagName = (t: string): boolean => TAG_NAME.test(t) && !t.includes("..") && !t.includes("//") && !t.endsWith(".lock") && !t.endsWith("/") && !t.endsWith(".");
/** The numbered tag of `version` under the section's `tag` pattern. */
export const releaseTagOf = (pattern: string, version: string): string => pattern.replace("${version}", version);
/** The version a tag names under the pattern, or null when the tag doesn't fit it. */
export function versionOfTag(pattern: string, tag: string): string | null {
  const i = pattern.indexOf("${version}");
  if (i < 0) return null;
  const pre = pattern.slice(0, i);
  const post = pattern.slice(i + "${version}".length);
  if (!tag.startsWith(pre) || !tag.endsWith(post) || tag.length <= pre.length + post.length) return null;
  return tag.slice(pre.length, tag.length - post.length);
}
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z][0-9A-Za-z.-]{0,40})?$/;
const CALVER = /^\d{4}\.(0?[1-9]|1[0-2])(\.(0?[1-9]|[12]\d|3[01]))?(\.\d{1,4})?$/;
const ANY_VERSION = /^[0-9A-Za-z][0-9A-Za-z._+-]{0,60}$/;
/** Why `version` doesn't fit `scheme`, or null. */
export function versionProblem(scheme: ReleaseScheme, version: string): string | null {
  if (scheme === "semver") return SEMVER.test(version) ? null : `"${version}" is not a semantic version (X.Y.Z, an optional -pre)`;
  if (scheme === "calver") return CALVER.test(version) ? null : `"${version}" is not a calendar version (YYYY.MM, an optional .DD and .N)`;
  return ANY_VERSION.test(version) ? null : `"${version}" is not a version (letters, digits and . _ + -, at most 61)`;
}

function releaseDecl(v: unknown, merge: MergeDecl | undefined, services: readonly ServiceDecl[]): ReleaseDecl {
  const o = obj(v, "$.release");
  keysOnly(o, K.release, "$.release");
  if (o.playbook === undefined) throw new DefinitionError("$.release.playbook", "name the project's release playbook folder (it holds release.json)");
  const playbook = relPath(o.playbook, "$.release.playbook", true);
  if (playbook === ".") throw new DefinitionError("$.release.playbook", "must be a folder inside the checkout, not the checkout itself");
  let tag = RELEASE_TAG_DEFAULT;
  if (o.tag !== undefined) {
    if (typeof o.tag !== "string") throw new DefinitionError("$.release.tag", 'must be a tag pattern holding ${version} once, like "v${version}"');
    tag = o.tag;
  }
  const vars = tag.match(/\$\{[^}]*\}/g) ?? [];
  if (vars.length !== 1 || vars[0] !== "${version}") throw new DefinitionError("$.release.tag", 'must hold ${version} exactly once and no other variable, like "v${version}"');
  if (!isTagName(releaseTagOf(tag, "1.0.0"))) throw new DefinitionError("$.release.tag", "must make a valid tag name (letters, digits and . _ / + -)");
  let scheme: ReleaseScheme = "semver";
  if (o.scheme !== undefined) {
    if (!(RELEASE_SCHEMES as readonly unknown[]).includes(o.scheme)) throw new DefinitionError("$.release.scheme", `must be one of ${RELEASE_SCHEMES.join(", ")}`);
    scheme = o.scheme as ReleaseScheme;
  }
  const channels = strList(o.channels, "$.release.channels");
  if (channels.length > RELEASE_CHANNELS_MAX) throw new DefinitionError("$.release.channels", `at most ${RELEASE_CHANNELS_MAX} channels`);
  for (const [i, c] of channels.entries()) {
    if (!isTagName(c)) throw new DefinitionError(`$.release.channels[${i}]`, "must be a valid tag name (letters, digits and . _ / + -)");
    if (versionOfTag(tag, c) !== null && versionProblem(scheme, versionOfTag(tag, c)!) === null) throw new DefinitionError(`$.release.channels[${i}]`, "a channel never looks like a numbered release's tag");
  }
  if (new Set(channels).size !== channels.length) throw new DefinitionError("$.release.channels", "each channel once");
  let commit = true;
  if (o.commit !== undefined) {
    if (typeof o.commit !== "boolean") throw new DefinitionError("$.release.commit", "must be true (a release commit through the queue) or false (tag-only)");
    commit = o.commit;
  }
  const checks: MergeCheckDecl[] = [];
  if (o.checks !== undefined) {
    if (!Array.isArray(o.checks)) throw new DefinitionError("$.release.checks", "must be a list: merge check ids, or checks declared here {id, run, ...}");
    if (o.checks.length > RELEASE_CHECKS_MAX) throw new DefinitionError("$.release.checks", `at most ${RELEASE_CHECKS_MAX} checks`);
    const merged = Array.isArray(merge?.checks) ? merge!.checks : [];
    for (const [i, c] of o.checks.entries()) {
      const path = `$.release.checks[${i}]`;
      if (typeof c === "string") {
        const m = merged.find((x) => x.id === c);
        if (!m) throw new DefinitionError(path, `names no merge check "${c}" (declare it in merge.checks, or here as {id, run})`);
        const { optional: _o, needsSelect: _n, ...rest } = m;
        checks.push(rest);
        continue;
      }
      const x = obj(c, path);
      keysOnly(x, K.releaseCheck, path);
      const id = name(typeof x.id === "string" ? x.id : "", `${path}.id`);
      if (merged.some((m) => m.id === id)) throw new DefinitionError(`${path}.id`, `"${id}" is a merge check's id: name it as a string instead`);
      if (x.label !== undefined && (typeof x.label !== "string" || !x.label.trim() || x.label.length > 60)) throw new DefinitionError(`${path}.label`, "must be a short label (1 to 60 characters)");
      if (x.rerun !== undefined && typeof x.rerun !== "boolean") throw new DefinitionError(`${path}.rerun`, "must be true or false");
      if (x.leakScan !== undefined && typeof x.leakScan !== "boolean") throw new DefinitionError(`${path}.leakScan`, "must be true or false");
      const requires = strList(x.requires, `${path}.requires`);
      for (const r of requires) if (!services.some((s) => s.name === r)) throw new DefinitionError(`${path}.requires`, `names no service "${r}"`);
      checks.push({ id, label: typeof x.label === "string" ? x.label.trim() : id, run: argv(x.run, `${path}.run`), timeout: timeout(x.timeout, `${path}.timeout`, TEST_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX), rerun: x.rerun === true, requires, ...(x.leakScan === true ? { leakScan: true as const } : {}) });
    }
    if (new Set(checks.map((c) => c.id)).size !== checks.length) throw new DefinitionError("$.release.checks", "each check once");
  }
  const quietMin = o.quietMin === undefined ? RELEASE_QUIET_DEFAULT : int(o.quietMin, "$.release.quietMin", RELEASE_QUIET_MIN, RELEASE_QUIET_MAX);
  return { playbook, tag, scheme, channels, commit, checks, checkIds: checks.map((c) => c.id), quietMin };
}

export function parseDefinition(text: string): ProjectDef {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new DefinitionError("$", `not JSON (${err instanceof Error ? err.message : String(err)})`);
  }
  const o = obj(raw, "$");
  keysOnly(o, K.top, "$");
  if (o.version !== 1) throw new DefinitionError("$.version", "must be 1");
  let cap = SLOT_CAP_DEFAULT;
  if (o.slots !== undefined) {
    const s = obj(o.slots, "$.slots");
    keysOnly(s, K.slots, "$.slots");
    if (s.cap !== undefined) cap = int(s.cap, "$.slots.cap", 1, SLOT_CAP_MAX);
  }
  const host = strList(o.host, "$.host");
  for (const [i, h] of host.entries()) if (!ENV_NAME.test(h)) throw new DefinitionError(`$.host[${i}]`, "a host name is A-Z, 0-9 and _");
  if (o.setup !== undefined && !Array.isArray(o.setup)) throw new DefinitionError("$.setup", "must be an array of steps");
  const setup = ((o.setup as unknown[] | undefined) ?? []).map((s, i) => step(s, `$.setup[${i}]`, true));
  if (new Set(setup.map((s) => s.id)).size !== setup.length) throw new DefinitionError("$.setup", "step ids must be unique");
  const dataList = o.data === undefined ? [] : Object.entries(obj(o.data, "$.data")).map(([k, v]) => data(name(k, `$.data.${k}`), v, `$.data.${k}`));
  // No services (a library, a static site built elsewhere, a project with only checks): valid; up starts nothing.
  const svcObj = o.services === undefined ? {} : obj(o.services, "$.services");
  const services = Object.entries(svcObj).map(([k, v]) => service(name(k, `$.services.${k}`), v, `$.services.${k}`));
  const hooks: ProjectDef["hooks"] = {};
  if (o.hooks !== undefined) {
    const h = obj(o.hooks, "$.hooks");
    keysOnly(h, K.hooks, "$.hooks");
    if (h.probe !== undefined) {
      const p = step(h.probe, "$.hooks.probe", false);
      hooks.probe = { run: p.run, timeout: p.timeout };
    }
  }
  let sources: string[] | undefined;
  if (o.sources !== undefined) {
    const list = strList(o.sources, "$.sources");
    if (list.length > SOURCES_MAX) throw new DefinitionError("$.sources", `at most ${SOURCES_MAX} files`);
    sources = list.map((p, i) => relPath(p, `$.sources[${i}]`, true));
    if (new Set(sources).size !== sources.length) throw new DefinitionError("$.sources", "each file once");
  }
  let test: TestDecl | undefined;
  if (o.test !== undefined) {
    const t = obj(o.test, "$.test");
    keysOnly(t, K.test, "$.test");
    const requires = strList(t.requires, "$.test.requires");
    for (const r of requires) if (!services.some((x) => x.name === r)) throw new DefinitionError("$.test.requires", `names no service "${r}"`);
    if (!Array.isArray(t.smoke) || !t.smoke.length) throw new DefinitionError("$.test.smoke", "name the smoke selection: 1 to 50 selectors, green on the main checkout");
    const bad = selectorsProblem(t.smoke);
    if (bad) throw new DefinitionError("$.test.smoke", bad);
    test = { run: argv(t.run, "$.test.run"), requires, timeout: timeout(t.timeout, "$.test.timeout", TEST_TIMEOUT_DEFAULT, HOOK_TIMEOUT_MAX), smoke: t.smoke as string[] };
  }
  const def: ProjectDef = {
    version: 1,
    slots: { cap },
    host,
    setup,
    data: dataList,
    services,
    hooks,
    ...(test ? { test } : {}),
    ...(o.share !== undefined ? { share: shareDecl(o.share, services) } : {}),
    ...(o.open !== undefined ? { open: openDecl(o.open, services) } : {}),
    ...(o.deploy !== undefined ? { deploy: deployDecl(o.deploy, test) } : {}),
    ...(sources ? { sources } : {}),
    ...(o.merge !== undefined ? { merge: mergeDecl(o.merge, services) } : {}),
  };
  if (o.release !== undefined) def.release = releaseDecl(o.release, def.merge, services);
  // requires: known, scope-consistent, acyclic.
  const byName = new Map(services.map((s) => [s.name, s]));
  for (const s of services)
    for (const r of s.requires) {
      const t = byName.get(r);
      if (!t || r === s.name) throw new DefinitionError(`$.services.${s.name}.requires`, `names no other service "${r}"`);
      if (s.scope === "shared" && t.scope !== "shared") throw new DefinitionError(`$.services.${s.name}.requires`, "a shared service requires only shared services");
    }
  serviceOrder(def);
  const adopting = services.filter((s) => s.adopt);
  if (adopting.length > 1) throw new DefinitionError(`$.services.${adopting[1]!.name}.adopt`, "at most one service adopts a unit");
  // Ports: every allocated port, in every slot up to cap + 2, must fit, and no two ports of one
  // instance may coincide. Higher slots (the copies' fixed range, the scratch slots) never make a
  // file invalid: a slot whose ports overlap is only a place no copy takes (shared/project-slots.ts slotLayoutOf).
  const top = cap + 2;
  for (const s of services)
    for (const [k, p] of Object.entries(s.ports))
      if ("base" in p && p.base + top * p.stride > 65535) throw new DefinitionError(`$.services.${s.name}.ports.${k}`, `slot ${top} would need port ${p.base + top * p.stride}`);
  // Across slots too: two ports whose ranges meet (base 9000 and 9001, stride 1) would make every
  // slot's instance claim a port of its neighbour's.
  const seen = new Map<number, { key: string; slot: number }>();
  for (let slot = 0; slot <= top; slot++)
    for (const s of services)
      for (const [k, p] of Object.entries(s.ports)) {
        const n = portFor(p, slot);
        const key = `${s.name}.${k}`;
        const other = seen.get(n);
        if (other && other.key !== key) throw new DefinitionError(`$.services.${s.name}.ports.${k}`, `slot ${slot} gives it port ${n}, which ${other.key} has in slot ${other.slot}`);
        if (!other) seen.set(n, { key, slot });
      }
  // An adopted unit's ports are its own in slot 0: no slot's allocation may give one to any service.
  for (const s of adopting)
    for (const [k, n] of Object.entries(s.adopt!.ports)) {
      const other = seen.get(n);
      if (other && !(other.key === `${s.name}.${k}` && other.slot === 0)) throw new DefinitionError(`$.services.${s.name}.adopt.ports.${k}`, `port ${n} is ${other.key}'s in slot ${other.slot}`);
    }
  // Templates: every variable must be one Sova knows.
  const vars = templateVars(def);
  for (const [t, where] of templates(def)) {
    const bad = unknownVars(t, vars);
    if (bad) throw new DefinitionError(`$.${where}`, bad);
  }
  if (def.merge) {
    const mv = new Set([...vars, ...MERGE_VARS]);
    for (const [i, c] of (Array.isArray(def.merge.checks) ? def.merge.checks : []).entries())
      for (const [j, a] of c.run.entries()) {
        const bad = unknownVars(a, mv);
        if (bad) throw new DefinitionError(`$.merge.checks[${i}].run[${j}]`, bad);
      }
    for (const [i, c] of (Array.isArray(def.merge.checks) ? def.merge.checks : []).entries()) {
      for (const [k, a] of Object.entries(c.env ?? {})) {
        const bad = unknownVars(a, mv);
        if (bad) throw new DefinitionError(`$.merge.checks[${i}].env.${k}`, bad);
      }
      const tv = new Set([...mv, "test"]);
      for (const [j, a] of (c.rerunTest ?? []).entries()) {
        const bad = unknownVars(a, tv);
        if (bad) throw new DefinitionError(`$.merge.checks[${i}].rerunTest[${j}]`, bad);
      }
    }
    for (const [j, a] of (def.merge.install?.run ?? []).entries()) {
      const bad = unknownVars(a, vars);
      if (bad) throw new DefinitionError(`$.merge.install.run[${j}]`, bad);
    }
    for (const [j, a] of (def.merge.regenerate?.run ?? []).entries()) {
      const bad = unknownVars(a, mv);
      if (bad) throw new DefinitionError(`$.merge.regenerate.run[${j}]`, bad);
    }
  }
  if (def.deploy) {
    const dv = deployVars(def);
    for (const [t, where] of deployTemplates(def.deploy)) {
      const bad = unknownVars(t, dv);
      if (bad) throw new DefinitionError(`$.${where}`, bad);
    }
  }
  return def;
}

/** Services in start order: each after everything it requires (declaration order breaks ties). Throws on a cycle. */
export function serviceOrder(def: Pick<ProjectDef, "services">): ServiceDecl[] {
  const out: ServiceDecl[] = [];
  const state = new Map<string, "visiting" | "done">();
  const byName = new Map(def.services.map((s) => [s.name, s]));
  const visit = (s: ServiceDecl, chain: string[]) => {
    const st = state.get(s.name);
    if (st === "done") return;
    if (st === "visiting") throw new DefinitionError(`$.services.${s.name}.requires`, `cycle: ${[...chain, s.name].join(" → ")}`);
    state.set(s.name, "visiting");
    for (const r of s.requires) visit(byName.get(r)!, [...chain, s.name]);
    state.set(s.name, "done");
    out.push(s);
  };
  for (const s of def.services) visit(s, []);
  return out;
}

/** The services `names` need, with what they require (transitively), in start order. */
export function closureOf(def: Pick<ProjectDef, "services">, names: readonly string[]): ServiceDecl[] {
  const want = new Set<string>();
  const byName = new Map(def.services.map((s) => [s.name, s]));
  const add = (n: string) => {
    if (want.has(n)) return;
    want.add(n);
    for (const r of byName.get(n)?.requires ?? []) add(r);
  };
  for (const n of names) add(n);
  return serviceOrder(def).filter((s) => want.has(s.name));
}

export const portFor = (p: PortDecl, slot: number): number => ("fixed" in p ? p.fixed : p.base + slot * p.stride);

/** Every port of the definition in `slot`: `{service: {port: number}}`, shared services included; an adopted service's in slot 0 are its unit's. */
export function portsFor(def: Pick<ProjectDef, "services">, slot: number): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const s of def.services) {
    out[s.name] = {};
    for (const [k, p] of Object.entries(s.ports)) out[s.name]![k] = slot === 0 && s.adopt ? s.adopt.ports[k]! : portFor(p, slot);
  }
  return out;
}

/** The service slot 0 adopts (§app.project-services/adopt), if any. */
export const adoptedService = (def: Pick<ProjectDef, "services">): ServiceDecl | null => def.services.find((s) => s.adopt) ?? null;

// ---- templates (§app.project-services/contract) ------------------------------------------------

const FIXED_VARS = ["slot", "instance", "project", "checkout", "main", "branch", "data"];

function templateVars(def: ProjectDef): Set<string> {
  const v = new Set(FIXED_VARS);
  for (const d of def.data) v.add(`data.${d.name}`);
  for (const s of def.services) for (const k of Object.keys(s.ports)) v.add(`ports.${s.name}.${k}`);
  for (const h of def.host) v.add(`host.${h}`);
  return v;
}

const TOKEN = /\$\$|\$\{([^}]*)\}|\$/g;

/** Why a template is bad (an unknown variable, a stray `$`), or null. */
function unknownVars(t: string, vars: Set<string>): string | null {
  for (const m of t.matchAll(TOKEN)) {
    if (m[0] === "$$") continue;
    if (m[0] === "$") return 'a lone "$" (write $$ for a literal $, ${name} for a variable)';
    if (!vars.has(m[1]!)) return `unknown template variable \${${m[1]}}`;
  }
  return null;
}

/** Render a template with `vars` (every name must be there: the parse checked them). */
export function render(t: string, vars: Readonly<Record<string, string>>): string {
  return t.replace(TOKEN, (m, key: string | undefined) => {
    if (m === "$$") return "$";
    const v = key === undefined ? undefined : vars[key];
    if (v === undefined) throw new Error(`template variable \${${key}} has no value`);
    return v;
  });
}

/** `SOVA_PORT_<SERVICE>_<PORT>`'s name part: upper case, anything else `_`. */
export const envPart = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "_");

// ---- the result (§app.project-services/result) -------------------------------------------------

export type InstanceState = "absent" | "stopped" | "running" | "degraded";
export type StepKind = "setup" | "data" | "hook" | "build" | "start" | "ready" | "reload" | "stop" | "check" | "worktree" | "slot" | "test" | "link";
export interface Step {
  id: string;
  kind: StepKind;
  result: "done" | "skipped" | "failed";
  ms: number;
  detail?: string;
  fingerprint?: string;
}
export type ServiceState = "stopped" | "starting" | "ready" | "degraded" | "failed" | "external";
export interface ServiceView {
  name: string;
  scope: "checkout" | "shared";
  kind: "process" | "static" | "container";
  state: ServiceState;
  unit: string | null;
  pid: number | null;
  ports: Record<string, number>;
  ready?: { probe: string; ok: boolean; ms: number };
  detail?: string;
  /** The resident memory of its unit's processes now, while a process or container service runs. */
  rssBytes?: number;
  /** It failed too often in a short time and gave up restarting (the start limit, §app.project-services/supervisor):
      `failed` until someone starts it again (up, apply), through a server restart too. */
  gaveUp?: true;
  /** It failed and waits for, or is in, its next try within the restart limit (§app.project-services/supervisor). */
  restarting?: RestartingView;
  /** Sova's record of the give-up, with `gaveUp` (§app.project-services/status-logs). */
  giveUp?: GiveUpView;
}
/** `try`: the try now under way or waited for, its failures in a row plus 1 (the first restart is try 2). */
export interface RestartingView {
  try: number;
  of: 5;
}
export type GiveUpRule = "in-a-row" | "in-an-hour" | "system-limit";
export interface GiveUpView {
  rule: GiveUpRule;
  /** How many tries it failed. */
  tries: number;
  /** The last try's time (ISO). */
  at: string;
  /** The last try's exit code, null when none is known. */
  exit: number | null;
  /** Its last 5 log lines, oldest first. */
  lines: string[];
}
export interface DataView {
  name: string;
  kind: "dir" | "hook";
  ref: string;
  exists: boolean;
}
export interface InstanceSummary {
  instance: string;
  slot: number;
  generation: number;
  checkout: string;
  branch: string | null;
  state: InstanceState;
  services: ServiceView[];
  createdBy: string;
  /** Its active share links (§app.project-services/share). */
  links: LinkView[];
  /** The endpoints its definition lets it share, and why it can't when it can't (null: it can). */
  share: { endpoints: string[]; refused: string | null };
}
/** One share link of an instance (§app.project-services/share). `url` only for the operator, never in a tool result. */
export interface LinkView {
  id: string;
  instance: string;
  endpoint: string;
  port: number;
  createdAt: string;
  expiresAt: string;
  state: "active" | "expired" | "revoked";
  createdBy: string;
  url?: string;
}
export interface Check {
  id: string;
  ok: boolean;
  detail: string;
  ms?: number;
}
export interface LogLine {
  t: string;
  service: string;
  text: string;
}
/** One service's resident memory over a conformance run: its peak, and its steady reading (null: never read). */
export interface MemoryReading {
  peakBytes: number | null;
  steadyBytes: number | null;
}
/** Each scratch instance's memory (the sum of its services), and each service's (§app.project-services/conform). */
export interface ConformMemory {
  instances: (MemoryReading & { label: "A" | "B"; services: (MemoryReading & { name: string })[] })[];
}
export interface ConformLog {
  label: "A" | "B";
  /** A service's name, or `step:<unit step>` (`step:setup-<id>`, `step:build-<service>`, `step:data-<name>-provision`) for a failed step. */
  service: string;
  state: string;
  lines: string[];
}
export const CONFORM_LOG_LINES = 80;
export interface ConformReport {
  suiteVersion: number;
  defHash: string;
  ref: string;
  pass: boolean;
  checks: Check[];
  leaks: string[];
  /** On a failed run: the last lines of each service (or step) that was not ready or failed, read before teardown. */
  logs?: ConformLog[];
  memory?: ConformMemory;
  /** What the run says besides its checks: its scratch slots' ports overlapping other places' (§app.project-services/instances). */
  notes?: string[];
}
export interface TestFailure {
  name: string;
  message?: string;
  file?: string;
  line?: number;
}
/** A test run's result (§app.project-services/test): counts are null when the runner wrote none. */
export interface TestsReport {
  select: string[];
  pass: boolean;
  passed: number | null;
  failed: number | null;
  errors: number | null;
  skipped: number | null;
  failures: TestFailure[];
  exit: number | null;
  timedOut: boolean;
  ms: number;
  peakBytes: number | null;
}
export const FAILURES_MAX = 50;
export const FAILURE_MESSAGE_MAX = 2000;
/** A target's deploy standing (§app.project-runtime/deploy-standing): declared by main's deploy, or not any more. */
export type DeployStanding = "declared" | "none";
/** One step as Sova renders it: its argv with `${host.…}` resolved on this host (`unset`: the names this host lacks), `${commit}` and the like kept. */
export interface DeployReviewStep {
  key: string;
  list: "credentials" | "plan" | "build" | "steps" | "rollback";
  id: string;
  argv: string[];
  unset: string[];
}
export interface DeployTargetReview {
  name: string;
  about: string;
  /** The branch a commit must be on (declared, else main's). */
  branch: string;
  steps: DeployReviewStep[];
  credentials: { name: string; kind: DeployCredentialDecl["kind"] }[];
  verify: { url: string; expect: number; unset: string[] } | null;
  rollback: "steps" | "redeploy-previous" | { none: string };
  tests: DeployTargetDecl["requires"]["tests"];
}
/** A deploy section as Sova renders it on this host (§app.project-runtime/run-report). */
export interface DeployReview {
  deployHash: string;
  targets: DeployTargetReview[];
}
export type DeployKind = "deploy" | "rollback";
export type DeployState = "running" | "succeeded" | "failed" | "verify-failed" | "interrupted";
export interface DeployStepRun {
  key: string;
  exit: number | null;
  ms: number;
  timedOut?: boolean;
}
/** One deploy (or rollback) of a target, as deploy.status and deploy.run answer it. */
export interface DeployRecordView {
  id: string;
  target: string;
  kind: DeployKind;
  commit: string;
  planId: string;
  deployHash: string;
  by: string;
  startedAt: string;
  endedAt: string | null;
  state: DeployState;
  steps: DeployStepRun[];
  verify: { url: string; status: number | null; ok: boolean; detail: string } | null;
  /** The operator's typed reasons for what the plan let through (§app.project-services/deploy-plan). */
  overrides: { tests?: string; dirty?: string };
  /** Why it failed, when it did. */
  detail?: string;
}
/** A plan (§app.project-services/deploy-plan): good for 15 minutes, once. */
export interface DeployPlanView {
  planId: string;
  project: string;
  target: string;
  kind: DeployKind;
  commit: string;
  deployHash: string;
  createdAt: string;
  expiresAt: string;
  checks: Check[];
  overrides: { tests?: string; dirty?: string };
  /** What deploy.run will run, resolved, in order. */
  steps: { key: string; argv: string[] }[];
  verify: { url: string; expect: number } | null;
}
export interface DeployTargetView {
  name: string;
  about: string;
  standing: DeployStanding;
  /** Its deploy now, or the last one. */
  last: DeployRecordView | null;
  /** The last verified deploy's commit (redeploy-previous goes back before it). */
  verifiedCommit: string | null;
  rollback: "steps" | "redeploy-previous" | { none: string };
  /** An overseer's open request to deploy (§app.project-services/deploy-callers). */
  request: DeployRequestView | null;
}
export interface DeployRequestView {
  id: string;
  target: string;
  commit: string | null;
  why: string;
  by: string;
  at: string;
}
/** The deploy verbs' own key in the result. */
export interface DeployReport {
  /** Main's deploy hash (deploy.status, deploy.check: the ref's), null when it declares none. */
  deployHash: string | null;
  targets?: DeployTargetView[];
  plan?: DeployPlanView;
  record?: DeployRecordView;
  history?: DeployRecordView[];
  request?: DeployRequestView;
}
export interface VerbError {
  code: ErrorCode;
  message: string;
  step?: string;
  service?: string;
}
export interface VerbResult {
  v: 1;
  verb: AnyVerb;
  project: string | null;
  instance: string | null;
  slot: number | null;
  generation: number | null;
  checkout: string | null;
  branch: string | null;
  ok: boolean;
  changed: boolean;
  state: InstanceState;
  steps: Step[];
  services: ServiceView[];
  data: DataView[];
  links: LinkView[];
  instances?: InstanceSummary[];
  lines?: LogLine[];
  checks?: Check[];
  conform?: ConformReport;
  tests?: TestsReport;
  deploy?: DeployReport;
  /** The merge verbs' answer (shared/merge-queue.ts). */
  merge?: import("./merge-queue").MergeReport;
  /** The release verbs' answer (shared/release.ts). */
  release?: import("./release").ReleaseReport;
  error?: VerbError;
  defHash: string | null;
  at: string;
}

/** The result with its keys in the one fixed order (§app.project-services/result). */
export function ordered(r: VerbResult): VerbResult {
  const out: VerbResult = {
    v: 1,
    verb: r.verb,
    project: r.project,
    instance: r.instance,
    slot: r.slot,
    generation: r.generation,
    checkout: r.checkout,
    branch: r.branch,
    ok: r.ok,
    changed: r.changed,
    state: r.state,
    steps: r.steps,
    services: r.services,
    data: r.data,
    links: r.links,
    ...(r.instances !== undefined ? { instances: r.instances } : {}),
    ...(r.lines !== undefined ? { lines: r.lines } : {}),
    ...(r.checks !== undefined ? { checks: r.checks } : {}),
    ...(r.conform !== undefined ? { conform: r.conform } : {}),
    ...(r.tests !== undefined ? { tests: r.tests } : {}),
    ...(r.deploy !== undefined ? { deploy: r.deploy } : {}),
    ...(r.merge !== undefined ? { merge: r.merge } : {}),
    ...(r.release !== undefined ? { release: r.release } : {}),
    ...(r.error !== undefined ? { error: r.error } : {}),
    defHash: r.defHash,
    at: r.at,
  };
  return out;
}

/** Whether `v` is a result of this shape (keys, order and closed values), for tests and clients. */
export function isVerbResult(v: unknown): v is VerbResult {
  if (!isObj(v)) return false;
  const keys = Object.keys(v);
  const want = ["v", "verb", "project", "instance", "slot", "generation", "checkout", "branch", "ok", "changed", "state", "steps", "services", "data", "links"];
  if (keys.slice(0, want.length).join() !== want.join()) return false;
  const tail = keys.slice(want.length);
  const optional = ["instances", "lines", "checks", "conform", "tests", "deploy", "merge", "release", "error"];
  const fixedTail = ["defHash", "at"];
  if (tail.slice(-2).join() !== fixedTail.join()) return false;
  const mid = tail.slice(0, -2);
  if (mid.some((k) => !optional.includes(k)) || mid.join() !== optional.filter((k) => mid.includes(k)).join()) return false;
  if (v.v !== 1 || !isVerb(v.verb) || typeof v.ok !== "boolean" || typeof v.changed !== "boolean") return false;
  if (!["absent", "stopped", "running", "degraded"].includes(v.state as string)) return false;
  if (v.error !== undefined && !(isObj(v.error) && (ERROR_CODES as readonly unknown[]).includes(v.error.code) && typeof v.error.message === "string")) return false;
  if (v.error !== undefined && v.ok) return false;
  return Array.isArray(v.steps) && Array.isArray(v.services) && Array.isArray(v.data) && Array.isArray(v.links);
}

// ---- Settings → Merge Queue: the project definition's read point ---------------------------------------------

/** Settings → Merge Queue's read point answer for the project-file values: each value in force, what is stored and why. */
export interface MergeDefInForce {
  "merge-queue.land": { value: string; why: "stored" | "default"; stored: string | undefined };
  "merge-queue.squash": { value: boolean; why: "stored" | "default"; stored: boolean | undefined };
  "merge-queue.push": { value: boolean | null; why: "stored" | "default"; stored: boolean | null | undefined };
  "merge-queue.delete-branches": { value: boolean; why: "stored" | "default"; stored: boolean | undefined };
  "merge-queue.scan": { value: string; why: "stored" | "default"; stored: string | undefined };
  "merge-queue.checks": { value: unknown[] | "none" | null; why: "stored" | "default"; stored: unknown[] | "none" | null | undefined };
  "merge-queue.reuse": { value: boolean; why: "stored" | "default"; stored: boolean | undefined };
  "merge-queue.review": { value: boolean; why: "stored" | "default"; stored: boolean | undefined };
}

/** The stored/default answer for one value read from a valid definition (undefined: the key is absent). */
const defAnswer = <T>(value: T | undefined, dflt: T) => (value !== undefined ? { value, why: "stored" as const, stored: value } : { value: dflt, why: "default" as const, stored: undefined });

/**
 * The one read point of Settings → Merge Queue's project values (rule R3): the project's working
 * `.sova/project.json` (root's file), parsed whole and strictly with parseDefinition — one value it refuses, or a
 * missing/unreadable/other-version file, and every value is its default (the queue reads no definition). The eight
 * settings' answers are the definition's `merge` section as written, read afresh at every call: land (absent: local),
 * squash, push (absent: null), deleteBranches, scan (absent: names-and-secrets), checks (absent: null), reuse (absent:
 * true; any value but false is true), and review (a kit folder is named: true, else absent: false). The committed
 * target's definition the queue and worktrees read through git show, and the Merge Queue screen's own confirm commit
 * that writes this file, are left as they are. `text` is a caller's own single read of that file: when given, it is
 * parsed instead of reading the file again (server/project-settings.ts reads the file once for its services and
 * merge-queue rows, so the two can't disagree).
 */
export function mergeDefInForce(root: string, file?: string, text?: string): MergeDefInForce {
  const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process;
  const fs = proc?.getBuiltinModule?.("node:fs") as typeof import("node:fs") | undefined;
  const path = proc?.getBuiltinModule?.("node:path") as typeof import("node:path") | undefined;
  const at = file ?? (path ? path.join(root, CONTRACT_FILE) : `${root}/${CONTRACT_FILE}`);
  let def: ProjectDef | null;
  try {
    def = parseDefinition(text !== undefined ? text : (fs as typeof import("node:fs")).readFileSync(at, "utf8"));
  } catch {
    def = null;
  }
  const m: MergeDecl = def?.merge ?? {};
  return {
    "merge-queue.land": defAnswer(m.land, "local"),
    "merge-queue.squash": defAnswer(m.squash, false),
    "merge-queue.push": defAnswer(m.push, null),
    "merge-queue.delete-branches": defAnswer(m.deleteBranches, false),
    "merge-queue.scan": defAnswer(m.scan, "names-and-secrets"),
    "merge-queue.checks": defAnswer(m.checks as unknown[] | "none" | undefined, null),
    "merge-queue.reuse": defAnswer(m.reuse === undefined ? undefined : m.reuse !== false, true),
    "merge-queue.review": defAnswer(m.review === undefined ? undefined : true, false),
  };
}
