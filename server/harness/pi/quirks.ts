// The pi quirk registry (§app.harness/boundary): every place Sova leans on pi behaviour pi does not
// promise — a monkey-patch, a private read or write, an error's text, an ordering, an internal API — with
// the code that relies on it and the canary in contract.test.ts that fails when pi changes under it.
// QUIRKS.md is the human view of the same rows; quirks-meta.test.ts keeps the two, the canaries and the
// code in step, and fails on a private cast or SDK method assignment at a site no row names.
//
// `where` cites symbols (a function, or Class.method), never line numbers: the M5 moves into
// server/harness/pi/ update the file and symbol here in the same change. `pi` names what pi side the
// quirk touches, as pi's own source spells it.

export type QuirkKind =
  /** Sova replaces a pi method or property on a live object. */
  | "monkey-patch"
  /** Sova reads a member pi marks private (a leading `_`) or an undocumented global. */
  | "private-read"
  /** Sova (a test double) writes a private member. */
  | "private-write"
  /** Sova classifies an error by its message text. */
  | "error-text"
  /** Sova relies on a public method behaving a particular, undocumented way. */
  | "semantic"
  /** Sova relies on the order or tick in which pi does two things. */
  | "ordering"
  /** Sova calls an API pi exposes for its own modes, not for embedders. */
  | "internal-API";

export interface QuirkSite {
  /** Repository-relative path. */
  file: string;
  /** The declaration that relies on the quirk: `name` or `Class.name`. */
  symbol: string;
}

export interface PiQuirk {
  /** `P<n>` for product code, `T<n>` for test-only doubles. */
  id: string;
  name: string;
  kind: QuirkKind;
  /** What Sova relies on, in one or two sentences. */
  relies: string;
  /** The pi members involved. */
  pi: readonly string[];
  where: readonly QuirkSite[];
  /** The canary's exact test title in contract.test.ts. */
  canary: string;
  /** What pi change lets Sova drop the quirk (or "never": a contract worth keeping a canary for). */
  retireWhen: string;
  note?: string;
}

const CM = "server/chat-manager.ts";
const SESSION = "server/harness/pi/session.ts";
const OPS = "server/harness/pi/history-ops.ts";
const COMMANDS = "server/harness/pi/commands.ts";
const OPEN = "server/harness/pi/open.ts";
const INFLIGHT = "pi-config/extensions/llm-inflight/runtime.ts";
const INFLIGHT_EXT = "pi-config/extensions/llm-inflight/index.ts";

