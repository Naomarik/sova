// Opening a hosted chat's pi runtime (§app.harness/session-open): the session file, pi's services and
// session, the extension flags in pi's words, the model a message-less session opens on, and the deferral
// that keeps an open from writing (quirk P1). The chat (server/chat-manager.ts) decides the policy (special
// loadouts, profile, loadout, defaults) in its `build`, from the read this hands it; nothing here decides.
import {
  type AgentSession,
  type AgentSessionRuntime,
  type CreateAgentSessionRuntimeFactory,
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type { HarnessSession, SessionRead, StateView } from "../../../shared/harness";
import { applyForkCacheRouting } from "../../../pi-config/extensions/subagents/fork/cache.ts";
import { instrumentModelRuntime } from "../../../pi-config/extensions/llm-inflight/runtime.ts";
import { markDegraded } from "../../../pi-config/extensions/llm-inflight/tracker.ts";
import { applyModelLevels, type ComposedModel, modelFetchEnabled, onLevelsUpdated, refreshStale } from "../../../pi-config/extensions/model-levels/core.ts";
import { installWorkerNice, lowerToolCommands } from "../../process-priority";
import { warmOnlyWhileStreaming } from "./cache-warming";
import { steerAllAtOnce } from "./queue-modes";
import { agentRoot } from "../../state-root";
import { withContextScope } from "./resources";
import type { PiExtensionFactory, PiLoaderOptions, PiToolDefinition } from "./extension-types";
import { installOwnCode, ownCodeLoader } from "./own-code";
import { sandboxBus } from "./shell";
import { liveRead } from "./reader";
import { withSkillSources } from "./skill-sources";
import { PiHarnessSession } from "./session";
import { piSessionState } from "./state";
import { currentTheme } from "./ui-bridge";
import { followFireworksSession, installFireworksHere, recordedFireworksModel } from "./fireworks";
import { keepRecordedAntigravityModel, noRetryOnAntigravity, syncAntigravityProvider } from "./antigravity";
import { isLegacyClaudeId, resolveLegacyClaude } from "../../../pi-config/extensions/claude-code/catalog.ts";
import { SLIM_TOOLS_FLAG } from "../../../pi-config/extensions/mode/slim-tools.ts";

export type { PiExtensionFactory, PiLoaderOptions, PiModelRuntime, PiToolDefinition } from "./extension-types";

/**
 * The extension flags a runtime starts with, by meaning; Sova decides each value (server/chat-manager.ts
 * sessionFlags), this file names them.
 *
 * - `outline`: topic-outline summarizes headless (`topic-outline-headless`, a boolean flag: the SDK sets it
 *   true whatever the value).
 * - `target`: a remote session's target, switching pi-config's remote extension on (`target`).
 * - `claudeCode`: the claude-code extension registers the Claude Code CLI's models (`claude-code-provider`,
 *   pi-config/extensions/claude-code/provider/index.ts CLAUDE_PROVIDER_FLAG).
 * - `review`: adversarial review (`adversarial-review`, server/modes/engine.ts REVIEW_FLAG).
 * - `replyShapeOff`: no reply shape in the mode section (`reply-shape-off`, server/modes/engine.ts
 *   REPLY_SHAPE_OFF_FLAG): Sova's own machine-facing chats, the merge thread, its reviewers and the release thread.
 * - `noHelperProfile`: no built-in helper profile while no default is chosen (`no-helper-profile`, server/modes/engine.ts
 *   NO_HELPER_PROFILE_FLAG): Sova's own chats (the merge thread, its reviewers, release chats, the Overseer).
 * - `alignVisuals`: the align mode's Visuals as the chat's launch record has them (`align-visuals`, `on` or
 *   `off`, server/modes/engine.ts VISUALS_FLAG); absent, the engine reads mode-align.json.
 * - `slimTools`: a main chat's slim tool forms (`slim-tools` = `fold`, pi-config/extensions/mode/slim-tools.ts): every
 *   main chat Sova hosts has it; absent (a worker) sets no flag, and the extensions keep their long forms.
 * - `link`: this server's bound origin and its per-install token for the `link` extension (`sova-link`,
 *   `sova-link-token`), and which of its tools the session gets (`sova-link-tools`): `member`, all seven
 *   from its start; `legacy`, all seven once the server's `sova:link-live` hook says it is in a live
 *   link, else only those its transcript already declares, until a compaction in no live link drops
 *   them (pi-config/extensions/link/index.ts). In-process only: never argv, never env.
 */
export interface OpenFlags {
  outline?: boolean;
  target?: string;
  claudeCode?: boolean;
  review?: boolean;
  alignVisuals?: boolean;
  replyShapeOff?: boolean;
  noHelperProfile?: boolean;
  slimTools?: boolean;
  link?: { origin: string; token: string; tools: "member" | "legacy" };
  /** The cwd is the home folder standing in for a stored folder that is gone: the sandbox must not
      make it a writable root (§app.shell/missing-folder-home). */
  cwdNotWritable?: boolean;
  /** The sandbox's read-only level whatever the policy file says (the merge thread: its tools write only in their tmp). */
  sandboxReadOnly?: boolean;
  /** Start with the sandbox On, which the chat can't lower (the sandbox extension's `--sandbox on`). */
  sandboxOn?: boolean;
  /** A worker chat's own extension flags (`--name value` on an RPC worker's argv), set last. */
  extra?: Record<string, string | true>;
}

/** The flags as pi's extension flag values, in the order they have always been set. */
export function extensionFlagValues(f: OpenFlags): Map<string, boolean | string> {
  const flags = new Map<string, boolean | string>(f.outline ? [["topic-outline-headless", true]] : []);
  if (f.target) flags.set("target", f.target);
  if (f.claudeCode) flags.set("claude-code-provider", true);
  if (f.review) flags.set("adversarial-review", true);
  if (f.alignVisuals !== undefined) flags.set("align-visuals", f.alignVisuals ? "on" : "off");
  if (f.replyShapeOff) flags.set("reply-shape-off", true);
  if (f.noHelperProfile) flags.set("no-helper-profile", true);
  if (f.slimTools) flags.set(SLIM_TOOLS_FLAG, "fold");
  if (f.link) {
    flags.set("sova-link", f.link.origin);
    flags.set("sova-link-token", f.link.token);
    flags.set("sova-link-tools", f.link.tools);
  }
  if (f.cwdNotWritable) flags.set("sandbox-cwd-not-writable", true);
  if (f.sandboxReadOnly) flags.set("sandbox-read-only", true);
  if (f.sandboxOn) flags.set("sandbox", "on");
  for (const [name, value] of Object.entries(f.extra ?? {})) flags.set(name, value);
  return flags;
}

/**
 * The model-levels extension's levels for models.json providers pi has no catalog for, applied to the
 * shared runtime straight from its cache (pi-config/extensions/model-levels/core.ts), so GET /api/models
 * is right before any chat binds the extension. Re-applied whenever fresh metadata lands; a hosted
 * session's own copy of the extension then finds nothing to change. The server also re-applies when
 * another process writes the file (model-sync.ts watchLevelsFile, through reapplyModelLevels).
 * `ollama-cloud` is never fetched here: only the server's check does (model-sync.ts).
 */
export function applyModelLevelsAtBoot(runtime: ModelRuntime, agentDir: string, fetch = modelFetchEnabled(process.env)): string[] {
  return levelsApplier(runtime, agentDir, fetch)();
}

/** applyModelLevelsAtBoot's apply, kept to run again; listening for fresh metadata and starting the fetch once. */
function levelsApplier(runtime: ModelRuntime, agentDir: string, fetch: boolean): () => string[] {
  const apply = () => {
    try {
      return applyModelLevels(
        {
          models: () => runtime.getModels() as unknown as ComposedModel[],
          register: (provider, models) => runtime.registerProvider(provider, { models } as unknown as Parameters<ModelRuntime["registerProvider"]>[1]),
        },
        { agentDir },
      );
    } catch {
      return [];
    }
  };
  onLevelsUpdated(apply);
  if (fetch) void refreshStale({ agentDir });
  return apply;
}

let sharedApply: (() => string[]) | null = null;

/** Apply the metadata file to the shared runtime again (it changed on disk); nothing before the runtime exists. */
export async function reapplyModelLevels(): Promise<string[]> {
  if (!modelRuntimePromise) return [];
  await modelRuntimePromise.catch(() => undefined);
  return sharedApply?.() ?? [];
}

/**
 * Re-read the Claude Code provider's models into this process's shared runtime (its refreshModels
 * returns the catalog as it is now, with no network), so a learned model is listed with no restart.
 */
export async function reapplyClaudeModels(): Promise<void> {
  if (!modelRuntimePromise) return;
  const runtime = await modelRuntimePromise.catch(() => undefined);
  await runtime?.refresh({ allowNetwork: false, providers: ["claude-code-cli"] });
}

/**
 * Register or remove the Antigravity provider on this process's shared runtime as the switch and the stored model
 * list say now (after a switch flip or a fresh model list).
 */
export async function reapplyAntigravityModels(): Promise<boolean> {
  if (!modelRuntimePromise) return false;
  const runtime = await modelRuntimePromise.catch(() => undefined);
  return runtime ? syncAntigravityProvider(runtime) : false;
}

/** Whether model metadata may be fetched (model levels, pi's built-in catalogs): the extension's own
    rule (core.ts), so the server's boot fetches and every hosted session's extension follow one switch. */
export { modelFetchEnabled };

let modelRuntimePromise: Promise<ModelRuntime> | null = null;
/** The one pi model runtime this process shares across every session. */
export function getModelRuntime(): Promise<ModelRuntime> {
  modelRuntimePromise ??= ModelRuntime.create().then(
    async (runtime) => {
      // Every pi call of this process (hosted chats, compaction, warming, one-shots) passes through
      // this one runtime: count it here, before anything can call it. One that can't be
      // instrumented leaves this host's count partial, never a silent 0.
      if (instrumentModelRuntime(runtime) === "unsupported") markDegraded("server-runtime");
      const fetch = modelFetchEnabled(process.env);
      sharedApply = levelsApplier(runtime, agentRoot(), fetch);
      sharedApply();
      // Antigravity's models while Settings → Experimental's switch is on (§app/antigravity-provider).
      try {
        syncAntigravityProvider(runtime);
      } catch (err) {
        console.warn(`[chat] antigravity provider: ${err instanceof Error ? err.message : String(err)}`);
      }
      // Fireworks' models as the server's last check left them, for this process's key (§app/fireworks-provider):
      // awaited, so no chat or worker opens on pi's own list or address.
      await installFireworksHere(runtime);
      // pi's own built-in catalogs, from pi.dev in the background, as pi's TUI does at its start
      // (its own 4-hour rule decides whether anything is fetched).
      if (fetch) void runtime.refresh().catch(() => {});
      return runtime;
    },
    (err) => {
      modelRuntimePromise = null;
      throw err;
    },
  );
  return modelRuntimePromise;
}

/**
 * Build services for a webapp runtime.
 *
 * A flag no extension registered is NOT fatal: the SDK reports `Unknown option: --<flag>` as a
 * services diagnostic and carries on (verified against 0.86.1 with the switch on and a
 * claude-code extension that does not register it yet — the session still opened and every other
 * model still worked). That is what makes the always-on provider flag safe with an older
 * pi-config: the provider is simply absent, and the diagnostic below says why. A loadout that loads
 * no extension gets no flag at all (a flag nobody registered only logs "Unknown option"), and its
 * `flags` are never read.
 */
async function servicesForCwd(cwd: string, modelRuntime: ModelRuntime, flags: () => OpenFlags, loader: PiLoaderOptions, scopeCwd: string = cwd, folderUntrusted = false) {
  // Its workers and tool commands start below the server (§app.load-priority/workers).
  installWorkerNice();
  // Every Sova extension from this process's own copy, discovered and listed alike, and Sova's mode
  // engine in the mode slot (§app.chat-processes/code-generations, own-code.ts).
  installOwnCode();
  // A worker's and an ordinary chat's alike; the same as the setup card's read of a folder (resources.ts).
  // The extensions' bus is Sova's, so the user's own commands see the sandbox's state (shell.ts, P40).
  const sandbox = sandboxBus();
  // Its starting context files cut to its own folder and repository first, whatever the build asked (P44).
  const resourceLoaderOptions = { ...ownCodeLoader(withContextScope(withSkillSources(cwd, loader), scopeCwd, agentRoot())), eventBus: sandbox.bus };
  const services = await createAgentSessionServices({
    cwd,
    modelRuntime,
    // A loader that loads no extension reads no flag; a worker's loads only its own sources, which do.
    extensionFlagValues: resourceLoaderOptions.noExtensions && !resourceLoaderOptions.additionalExtensionPaths?.length ? new Map() : extensionFlagValues(flags()),
    resourceLoaderOptions,
    ...(folderUntrusted ? { settingsManager: SettingsManager.create(cwd, agentRoot(), { projectTrusted: false }) } : {}),
  });
  sandbox.attach(services);
  lowerToolCommands(services.settingsManager);
  // Steers sent while the chat is busy land together, at the agent's next step (P28 steer-all).
  steerAllAtOnce(services.settingsManager);
  // The prompt cache is kept warm while a reply streams, never once the chat is idle (P47 no-idle-warming).
  warmOnlyWhileStreaming(services.settingsManager);
  return services;
}

/**
 * Register the Claude Code provider without waiting for the user to open a session.
 *
 * The provider registers from the claude-code extension's session_start, straight into the
 * ModelRuntime it is handed — and Sova shares one runtime across every session, so building a
 * throwaway services instance with the flag set is enough to make claude-code-cli/* appear in
 * GET /api/models for the picker. The instance is discarded; only the registration outlives it.
 *
 * Best-effort by design: the CLI may be missing or unauthenticated, and neither is a reason to
 * fail startup. A failure just means the models are absent until a session opens.
 *
 * `onStep` hears Sova's own name for each step as it begins (a chat process's start-up trail,
 * §app.chat-processes/boot-log); by default nothing does. The discovered extensions load here as in
 * a chat: Sova's own copy of each, and Sova's mode engine in the mode slot (own-code.ts).
 */
export async function warmClaudeCodeProvider(
  modelRuntime: ModelRuntime,
  cwd: string,
  extensionFactories: PiExtensionFactory[],
  onStep: (step: string) => void = () => {},
): Promise<void> {
  try {
    onStep("extensions load");
    installOwnCode();
    // The provider flag alone: the throwaway session needs nothing else, and the link flags would
    // read the access token, which throws (and logs its problem again) when the token file is damaged.
    const services = await createAgentSessionServices({
      cwd,
      modelRuntime,
      extensionFlagValues: extensionFlagValues({ claudeCode: true }),
      resourceLoaderOptions: { extensionFactories: [...extensionFactories] },
    });
    for (const d of services.diagnostics) console.warn(`[chat] claude-code warm-up ${d.type}: ${d.message}`);
    // The flag is only visible from session_start, and session_start is emitted by
    // AgentSession.bindExtensions (dist/core/agent-session.js:2029) — NOT by creating the session.
    // So the warm-up has to go all the way to bindExtensions, exactly as a real chat does, or the
    // extension factory runs and registers nothing (verified: the factory logs, session_start
    // never fires). SessionManager.create() defers writing until the first user or assistant message
    // (P11; agents/server/harness/overview.md, "SDK surprises"), and this session never prompts, so no file is left behind.
    onStep("warm session");
    const { session } = await createAgentSessionFromServices({ services, sessionManager: SessionManager.create(cwd) });
    currentTheme(); // extensions may read the theme singleton at session_start; initialize it first
    onStep("extensions start");
    await session.bindExtensions({
      mode: "rpc",
      onError: (err) => console.warn(`[chat] claude-code warm-up extension error (${err.extensionPath}): ${err.error}`),
    });
    // The registration now lives in the shared runtime; the session itself must not outlive the
    // warm-up, or every extension's session_start side effects (timers, live records) would.
    //
    // Shut the extensions down BEFORE disposing, which is what AgentSessionRuntime.dispose does
    // (agent-session-runtime.js:296 — emitSessionShutdownEvent, then session.dispose). A bare
    // session.dispose() skips session_shutdown, and extensions that armed a timer at session_start
    // then fire it against a disposed session: the sessions extension's focus-discovery timeout
    // did exactly that, throwing "This extension ctx is stale after session replacement or reload"
    // as an unhandledRejection on every warm-up.
    onStep("extensions stop");
    if (session.extensionRunner.hasHandlers("session_shutdown")) {
      await session.extensionRunner.emit({ type: "session_shutdown", reason: "quit" });
    }
    session.dispose();
  } catch (err) {
    console.warn(`[chat] claude-code warm-up failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A model as the runtime resolves it, without naming pi-ai's `Model` (not re-exported by the SDK entry). */
type ResolvedModel = NonNullable<ReturnType<ModelRuntime["getModel"]>>;

/**
 * The model a MESSAGE-LESS session records for itself, for openSession to pass as
 * `createAgentSessionFromServices`' `model`. The SDK restores a session's recorded model only
 * when the branch already has messages (sdk.js gates the restore on `messages.length > 0`), and
 * a session can record a model_change and nothing else (its model set before its first message)
 * — so without this, its runtime resolves the server default and the first turn runs a model
 * nobody chose.
 * Once the branch has messages the SDK does this itself, which is why the message-less case is
 * the only one answered here. The two guards are the SDK's own restore guards (getModel, then
 * hasConfiguredAuth): on either failure the answer is undefined and the SDK falls back —
 * binding a recorded model must never fail the open.
 */
export function recordedModelForEmptyBranch(
  sessionManager: Pick<SessionManager, "buildSessionContext">,
  modelRuntime: Pick<ModelRuntime, "getModel" | "hasConfiguredAuth">,
): ResolvedModel | undefined {
  const context = sessionManager.buildSessionContext();
  if (context.messages.length > 0 || !context.model) return undefined;
  const model = modelRuntime.getModel(context.model.provider, context.model.modelId);
  return model && modelRuntime.hasConfiguredAuth(model.provider) ? model : undefined;
}

/** The providers whose recorded model ids may be old Claude ids. */
const CLAUDE_PROVIDERS = new Set(["claude-code-cli", "claude"]);

/**
 * A session whose recorded model (its last model change or reply, as buildSessionContext reports
 * it) is an old Claude id the registry no longer has (`claude-code-cli/opus[1m]`, from before Sova's
 * Claude catalog): the catalog model it means (§app.claude-code-provider/legacy-ids), so the chat
 * reopens on that and not on the server's default. Nothing is written: the SDK appends no model
 * change for a session with messages, and the next reply records the catalog id itself. The same
 * guards as the SDK's restore: undefined when the registry or auth can't give it.
 */
export function legacyClaudeModelForOpen(
  sessionManager: Pick<SessionManager, "buildSessionContext">,
  modelRuntime: Pick<ModelRuntime, "getModel" | "hasConfiguredAuth">,
): ResolvedModel | undefined {
  const recorded = sessionManager.buildSessionContext().model;
  if (!recorded || !CLAUDE_PROVIDERS.has(recorded.provider) || !isLegacyClaudeId(recorded.modelId)) return undefined;
  if (modelRuntime.getModel(recorded.provider, recorded.modelId)) return undefined;
  const target = resolveLegacyClaude(recorded.modelId);
  const model = target ? modelRuntime.getModel(recorded.provider, target.id) : undefined;
  return model && modelRuntime.hasConfiguredAuth(model.provider) ? model : undefined;
}

/** The recorded choice outranks an eligible global default; undefined leaves the SDK
 *  to choose. savedDefault has already passed the pristine-session and available/auth checks. */
export function modelForSessionOpen(
  sessionManager: Pick<SessionManager, "buildSessionContext">,
  modelRuntime: Pick<ModelRuntime, "getModel" | "hasConfiguredAuth">,
  savedDefault: ResolvedModel | undefined,
): ResolvedModel | undefined {
  return recordedModelForEmptyBranch(sessionManager, modelRuntime) ?? legacyClaudeModelForOpen(sessionManager, modelRuntime) ?? savedDefault;
}

/**
 * The thinking level a MESSAGE-LESS session records for itself (a thinking_level_change on its
 * branch), for openSession to pass as `thinkingLevel`: like the model, the SDK restores a recorded
 * level only once the branch has messages, so without this a level set before the first message
 * would be lost at the next open.
 */
export function recordedThinkingForEmptyBranch(sessionManager: Pick<SessionManager, "buildSessionContext" | "getBranch">): string | undefined {
  const context = sessionManager.buildSessionContext();
  if (context.messages.length > 0 || !sessionManager.getBranch().some((e) => e.type === "thinking_level_change")) return undefined;
  return context.thinkingLevel;
}

/** A branch's resolved context, as buildSessionContext() reports it. */
type BranchContext = ReturnType<SessionManager["buildSessionContext"]>;

/**
 * Whether the runtime's construction-time model append only restates what the branch already
 * records. The SDK appends the model it was built with for a session with no messages
 * (sdk.js:261), and a message-less file that already records exactly that model would get a
 * second identical `model_change` on the first prompt, and transcript.ts renders one `Model:`
 * row per entry: the session would open with the same row twice.
 * Both halves of the condition are load-bearing. With messages on the branch that append is the
 * SDK's own resume record, and a pair that differs from the recorded one is a real change (the
 * fallback default after an unauthenticated recorded model) — those must still be written.
 */
export function restatesRecordedModel(context: BranchContext, provider: string, modelId: string): boolean {
  if (context.messages.length > 0 || !context.model) return false;
  return context.model.provider === provider && context.model.modelId === modelId;
}

/** A session being opened, as the chat's policy reads it: its history and its state, read live. */
export interface OpenRead extends SessionRead {
  readonly state: { branch(): StateView; file(): StateView };
}

function openRead(sm: SessionManager): OpenRead {
  const read = liveRead(sm);
  const state = piSessionState(sm);
  return {
    get id() {
      return read.id;
    },
    get cwd() {
      return read.cwd;
    },
    leafId: read.leafId,
    branch: read.branch,
    entries: read.entries,
    entry: read.entry,
    state: { branch: state.branch, file: state.file },
  };
}

/** What the chat decides for one build of its runtime (each session the runtime builds). */
export interface PiBuild {
  /** The extensions this runtime loads, and any loader overrides. */
  loader: PiLoaderOptions;
  /** The extension flags, read as the services are built; never read for a loader that loads no extension. */
  flags(): OpenFlags;
  /** The tools to leave out (pi's `excludeTools`, a filter on the registry itself), given every
      extension tool the loader found. */
  exclude(present: string[]): string[];
  /** A tool allowlist (built-in, extension and inline tools alike) and custom tools that replace a tool
      of the same name: a special loadout's. */
  tools?: string[];
  customTools?: PiToolDefinition[];
  /** For a session that may still open on a default: the model ref and thinking level it should, already
      checked against Sova's policy and ladder; null, or a missing field, leaves pi's choice. A model or
      level the message-less branch records outranks these, unless `fresh` names it: then the session
      opens on it as a new session would. */
  opening(): { model?: string; thinking?: string; fresh?: { model?: boolean; thinking?: boolean } } | null;
  /** Route the provider's prompt cache by the file's inherited fork key (an ordinary session). */
  forkCacheRouting: boolean;
  /** Each session built, as a driving session over it, before anything runs on it (the profile's run state,
      a special kind's watch). */
  built?(session: HarnessSession): void;
  /** Notes appended to the system prompt after every other append (the user's APPEND_SYSTEM.md and the
      loadout's own parts), each as given. */
  promptNotes?: string[];
  /** The folder its starting context files are scoped from (server/context-scope.ts), when it isn't the runtime's
      own: a chat opened in the home folder because its folder is gone is scoped by its stored one. */
  contextScopeCwd?: string;
  /** Its folder is only something to read (a check chat, its helpers): pi's own "untrusted project", so none of the
      folder's `.pi` settings, extensions, prompts and system prompts, nor its skills, load or run. */
  folderUntrusted?: true;
}

/** The loader with `notes` appended to its system prompt appends, after whatever its own override keeps
    (the override, not `appendSystemPrompt`, so the user's APPEND_SYSTEM.md is still discovered). */
export function withPromptNotes(loader: PiLoaderOptions, notes: readonly string[]): PiLoaderOptions {
  const own = loader.appendSystemPromptOverride;
  return { ...loader, appendSystemPromptOverride: (base: string[]) => [...(own ? own(base) : base), ...notes] };
}

/** A session file opened for a hosted chat, its runtime not built yet. */
export interface PiOpenFile {
  /** The session's history and state; `cwd` is the override's, else the header's. */
  readonly read: OpenRead;
  /** P1: the model and thinking appends pi made while building, to run (in order) before the chat's first
      write. The chat takes this array as its own. */
  readonly deferred: Array<() => void>;
  /** Build the runtime in `cwd`; `build` is asked for each session the runtime builds. The chat holds the
      runtime only as a PiChatHost (host.ts). */
  start(cwd: string, build: (o: { cwd: string; read: OpenRead }) => Promise<PiBuild>): Promise<AgentSessionRuntime>;
  /** End the P1 hold: pi's own appends write again. Call once the whole open is over. */
  restoreAppends(): void;
}

/**
 * Open `path` for a hosted chat. Until `restoreAppends`, the model and thinking appends pi makes (for a
 * session with no messages yet, or no thinking entry on the branch) are queued on `deferred`, so merely
 * opening (browsing) a session never modifies its file (P1 open-writes-nothing). `onStep` hears each
 * build's steps as they begin (§app.chat-processes/boot-log); by default nothing does.
 */
export async function openPiSession(path: string, cwdOverride: string | undefined, onStep: (step: string) => void = () => {}): Promise<PiOpenFile> {
  const modelRuntime = await getModelRuntime();
  const sessionManager = SessionManager.open(path, undefined, cwdOverride);
  const deferred: Array<() => void> = [];
  const appendModelChange = sessionManager.appendModelChange;
  const appendThinkingLevelChange = sessionManager.appendThinkingLevelChange;
  // Everything is deferred except the one append restatesRecordedModel names — see its comment
  // for why that restatement must be dropped rather than queued. Reading the context once, before
  // the runtime exists, is what lets the filter answer without touching the file.
  const openContext = sessionManager.buildSessionContext();
  sessionManager.appendModelChange = (...args: Parameters<typeof appendModelChange>) => {
    if (restatesRecordedModel(openContext, args[0], args[1])) return "";
    deferred.push(() => appendModelChange.apply(sessionManager, args));
    return "";
  };
  sessionManager.appendThinkingLevelChange = (...args: Parameters<typeof appendThinkingLevelChange>) => {
    deferred.push(() => appendThinkingLevelChange.apply(sessionManager, args));
    return "";
  };
  const restoreAppends = () => {
    sessionManager.appendModelChange = appendModelChange;
    sessionManager.appendThinkingLevelChange = appendThinkingLevelChange;
  };
  const start = (cwd: string, build: (o: { cwd: string; read: OpenRead }) => Promise<PiBuild>) => {
    const createRuntime: CreateAgentSessionRuntimeFactory = async ({ cwd, sessionManager, sessionStartEvent }) => {
      onStep("loadout");
      const plan = await build({ cwd, read: openRead(sessionManager) });
      onStep("extensions load");
      const services = await servicesForCwd(cwd, modelRuntime, plan.flags, plan.promptNotes?.length ? withPromptNotes(plan.loader, plan.promptNotes) : plan.loader, plan.contextScopeCwd ?? cwd, plan.folderUntrusted);
      const present = services.resourceLoader.getExtensions().extensions.flatMap((e) => [...e.tools.keys()]);
      const excluded = plan.exclude(present);
      for (const d of services.diagnostics) console.warn(`[chat] runtime ${d.type}: ${d.message}`);
      // A session the chat lets open on a default resolves the stored model ref against models with
      // configured auth, and lets the SDK clamp the stored level to the model's ladder. Anything stale
      // or unauthenticated is skipped, so a bad default degrades to pi's own default instead of failing
      // the open.
      // A chat that talked on an Antigravity model reopens on it even with the switch off (its sends are refused
      // then); a chat with no messages yet is never kept on one, so nothing new opens on Antigravity while it is off.
      const recorded = sessionManager.buildSessionContext();
      if (recorded.messages.length > 0) keepRecordedAntigravityModel(modelRuntime, recorded.model);
      // A chat on a Fireworks model stays on it, whatever the key in use may call (§app.fireworks-provider/refused-in-chat).
      const fireworks = await recordedFireworksModel(recorded.model);
      let defaultModel: Awaited<ReturnType<typeof modelRuntime.getAvailable>>[number] | undefined;
      const opening = plan.opening();
      if (opening?.model) defaultModel = (await modelRuntime.getAvailable().catch(() => [])).find((m) => `${m.provider}/${m.id}` === opening.model);
      const model = opening?.fresh?.model ? defaultModel : (fireworks ?? modelForSessionOpen(sessionManager, modelRuntime, defaultModel));
      const thinking = (opening?.fresh?.thinking ? undefined : recordedThinkingForEmptyBranch(sessionManager)) ?? opening?.thinking;
      onStep("session");
      const created = await createAgentSessionFromServices({
        services,
        sessionManager,
        sessionStartEvent,
        model,
        ...(thinking ? { thinkingLevel: thinking as Parameters<AgentSession["setThinkingLevel"]>[0] } : {}), // Sova's ladder has "off", the SDK's union doesn't
        ...(plan.tools ? { tools: plan.tools, ...(plan.customTools ? { customTools: plan.customTools } : {}) } : {}),
        ...(excluded.length ? { excludeTools: excluded } : {}),
      });
      if (plan.forkCacheRouting) applyForkCacheRouting(created.session);
      // An Antigravity chat is never retried or compacted by pi itself (P54 no-retry-no-compaction).
      noRetryOnAntigravity(services.settingsManager, () => created.session.model);
      followFireworksSession(created.session);
      if (plan.built) plan.built(new PiHarnessSession({ session: created.session, services }));
      return {
        ...created,
        services,
        diagnostics: services.diagnostics,
      };
    };
    return createAgentSessionRuntime(createRuntime, { cwd, agentDir: agentRoot(), sessionManager });
  };
  return { read: openRead(sessionManager), deferred, start, restoreAppends };
}