export const PI_QUIRKS: readonly PiQuirk[] = [
  {
    id: "P1",
    name: "open-writes-nothing",
    kind: "monkey-patch",
    relies:
      "Building a session on a branch with no messages (or no thinking entry) appends model_change/thinking_level_change through the session manager's own appendModelChange/appendThinkingLevelChange properties, so replacing them before construction defers those writes; Sova queues them until the first write and drops the one that restates the recorded model. pi 1.5.1 (#11451) also appends through them at a run's start; the methods are restored once a chat's runtime is built, so that is pi's own write after Sova's.",
    pi: ["createAgentSession", "SessionManager.appendModelChange", "SessionManager.appendThinkingLevelChange"],
    where: [
      { file: OPEN, symbol: "openPiSession" },
      { file: CM, symbol: "ChatSession.flushDeferredAppends" },
      { file: OPEN, symbol: "restatesRecordedModel" },
    ],
    canary: "P1 open-writes-nothing: building a session on a message-less file appends model and thinking through the manager's instance methods",
    retireWhen: "pi stops appending at construction, or offers an open that writes nothing",
  },
  {
    id: "P2",
    name: "compaction-write-wrap",
    kind: "monkey-patch",
    relies: "AgentSession.compact() writes its entry through the instance property sessionManager.appendCompaction, so wrapping it runs Sova's write guards and the deferred-append flush at the moment of the write.",
    pi: ["AgentSession.compact", "SessionManager.appendCompaction"],
    where: [
      { file: OPS, symbol: "compactSession" },
      { file: SESSION, symbol: "PiHarnessSession.compact" },
    ],
    canary: "P2 compaction-write-wrap: compact() writes through the session manager's appendCompaction instance property",
    retireWhen: "pi offers a pre-write hook for a compaction",
  },
  {
    id: "P3",
    name: "compaction-error-text",
    kind: "error-text",
    relies:
      'compact() refuses with "Already compacted", "Nothing to compact…" and "Compaction cancelled"; prompt() during a compaction throws "Cannot submit a prompt while compaction is in progress…". Sova maps each to a refusal or a held send by that text.',
    pi: ["AgentSession.compact", "AgentSession.prompt"],
    where: [
      { file: OPS, symbol: "compactSession" },
      { file: OPS, symbol: "isCompactionInProgress" },
    ],
    canary: "P3 compaction-error-text: pi's compaction refusals and its prompt-while-compacting error read as Sova matches them",
    retireWhen: "pi throws typed errors",
  },
  {
    id: "P4",
    name: "already-processing",
    kind: "error-text",
    relies: "A prompt that meets a running turn (the session's without streamingBehavior, or the agent's own after the streaming check passed) fails with a message matching /already processing/i; linkToSdk then steers into the turn that won.",
    pi: ["AgentSession.prompt", "Agent.prompt"],
    where: [
      { file: SESSION, symbol: "isAlreadyProcessing" },
      { file: CM, symbol: "ChatSession.linkToSdk" },
    ],
    canary: "P4 already-processing: a prompt mid-run without streamingBehavior, and the agent's own prompt mid-run, fail /already processing/i",
    retireWhen: "pi throws a typed error",
  },
  {
    id: "P5",
    name: "settle-window",
    kind: "private-read",
    relies: "_isEmittingAgentSettled is true while agent_settled is emitted, and a prompt() made then is deferred: it resolves at once and its turn runs after the emit, outside the async context of the call that made it. Topic delivery stays out of that window, and so does a keyed send (its message would go unlabelled).",
    pi: ["AgentSession._isEmittingAgentSettled", "AgentSession.prompt", "AgentSession._emitAgentSettled"],
    where: [
      { file: SESSION, symbol: "PiHarnessSession.inSettleWindow" },
      { file: CM, symbol: "ChatSession.deliverTopicBatch" },
      { file: CM, symbol: "ChatSession.acceptPrompt" },
      { file: "server/queue.ts", symbol: "WebQueue.pumpOnce" },
    ],
    canary: "P5 settle-window: inside an agent_settled emit _isEmittingAgentSettled is true and a prompt resolves at once, its turn running after",
    retireWhen: "pi exposes the settle window, or stops deferring a prompt made inside it",
  },
  {
    id: "P6",
    name: "refresh-context",
    kind: "semantic",
    relies: "A user entry appended outside a run (sessionManager.appendMessage) reaches the agent's context only after the session re-reads its projection, which the public refreshContext() does; enterQueued calls it once after its appends.",
    pi: ["AgentSession.refreshContext", "SessionManager.appendMessage"],
    where: [
      { file: SESSION, symbol: "PiHarnessSession.appendUserMessage" },
      { file: SESSION, symbol: "PiHarnessSession.refreshContext" },
      { file: CM, symbol: "ChatSession.enterQueued" },
    ],
    canary: "P6 refresh-context: a user entry appended outside a run reaches the agent's context after refreshContext()",
    retireWhen: "never: a contract worth keeping a canary for",
    note: "Until M5-T2 enterQueued called the private _refreshFinalizedContext(), which refreshContext() wraps (pi 0.87.1); that private read is retired.",
  },
  {
    id: "P7",
    name: "user-turns-wrap",
    kind: "monkey-patch",
    relies: "AgentSession hands user input to this.agent.prompt/steer/followUp by property lookup, and the object it passes is the one later emitted in message_start, so wrapping those three tells a message the user sent from every other by identity.",
    pi: ["Agent.prompt", "Agent.steer", "Agent.followUp", "AgentSession.prompt", "AgentSession.steer", "AgentSession.followUp"],
    where: [
      { file: "server/harness/pi/turns.ts", symbol: "watchUserMessages" },
      { file: "server/user-turns.ts", symbol: "UserTurns.watch" },
      { file: "server/send-keys.ts", symbol: "SendKeys.watch" },
    ],
    canary: "P7 user-turns-wrap: prompt, steer and followUp reach the agent by property lookup, and the object passed is the one message_start carries",
    retireWhen: "pi offers an input-identity hook",
  },
  {
    id: "P8",
    name: "stream-function",
    kind: "monkey-patch",
    relies: "agent.streamFunction is read at each provider request, so one assigned after construction (the slicing fetch, docs/bun-quirks.md fetch-read-size) answers the next turn.",
    pi: ["Agent.streamFunction"],
    where: [
      { file: "server/runtime-quirks.ts", symbol: "useSlicedProviderReads" },
      { file: "server/harness/pi/host.ts", symbol: "PiChatHost.useSlicedProviderReads" },
    ],
    canary: "P8 stream-function: agent.streamFunction is read at each request, so one assigned after construction answers the next turn",
    retireWhen: "the fetch-read-size Bun quirk retires (docs/bun-quirks.md), or pi takes a fetch option",
  },
  {
    id: "P9",
    name: "queue-one-bit",
    kind: "semantic",
    relies:
      "agent.hasQueuedMessages() is the real queue; the session's steering/follow-up mirror is spliced on message_start by text only, steering first, so it lags the drain and a delivered message takes the entry of a still-queued one with its text (an image-only steer's empty text included: from pi 1.5.1 it leaves the mirror at delivery; through 1.5.0 it stayed for the session's life); clearQueue() returns and clears both kinds; continue() drains steering before follow-ups, so Sova never hands a steer in behind a follow-up of its own still in pi. With steering in all-mode (P28) a drain takes the whole steering lane, so an empty real queue proves every steer Sova handed in delivered. peekQueuedMessages() exists and is unused.",
    pi: ["Agent.hasQueuedMessages", "Agent.continue", "Agent.peekQueuedMessages", "AgentSession.getSteeringMessages", "AgentSession.getFollowUpMessages", "AgentSession.clearQueue"],
    where: [
      { file: SESSION, symbol: "PiHarnessSession.queue" },
      { file: "server/queue.ts", symbol: "SdkQueueView" },
      { file: "server/queue.ts", symbol: "WebQueue.sdkTookHanded" },
    ],
    canary: "P9 queue-one-bit: the mirror is spliced by text at message_start, so a delivered image-only steer leaves it and a twin's delivery takes a still-queued message's entry, while hasQueuedMessages() is the real queue; clearQueue() returns both kinds; continue() takes steering first",
    retireWhen: "Sova adopts peekQueuedMessages(), or pi's mirror tracks delivery by identity",
  },
  {
    id: "P10",
    name: "leaf-is-last-line",
    kind: "semantic",
    relies: "navigateTree({summarize:false}) writes nothing and moves only the in-memory leaf, and SessionManager.open takes the file's last line as the leaf; a rewind therefore appends a marker so the move survives a reopen. pi 1.5.1 refuses navigateTree while a prompt is in its preflight; rewindSession returns that as an internal refusal.",
    pi: ["AgentSession.navigateTree", "SessionManager.open", "SessionManager.getLeafId"],
    where: [
      { file: OPS, symbol: "rewindSession" },
      { file: SESSION, symbol: "PiHarnessSession.rewindTo" },
      { file: "server/harness/pi/fork.ts", symbol: "activeBranchLines" },
    ],
    canary: "P10 leaf-is-last-line: navigateTree({summarize:false}) writes nothing and moves only the in-memory leaf; open() takes the last line as the leaf",
    retireWhen: "pi persists the leaf",
  },
  {
    id: "P11",
    name: "create-defers / open-flushed",
    kind: "semantic",
    relies: "A session SessionManager.create() makes stays unwritten until its first user or assistant message (pi 0.99.0+; through 0.87.1, its first assistant message), so Sova's creators write [header, ...seed] themselves; a file SessionManager.open() reads takes each append at once.",
    pi: ["SessionManager.create", "SessionManager.open", "SessionManager.appendCustomEntry"],
    where: [
      { file: "server/harness/pi/state.ts", symbol: "createSessionFile" },
      { file: "server/harness/pi/state.ts", symbol: "appendToClosedFile" },
    ],
    canary: "P11 create-defers / open-flushed: a created session's appends stay unwritten until a user or assistant message; an opened header-only file writes each append at once",
    retireWhen: "never: the two creation paths depend on it; keep the canary",
  },
  {
    id: "P12",
    name: "message-end-before-persist",
    kind: "ordering",
    relies: "Session listeners get message_end before pi appends the message's entry, and the append follows in the same tick, so one microtask later the entry is the leaf; the sender and topic markers and the held broadcasts wait that microtask.",
    pi: ["AgentSession.subscribe", "AgentSession._handleAgentEvent", "SessionManager.appendMessage"],
    where: [
      { file: SESSION, symbol: "PiHarnessSession.subscribe" },
      { file: SESSION, symbol: "PiHarnessSession.persistedId" },
      { file: CM, symbol: "ChatSession.markSend" },
      { file: CM, symbol: "ChatSession.markTopic" },
      { file: CM, symbol: "ChatSession.holdForEntryId" },
    ],
    canary: "P12 message-end-before-persist: message_end listeners run before the entry is appended; one microtask later it is the leaf",
    retireWhen: "pi emits after persisting, or gives the entry id with message_end",
  },
  {
    id: "P13",
    name: "no-entry-appended",
    kind: "semantic",
    relies: "setThinkingLevel() and a compaction write their entries without an entry_appended event (an extension's appendEntry emits one), so Sova synthesizes the thinking row and re-reads history after a compaction.",
    pi: ["AgentSession.setThinkingLevel", "AgentSession.compact", "ExtensionAPI.appendEntry"],
    where: [
      { file: CM, symbol: "ChatSession.setThinking" },
      { file: CM, symbol: "ChatSession.refreshAfterCompaction" },
    ],
    canary: "P13 no-entry-appended: setThinkingLevel and a compaction write without entry_appended; an extension's appendEntry emits it",
    retireWhen: "pi emits entry_appended for them (then drop the synthesized row)",
  },
  {
    id: "P14",
    name: "command-direct-call",
    kind: "internal-API",
    relies: "extensionRunner.getCommand(name) returns the command with its handler and sourceInfo.path (Sova checks the owner by that path), and the handler runs outside prompt() with extensionRunner.createCommandContext().",
    pi: ["ExtensionRunner.getCommand", "ExtensionRunner.createCommandContext", "ResolvedCommand.sourceInfo"],
    where: [
      { file: COMMANDS, symbol: "ownedCommand" },
      { file: COMMANDS, symbol: "commandContextOf" },
      { file: SESSION, symbol: "PiHarnessSession.command" },
      { file: SESSION, symbol: "PiHarnessSession.commandContext" },
      { file: CM, symbol: "ChatSession.applyMode" },
      { file: CM, symbol: "ChatSession.syncModePrompt" },
      { file: CM, symbol: "ChatSession.applyLoginPick" },
      { file: CM, symbol: "ChatSession.sandboxHost" },
      { file: CM, symbol: "ChatSession.resumeWorker" },
      { file: "server/harness/pi/mcp-check.ts", symbol: "open" },
    ],
    canary: "P14 command-direct-call: getCommand finds an extension's command with its source path, and its handler runs outside prompt() with createCommandContext()'s ctx",
    retireWhen: "pi offers a public run-command API for embedders",
  },
  {
    id: "P15",
    name: "accept-vs-complete",
    kind: "semantic",
    relies: 'prompt() resolves when the turn ends, while preflightResult("started") fires when it is accepted ("handled" for a handled extension command, "queued" mid-run; a refused prompt gets no call); the adapter drops the disposition, and a link delivery takes acceptance from the preflight or, refused, from the rejection.',
    pi: ["AgentSession.prompt", "PromptOptions.preflightResult"],
    where: [
      { file: SESSION, symbol: "PiHarnessSession.send" },
      { file: CM, symbol: "ChatSession.linkToSdk" },
    ],
    canary: "P15 accept-vs-complete: prompt() resolves at turn end while preflightResult(\"started\") fires at acceptance (\"handled\" for a handled command, no call for a refused prompt)",
    retireWhen: "never: HarnessSession.send and its onAccepted mirror it; keep the canary",
  },
  {
    id: "P16",
    name: "custom-message-idle",
    kind: "semantic",
    relies: "sendCustomMessage(…, {triggerTurn:false}) on an idle session appends the custom_message entry at once and emits message_start then message_end, with no turn.",
    pi: ["AgentSession.sendCustomMessage"],
    where: [
      { file: SESSION, symbol: "PiHarnessSession.appendNote" },
      { file: CM, symbol: "ChatSession.appendNote" },
    ],
    canary: "P16 custom-message-idle: sendCustomMessage with triggerTurn:false on an idle session appends at once and emits message_start then message_end",
    retireWhen: "never: a contract worth keeping a canary for",
  },
  {
    id: "P17",
    name: "theme-global",
    kind: "private-read",
    relies: 'initTheme() registers the theme on globalThis[Symbol.for("@earendil-works/pi-coding-agent:theme")], which Sova reads to hand extensions ctx.ui.theme (pi does not export the instance).',
    pi: ["initTheme", 'Symbol.for("@earendil-works/pi-coding-agent:theme")'],
    where: [{ file: "server/harness/pi/ui-bridge.ts", symbol: "currentTheme" }],
    canary: "P17 theme-global: initTheme registers the theme on globalThis under pi's Symbol.for key",
    retireWhen: "pi exports the theme instance",
  },
  {
    id: "P18",
    name: "warmup-shutdown",
    kind: "internal-API",
    relies: "bindExtensions() emits session_start; a bare dispose() emits no session_shutdown, so the warm-up emits it through extensionRunner.emit before disposing.",
    pi: ["AgentSession.bindExtensions", "AgentSession.dispose", "ExtensionRunner.emit", "ExtensionRunner.hasHandlers"],
    where: [{ file: OPEN, symbol: "warmClaudeCodeProvider" }],
    canary: "P18 warmup-shutdown: bindExtensions emits session_start; a bare dispose() skips session_shutdown, which the runner's emit delivers",
    retireWhen: "dispose() emits session_shutdown (then the warm-up's own emit would double it)",
  },
  {
    id: "P19",
    name: "rebuild-prompt",
    kind: "semantic",
    relies: "The resource loader's appendSystemPromptOverride parts are read when the base system prompt is rebuilt, which setActiveToolsByName(getActiveToolNames()) does; a run alone keeps the prompt it was built with.",
    pi: ["AgentSession.setActiveToolsByName", "AgentSession._rebuildSystemPrompt", "DefaultResourceLoader.appendSystemPromptOverride"],
    where: [{ file: "server/harness/pi/session.ts", symbol: "PiHarnessSession.refreshSystemPrompt" }, { file: CM, symbol: "hearRuns" }],
    canary: "P19 rebuild-prompt: setActiveToolsByName(getActiveToolNames()) re-reads the loader's appendSystemPrompt parts",
    retireWhen: "pi adds a public refreshSystemPrompt(), or re-reads the parts at each run",
  },
  {
    id: "P20",
    name: "model-restore-gate",
    kind: "semantic",
    relies: "createAgentSession restores the branch's recorded model only when the branch has messages; for a message-less session it builds (and appends) another model unless Sova passes the recorded one.",
    pi: ["createAgentSession", "SessionManager.buildSessionContext"],
    where: [
      { file: OPEN, symbol: "recordedModelForEmptyBranch" },
      { file: OPEN, symbol: "modelForSessionOpen" },
      { file: OPEN, symbol: "legacyClaudeModelForOpen" },
    ],
    canary: "P20 model-restore-gate: the SDK restores a recorded model only when the branch has messages",
    retireWhen: "pi restores a recorded model on any branch",
  },
  {
    id: "P22",
    name: "declared-tools",
    kind: "private-read",
    relies:
      "agent.state.tools is the set the next request declares, in pi's own order (the tools that stay active keep their place and a newly active one is appended, whatever order setActiveToolsByName is handed: pi 1.5.0), with the descriptions a prepareLoadout hook gave them (getAllTools() keeps the registry's); the private _hiddenDeclarations names the declarations requests leave out; a tool's sourceInfo.path is `builtin:<name>` for pi's own, `<inline:<name>>` for an extension factory, else the extension's file.",
    pi: ["Agent.state.tools", "AgentSession._hiddenDeclarations", "AgentSession._applyToolLoadout", "AgentSession.getAllTools", "SourceInfo.path"],
    where: [{ file: SESSION, symbol: "PiHarnessSession.declaredTools" }, { file: SESSION, symbol: "toolSource" }],
    canary: "P22 declared-tools: agent.state.tools is the declared set with the loadout's descriptions, _hiddenDeclarations what requests leave out, sourceInfo.path names the source",
    retireWhen: "pi offers a public read of the declared tools as a request will send them",
  },
  {
    id: "P23",
    name: "turn-end-loadout",
    kind: "ordering",
    relies:
      "Within one run, pi emits turn_end, then takes the steering messages, then builds the next request's loadout from the active tools (prepareNextTurn), then emits turn_start: a tool an extension registers or activates in a turn_end handler is declared (toolsAdded) in the next request of the same run, beside a message steered during the step, while one registered at turn_start is not.",
    pi: ["agentLoop", "AgentSession._installAgentNextTurnRefresh", "AgentSession._preparePromptAndToolLoadout", "ExtensionAPI.registerTool", "ExtensionAPI.setActiveTools"],
    where: [{ file: "pi-config/extensions/link/index.ts", symbol: "join" }, { file: "server/served-tools.ts", symbol: "offeredToolExtension" }],
    canary: "P23 turn-end-loadout: a tool registered at turn_end is declared in the next request of the same run, beside the steered message; one registered at turn_start is not",
    retireWhen: "pi offers a documented hook for changing the tool set before a run's next request",
  },
  {
    id: "P24",
    name: "own-code-discovery",
    kind: "monkey-patch",
    relies:
      "DefaultResourceLoader takes the extensions it discovers only from its package manager's resolve() (reload and loadCurrentExtensionSet), so rewriting the paths resolve() answers on DefaultPackageManager.prototype loads the same extensions, with pi's own enabled flags, metadata and trust, from the rewritten paths; additionalExtensionPaths never pass through resolve(). The same rewrite (ownExtensions, in every process) puts Sova's mode engine (modes-entry.ts) in the first discovered mode slot, at that slot's position and always on, so tool and prompt-section order stay as the extension had them, and adds it, and on the server's own agent dir each shipped extension the agent dir lacks, among the agent dir's own discovered extensions; pi ignores resolve()'s extensions for a loader with noExtensions, so nothing is added there. The test runner's SOVA_TEST_OWN_EXTENSIONS=linked (scripts/test-env.mjs) skips only the adding of missing non-mode extensions.",
    pi: ["DefaultPackageManager.resolve", "DefaultResourceLoader.reload", "DefaultResourceLoader.loadCurrentExtensionSet", "createAgentSessionServices"],
    where: [
      { file: "server/harness/pi/own-code.ts", symbol: "patchResolve" },
      { file: "server/harness/pi/own-code.ts", symbol: "installOwnCode" },
      { file: "server/harness/pi/own-code.ts", symbol: "ownExtensions" },
      { file: OPEN, symbol: "servicesForCwd" },
    ],
    canary: "P24 own-code-discovery: resolve() is the loader's only source of discovered extension paths: patched, the same extensions load, Sova's from the copy",
    retireWhen: "pi's loader takes a path-mapping hook for discovered extensions",
  },
  {
    id: "P25",
    name: "request-start",
    kind: "monkey-patch",
    relies:
      "The agent loop hands agent.streamFunction its own options, onPayload included, and pi's stream function passes them on to the provider, which calls onPayload once just before it sends the request (after any provider-slot wait); so a stream function wrapped to put a listening onPayload in those options hears each of the agent's own requests go out, and no side call's.",
    pi: ["Agent.streamFunction", "StreamOptions.onPayload", "createAgentSession"],
    where: [
      { file: "server/harness/pi/session.ts", symbol: "hearRequests" },
      { file: "server/harness/pi/session.ts", symbol: "keepHearingRequests" },
      { file: "server/harness/pi/session.ts", symbol: "PiHarnessSession.subscribe" },
    ],
    canary: "P25 request-start: the agent hands its stream function options whose onPayload the provider calls once per request, before the reply starts; a wrapped one hears it",
    retireWhen: "pi emits a request-sent event of its own",
  },
  {
    id: "P26",
    name: "native-extension-load",
    kind: "semantic",
    relies:
      "Under Bun pi's extension loader leaves jiti's tryNative at its default (on under Bun): it imports each extension natively first, ignoring its aliases, and translates it only when that throws. So an extension whose bare imports resolve from its real path is a plain module that shares one instance of a common file with other extensions and with Sova's own imports; one that can't is translated, with private copies. A native import also gets pi-ai's real entry, never the view pi's loader aliases it to: from pi-ai 1.5.0 that entry has no Type and its StringEnum is a plain object, so Type.Optional() of one writes \"~optional\" into the tool's schema; pi-config's optional string enums go through Type.Unsafe.",
    pi: ["loadExtensions", "getAliases", "jiti tryNative", "pi-ai StringEnum", "pi-ai-extension-view.js"],
    where: [{ file: "server/harness/pi/own-code.ts", symbol: "extensionDepDrift" }],
    canary: "P26 native-extension-load: under Bun pi's loader imports an extension natively first: two whose imports resolve share one instance of a common file with a direct import; one whose don't is translated, with its own",
    retireWhen: "pi resolves an extension's pi imports to its own copies without translating, whatever node_modules holds",
    note: "Covers pi-config's extensions only: npm and git package extensions resolve pi from their own node_modules, with their own copies.",
  },
  {
    id: "P27",
    name: "headless-standins",
    kind: "monkey-patch",
    relies:
      "A chat process answers each module STANDIN_FILTER matches (pi-tui's screen, terminal and components, marked, pi's modes/interactive/ but its theme, pi's syntax highlighter) with inert stand-ins of the same export names. pi-tui keeps its text, key and colour helpers in modules apart from its drawing ones; pi's theme takes only the highlighter from them; outside its terminal mode pi takes a drawing module only in terminal renderers, its HTML export's tool renderer (AgentSession.exportToHtml alone builds it), its CLI and its entry's re-exports, none of which a Sova chat calls.",
    pi: ["@earendil-works/pi-tui dist/", "dist/modes/interactive/", "dist/utils/syntax-highlight.js"],
    where: [
      { file: "server/harness/pi/headless.ts", symbol: "installHeadless" },
      { file: "server/harness/pi/headless.ts", symbol: "standInSource" },
    ],
    canary: "P27 headless-standins: pi-tui keeps its text, key and colour helpers apart from its drawing modules, pi's theme takes only the highlighter, and outside its terminal mode pi takes a drawing module only in renderers, its HTML export, its CLI and its entry",
    retireWhen: "pi ships an entry point without its terminal drawing code",
  },
  {
    id: "P28",
    name: "steer-all",
    kind: "monkey-patch",
    relies:
      "pi builds the agent's steering mode from settingsManager.getSteeringMode() (createAgentSession) and reads it again on AgentSession.reload() (syncQueueModesFromSettings, after settingsManager.reload()), so replacing that getter on a runtime's own settings object makes every queued steer land in one step (PendingMessageQueue in \"all\" mode), survives a reload, and writes nothing to settings.json; follow-ups keep pi's one-at-a-time. pi 1.5.1 refuses reload() while streaming or compacting; Sova calls it only in the canary, idle.",
    pi: ["SettingsManager.getSteeringMode", "AgentSession.reload", "AgentSession.syncQueueModesFromSettings", "createAgentSession", "PendingMessageQueue.peek"],
    where: [
      { file: "server/harness/pi/queue-modes.ts", symbol: "steerAllAtOnce" },
      { file: OPEN, symbol: "servicesForCwd" },
      { file: "server/queue.ts", symbol: "WebQueue.pumpOnce" },
    ],
    canary: "P28 steer-all: with the getter replaced, every queued steer lands in one step, the mode survives reload(), and settings.json holds no steeringMode",
    retireWhen: "pi takes a steering mode per session that no settings reload resets",
  },
  {
    id: "P29",
    name: "steer-remove",
    kind: "monkey-patch",
    relies:
      "pi's _queueSteer pushes the text onto AgentSession._steeringMessages, announces it (queue_update) and hands the message object to this.agent.steer in one synchronous block; the agent keeps it in steeringQueue.messages (PendingMessageQueue, reassigned on each drain) until the loop drains it, and message_start splices the mirror by text. So a wrap of agent.steer, after the call, sees the very object a hand-off queued (told by the hand-off's async context), and splicing that object out of the lane and one entry of its text out of the mirror, synchronously, takes exactly that steer back: the agent never gets it, the other steers (twins of the same words included) still land together, and clearQueue() hands back only the rest.",
    pi: ["Agent.steer", "Agent.steeringQueue", "PendingMessageQueue.messages", "PendingMessageQueue.drain", "AgentSession._steeringMessages", "AgentSession._queueSteer", "AgentSession._emitQueueUpdate", "AgentSession.clearQueue", "Agent.peekQueuedMessages"],
    where: [
      { file: "server/harness/pi/steer-ticket.ts", symbol: "tapSteers" },
      { file: "server/harness/pi/steer-ticket.ts", symbol: "laneOf" },
      { file: "server/harness/pi/steer-ticket.ts", symbol: "mirrorOf" },
      { file: "server/harness/pi/steer-ticket.ts", symbol: "takeSteerOut" },
      { file: "server/harness/pi/session.ts", symbol: "PiHarnessSession.queue" },
      { file: "server/queue.ts", symbol: "WebQueue.removeHanded" },
    ],
    canary: "P29 steer-remove: the object agent.steer is handed sits in steeringQueue.messages, and splicing it and its text out of both copies takes exactly that steer back",
    retireWhen: "pi offers removing one queued message by identity",
  },
  {
    id: "P30",
    name: "mcp-snapshot-transport",
    kind: "semantic",
    relies:
      "createMcpExtension calls createTransport for every enabled server once session_start has run, and a client on that transport asks only initialize, then tools/list when the answer names a tools capability; whatever else it needs goes through send later. So a transport that answers those two itself connects at once with no process behind it: pi declares a direct server's tools in the very first request and pi's own config reading, env and header expansion and stdio transport never run. It needs no StdioTransport (the stderr tail is the only thing it gives up), and `direct` tools turn on when they register.",
    pi: ["createMcpExtension", "McpExtensionOptions.loadConfig", "McpExtensionOptions.createTransport", "McpTransportFactory", "McpServerConnection.connectOnce", "McpClient.connect"],
    where: [
      { file: "server/harness/pi/mcp.ts", symbol: "mcpExtension" },
      { file: "server/harness/pi/mcp.ts", symbol: "SnapshotTransport.send" },
    ],
    canary: "P30 mcp-snapshot-transport: a transport answering initialize and tools/list connects at session_start; pi declares its tools in the first request, reads no mcp.json and sends a call to send",
    retireWhen: "pi lets a host declare a server's tools from a stored list and connect on first use",
  },
  {
    id: "P31",
    name: "mcp-command-through-api",
    kind: "semantic",
    relies: "createMcpExtension registers `/mcp` through the ExtensionAPI object its factory is handed, so a Proxy over that object keeps the command out of a chat while every event and tool still reaches pi.",
    pi: ["createMcpExtension", "ExtensionAPI.registerCommand"],
    where: [{ file: "server/harness/pi/mcp.ts", symbol: "tapped" }],
    canary: "P31 mcp-command-through-api: the factory registers mcp on the API it is handed, so a proxy that drops it leaves no /mcp and the extension's events running",
    retireWhen: "pi's MCP extension takes an option to leave `/mcp` out",
  },
  {
    id: "P32",
    name: "mcp-status-text",
    kind: "error-text",
    relies: "`/mcp` with no arguments notifies one line per server: `<name>: connected, <n> tools (…)`, `<name>: needs sign-in, run /mcp login <name> (…)`, or `<name>: <state> (…)` followed by its error lines indented four spaces. It is pi's only read of needs-sign-in; a Check reads that text. Each tool registers with label `<server>/<tool>`, the raw name a hashed tool name has lost.",
    pi: ["createMcpExtension", "ToolDefinition.label"],
    where: [
      { file: "server/harness/pi/mcp-check.ts", symbol: "readStatus" },
      { file: "server/harness/pi/mcp-check.ts", symbol: "recordOf" },
    ],
    canary: "P32 mcp-status-text: /mcp's status lines read as readStatus matches them, and a tool's label holds its server and raw name",
    retireWhen: "pi exports a status read and the tool's raw name",
  },
  {
    id: "P33",
    name: "mcp-auth-keys",
    kind: "private-read",
    relies: "pi keeps a server's sign-in in `<agent dir>/mcp-auth.json` under the key `mcp__<name with - as _>|<url as URL prints it>`. Remove deletes that key: pi's store class isn't exported from its entry.",
    pi: ["McpOAuthCredentialStore.remove"],
    where: [{ file: "server/mcp/forget-sign-in.ts", symbol: "forgetSignIn" }],
    canary: "P33 mcp-auth-keys: pi's oauth store keys a server by its namespace and URL as forgetSignIn deletes it",
    retireWhen: "pi exports its credential store",
  },
  {
    id: "P34",
    name: "mcp-registered-list",
    kind: "ordering",
    relies: "A server registered in a session_start handler that runs before pi's own is read at pi's session_start and connected like a configured one, with `createTransport` asked for it; until the first prompt, unregisterMcpServer and registerMcpServer hide its tools and connect the new ones in the mcp_servers_change handler, and a `direct` tool is active in that first request. A failed tool's result details hold `{server, tool}`.",
    pi: ["ExtensionAPI.registerMcpServer", "ExtensionAPI.unregisterMcpServer", "createMcpExtension"],
    where: [{ file: "server/harness/pi/mcp.ts", symbol: "mcpExtension" }],
    canary: "P34 mcp-registered-list: a server registered ahead of pi's session_start connects, and one swapped in before the first prompt is declared in it",
    retireWhen: "pi lets a host hand it a chat's list at each prompt",
  },
  {
    id: "P36",
    name: "mcp-http-transport",
    kind: "semantic",
    relies: "A chat's address server reaches pi-mcp's `StreamableHttpTransport` directly: it takes headers as given, expands nothing, emits a JSON reply before `send` resolves, and rejects a request on a dropped session with `McpSessionExpiredError`. pi builds an auth provider only for a config with a `url` and no Authorization header, and hands it to `createTransport` as its third argument; its `clientSecret` goes through pi's expansion at each refresh, where `$$` and `$!` are literal. pi's client hands each message a signal that aborts once it no longer waits for the reply; passed on, pi-mcp dispatches nothing after it and rejects with McpAbortError, read by class as a request that never went out.",
    pi: ["StreamableHttpTransport", "McpSessionExpiredError", "McpAuthRequiredError", "McpOAuthAuthorizationRequiredError", "McpAbortError", "McpTransportSendOptions", "McpTransportFactory", "McpExtensionOptions.createTransport"],
    where: [{ file: "server/harness/pi/mcp-http.ts", symbol: "AddressServer" }, { file: "server/harness/pi/mcp.ts", symbol: "SnapshotTransport.send" }, { file: "server/harness/pi/mcp.ts", symbol: "mcpConfigOf" }, { file: "server/harness/pi/mcp.ts", symbol: "piLiteral" }],
    canary: "P36 mcp-http-transport: a url server's transport gets pi's auth provider, which reads the store and refreshes with an escaped secret literally; pi-mcp's HTTP client sends headers as given, reports a dropped session, and never sends a request given up on while it waited for a token",
    retireWhen: "pi lets a host hand a server its own token source and literal values",
  },
  {
    id: "P37",
    name: "openai-codex-login",
    kind: "semantic",
    relies: "The openai-codex login asks a `select` first with option ids `device_code` and `browser`; its code route fails before notifying `device_code` when OpenAI refuses it (HTTP 404), with an error whose text holds `device code login is not enabled` (`PI_CODE_REFUSED`); its browser route notifies `auth_url` with the link's `state`, prompts `manual_code` with a signal that aborts when the callback wins, and closes its localhost:1455 server before `login` rejects on an abort.",
    pi: ["ModelRuntime.login", "AuthInteraction.prompt", "AuthInteraction.notify", "openai-codex `login`"],
    where: [
      { file: "server/harness/pi/sign-in.ts", symbol: "piInteraction" },
      { file: "server/harness/pi/sign-in.ts", symbol: "piProviderSignIn" },
      { file: "server/openai-login.ts", symbol: "OpenAiLoginService.answer" },
    ],
    canary: "P37 openai-codex-login: the login asks a method menu with device_code and browser first, and a refused code route fails before any code is shown, with the not-enabled text",
    retireWhen: "pi takes the login method as an option and reports a refused method as its own error",
  },
  {
    id: "P38",
    name: "api-key-login",
    kind: "semantic",
    relies: "A provider's api-key login (pi-ai's `envApiKeyAuth`) prompts once with `type: \"secret\"` and stores `{ type: \"api_key\", key }` under the provider's id by a modify under pi's lock; `ModelRuntime.logout` deletes only that entry; a provider that takes a key carries `auth.apiKey.login` in `getProviders()`, models.json's included; `readStoredCredential` reads the entry without resolving it.",
    pi: ["ModelRuntime.login", "ModelRuntime.logout", "ModelRuntime.getProviders", "readStoredCredential", "pi-ai `envApiKeyAuth`"],
    where: [
      { file: "server/harness/pi/sign-in.ts", symbol: "piProviderKeys" },
      { file: "server/harness/pi/sign-in.ts", symbol: "storedKeyOf" },
      { file: "server/harness/pi/sign-in.ts", symbol: "authInForce" },
      { file: "server/harness/pi/sign-in.ts", symbol: "apiKeyInForce" },
    ],
    canary: "P38 api-key-login: the api-key login asks one secret prompt and stores the key under the provider, logout removes only that entry, and the key providers carry an api-key login",
    retireWhen: "pi exports a store-a-key call (AuthStorage or a ModelRuntime method that persists)",
  },
  {
    id: "P39",
    name: "base-prompt-sections",
    kind: "semantic",
    relies: "A command context's getSystemPromptOptions() hands out the session's live base prompt options, whose `sections` object builds the prompt wherever no before_agent_start built it (a run the queue's wake starts with agent.continue() and its later requests, and every read or rebuild between runs; from pi 1.2.0 a run an extension's message starts gets a before_agent_start of its own); a tool change replaces that object. So the mode engine keeps the getter (adopted from the chat's command context at every bind) and writes its `mode` section there again at every run start and switch.",
    pi: ["ExtensionCommandContext.getSystemPromptOptions", "BuildSystemPromptOptions.sections", "AgentSession._baseSystemPromptOptions"],
    where: [
      { file: "server/harness/pi/modes.ts", symbol: "modeCtx" },
      { file: "server/modes/engine.ts", symbol: "ModeEngine.syncHostSection" },
    ],
    canary: "P39 base-prompt-sections: a command context's getSystemPromptOptions() is the live base options, whose sections build the prompt, and a tool change replaces it",
    retireWhen: "pi keeps extension sections across prompt rebuilds, or lets an extension own a section for the session's life",
    note: "The pi-config mode extension relied on the same, through its `/mode sync`; it is retired, and Sova's engine keeps `/mode sync` (adoptHost).",
  },
  {
    id: "P40",
    name: "user-bash",
    kind: "ordering",
    relies: "pi's `executeBash` never emits `user_bash`: its RPC and interactive modes call `extensionRunner.emitUserBash` first and pass the first handler's `{operations}` on (or record its `{result}` with `recordBashResult`), so Sova does the same; `executeBash` prefixes the command with the settings' shell prefix before handing it to the operations, records the result itself, and defers that record while the agent streams until the run ends (before `agent_settled`) or the next prompt, with no event for the write; `abortBash` ends every running command and `dispose` calls it; each run has its own abort controller in `_bashAbortControllers`, whose signal its operations get, and a run its own controller stopped is recorded as cancelled, so Sova stops one run alone by aborting that controller (`createLocalBashOperations` builds pi's own local shell, as `executeBash` would; for a user whose login shell is zsh it is built with zsh as its shell and runs the handed-over command wrapped to load the user's setup first, so the record keeps the command as typed; `getShellConfig` gives any existing shell path `<path> -c`, so the sandbox's zsh argv is the one pi's own shell would run). The saved output keeps at most `DEFAULT_MAX_LINES` lines or `DEFAULT_MAX_BYTES` bytes of the tail. A runtime's extensions share the event bus the resource loader is handed (`eventBus`), so Sova hears the sandbox's state on it.",
    pi: ["AgentSession.executeBash", "AgentSession.recordBashResult", "AgentSession.abortBash", "AgentSession._bashAbortControllers", "AgentSession._pendingBashMessages", "createLocalBashOperations", "getShellConfig", "AgentSession.dispose", "ExtensionRunner.emitUserBash", "DefaultResourceLoaderOptions.eventBus", "DEFAULT_MAX_LINES", "DEFAULT_MAX_BYTES"],
    where: [
      { file: "server/harness/pi/shell.ts", symbol: "piShell" },
      { file: "server/harness/pi/shell.ts", symbol: "zshOperations" },
      { file: "server/harness/pi/shell.ts", symbol: "ownStop" },
      { file: "server/harness/pi/shell.ts", symbol: "writtenEntry" },
      { file: "server/harness/pi/shell.ts", symbol: "sandboxBus" },
      { file: "server/harness/pi/open.ts", symbol: "servicesForCwd" },
      { file: "server/harness/pi/reader.ts", symbol: "shellTruncation" },
      { file: "server/chat-shell.ts", symbol: "ChatShell.close" },
    ],
    canary: "P40 user-bash: executeBash emits no user_bash, runs the operations with the prefixed command, defers its record while streaming until the run settles, and cuts the tail at pi's limits; the loader's event bus is the extensions'; each run has its own abort controller; a shell path that isn't bash runs as `<shell> -c <command>`",
    retireWhen: "pi's SDK runs a user's `!` command with its hooks itself and emits an event when it writes the record",
  },
  {
    id: "P41",
    name: "skill-input-expansion",
    kind: "ordering",
    relies: "pi's input event runs before its own /skill: expansion and a transform's text isn't expanded again, so Sova expands what pi can't (a subfolder's skill, a rescued one whose YAML pi's stripFrontmatter throws on, Claude's placeholders) in the very form pi writes, which server/skills.ts reads back as an invocation. Left to itself, pi leaves a /skill: for a skill it can't parse unexpanded.",
    pi: ["AgentSession.prompt", "AgentSession._expandSkillCommand", "stripFrontmatter"],
    where: [
      { file: "server/harness/pi/deeper-context.ts", symbol: "deeperContextExtension" },
      { file: "server/skill-sources.ts", symbol: "expandedSkill" },
    ],
    canary: "P41 skill-input-expansion: the input hook sees /skill: before pi expands it, a transform isn't expanded again, Sova's form is pi's, and pi leaves a skill it can't parse as typed",
    retireWhen: "pi lets an extension supply a skill's body or expands a skill with no parse step",
  },
  {
    id: "P42",
    name: "skill-loader-diagnostics",
    kind: "semantic",
    relies: "A SKILL.md pi's loader drops is known only by a warning diagnostic naming its path, handed to skillsOverride with the rest, and a same-named loser by a collision diagnostic; additional skill paths load even with noSkills, so Sova adds none then; a path naming a folder that holds SKILL.md loads that skill alone; one file reached twice is silent; a skill's sourceInfo.path is its file.",
    pi: ["DefaultResourceLoader", "ResourceLoaderOptions.additionalSkillPaths", "ResourceLoaderOptions.skillsOverride", "loadSkillsFromDir", "ResourceDiagnostic"],
    where: [
      { file: "server/harness/pi/skill-sources.ts", symbol: "withSkillSources" },
      { file: "server/harness/pi/skill-sources.ts", symbol: "withRescued" },
      { file: "server/harness/pi/skill-sources.ts", symbol: "skillProblemsOf" },
      { file: "server/harness/pi/skill-sources.ts", symbol: "piSkillsIn" },
    ],
    canary: "P42 skill-loader-diagnostics: a dropped skill is a warning naming its file, a loser a collision, noSkills still loads additional paths, a skill folder path loads that skill, one file twice is silent",
    retireWhen: "pi reports dropped skills in a typed way, honours noSkills for additional paths, or loads Claude's folders and front matter itself",
  },
  {
    id: "P43",
    name: "settings-files",
    kind: "semantic",
    relies: "folderResources reads pi's two settings files itself, without pi's lock (a mkdir and rmdir per read that wait on a busy disk), and hands pi a SettingsManager over them: it relies on where pi keeps them (<agentDir>/settings.json, <cwd>/<CONFIG_DIR_NAME>/settings.json), on pi reading each through SettingsStorage.withLock, and on a loader's reload never writing settings.",
    pi: ["SettingsManager.fromStorage", "SettingsManager.create", "SettingsStorage.withLock", "CONFIG_DIR_NAME", "DefaultResourceLoader.reload"],
    where: [{ file: "server/harness/pi/resources.ts", symbol: "settingsWithoutLock" }],
    canary: "P43 settings-files: pi's settings are <agentDir>/settings.json and <cwd>/<CONFIG_DIR_NAME>/settings.json read through SettingsStorage.withLock, and a folder's loader reload reads them and writes none",
    retireWhen: "pi reads settings without a lock, or offers a read-only settings load",
  },
  {
    id: "P44",
    name: "context-file-walk",
    kind: "semantic",
    relies: "Sova cuts pi's starting context files to the chat's own folder and repository by folder (an allowlist), through agentsFilesOverride: it relies on pi listing the agent dir's file first, then one file per folder from the typed cwd up to `/` (outermost first), each path being join(<that folder as walked>, <file name>), the first of AGENTS.override.md, AGENTS.md, AGENTS.MD, CLAUDE.md, CLAUDE.MD; on the override getting that whole list at every reload; and on pi dropping a nested linked worktree's main-checkout file only when the worktree has its own.",
    pi: ["DefaultResourceLoader", "ResourceLoaderOptions.agentsFilesOverride", "loadProjectContextFiles", "DefaultResourceLoader.reload"],
    where: [
      { file: "server/harness/pi/resources.ts", symbol: "withContextScope" },
      { file: "server/harness/pi/open.ts", symbol: "servicesForCwd" },
      { file: "server/harness/pi/resources.ts", symbol: "folderResources" },
      { file: "server/context-scope.ts", symbol: "contextFileKeeper" },
    ],
    canary: "P44 context-file-walk: pi lists the agent dir's file first, then each folder's first context file from the typed cwd up to the root as join(folder, name), hands the override the whole list at every reload, and shadows a nested worktree's main-checkout file",
    retireWhen: "pi stops its context-file walk at the repository's top (or lets Sova name where it stops)",
  },
  {
    id: "P45",
    name: "project-skill-paths",
    kind: "semantic",
    relies: "Sova drops a project's skill whose real place leaves the project (a link out of it) in skillsOverride, before any override of its own: it relies on pi naming each skill (and each warning about a SKILL.md it couldn't load) by the path it walked, join(<skills folder as given or found>, <entry>), following a linked skill folder without resolving it, so a skill found in the project is told by its place in the project and its real place by realpath; and on skillsOverride getting every skill, the additional paths' included, at every reload.",
    pi: ["DefaultResourceLoader", "ResourceLoaderOptions.skillsOverride", "ResourceLoaderOptions.additionalSkillPaths", "loadSkillsFromDir"],
    where: [
      { file: "server/harness/pi/resources.ts", symbol: "withContextScope" },
      { file: "server/context-scope.ts", symbol: "projectFileKeeper" },
    ],
    canary: "P45 project-skill-paths: a skill pi finds through a linked skill folder (an ancestor .agents/skills up to the repository's top, an additional path) is listed and handed to skillsOverride by the path it walked, never its real one, and a dropped one's warning names that path",
    retireWhen: "pi resolves skill paths to their real place, or lets a caller refuse a linked skill folder",
  },
  {
    id: "P46",
    name: "own-code-pi-rules",
    kind: "semantic",
    relies:
      "On the server's own agent dir Sova adds each shipped extension the agent dir lacks as pi would discover it linked there, with rules pi keeps module-private in package-manager.js, so own-code copies them: a directory's entries by resolveExtensionEntries (its package.json pi.extensions that exist, else index.ts, else index.js), and each entry on or off by isEnabledByOverrides (a `!` glob, matched by minimatch against the path relative to the agent dir, its file name or the whole path, turns it off; an exact `+` path back on; an exact `-` path off over both), each pattern's path read as pi's normalizePath reads it (`~`, `~/…` and a file:// URL; pi 1.2.0). The globs are matched with the minimatch pi itself depends on, taken from pi's own dependencies.",
    pi: ["resolveExtensionEntries", "isEnabledByOverrides", "normalizePath", "DefaultPackageManager.resolve", "minimatch"],
    where: [
      { file: "server/harness/pi/own-code.ts", symbol: "extensionEntries" },
      { file: "server/harness/pi/own-code.ts", symbol: "enabledByOverrides" },
      { file: "server/harness/pi/own-code.ts", symbol: "piPatternPath" },
      { file: "server/harness/pi/own-code.ts", symbol: "piMinimatch" },
    ],
    canary: "P46 own-code-pi-rules: own-code's copies answer as pi does: a directory's extension entries, and each entry on or off by the user's patterns, over a table of shapes and patterns",
    retireWhen: "pi exports its extension-entry and override rules, or resolves an extension it was not given as if it were linked",
  },
  {
    id: "P47",
    name: "no-idle-warming",
    kind: "monkey-patch",
    relies:
      "pi's CacheWarmer asks settingsManager.getCacheWarmingMode() at each decision (createAgentSession hands it the getter), and in \"streaming\" mode it stops when the run settles, while \"idle\" (pi's default from 1.5.1) keeps re-sending the request's prefix for up to 30 minutes. Replacing that getter on a runtime's own settings object to answer \"streaming\" for \"idle\" keeps a Sova chat on warming only while a reply streams, leaves \"off\" off, and writes nothing to settings.json, which the terminal pi reads.",
    pi: ["SettingsManager.getCacheWarmingMode", "CacheWarmer.onAgentSettled", "AgentSession.cacheWarmingStatus", "createAgentSession", "SETTINGS_DEFAULTS.cacheWarming"],
    where: [
      { file: "server/harness/pi/cache-warming.ts", symbol: "warmOnlyWhileStreaming" },
      { file: OPEN, symbol: "servicesForCwd" },
    ],
    canary: "P47 no-idle-warming: pi warms on after a run settles by default, and with the getter answering streaming for idle it stops at the settle, off stays off, and settings.json holds no cacheWarming",
    retireWhen: "pi takes a cache-warming mode per session, or Sova decides idle warming with a rule of its own (never for a worker)",
  },
  {
    id: "P48",
    name: "auth-lock-path",
    kind: "semantic",
    relies:
      "pi writes auth.json under proper-lockfile's `<file>.lock` directory, and which file is pi's own rule: through 1.5.0 (and the terminal's 0.87) the path as given (realpath: false), from 1.5.1 the file it resolves to (proper-lockfile's default realpath, #11655). Login sync writes the same file under the same lock, so it takes the given path's lock and, where auth.json is a link to another file, that file's too, with pi's own proper-lockfile and stale/update times that never steal pi's lock or lose ours. pi writes through the link (writeFileSync on the path), so sync replaces the file the link points at, never the link.",
    pi: ["FileAuthStorageBackend.acquireLockSyncWithRetry", "FileAuthStorageBackend.acquireLockAsync", "AuthStorage.modify", "proper-lockfile realpath"],
    where: [
      { file: "server/sync/logins-stores.ts", symbol: "PiAuthStore.lockSpecs" },
      { file: "server/sync/logins-stores.ts", symbol: "lockDirOf" },
      { file: "server/sync/logins-stores.ts", symbol: "PiAuthStore.writeTarget" },
    ],
    canary: "P48 auth-lock-path: pi locks auth.json on the file it resolves to, so on a linked auth.json its own write waits for the target's lock and not for the link's",
    retireWhen: "pi exports a credential write under its own lock; the given path's lock goes once no pi through 1.5.0 writes here (every chat reloaded, the terminal on 1.5.1 or later)",
  },
  {
    id: "P49",
    name: "session-id-in-file-name",
    kind: "semantic",
    relies:
      "A session's id is read from its file name, the part after the last `_` of `<timestamp>_<id>.jsonl` (about 80 readers, sessions-index `idOf`), so a chat home's flat `sessions/` folder holds the lead and every helper under pi's own names. `SessionManager.create(cwd, dir, {id})` and `forkFrom(src, cwd, dir)` name the file that way in the folder given, and an in-memory manager mints the same kind of id before any file exists (`mintSessionId`), so a chat's id names its home first.",
    pi: ["SessionManager.create", "SessionManager.forkFrom", "SessionManager.inMemory", "SessionManager.getSessionId"],
    where: [
      { file: "server/sessions-index.ts", symbol: "idOf" },
      { file: "server/harness/pi/state.ts", symbol: "mintSessionId" },
      { file: "server/harness/pi/fork.ts", symbol: "forkSessionFile" },
    ],
    canary: "P49 session-id-in-file-name: create, an id minted in memory, and forkFrom name the file <timestamp>_<id>.jsonl in the folder given, the id being the header's, and touch no other folder",
    retireWhen: "never while Sova reads a session's id from its file name; a manifest-per-conversation would retire it",
  },
  {
    id: "P50",
    name: "relocated-session-file",
    kind: "semantic",
    relies:
      "A conversation that moves to another device is rewritten outside pi (`relocateConversation`): its `session` header's `cwd` and `parentSession` (a Copy's `id` too, with the file renamed to `<timestamp>_<new id>.jsonl`) and the `data` of its `custom` entries, every other line kept byte for byte. pi then opens the file as it is: `SessionManager.open` takes the header's id and cwd as the session's, and the branch's entries are the same.",
    pi: ["SessionManager.open", "SessionManager.getSessionId", "SessionManager.getCwd"],
    where: [
      { file: "server/harness/pi/relocate.ts", symbol: "relocateConversation" },
      { file: "server/transport/relocate.ts", symbol: "relocateHome" },
    ],
    canary: 'P50 relocated-session-file: a file whose header cwd and id were rewritten outside pi, renamed to the new id, opens with SessionManager.open under the new id and cwd, its branch intact',
    retireWhen: "pi offers a way to reopen a session in another folder (and under another id) without editing its file",
  },
  {
    id: "P51",
    name: "registry-runtime-field",
    kind: "private-read",
    relies:
      "An extension's ctx.modelRegistry is pi's ModelRegistry, built over the session's own ModelRuntime (AgentSession._buildRuntime) and holding it in a field TypeScript marks private, `runtime`. The llm-inflight extension reads that field (runtimeOf) to reach the runtime every call of its process goes through and instrument it (P52); without it nothing is counted and the process is marked degraded.",
    pi: ["ModelRegistry.runtime", "ExtensionContext.modelRegistry", "AgentSession._buildRuntime"],
    where: [
      { file: INFLIGHT, symbol: "runtimeOf" },
      { file: INFLIGHT_EXT, symbol: "instrument" },
    ],
    canary: "P51 registry-runtime-field: an extension's ctx.modelRegistry is a ModelRegistry over the session's own runtime, held in its private runtime field",
    retireWhen: "pi gives an extension its session's ModelRuntime, or a hook that observes every model call",
  },
  {
    id: "P52",
    name: "runtime-instance-wrap",
    kind: "monkey-patch",
    relies:
      "instrumentModelRuntime replaces a live ModelRuntime's stream and streamSimple (and classify, generateImages, streamDeferred, cancelDeferred where present) with own properties that call the original unchanged and count the call in flight. It relies on the instance's methods being replaceable, on the session's stream function (createAgentSession) looking up modelRuntime.streamSimple at each request, and on complete, completeSimple and fetchDeferred calling this.stream* and ModelRegistry forwarding to the runtime, so each call counts exactly once.",
    pi: ["ModelRuntime.stream", "ModelRuntime.streamSimple", "ModelRuntime.complete", "ModelRuntime.completeSimple", "ModelRuntime.classify", "ModelRuntime.generateImages", "ModelRuntime.streamDeferred", "ModelRuntime.cancelDeferred", "createAgentSession", "ModelRegistry.complete"],
    where: [
      { file: INFLIGHT, symbol: "instrumentModelRuntime" },
      { file: OPEN, symbol: "getModelRuntime" },
      { file: INFLIGHT_EXT, symbol: "instrument" },
    ],
    canary: "P52 runtime-instance-wrap: own-property wrappers over a live ModelRuntime's stream methods count every call once: a session's turn, completeSimple, and ctx.modelRegistry.complete",
    retireWhen: "pi offers a call observer on ModelRuntime (a start and an end per request)",
  },
  {
    id: "P53",
    name: "docs-section",
    kind: "semantic",
    relies:
      "pi's system prompt carries its pointer to its own documentation as the prompt section named `docs` (BuildSystemPromptOptions.sections), built from getReadmePath, getDocsPath and getExamplesPath; a `docs` section an extension sets in the base options (P39) or a run's options replaces that text whole. Every main chat Sova hosts (the slim-tools flag) gets a shorter `docs` written from the same three getters (foldPiDocs, through modeCtx).",
    pi: ["BuildSystemPromptOptions.sections", "getReadmePath", "getDocsPath", "getExamplesPath"],
    where: [
      { file: "server/harness/pi/modes.ts", symbol: "foldPiDocs" },
      { file: "server/harness/pi/modes.ts", symbol: "modeCtx" },
    ],
    canary: "P53 docs-section: pi's docs pointer is the prompt section named docs, naming getReadmePath, getDocsPath and getExamplesPath, and a docs section set in the base options replaces it",
    retireWhen: "pi lets an extension shorten its docs pointer through an option, or Sova stops shortening it",
  },
  {
    id: "P54",
    name: "no-retry-no-compaction",
    kind: "monkey-patch",
    relies:
      "pi decides an auto-retry at each failed reply from settingsManager.getRetrySettings() (AgentSession._willRetryAfterAgentEnd and _prepareRetry) and an automatic compaction from settingsManager.getCompactionSettings(model); both are read on the runtime's own settings object at each decision. Replacing the two getters there to answer enabled:false while the session's model is on provider antigravity-cli keeps pi from retrying a broken Antigravity reply (a retry would replay it into a fresh conversation, which Google's terms rule out) and from compacting one (no replay in this version), and writes nothing to settings.json.",
    pi: ["SettingsManager.getRetrySettings", "SettingsManager.getCompactionSettings", "AgentSession._willRetryAfterAgentEnd", "AgentSession._prepareRetry", "auto_retry_start"],
    where: [
      { file: "server/harness/pi/antigravity.ts", symbol: "noRetryOnAntigravity" },
      { file: OPEN, symbol: "openPiSession" },
    ],
    canary: "P54 no-retry-no-compaction: pi auto-retries a retryable error after asking getRetrySettings and compacts by getCompactionSettings(model); with both getters answering off for an antigravity-cli session there is one request, no auto_retry_start, and other providers keep both",
    retireWhen: "pi takes retry and compaction settings per provider or per session, or Antigravity chats get a replay-free retry and compaction of their own",
  },
  {
    id: "P55",
    name: "native-provider-over-builtin",
    kind: "semantic",
    relies:
      "ModelRuntime.registerNativeProvider under a built-in provider's id replaces that provider: its getModels is the whole list (an empty one offers nothing, pi's built-in models don't come back), getAvailable drops what its filterModels drops while getModel still finds it, and each request reaches its streamSimple with the model the session holds and the key resolved for that request in options.apiKey (none, when its auth says it is set up and gives no key). pi lays models.json's entries for the provider over that list, an entry winning on the same id and taking an `api` or `baseUrl` it lacks from the list's model of that id, else from one of its API, else the first openai-completions one; with nothing to take them from, pi drops every entry. An own symbol on a listed model survives that composition, and the list getAvailableSnapshot answers is unfiltered from any registration until pi's next refresh (P56 answers instead). Sova's Fireworks provider is one: only offered models are listed, a chat on another is handed that model itself, each models.json entry gets a stand-in to inherit from, and the address is chosen per request from that request's key.",
    pi: ["ModelRuntime.registerNativeProvider", "ModelRuntime.getProvider", "ModelRuntime.refresh", "ModelRuntime.getAvailable", "ModelRuntime.getAvailableSnapshot", "Provider.filterModels", "composeModelProvider", "SimpleStreamOptions.apiKey", "ApiKeyAuth.check", "ApiKeyAuth.resolve", "ModelRuntime.hasConfiguredAuth", "stripJsonComments"],
    where: [
      { file: "server/harness/pi/fireworks.ts", symbol: "installFireworks" },
      { file: "server/harness/pi/fireworks.ts", symbol: "plainJson" },
      { file: OPEN, symbol: "getModelRuntime" },
    ],
    canary: "P55 native-provider-over-builtin: a native provider registered over a built-in one replaces its list, hears each request's resolved key, and has models.json laid over it, whose entries take a missing api and address from its list and are all dropped when it is empty",
    retireWhen: "pi's built-in Fireworks provider lists what the key can call and picks its region's address itself",
  },
  {
    id: "P56",
    name: "available-list-wrap",
    kind: "monkey-patch",
    relies:
      "pi answers what is available from a list it made at its last refresh: getAvailableSnapshot always, getAvailable when another refresh overtook its own. That list follows neither a key changed in auth.json nor a finished check, and is unfiltered for a moment. installFireworks puts own properties over both methods of the live ModelRuntime that call the original and make its Fireworks part anew from the key and the saved check of that moment, synchronously. It relies on the methods being replaceable on the instance, and on ModelRegistry.getAvailable (an extension's ctx.modelRegistry, so the agents' model list) and pi's choice of a first model calling getAvailableSnapshot on the runtime at each call.",
    pi: ["ModelRuntime.getAvailable", "ModelRuntime.getAvailableSnapshot", "ModelRuntime.getModels", "ModelRegistry.getAvailable"],
    where: [{ file: "server/harness/pi/fireworks.ts", symbol: "installFireworks" }],
    canary: "P56 available-list-wrap: getAvailableSnapshot keeps an earlier key's models after the key in auth.json changed, ModelRegistry.getAvailable looks that method up on its runtime at each call, and an own property put in its place answers both",
    retireWhen: "pi makes its available list when it is asked for, or tells a process that its credentials changed and lets a provider announce a new list",
  },
  {
    id: "P57",
    name: "provider-registration-wrap",
    kind: "monkey-patch",
    relies:
      "An extension's registerProvider under a native provider's id deletes that provider, and what is under it (for a built-in id, pi's own list and addresses) comes back, even when the call carries only a stream. Two of Sova's extensions make that call at each session's start and before each turn: provider-limits for every provider with a request limit, and model-levels for a provider whose listed models are all in models.json, which Fireworks is while no checked model is offered. installFireworks puts own properties over two methods of the live ModelRuntime, for the id fireworks alone and only while Sova's provider is the one registered: getRegisteredProviderConfig gives the extension a stream of Sova's to wrap, and registerProvider takes the wrapped one, told by the extension's mark and having no models, without passing it on. It also lets go a list whose every model has model-levels' mark. It relies on the methods being replaceable on the instance, on AgentSession (pi.registerProvider) and ModelRegistry (ctx.modelRegistry) calling them on the runtime at each call, and on the extension wrapping a registered stream whose api is the one registered with it. Any other registration goes to pi, which then has it in Sova's place.",
    pi: ["ModelRuntime.registerProvider", "ModelRuntime.getRegisteredProviderConfig", "ModelRuntime.getRegisteredNativeProvider", "ModelRegistry.getRegisteredProviderConfig", "ExtensionAPI.registerProvider"],
    where: [{ file: "server/harness/pi/fireworks.ts", symbol: "installFireworks" }],
    canary: "P57 provider-registration-wrap: registering a stream alone under a native provider's id drops that provider and brings the built-in list back, and an extension's registerProvider and its registry's getRegisteredProviderConfig look both methods up on the runtime at each call, so own properties put in their place answer both",
    retireWhen: "pi lays a registered stream over a native provider instead of dropping it, or neither extension registers providers any more",
  },
  {
    id: "P58",
    name: "whole-read-overtaken",
    kind: "ordering",
    relies:
      "A whole getAvailable() (no provider named) runs a pass over every provider and answers the list it leaves. A refresh of one provider started while that pass runs (refresh with providers, and a sign-in or sign-out, through refreshProviderAvailability) voids the pass, which then answers the list from before, without a sign-in or sign-out saved before the read began; so does a second whole read started meanwhile, for the first. installFireworks refreshes fireworks at each tick of its watch on the stored keys and sign-ins, so for up to a second after a change the model list could answer the old one. It runs every whole read on the queue all its own refreshes take (a sync, a chat opening on a model not offered, a key named by a variable asked for), one at a time, so none of them lands inside one and two whole reads never overlap. A refresh outside that queue still can (pi's own sign-in and sign-out, a provider an extension registers, Sova's refresh of the Claude Code provider), so a whole read in its turn reads pi's pass count, availabilityRefreshSeq, a field TypeScript marks private that a whole read bumps by one as it starts and each refresh of one provider bumps too, right after it starts and again when it ends: a read whose count moved runs again, up to 4 passes, then answers what pi has. With no such field, one pass.",
    pi: ["ModelRuntime.getAvailable", "ModelRuntime.refresh", "ModelRuntime.refreshProviderAvailability", "ModelRuntime.queueAvailabilityRefresh", "ModelRuntime.availabilityRefreshSeq"],
    where: [{ file: "server/harness/pi/fireworks.ts", symbol: "installFireworks" }],
    canary: "P58 whole-read-overtaken: a whole getAvailable() that a refresh of one provider overtakes answers the list from before, a sign-in saved before the read began left out",
    retireWhen: "pi runs a whole pass again when a refresh voided it, or answers its own pass",
  },
  {
    id: "P59",
    name: "auth-json-shape",
    kind: "private-read",
    relies:
      "pi's auth store is a plain JSON object in the agent dir keyed by provider id, each entry an api_key's `{ type: \"api_key\", key }` (a leading `!` is a command pi runs; Sova reads its text and never runs it; a leading byte-order mark is stripped before parsing, as pi does) or an OAuth sign-in's own shape (`{ type: \"oauth\", access, refresh, expires }` for openai-codex). Sova's Settings → Accounts owner lists the object's own provider ids to answer the stored API-key map (each entry read with pi's readStoredCredential, never resolving a key, oauth entries left out), and the usage status reads the openai-codex sign-in's expiry and email claim and which providers have a key stored. pi itself rewrites the file in place and chats and workers read it on their own.",
    pi: ["readStoredCredential", "pi auth store's object shape"],
    where: [
      { file: "server/harness/pi/sign-in.ts", symbol: "authInForce" },
      { file: "server/harness/pi/sign-in.ts", symbol: "apiKeyInForce" },
      { file: "server/harness/pi/sign-in.ts", symbol: "piAuthFacts" },
    ],
    canary: "P59 auth-json-shape: pi's AuthStorage writes an api_key and an oauth entry into a JSON object keyed by provider id, and Sova's owner reads the api-keys map and the sign-in's facts from it, skipping the oauth entry for the key map",
    retireWhen: "pi exports a store that lists its stored entries and their kinds, or a read of the oauth sign-in's facts",
  },
  {
    id: "P60",
    name: "prompt-last-section",
    kind: "ordering",
    relies:
      "The user's own text for a chat's or worker's model must end the prompt and be one text for a whole run, and pi's prompt options alone give neither. A run agent.continue() starts (the web queue's wake) makes its first request on the prompt the transcript last recorded: no before_agent_start fires, agent_settled never does, ctx.isIdle() is true in its agent_start, its later requests are built from the base options (P39), and the options it leaves in _runSystemPromptOptions build the next such run's. pi diffs sections by name onto the transcript, so a section keeps the place it first had there and one that joins later lands after it. So modelInstructionsExtension, last among the extensions, takes the text at before_agent_start, or at an agent_start of an idle session, holds it to agent_settled (agent_end for a woken run), writes it into the run's options and the base ones, and checks each request in context_with_system (withHeldInstructions): a request whose replayed prompt lacks the held text, or has a section after it, gets system messages that set it last. They are request-time only: pi neither saves them nor counts them in its own diff. Accepted: in a row of woken runs after an edit, each answered without a tool call, pi records no prompt change, so each request says the text anew after the last reply, and a model that takes system messages in mid-conversation is sent the one exchange before it again each time (never the main prompt), until a user's run or a tool call has pi record it.",
    pi: ["Agent.continue", "AgentSession._startRun", "AgentSession._runSystemPromptOptions", "AgentSession.isIdle", "BuildSystemPromptOptions.sections", "diffSystemPromptSections", "getCurrentSystemMessage", "ExtensionAPI.on(\"context_with_system\")"],
    where: [
      { file: "server/harness/pi/model-instructions.ts", symbol: "modelInstructionsExtension" },
      { file: "server/harness/pi/model-instructions.ts", symbol: "withHeldInstructions" },
      { file: "server/harness/pi/model-instructions.ts", symbol: "placeLast" },
    ],
    canary: "P60 prompt-last-section: a run agent.continue() starts sends its first request on the transcript's prompt, with no before_agent_start or agent_settled and the session idle in its agent_start, and leaves its prompt options for the next such run; pi replays a section where the transcript first had it; a context_with_system handler sees each request's system messages, and what it adds is sent, never saved",
    retireWhen: "pi lets an extension own a section for the session's life with a fixed place, and prepares a run agent.continue() starts as it does any other",
  },
  {
    id: "T1",
    name: "scripted-model (test-only)",
    kind: "private-write",
    relies: "The test double replaces _modelRuntime.hasConfiguredAuth, agent.getApiKey and agent.streamFunction on a live session, and pi then runs its turns on the script.",
    pi: ["AgentSession._modelRuntime", "Agent.getApiKey", "Agent.streamFunction"],
    where: [{ file: "server/harness/pi/testing/scripted-model.ts", symbol: "ScriptedModel.attach" }],
    canary: "T1 scripted-model: the members the test double replaces exist, and it runs a turn",
    retireWhen: "pi offers a public test model hook",
  },
];
