# pi quirks

Sova embeds pi (`@earendil-works/pi-coding-agent`) and in places leans on behaviour pi does not promise:
a method it replaces on a live object, a private member it reads, an error it recognises by its text, an
order in which pi does two things, an API pi keeps for its own modes. This page lists every one of them.
`quirks.ts` is the same list as typed rows; this page is the human view (the model is
`docs/bun-quirks.md`).

The rules:

- **Every quirk has a canary** in `contract.test.ts`, titled with the quirk's id and name. The canary
  asserts that pi still behaves the way the Sova code relies on. It runs in every `pnpm test` against the
  pinned pi. Run it against another pi before a pin bump or a TUI pi upgrade:
  `PI_PACKAGE_DIR="$(npm root -g)/@earendil-works/pi-coding-agent" pnpm test -- server/harness/pi/contract.test.ts`
  (see `README.md`).
- **A failing canary is a triage, not a fix-the-test.** Find the row, read what Sova relies on, and look at
  the sites in "Where". If pi stopped needing the workaround (the canary's message usually says "fixed: …"),
  retire it: delete the workaround, the canary and the row. If pi changed shape, change the sites and the
  canary together.
- **Every reach into pi's internals has a row.** `quirks-meta.test.ts` fails on a private cast
  (`as unknown as { _…`), a method-table cast of an SDK object, or an assignment over an SDK member
  (`sm.appendCompaction = …`, `agent.streamFunction = …`) anywhere in `server/` or `shared/` (tests
  excluded) that is not inside a declaration some row names. It also keeps this table, `quirks.ts` and the
  canary titles in step, and checks that every cited symbol is declared in its file.
- **Sites are symbols, not lines.** "Where" names a function or `Class.method`. When a site moves (the M5
  moves into `server/harness/pi/`), the row's file and symbol move in the same change.

Kinds: **monkey-patch** (Sova replaces a pi member on a live object), **private-read**, **private-write**
(a test double), **error-text** (an error recognised by its message), **semantic** (a public method's
undocumented behaviour), **ordering** (the order or tick of two pi steps), **internal-API** (an API pi
keeps for its own modes).

## The quirks

Paths in "Where" are under `server/`.

| Quirk | Kind | Where | pi | Retire when |
|---|---|---|---|---|
| P1 open-writes-nothing | monkey-patch | `openPiSession` (harness/pi/open.ts), `ChatSession.flushDeferredAppends` (chat-manager.ts), `restatesRecordedModel` (harness/pi/open.ts) | `createAgentSession`, `SessionManager.appendModelChange`, `SessionManager.appendThinkingLevelChange` | pi stops appending at construction, or offers an open that writes nothing |
| P2 compaction-write-wrap | monkey-patch | `compactSession` (harness/pi/history-ops.ts), `PiHarnessSession.compact` (harness/pi/session.ts) | `AgentSession.compact`, `SessionManager.appendCompaction` | pi offers a pre-write hook for a compaction |
| P3 compaction-error-text | error-text | `compactSession` (harness/pi/history-ops.ts), `isCompactionInProgress` (harness/pi/history-ops.ts) | `AgentSession.compact`, `AgentSession.prompt` | pi throws typed errors |
| P4 already-processing | error-text | `isAlreadyProcessing` (harness/pi/session.ts), `ChatSession.linkToSdk` (chat-manager.ts) | `AgentSession.prompt`, `Agent.prompt` | pi throws a typed error |
| P5 settle-window | private-read | `PiHarnessSession.inSettleWindow` (harness/pi/session.ts), `ChatSession.deliverTopicBatch`, `ChatSession.acceptPrompt` (chat-manager.ts), `WebQueue.pumpOnce` (queue.ts) | `AgentSession._isEmittingAgentSettled`, `AgentSession.prompt`, `AgentSession._emitAgentSettled` | pi exposes the settle window, or stops deferring a prompt made inside it |
| P6 refresh-context | semantic | `PiHarnessSession.appendUserMessage` (harness/pi/session.ts), `PiHarnessSession.refreshContext` (harness/pi/session.ts), `ChatSession.enterQueued` (chat-manager.ts) | `AgentSession.refreshContext`, `SessionManager.appendMessage` | never: a contract worth keeping a canary for |
| P7 user-turns-wrap | monkey-patch | `watchUserMessages` (harness/pi/turns.ts), `UserTurns.watch` (user-turns.ts), `SendKeys.watch` (send-keys.ts) | `Agent.prompt`, `Agent.steer`, `Agent.followUp`, `AgentSession.prompt`, `AgentSession.steer`, `AgentSession.followUp` | pi offers an input-identity hook |
| P8 stream-function | monkey-patch | `useSlicedProviderReads` (runtime-quirks.ts), `PiChatHost.useSlicedProviderReads` (harness/pi/host.ts) | `Agent.streamFunction` | the fetch-read-size Bun quirk retires (docs/bun-quirks.md), or pi takes a fetch option |
| P9 queue-one-bit | semantic | `PiHarnessSession.queue` (harness/pi/session.ts), `SdkQueueView` (queue.ts), `WebQueue.sdkTookHanded` (queue.ts) | `Agent.hasQueuedMessages`, `Agent.continue`, `Agent.peekQueuedMessages`, `AgentSession.getSteeringMessages`, `AgentSession.getFollowUpMessages`, `AgentSession.clearQueue` | Sova adopts peekQueuedMessages(), or pi's mirror tracks delivery by identity |
| P10 leaf-is-last-line | semantic | `rewindSession` (harness/pi/history-ops.ts), `PiHarnessSession.rewindTo` (harness/pi/session.ts), `activeBranchLines` (harness/pi/fork.ts) | `AgentSession.navigateTree`, `SessionManager.open`, `SessionManager.getLeafId` | pi persists the leaf |
| P11 create-defers / open-flushed | semantic | `createSessionFile` (harness/pi/state.ts), `appendToClosedFile` (harness/pi/state.ts) | `SessionManager.create`, `SessionManager.open`, `SessionManager.appendCustomEntry` | never: the two creation paths depend on it; keep the canary |
| P12 message-end-before-persist | ordering | `PiHarnessSession.subscribe` (harness/pi/session.ts), `PiHarnessSession.persistedId` (harness/pi/session.ts), `ChatSession.markSend` (chat-manager.ts), `ChatSession.markTopic` (chat-manager.ts), `ChatSession.holdForEntryId` (chat-manager.ts) | `AgentSession.subscribe`, `AgentSession._handleAgentEvent`, `SessionManager.appendMessage` | pi emits after persisting, or gives the entry id with message_end |
| P13 no-entry-appended | semantic | `ChatSession.setThinking` (chat-manager.ts), `ChatSession.refreshAfterCompaction` (chat-manager.ts) | `AgentSession.setThinkingLevel`, `AgentSession.compact`, `ExtensionAPI.appendEntry` | pi emits entry_appended for them (then drop the synthesized row) |
| P14 command-direct-call | internal-API | `ownedCommand` (harness/pi/commands.ts), `commandContextOf` (harness/pi/commands.ts), `PiHarnessSession.command` (harness/pi/session.ts), `PiHarnessSession.commandContext` (harness/pi/session.ts), `ChatSession.applyMode` (chat-manager.ts), `ChatSession.syncModePrompt` (chat-manager.ts), `ChatSession.applyLoginPick` (chat-manager.ts), `ChatSession.sandboxHost` (chat-manager.ts), `ChatSession.resumeWorker` (chat-manager.ts), `open` (harness/pi/mcp-check.ts) | `ExtensionRunner.getCommand`, `ExtensionRunner.createCommandContext`, `ResolvedCommand.sourceInfo` | pi offers a public run-command API for embedders |
| P15 accept-vs-complete | semantic | `PiHarnessSession.send` (harness/pi/session.ts), `ChatSession.linkToSdk` (chat-manager.ts) | `AgentSession.prompt`, `PromptOptions.preflightResult` | never: HarnessSession.send and its onAccepted mirror it; keep the canary |
| P16 custom-message-idle | semantic | `PiHarnessSession.appendNote` (harness/pi/session.ts), `ChatSession.appendNote` (chat-manager.ts) | `AgentSession.sendCustomMessage` | never: a contract worth keeping a canary for |
| P17 theme-global | private-read | `currentTheme` (harness/pi/ui-bridge.ts) | `initTheme`, `Symbol.for("@earendil-works/pi-coding-agent:theme")` | pi exports the theme instance |
| P18 warmup-shutdown | internal-API | `warmClaudeCodeProvider` (harness/pi/open.ts) | `AgentSession.bindExtensions`, `AgentSession.dispose`, `ExtensionRunner.emit`, `ExtensionRunner.hasHandlers` | dispose() emits session_shutdown (then the warm-up's own emit would double it) |
| P19 rebuild-prompt | semantic | `PiHarnessSession.refreshSystemPrompt` (harness/pi/session.ts), `hearRuns` (chat-manager.ts) | `AgentSession.setActiveToolsByName`, `AgentSession._rebuildSystemPrompt`, `DefaultResourceLoader.appendSystemPromptOverride` | pi adds a public refreshSystemPrompt(), or re-reads the parts at each run |
| P20 model-restore-gate | semantic | `recordedModelForEmptyBranch` (harness/pi/open.ts), `modelForSessionOpen` (harness/pi/open.ts), `legacyClaudeModelForOpen` (harness/pi/open.ts) | `createAgentSession`, `SessionManager.buildSessionContext` | pi restores a recorded model on any branch |
| P22 declared-tools | private-read | `PiHarnessSession.declaredTools` (harness/pi/session.ts), `toolSource` (harness/pi/session.ts) | `Agent.state.tools`, `AgentSession._hiddenDeclarations`, `AgentSession._applyToolLoadout`, `AgentSession.getAllTools`, `SourceInfo.path` | pi offers a public read of the declared tools as a request will send them |
| P23 turn-end-loadout | ordering | `join` (pi-config/extensions/link/index.ts), `offeredToolExtension` (server/served-tools.ts) | `agentLoop`, `AgentSession._installAgentNextTurnRefresh`, `AgentSession._preparePromptAndToolLoadout`, `ExtensionAPI.registerTool`, `ExtensionAPI.setActiveTools` | pi offers a documented hook for changing the tool set before a run's next request |
| P24 own-code-discovery | monkey-patch | `patchResolve` (harness/pi/own-code.ts), `installOwnCode` (harness/pi/own-code.ts), `ownExtensions` (harness/pi/own-code.ts), `servicesForCwd` (harness/pi/open.ts) | `DefaultPackageManager.resolve`, `DefaultResourceLoader.reload`, `DefaultResourceLoader.loadCurrentExtensionSet`, `createAgentSessionServices` | pi's loader takes a path-mapping hook for discovered extensions |
| P25 request-start | monkey-patch | `hearRequests` (harness/pi/session.ts), `keepHearingRequests` (harness/pi/session.ts), `PiHarnessSession.subscribe` (harness/pi/session.ts) | `Agent.streamFunction`, `StreamOptions.onPayload`, `createAgentSession` | pi emits a request-sent event of its own |
| P26 native-extension-load | semantic | `extensionDepDrift` (harness/pi/own-code.ts) | `loadExtensions`, `getAliases`, jiti `tryNative` | pi resolves an extension's pi imports to its own copies without translating, whatever node_modules holds |
| P27 headless-standins | monkey-patch | `installHeadless` (harness/pi/headless.ts), `standInSource` (harness/pi/headless.ts) | pi-tui `dist/` modules, `dist/modes/interactive/`, `dist/utils/syntax-highlight.js` | pi ships an entry point without its terminal drawing code |
| P28 steer-all | monkey-patch | `steerAllAtOnce` (harness/pi/queue-modes.ts), `servicesForCwd` (harness/pi/open.ts), `WebQueue.pumpOnce` (queue.ts) | `SettingsManager.getSteeringMode`, `AgentSession.reload`, `AgentSession.syncQueueModesFromSettings`, `createAgentSession`, `PendingMessageQueue.peek` | pi takes a steering mode per session that no settings reload resets |
| P29 steer-remove | monkey-patch | `tapSteers` (harness/pi/steer-ticket.ts), `laneOf` (harness/pi/steer-ticket.ts), `mirrorOf` (harness/pi/steer-ticket.ts), `takeSteerOut` (harness/pi/steer-ticket.ts), `PiHarnessSession.queue` (harness/pi/session.ts), `WebQueue.removeHanded` (queue.ts) | `Agent.steer`, `Agent.steeringQueue`, `PendingMessageQueue.messages`, `PendingMessageQueue.drain`, `AgentSession._steeringMessages`, `AgentSession._queueSteer`, `AgentSession._emitQueueUpdate`, `AgentSession.clearQueue`, `Agent.peekQueuedMessages` | pi offers removing one queued message by identity |
| P30 mcp-snapshot-transport | semantic | `mcpExtension` (harness/pi/mcp.ts), `SnapshotTransport.send` (harness/pi/mcp.ts) | `createMcpExtension`, `McpExtensionOptions.loadConfig`, `McpExtensionOptions.createTransport`, `McpTransportFactory`, `McpServerConnection.connectOnce`, `McpClient.connect` | pi lets a host declare a server's tools from a stored list and connect on first use |
| P31 mcp-command-through-api | semantic | `tapped` (harness/pi/mcp.ts) | `createMcpExtension`, `ExtensionAPI.registerCommand` | pi's MCP extension takes an option to leave `/mcp` out |
| P32 mcp-status-text | error-text | `readStatus` (harness/pi/mcp-check.ts), `recordOf` (harness/pi/mcp-check.ts) | `createMcpExtension`, `ToolDefinition.label` | pi exports a status read and the tool's raw name |
| P33 mcp-auth-keys | private-read | `forgetSignIn` (mcp/forget-sign-in.ts) | `McpOAuthCredentialStore.remove` | pi exports its credential store |
| P34 mcp-registered-list | ordering | `mcpExtension` (harness/pi/mcp.ts) | `ExtensionAPI.registerMcpServer`, `ExtensionAPI.unregisterMcpServer`, `createMcpExtension` | pi lets a host hand it a chat's list at each prompt |
| P36 mcp-http-transport | semantic | `AddressServer` (harness/pi/mcp-http.ts), `SnapshotTransport.send` (harness/pi/mcp.ts), `mcpConfigOf` (harness/pi/mcp.ts), `piLiteral` (harness/pi/mcp.ts) | `StreamableHttpTransport`, `McpSessionExpiredError`, `McpAuthRequiredError`, `McpOAuthAuthorizationRequiredError`, `McpAbortError`, `McpTransportSendOptions`, `McpTransportFactory`, `McpExtensionOptions.createTransport` | pi lets a host hand a server its own token source and literal values |
| P37 openai-codex-login | semantic | `piInteraction` (harness/pi/sign-in.ts), `piProviderSignIn` (harness/pi/sign-in.ts), `OpenAiLoginService.answer` (openai-login.ts) | `ModelRuntime.login`, `AuthInteraction.prompt`, `AuthInteraction.notify`, openai-codex `login` | pi takes the login method as an option and reports a refused method as its own error |
| P38 api-key-login | semantic | `piProviderKeys` (harness/pi/sign-in.ts), `storedKeyOf` (harness/pi/sign-in.ts), `authInForce` (harness/pi/sign-in.ts), `apiKeyInForce` (harness/pi/sign-in.ts) | `ModelRuntime.login`, `ModelRuntime.logout`, `ModelRuntime.getProviders`, `readStoredCredential`, pi-ai `envApiKeyAuth` | pi exports a store-a-key call (AuthStorage or a ModelRuntime method that persists) |
| P39 base-prompt-sections | semantic | `modeCtx` (harness/pi/modes.ts), `ModeEngine.syncHostSection` (modes/engine.ts) | `ExtensionCommandContext.getSystemPromptOptions`, `BuildSystemPromptOptions.sections`, `AgentSession._baseSystemPromptOptions` | pi keeps extension sections across prompt rebuilds, or lets an extension own a section for the session's life |
| P40 user-bash | ordering | `piShell` (harness/pi/shell.ts), `zshOperations` (harness/pi/shell.ts), `ownStop` (harness/pi/shell.ts), `writtenEntry` (harness/pi/shell.ts), `sandboxBus` (harness/pi/shell.ts), `servicesForCwd` (harness/pi/open.ts), `shellTruncation` (harness/pi/reader.ts), `ChatShell.close` (chat-shell.ts) | `AgentSession.executeBash`, `AgentSession.recordBashResult`, `AgentSession.abortBash`, `AgentSession._bashAbortControllers`, `AgentSession._pendingBashMessages`, `createLocalBashOperations`, `getShellConfig`, `AgentSession.dispose`, `ExtensionRunner.emitUserBash`, `DefaultResourceLoaderOptions.eventBus`, `DEFAULT_MAX_LINES`, `DEFAULT_MAX_BYTES` | pi's SDK runs a user's `!` command with its hooks itself and emits an event when it writes the record |
| P41 skill-input-expansion | ordering | `deeperContextExtension` (harness/pi/deeper-context.ts), `expandedSkill` (skill-sources.ts) | `AgentSession.prompt`, `AgentSession._expandSkillCommand`, `stripFrontmatter` | pi lets an extension supply a skill's body or expands a skill with no parse step |
| P42 skill-loader-diagnostics | semantic | `withSkillSources` (harness/pi/skill-sources.ts), `withRescued` (harness/pi/skill-sources.ts), `skillProblemsOf` (harness/pi/skill-sources.ts), `piSkillsIn` (harness/pi/skill-sources.ts) | `DefaultResourceLoader`, `ResourceLoaderOptions.additionalSkillPaths`, `ResourceLoaderOptions.skillsOverride`, `loadSkillsFromDir`, `ResourceDiagnostic` | pi reports dropped skills in a typed way, honours noSkills for additional paths, or loads Claude's folders and front matter itself |
| P43 settings-files | semantic | `settingsWithoutLock` (harness/pi/resources.ts) | `SettingsManager.fromStorage`, `SettingsManager.create`, `SettingsStorage.withLock`, `CONFIG_DIR_NAME`, `DefaultResourceLoader.reload` | pi reads settings without a lock, or offers a read-only settings load |
| P44 context-file-walk | semantic | `withContextScope` (harness/pi/resources.ts), `servicesForCwd` (harness/pi/open.ts), `folderResources` (harness/pi/resources.ts), `contextFileKeeper` (context-scope.ts) | `DefaultResourceLoader`, `ResourceLoaderOptions.agentsFilesOverride`, `loadProjectContextFiles`, `DefaultResourceLoader.reload` | pi stops its context-file walk at the repository's top (or lets Sova name where it stops) |
| P45 project-skill-paths | semantic | `withContextScope` (harness/pi/resources.ts), `projectFileKeeper` (context-scope.ts) | `DefaultResourceLoader`, `ResourceLoaderOptions.skillsOverride`, `ResourceLoaderOptions.additionalSkillPaths`, `loadSkillsFromDir` | pi resolves skill paths to their real place, or lets a caller refuse a linked skill folder |
| P46 own-code-pi-rules | semantic | `extensionEntries` (harness/pi/own-code.ts), `enabledByOverrides` (harness/pi/own-code.ts), `piPatternPath` (harness/pi/own-code.ts), `piMinimatch` (harness/pi/own-code.ts) | `resolveExtensionEntries`, `isEnabledByOverrides`, `normalizePath`, `DefaultPackageManager.resolve`, `minimatch` | pi exports its extension-entry and override rules, or resolves an extension it was not given as if it were linked |
| P47 no-idle-warming | monkey-patch | `warmOnlyWhileStreaming` (harness/pi/cache-warming.ts), `servicesForCwd` (harness/pi/open.ts) | `SettingsManager.getCacheWarmingMode`, `CacheWarmer.onAgentSettled`, `AgentSession.cacheWarmingStatus`, `createAgentSession`, `SETTINGS_DEFAULTS.cacheWarming` | pi takes a cache-warming mode per session, or Sova decides idle warming with a rule of its own (never for a worker) |
| P48 auth-lock-path | semantic | `PiAuthStore.lockSpecs` (sync/logins-stores.ts), `lockDirOf` (sync/logins-stores.ts), `PiAuthStore.writeTarget` (sync/logins-stores.ts) | `FileAuthStorageBackend.acquireLockSyncWithRetry`, `FileAuthStorageBackend.acquireLockAsync`, `AuthStorage.modify`, `proper-lockfile realpath` | pi exports a credential write under its own lock; the given path's lock goes once no pi through 1.5.0 writes here (every chat reloaded, the terminal on 1.5.1 or later) |
| P49 session-id-in-file-name | semantic | `idOf` (sessions-index.ts), `mintSessionId` (harness/pi/state.ts), `forkSessionFile` (harness/pi/fork.ts) | `SessionManager.create`, `SessionManager.forkFrom`, `SessionManager.inMemory`, `SessionManager.getSessionId` | never while Sova reads a session's id from its file name; a manifest-per-conversation would retire it |
| P50 relocated-session-file | semantic | `relocateConversation` (harness/pi/relocate.ts), `relocateHome` (transport/relocate.ts) | `SessionManager.open`, `SessionManager.getSessionId`, `SessionManager.getCwd`, the `session` header's `cwd`, `id` and `parentSession` | pi offers a way to reopen a session in another folder (and under another id) without editing its file |
| P51 registry-runtime-field | private-read | `runtimeOf` (../pi-config/extensions/llm-inflight/runtime.ts), `instrument` (../pi-config/extensions/llm-inflight/index.ts) | `ModelRegistry.runtime` (TypeScript-private), `ExtensionContext.modelRegistry`, `AgentSession._buildRuntime` | pi gives an extension its session's ModelRuntime, or a hook that observes every model call |
| P52 runtime-instance-wrap | monkey-patch | `instrumentModelRuntime` (../pi-config/extensions/llm-inflight/runtime.ts), `getModelRuntime` (harness/pi/open.ts), `instrument` (../pi-config/extensions/llm-inflight/index.ts) | `ModelRuntime.stream`, `ModelRuntime.streamSimple`, `ModelRuntime.complete`, `ModelRuntime.completeSimple`, `ModelRuntime.classify`, `ModelRuntime.generateImages`, `ModelRuntime.streamDeferred`, `ModelRuntime.cancelDeferred`, `createAgentSession`'s stream function, `ModelRegistry.complete` | pi offers a call observer on ModelRuntime (a start/end event per request) |
| P53 docs-section | semantic | `foldPiDocs` (harness/pi/modes.ts), `modeCtx` (harness/pi/modes.ts) | `BuildSystemPromptOptions.sections`, `getReadmePath`, `getDocsPath`, `getExamplesPath` | pi lets an extension shorten its docs pointer through an option, or Sova stops shortening it |
| P54 no-retry-no-compaction | monkey-patch | `noRetryOnAntigravity` (harness/pi/antigravity.ts), `openPiSession` (harness/pi/open.ts) | `SettingsManager.getRetrySettings`, `SettingsManager.getCompactionSettings`, `AgentSession._willRetryAfterAgentEnd`, `AgentSession._prepareRetry`, `auto_retry_start` | pi takes retry and compaction settings per provider or per session, or Antigravity chats get a replay-free retry and compaction of their own |
| P55 native-provider-over-builtin | semantic | `installFireworks` (harness/pi/fireworks.ts), `plainJson` (harness/pi/fireworks.ts), `getModelRuntime` (harness/pi/open.ts) | `ModelRuntime.registerNativeProvider`, `ModelRuntime.getProvider`, `ModelRuntime.refresh`, `ModelRuntime.getAvailable`, `ModelRuntime.getAvailableSnapshot`, `Provider.filterModels`, `composeModelProvider`, `SimpleStreamOptions.apiKey`, `ApiKeyAuth.check`, `ApiKeyAuth.resolve`, `ModelRuntime.hasConfiguredAuth`, `stripJsonComments` | pi's built-in Fireworks provider lists what the key can call and picks its region's address itself |
| P56 available-list-wrap | monkey-patch | `installFireworks` (harness/pi/fireworks.ts) | `ModelRuntime.getAvailable`, `ModelRuntime.getAvailableSnapshot`, `ModelRuntime.getModels`, `ModelRegistry.getAvailable` | pi makes its available list when it is asked for, or tells a process that its credentials changed and lets a provider announce a new list |
| P57 provider-registration-wrap | monkey-patch | `installFireworks` (harness/pi/fireworks.ts) | `ModelRuntime.registerProvider`, `ModelRuntime.getRegisteredProviderConfig`, `ModelRuntime.getRegisteredNativeProvider`, `ModelRegistry.getRegisteredProviderConfig`, `ExtensionAPI.registerProvider` | pi lays a registered stream over a native provider instead of dropping it, or neither extension registers providers any more |
| P58 whole-read-overtaken | ordering | `installFireworks` (harness/pi/fireworks.ts) | `ModelRuntime.getAvailable`, `ModelRuntime.refresh`, `ModelRuntime.refreshProviderAvailability`, `ModelRuntime.queueAvailabilityRefresh`, `ModelRuntime.availabilityRefreshSeq` (TypeScript-private) | pi runs a whole pass again when a refresh voided it, or answers its own pass |
| P59 auth-json-shape | private-read | `authInForce` (harness/pi/sign-in.ts), `apiKeyInForce` (harness/pi/sign-in.ts), `piAuthFacts` (harness/pi/sign-in.ts) | `readStoredCredential`, pi auth store's object shape | pi exports a store that lists its stored entries and their kinds, or a read of the oauth sign-in's facts |
| P60 prompt-last-section | ordering | `modelInstructionsExtension` (harness/pi/model-instructions.ts), `withHeldInstructions` (harness/pi/model-instructions.ts), `placeLast` (harness/pi/model-instructions.ts) | `Agent.continue`, `AgentSession._startRun`, `AgentSession._runSystemPromptOptions`, `AgentSession.isIdle`, `BuildSystemPromptOptions.sections`, `diffSystemPromptSections`, `getCurrentSystemMessage`, `ExtensionAPI.on("context_with_system")` | pi lets an extension own a section for the session's life with a fixed place, and prepares a run `agent.continue()` starts as it does any other |
| T1 scripted-model (test-only) | private-write | `ScriptedModel.attach` (harness/pi/testing/scripted-model.ts) | `AgentSession._modelRuntime`, `Agent.getApiKey`, `Agent.streamFunction` | pi offers a public test model hook |

## What each one relies on

### P1 open-writes-nothing

Building a session on a branch with no messages (or no thinking entry) appends `model_change`/`thinking_level_change` through the session manager's own `appendModelChange`/`appendThinkingLevelChange` properties, so replacing them before construction defers those writes; Sova queues them until the first write and drops the one that restates the recorded model. pi 1.5.1 (#11451) also appends through the same two methods at a run's start, when the branch's last recorded thinking level (or virtual model) is not the live one, as after a rewind across a change. The methods are replaced only while a chat opens (`restoreAppends` puts them back once its runtime is built) and every hand-off flushes the queued appends first, so that append is pi's own ordinary write after Sova's, with no `entry_appended` (P13); a first prompt still writes one of each.

Canary: `P1 open-writes-nothing: building a session on a message-less file appends model and thinking through the manager's instance methods`.

### P2 compaction-write-wrap

`AgentSession.compact()` writes its entry through the instance property `sessionManager.appendCompaction`, so wrapping it runs Sova's write guards and the deferred-append flush at the moment of the write.

Canary: `P2 compaction-write-wrap: compact() writes through the session manager's appendCompaction instance property`.

### P3 compaction-error-text

`compact()` refuses with "Already compacted", "Nothing to compact…" and "Compaction cancelled"; `prompt()` during a compaction throws "Cannot submit a prompt while compaction is in progress…". Sova maps each to a refusal or a held send by that text.

Canary: `P3 compaction-error-text: pi's compaction refusals and its prompt-while-compacting error read as Sova matches them`.

### P4 already-processing

A prompt that meets a running turn (the session's without `streamingBehavior`, or the agent's own after the streaming check passed) fails with a message matching `/already processing/i` (`isAlreadyProcessing`); `linkToSdk` then steers into the turn that won.

Canary: `P4 already-processing: a prompt mid-run without streamingBehavior, and the agent's own prompt mid-run, fail /already processing/i`.

### P5 settle-window

`_isEmittingAgentSettled` is true while `agent_settled` is emitted, and a `prompt()` made then is deferred: it resolves at once and its turn runs after the emit, outside the async context of the call that made it. The driving session reads it as `inSettleWindow()`; topic delivery stays out of that window, and so does a keyed send (a worker's steer or follow-up, §app.chat-processes/worker-instructions): `acceptPrompt` queues one, and the queue holds a keyed item until the window has passed, so its message is labelled with its key (send-keys.ts). The canary pins both: the deferred prompt runs unlabelled, the held keyed hand-off labelled once.

Canary: `P5 settle-window: inside an agent_settled emit _isEmittingAgentSettled is true and a prompt resolves at once, its turn running after`.

### P6 refresh-context

A user entry appended outside a run (`sessionManager.appendMessage`, the driving session's `appendUserMessage`) reaches the agent's context only after the session re-reads its projection, which the public `refreshContext()` does; `enterQueued` calls it once after its appends.

Until M5-T2 `enterQueued` called the private `_refreshFinalizedContext()`, which `refreshContext()` wraps (pi 0.87.1); that private read is retired.

Canary: `P6 refresh-context: a user entry appended outside a run reaches the agent's context after refreshContext()`.

### P7 user-turns-wrap

`AgentSession` hands user input to `this.agent.prompt`/`steer`/`followUp` by property lookup, and the object it passes is the one later emitted in `message_start`, so wrapping those three tells a message the user sent from every other by identity. `watchUserMessages` wraps them once per agent; claimers registered later see the input first, as nested wraps did. `SendKeys.watch` claims the same way: a keyed send's message carries its key (§app.chat-processes/worker-instructions).

Canary: `P7 user-turns-wrap: prompt, steer and followUp reach the agent by property lookup, and the object passed is the one message_start carries`.

### P8 stream-function

`agent.streamFunction` is read at each provider request, so one assigned after construction (the slicing fetch, `docs/bun-quirks.md` fetch-read-size) answers the next turn.

Canary: `P8 stream-function: agent.streamFunction is read at each request, so one assigned after construction answers the next turn`.

### P9 queue-one-bit

`agent.hasQueuedMessages()` is the real queue; the session's steering/follow-up mirror is spliced on `message_start` by text only, steering first, so it lags the drain and a delivered message takes the entry of a still-queued one with its text (an image-only steer's empty text included: from pi 1.5.1 it leaves the mirror at delivery; through 1.5.0 it stayed for the session's life); `clearQueue()` returns and clears both kinds; `continue()` drains steering before follow-ups, so Sova never hands a steer in behind a follow-up of its own still in pi. With steering in all-mode (P28) a drain takes the whole steering lane, so an empty real queue proves every steer Sova handed in delivered. `peekQueuedMessages()` exists and is unused.

Canary: `P9 queue-one-bit: the mirror is spliced by text at message_start, so a delivered image-only steer leaves it and a twin's delivery takes a still-queued message's entry, while hasQueuedMessages() is the real queue; clearQueue() returns both kinds; continue() takes steering first`.

### P10 leaf-is-last-line

`navigateTree({summarize:false})` writes nothing and moves only the in-memory leaf, and `SessionManager.open` takes the file's last line as the leaf; a rewind therefore appends a marker so the move survives a reopen. pi 1.5.1 (#9155) refuses `navigateTree` while a prompt is still in its preflight (its `input` handlers running) with "Wait for the current response to finish before navigating the session tree."; `rewindSession` returns that as an `internal` refusal with pi's sentence. After navigating, pi sets the active tools to those the new branch's transcript declares (1.3.0); Sova's own tool syncs run again at the next run start.

Canary: `P10 leaf-is-last-line: navigateTree({summarize:false}) writes nothing and moves only the in-memory leaf; open() takes the last line as the leaf`.

### P11 create-defers / open-flushed

A session `SessionManager.create()` makes stays unwritten until its first user or assistant message (pi 0.99.0+; through 0.87.1, its first assistant message), so Sova's creators write `[header, ...seed]` themselves; a file `SessionManager.open()` reads takes each append at once.

Canary: `P11 create-defers / open-flushed: a created session's appends stay unwritten until a user or assistant message; an opened header-only file writes each append at once`.

### P12 message-end-before-persist

Session listeners get `message_end` before pi appends the message's entry, and the append follows in the same tick, so one microtask later the entry is the leaf; the sender and topic markers and the held broadcasts wait that microtask.

Canary: `P12 message-end-before-persist: message_end listeners run before the entry is appended; one microtask later it is the leaf`.

### P13 no-entry-appended

`setThinkingLevel()` and a compaction write their entries without an `entry_appended` event (an extension's `appendEntry` emits one), so Sova synthesizes the thinking row and re-reads history after a compaction.

Canary: `P13 no-entry-appended: setThinkingLevel and a compaction write without entry_appended; an extension's appendEntry emits it`.

### P14 command-direct-call

`extensionRunner.getCommand(name)` returns the command with its handler and `sourceInfo.path` (Sova checks the owner by that path), and the handler runs outside `prompt()` with `extensionRunner.createCommandContext()`.

Canary: `P14 command-direct-call: getCommand finds an extension's command with its source path, and its handler runs outside prompt() with createCommandContext()'s ctx`.

### P15 accept-vs-complete

`prompt()` resolves when the turn ends, while `preflightResult("started")` fires when it is accepted (`"handled"` for a handled extension command or an input handler that swallows it, `"queued"` for a mid-run delivery); the driving session's `send` passes it as `onAccepted`, dropping the disposition, and a link delivery takes acceptance from it. A refused prompt ("already processing", a compaction in progress, no model or auth) gets no call, and `linkToSdk` settles on the rejection instead. pi 1.0.0 made the argument a disposition (`PromptDisposition`); through 0.87.1 it was a boolean, `preflightResult(false)` on a refusal, which the adapter ignored too, so `onAccepted` fired then as well.

Canary: `P15 accept-vs-complete: prompt() resolves at turn end while preflightResult("started") fires at acceptance ("handled" for a handled command, no call for a refused prompt)`.

### P16 custom-message-idle

`sendCustomMessage(…, {triggerTurn:false})` on an idle session appends the `custom_message` entry at once and emits `message_start` then `message_end`, with no turn.

Canary: `P16 custom-message-idle: sendCustomMessage with triggerTurn:false on an idle session appends at once and emits message_start then message_end`.

### P17 theme-global

`initTheme()` registers the theme on `globalThis[Symbol.for("@earendil-works/pi-coding-agent:theme")]`, which Sova reads to hand extensions `ctx.ui.theme` (pi does not export the instance). Sova names the theme, `initTheme("dark", false)`: pi 1.0 (0.99.0) defaults to `system`, a theme built from the terminal's ANSI palette, where 0.87.1 detected `dark` or `light` from the environment (`dark` on a server). The built-in `dark` is pi's revised palette since 0.99.0, so its escape codes differ from 0.87.1's `dark` (accent 256-colour 140, was 109).

Canary: `P17 theme-global: initTheme registers the theme on globalThis under pi's Symbol.for key`.

### P18 warmup-shutdown

`bindExtensions()` emits `session_start`; a bare `dispose()` emits no `session_shutdown`, so the warm-up emits it through `extensionRunner.emit` before disposing.

Canary: `P18 warmup-shutdown: bindExtensions emits session_start; a bare dispose() skips session_shutdown, which the runner's emit delivers`.

### P19 rebuild-prompt

The resource loader's `appendSystemPromptOverride` parts are read when the base system prompt is rebuilt, which `setActiveToolsByName(getActiveToolNames())` does; a run alone keeps the prompt it was built with. The driving session's `refreshSystemPrompt()` is that call; the Overseer makes it at each run's start.

Canary: `P19 rebuild-prompt: setActiveToolsByName(getActiveToolNames()) re-reads the loader's appendSystemPrompt parts`.

### P20 model-restore-gate

`createAgentSession` restores the branch's recorded model only when the branch has messages; for a message-less session it builds (and appends) another model unless Sova passes the recorded one.

Canary: `P20 model-restore-gate: the SDK restores a recorded model only when the branch has messages`.

### P22 declared-tools

`agent.state.tools` is the set the next request declares, in its order, which is pi's own: the tools that stay active keep their place and a newly active one is appended, whatever order `setActiveToolsByName` is handed (pi 1.5.0; through 1.4.0 the handed order was the order), so Sova places no tool and the setup card lists a tool that arrived mid-chat last until the chat reopens. It carries the descriptions a `prepareLoadout` hook gave them (a tool that orchestrates others rewords their declarations); `getAllTools()` keeps the registry's own descriptions. The private `_hiddenDeclarations` names the declarations requests leave out (a `prepareLoadout` hook's `hiddenDeclarations`). A tool's `sourceInfo.path` is `builtin:<name>` for pi's own tools, `<inline:<name>>` for an extension factory (`<sdk:<name>>` for a custom tool), else the extension's file. The driving session's `declaredTools()` reads the three for the setup card's Tools group (§chat.transcript/setup-card-tools).

Canary: `P22 declared-tools: agent.state.tools is the declared set with the loadout's descriptions, _hiddenDeclarations what requests leave out, sourceInfo.path names the source`.

### P23 turn-end-loadout

Within one run pi (1.5.2, `pi-agent-core` `agent-loop.js`) emits `turn_end` (an extension's handler runs in the `finishTurn` boundary before it), then polls `getSteeringMessages`, then runs `prepareNextTurn` — `AgentSession._installAgentNextTurnRefresh` builds the next request's prompt and tool loadout there from `getActiveToolNames()` (`_preparePromptAndToolLoadout`) — and only then emits `turn_start`. So a tool an extension registers in a `turn_end` handler is declared (`toolsAdded`) in the very next request of the same run, the one that carries a message steered during the step; a tool registered at `turn_start` waits for the request after. A tool activated with `setActiveTools` there goes the same way. The `link` extension turns the link tools on at `turn_end` for a session linked mid-run, so the partner's steered message arrives with the tools to answer it (§mesh.links/tools, §mesh.links/delivery). `offeredToolExtension` turns `project_verbs` on there the step after a chat writes a definition (§app.project-services/tool-offered): pi appends it after the chat's other tools (P22), and a reopen lists it where a fresh chat has it while its request changes neither the prompt's tool list nor the declared set (the canary beside P23's pins both). That tool change replaces the base prompt options (P39), but the run keeps its own, so the rest of the run keeps its mode section and the engine writes the section again at the next run start.

Canary: `P23 turn-end-loadout: a tool registered at turn_end is declared in the next request of the same run, beside the steered message; one registered at turn_start is not`.

### P26 native-extension-load

Under Bun, pi's extension loader (`loadExtensions`, jiti with `moduleCache: false` and pi's `getAliases()`) leaves jiti's `tryNative` at its default, `"Bun" in globalThis`: it imports each extension natively first, which ignores the aliases, and translates it only when that throws. An extension whose bare imports resolve from its real path is then a plain module: Bun keys it by its real path, so extensions share one instance of a file they have in common, with each other and with Sova's own imports of it. One that can't resolve them is translated, with a private copy of every file it imports (and jiti's Babel stays resident). So Sova's package.json names pi-ai, pi-tui and typebox at pi's own versions, and `extensionDepDrift` checks that they resolve from the copy's extensions to pi's own copies (§app.chat-processes/extension-loading). `extension-deps.test.ts` also fails when an extension in `pi-config/` loads an `@earendil-works` package outside `EXTENSION_DEPS` (comments and type-only imports don't count). npm and git package extensions (pi-powerline-footer, say) resolve pi from their own `node_modules`, bringing their own copies: they are outside both checks.

A native import also means an extension gets pi-ai's real entry, never the view pi's loader aliases `@earendil-works/pi-ai` to (`dist/core/extensions/pi-ai-extension-view.js`). From pi-ai 1.5.0 the two differ: the real entry no longer re-exports TypeBox's `Type` (pi-config's tests take it from `typebox`), and its `StringEnum` returns a plain object where the view's is a TypeBox schema. TypeBox's `Type.Optional()` of a plain object writes its marker into it as an ordinary key, so a `Type.Optional(StringEnum(…))` parameter reached the model's provider with `"~optional": true` in its schema. pi-config's optional string enums therefore go through `Type.Unsafe` (`pi-config/extensions/subagents/string-enum.ts`, and the one in `mode/create-guide-tool.ts`), which gives the schema pi 1.0.3 gave on either loader. The canary pins the difference; `server/agent-loadouts.test.ts`, `server/modes/modes-sova.golden.test.ts` and `server/harness/pi/extension-schemas.test.ts` fail on a `"~…"` key in a tool declaration. Once pi-ai's own `StringEnum` is a TypeBox schema again, or TypeBox stops writing the key, the wraps can go.

Canary: `P26 native-extension-load: under Bun pi's loader imports an extension natively first: two whose imports resolve share one instance of a common file with a direct import; one whose don't is translated, with its own`.

### P27 headless-standins

A chat process replaces pi's terminal drawing code with stand-ins (§app.chat-processes/no-terminal-drawing): a Bun plugin, installed by `server/chat-runtime/main.ts` before pi loads, answers each module `STANDIN_FILTER` matches (pi-tui's screen, terminal and components, marked, pi's `modes/interactive/` but its theme, pi's syntax highlighter) with a module of the same export names, each an inert stand-in. Sova relies on three things pi does not promise: pi-tui keeps its text, key and colour helpers (`utils`, `keys`, `keybindings`, `fuzzy`, `colors`, `terminal-image`, …) in modules apart from its drawing ones, and its index re-exports each name from one of them; pi's theme imports none of the drawing modules (only the highlighter, inside its code-highlighting functions); and outside its terminal mode pi's code takes a drawing module only in terminal renderers, its HTML export's tool renderer (from pi 1.5.0 `core/export-html/tool-renderer.js` hands tool renderers the key-hint helpers of `modes/interactive/components/keybinding-hints.js`; only `AgentSession.exportToHtml()` builds it), its CLI and its entry's re-exports, none of which a Sova chat calls. The canary checks the three statically; `headless.integration.test.ts` runs a chat process with every extension and a turn, logs every module replaced and every call that reached a stand-in, and compares pi-tui's export names with and without the stand-ins. `headless-files.json` snapshots every file of the folders the stand-ins reach into (pi-tui's `dist/`, pi's `dist/modes/interactive/` and `dist/utils/`, marked's `lib/`), each marked stand-in or kept; `headless.test.ts` fails on a file it doesn't know, one it lists that is gone (a moved helper), or a file the filter treats otherwise, until a person classifies it. A chat process warns once (`[headless] pi's terminal drawing code was called in this chat`) at the first stand-in call that isn't a construct.

Canary: `P27 headless-standins: pi-tui keeps its text, key and colour helpers apart from its drawing modules, pi's theme takes only the highlighter, and outside its terminal mode pi takes a drawing module only in renderers, its HTML export, its CLI and its entry`.

### P28 steer-all

pi builds the agent's steering mode from `settingsManager.getSteeringMode()` when it creates a session (`createAgentSession`, `sdk.js`) and reads it again on every `AgentSession.reload()` (`syncQueueModesFromSettings`, right after `settingsManager.reload()` re-read settings.json). `steerAllAtOnce` replaces that getter on each runtime's own settings object (`servicesForCwd`), so the agent's steering queue (`PendingMessageQueue`) runs in `"all"` mode: every queued steer lands at the next step, each its own message, in the order queued, and a reload keeps it. `AgentSession.setSteeringMode` is never called: it saves into settings.json, which the user's terminal pi reads. Follow-ups keep pi's one-at-a-time. The web queue (`WebQueue.pumpOnce`) hands every waiting steer in behind the ones pi still holds, which only lands them together because of this mode. `AgentSession.reload()` refuses while a reply streams or a compaction runs (pi 1.5.1, #9222); Sova calls it nowhere outside the canary (a chat reloads by swapping its process), and the canary's reload runs idle.

Canary: `P28 steer-all: with the getter replaced, every queued steer lands in one step, the mode survives reload(), and settings.json holds no steeringMode`.

### P29 steer-remove

pi can only clear its queues whole, so a handed steer is taken back by reaching in (§chat.transcript/a-queued-message). `_queueSteer` pushes the steer's text onto the session's mirror `_steeringMessages`, emits `queue_update` and hands the message object to `this.agent.steer`, all in one synchronous block; the agent keeps that object in `steeringQueue.messages` (a `PendingMessageQueue`, whose `drain()` reassigns the array) until the loop drains it, and `message_start` splices the mirror by text. `tapSteers` wraps `agent.steer` once per agent, after the call, so the ticket (`steerTicket`, `server/harness/pi/steer-ticket.ts`) whose async context the hand-off runs in claims the first object queued (a second one in that context makes it `unknown`: refused, never guessed; another sender's steer runs in its own context). `takeSteerOut` splices that object out of the lane and one entry of its text out of the mirror, in one synchronous step, then calls `_emitQueueUpdate`: either the lane still holds it and it goes (the agent never gets it, `peekQueuedMessages()` and `clearQueue()` no longer list it, its twins stay), or the loop took it and it is a sent message. Splicing only the lane would leave the mirror longer by one, and Stop's `clearQueue()` would hand the removed text back. A removal asked for while the hand-off is still in its input handlers (an image being described) waits for the hand-off to settle: only then are its pushes all known, and the take-out happens only if the hand-off queued exactly one message (an input handler's own steer pushed in the same context makes it `unknown`, and nothing is spliced).

Canary: `P29 steer-remove: the object agent.steer is handed sits in steeringQueue.messages, and splicing it and its text out of both copies takes exactly that steer back`.

### P30 mcp-snapshot-transport

pi's MCP extension connects every enabled server at `session_start` and declares what it lists, so on its own a slow server changes a chat's tools after the first request. Sova keeps the extension and gives it a transport (`SnapshotTransport`, §app/mcp) that answers `initialize` and `tools/list` from the server's Check record and starts the real server at the first other request. That leans on what pi's client does on connect: `createTransport` is called for each enabled server, and a client asks `initialize`, then sends `notifications/initialized`, then `tools/list` when the answer names the tools capability and no more; a `direct` tool turns on when it registers, and the first prompt waits for that. With `loadConfig` and `createTransport` given, pi reads no `mcp.json` and expands no env or `!command` value of its own. The stderr tail in a failed connection's state is lost (pi only reads it from its own `StdioTransport`); Sova's reply carries it instead.

Canary: `P30 mcp-snapshot-transport: a transport answering initialize and tools/list connects at session_start; pi declares its tools in the first request, reads no mcp.json and sends a call to send`.

### P31 mcp-command-through-api

`createMcpExtension`'s factory registers `/mcp` on the API object it is handed. A chat's sign-in and reconnect stay on the page (§app.mcp/sign-in), so `tapped` hands it a Proxy that drops that one registration and passes everything else to the real object.

Canary: `P31 mcp-command-through-api: the factory registers mcp on the API it is handed, so a proxy that drops it leaves no /mcp and the extension's events running`.

### P32 mcp-status-text

pi has no status read for a server, and `needs sign-in` lives only in the text `/mcp` prints, so a Check of an address server reads that text (`readStatus`). The tool's raw name comes from its label, `server/tool`: `getAllTools` has no label, and a hashed name has lost it.

Canary: `P32 mcp-status-text: /mcp's status lines read as readStatus matches them, and a tool's label holds its server and raw name`.

### P33 mcp-auth-keys

Remove takes a server's sign-in with it, and an Edit that moves it takes the old address's (§app.mcp/rows). pi's `McpOAuthCredentialStore` isn't exported from its entry, so `forgetSignIn` deletes the one key from `mcp-auth.json`, and `hasSignIn` reads it, by pi's own key format.

Canary: `P33 mcp-auth-keys: pi's oauth store keys a server by its namespace and URL as forgetSignIn deletes it`.

### P34 mcp-registered-list

A chat's list reaches pi as registered servers, not as config: a handler ahead of pi's `session_start` registers them, and a list that changed before the first message swaps through `unregisterMcpServer`/`registerMcpServer`, which pi applies in its `mcp_servers_change` handler. Both have to land in the first request (§app.mcp/tool-list).

Canary: `P34 mcp-registered-list: a server registered ahead of pi's session_start connects, and one swapped in before the first prompt is declared in it`.

### P36 mcp-http-transport

A chat's address server (§app.mcp/in-a-chat) runs on `StreamableHttpTransport` from `@earendil-works/pi-mcp`, a direct dependency pinned to pi's version, behind `SnapshotTransport` as a command server's process is, so it starts at the first call and holds one session across turns. Sova builds the transport itself rather than take pi's `createDefaultTransport`, which expands `!command` and `${VAR}` in headers; given headers go out as written. The one part only pi has is the auth provider (its `createMcpAuthProvider` isn't exported, and refreshing tokens with the store's lock is what it's for): pi builds it for a config with a `url` and no Authorization header, and passes it to `createTransport`. So `mcpConfigOf` gives such a server its URL and oauth block, and its `clientSecret` is escaped with `$$` and `$!`, since pi resolves that field at every refresh. A provider belongs to the URL the chat opened with: `addressLaunch` drops it if the server has moved. `McpSessionExpiredError` and the sign-in errors are read by class, so a second copy of pi-mcp in the tree would turn them into plain failures. pi's own reconnect on a dropped session never sees these errors, as they cross `SnapshotTransport` as JSON-RPC replies, so `AddressServer` reopens the session itself. pi's client hands each message a `signal` that aborts once it no longer waits for the reply (pi-mcp 1.2.0); `SnapshotTransport` and `AddressServer` pass it on, so pi-mcp's HTTP client won't send a request given up on while it fetched a token or renewed a sign-in, and that `McpAbortError`, read by class too, is a request that never went out (`McpSendGivenUp`), not a failed call.

Canary: `P36 mcp-http-transport: a url server's transport gets pi's auth provider, which reads the store and refreshes with an escaped secret literally; pi-mcp's HTTP client sends headers as given, reports a dropped session, and never sends a request given up on while it waited for a token`.

### P37 openai-codex-login

Settings → Accounts signs the ChatGPT subscription in through `ModelRuntime.login("openai-codex", "oauth", …)` and answers pi's questions itself (§app.openai-login). It relies on the openai-codex login asking a `select` first whose option ids are `device_code` and `browser` (`PI_METHOD_IDS`); on the code route failing before it notifies `device_code` when OpenAI refuses it (HTTP 404), and with an error whose text holds `device code login is not enabled` (`PI_CODE_REFUSED`): only that is a refusal, so OpenAI down or unreachable ends the sign-in as a failure instead of offering the browser route; on the browser route notifying `auth_url` with the link's `state` parameter (a pasted address is checked against it before pi gets it, so a wrong one keeps the flow waiting instead of failing pi's login) and then prompting `manual_code` with a signal that aborts when OpenAI calls back to localhost:1455 by itself; and on an abort of the interaction's signal closing that callback server before `login` rejects, so a cancel that waits for it leaves the port free.

Canary: `P37 openai-codex-login: the login asks a method menu with device_code and browser first, and a refused code route fails before any code is shown, with the not-enabled text`. The browser route's half (the link's `state`, the paste-back prompt's signal, the port freed on abort) listens on localhost:1455, so it runs in the integration tier: `server/harness/pi/sign-in.integration.test.ts`.

### P38 api-key-login

Settings → Accounts saves a pay-as-you-go API key through pi's own api-key login, `ModelRuntime.login(provider, "api_key", …)` on a throwaway runtime over the agent dir's `auth.json` and `models.json`, answering its one prompt with the key, and removes it with `ModelRuntime.logout` (§app/provider-keys). pi exports neither `AuthStorage` nor a call that stores a key (`setRuntimeApiKey` keeps it in memory only), so Sova relies on: a provider's api-key login (pi-ai's `envApiKeyAuth`) prompting exactly once, with `type: "secret"`, and storing `{ type: "api_key", key }` under the provider's id by a modify under pi's lock; `logout` deleting only that provider's entry; a provider that takes a key carrying `auth.apiKey.login` in `getProviders()`, providers models.json defines included; and `readStoredCredential` returning the stored entry without resolving it (a `!command` key is never run). Those writes are what login sync (server/sync/logins.ts) reads as a login and a logout.

Canary: `P38 api-key-login: the api-key login asks one secret prompt and stores the key under the provider, logout removes only that entry, and the key providers carry an api-key login`.

### P39 base-prompt-sections

A command context's `getSystemPromptOptions()` hands out the session's live base prompt options: the `sections` object in them builds the prompt wherever no `before_agent_start` built it: a run that starts without one (the web queue's wake, `agent.continue()`) and its later requests, and every read or rebuild of the prompt between runs. A tool change replaces the object. So the mode engine keeps the getter, adopted from the chat's command context at every bind (the replacement for `/mode sync`), and writes its `mode` section there again at every run start and every switch. The pi-config mode extension relied on the same through `/mode sync`; it is retired, and Sova's engine keeps `/mode sync`. Through pi 1.1.0 a turn an extension's message starts (`sendMessage` with `triggerTurn` on an idle chat) was such a run too. From 1.2.0 `before_agent_start` fires for it (`messageType: "custom"`, no `prompt`; Sova's hooks read the difference through `runPrompt`, harness/pi/run-start.ts), so the engine writes its section into that run's own options and takes its one-shot mode note there, as on a run the user's message starts.

Canary: `P39 base-prompt-sections: a command context's getSystemPromptOptions() is the live base options, whose sections build the prompt, and a tool change replaces it`.

### P40 user-bash

A command from shell mode (§chat.shell-mode/running) runs the way pi's RPC mode runs `{type:"bash"}`: `extensionRunner.emitUserBash` first, because `executeBash` never emits `user_bash` and the remote extension's hook is what sends the command to a chat's target. The first handler's `{operations}` win; a `{result}` is recorded as given with `recordBashResult`. The operations are then picked in a fixed order whatever the extensions' load order (`pickOperations`): the hook's, else the sandbox's whole-command confinement when the chat's sandbox is On (`prepareSessionCommand`, prepared for exactly the command `executeBash` will hand over, the settings' shell prefix included, and refused before anything runs when it can't be), else pi's own local shell. Sova hears the sandbox's `sandbox:state` on the runtime's extension bus, which it hands the resource loader (`eventBus`) in `servicesForCwd`. pi records the result itself, and while the agent streams it holds the record in `_pendingBashMessages` until the run ends (flushed before `agent_settled`) or the next prompt, with no event for the write: `writtenEntry` finds the entry at each later event, the oldest one since the run began with its command, output and privacy that no earlier run claimed (identical commands that end in one reply are flushed in their order). pi's `_emit` iterates its live listener array, so a listener that unsubscribes inside an event skips the next one: the finder leaves after the emit. The saved output is pi's tail cut (`DEFAULT_MAX_LINES` lines or `DEFAULT_MAX_BYTES` bytes); a cut output that kept every line the limit allows was cut by lines (`shellTruncation`). `dispose` aborts a running command, so a closing chat stops it first and waits for its record (`ChatShell.close`), stopping a reply in flight so a deferred record is written before the chat goes. Several commands run at once: `executeBash` keeps one abort controller per run in `_bashAbortControllers` and records a run whose own controller aborted as cancelled, while `abortBash` aborts them all. Sova stops one run alone (its Stop Command, the output limit) by aborting the controller whose signal pi handed that run's operations (`ownStop`), falling back to `abortBash` when none matches; the operations are always Sova's, pi's own local shell from `createLocalBashOperations` with the settings' shell path, as `executeBash` would build it, or, when the user's login shell is zsh and the settings name no shell path, with zsh as its shell and the command `executeBash` hands over wrapped to load the user's setup first (`zshOperations`, `zshCommand`; the sandbox's argv is wrapped the same way, as `<zsh> -c <wrapped>`, the form `getShellConfig` gives any existing shell path that isn't a legacy WSL bash), so pi still records the command as typed.

Canary: `P40 user-bash: executeBash emits no user_bash, runs the operations with the prefixed command, defers its record while streaming until the run settles, and cuts the tail at pi's limits; the loader's event bus is the extensions'; each run has its own abort controller; a shell path that isn't bash runs as `<shell> -c <command>``.

### P41 skill-input-expansion

`/skill:name` for a skill pi can't expand is expanded by Sova's `input` hook, in pi's own form (§chat.subfolder-skills/command, §chat.skill-sources/arguments): a subfolder's skill, which no list of pi's has; a rescued skill, whose YAML pi's `stripFrontmatter` throws on; and any skill whose text has one of Claude's placeholders. Sova relies on: the `input` event running before `_expandSkillCommand`, a transform's text not being expanded again, pi's form (`<skill name location>` with its references line and the text after it), which `server/skills.ts` reads back as an invocation, and pi leaving a skill it can't parse as typed.

Canary: `P41 skill-input-expansion: the input hook sees /skill: before pi expands it, a transform isn't expanded again, Sova's form is pi's, and pi leaves a skill it can't parse as typed`.

### P42 skill-loader-diagnostics

The Claude skill folders are added through pi's public `additionalSkillPaths`, and a dropped skill rescued through `skillsOverride` (§chat/skill-sources). Sova relies on what pi doesn't promise about them: a dropped `SKILL.md` is known only by a warning diagnostic naming its path; a same-named loser is a collision diagnostic; additional paths load even with `noSkills`, so a chat that loads no skills must get none; a path naming a folder that holds `SKILL.md` loads that skill alone, with no search below; one file reached twice is silent; and a skill's `sourceInfo.path` is its file.

Canary: `P42 skill-loader-diagnostics: a dropped skill is a warning naming its file, a loser a collision, noSkills still loads additional paths, a skill folder path loads that skill, one file twice is silent`.

### P43 settings-files

A folder's resource load (`folderResources`, the approval list's scan, a new chat's setup card, the design skills) reads pi's two settings files itself, once and without pi's lock, and hands pi a `SettingsManager` over them through the public `SettingsManager.fromStorage`. pi takes a lock to read as well as to write (a mkdir and an rmdir of `<file>.lock`, several per load), and on a busy disk those waited for seconds on the server's thread. Sova relies on where pi keeps the files (`<agentDir>/settings.json` and `<cwd>/<CONFIG_DIR_NAME>/settings.json`), on pi reading each scope through `SettingsStorage.withLock`, and on a loader's `reload` never writing settings (the storage refuses a write). A file that is there but can't be read, or isn't JSON (read halfway through pi writing it), goes back to pi's own locked read.

Canary: `P43 settings-files: pi's settings are <agentDir>/settings.json and <cwd>/<CONFIG_DIR_NAME>/settings.json read through SettingsStorage.withLock, and a folder's loader reload reads them and writes none`.

### P44 context-file-walk

A chat starts with the context files of its own folder and repository only (server/context-scope.ts): pi's settings folder's file, then those of the folders from the chat's folder up to the nearest `.git` below the home folder (its own folder alone outside any repository, or at the home folder or above it). pi itself reads every folder from the chat's typed cwd up to `/`, so Sova cuts its list through the public `agentsFilesOverride`, once, in the funnel every loader passes through (`withContextScope`, laid under any caller's own override in `servicesForCwd` and `folderResources`), as an allowlist by folder: a pi that finds more can't widen what loads. Sova relies on pi listing the agent dir's file first, then one file per folder from the typed cwd up to the root, outermost first, each path `join(<folder as walked>, <name>)` with the first of `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` (`contextFileKeeper` compares each file's folder by its real path); on the override getting that whole list at every reload, so a loadout's base (`LoadoutState.baseContext`) is the scoped list; and on pi dropping a nested linked worktree's main-checkout file only when the worktree has its own (the scope drops it anyway: the walk stops at the worktree's own top).

Canary: `P44 context-file-walk: pi lists the agent dir's file first, then each folder's first context file from the typed cwd up to the root as join(folder, name), hands the override the whole list at every reload, and shadows a nested worktree's main-checkout file`.

### P45 project-skill-paths

A project's skills are real files in the project (server/context-scope.ts `projectFileKeeper`): a skill pi finds inside the chat's project (an ancestor `.agents/skills` up to the repository's top, a Claude skill folder Sova adds as an additional path) whose real place lies outside the project's top is dropped in the funnel's `skillsOverride` (`withContextScope`), before any override of its own, with the diagnostics naming it, so the rescue (`withRescued`) can't bring it back. A link that stays inside the project loads, and the agent folder (its skills are links into the user's config) is no project. Sova relies on pi naming each skill, and each warning about a `SKILL.md` it couldn't load, by the path it walked (`join(<skills folder>, <entry>)`), following a linked skill folder without resolving it; and on `skillsOverride` getting every skill, the additional paths' included, at every reload.

Canary: `P45 project-skill-paths: a skill pi finds through a linked skill folder (an ancestor .agents/skills up to the repository's top, an additional path) is listed and handed to skillsOverride by the path it walked, never its real one, and a dropped one's warning names that path`.

### P46 own-code-pi-rules

On the server's own agent dir Sova adds each shipped extension the agent dir lacks (P24), as pi would discover it were it linked there (§app.chat-processes/extension-loading). pi keeps the two rules behind that decision module-private in `package-manager.js`, so `own-code.ts` copies them: `extensionEntries` is `resolveExtensionEntries` (a directory's `package.json` `pi.extensions` that exist, else `index.ts`, else `index.js`), and `enabledByOverrides` is `isEnabledByOverrides`, applied to each entry by itself (a `!` glob, matched by minimatch against the path relative to the agent dir, the file name or the whole path, turns it off; an exact `+` path, relative or whole with a leading `./` dropped, back on; an exact `-` path off over both). pi reads each pattern's path through its `normalizePath` first (1.2.0; not exported), so `~`, `~/…` and a `file://` URL name a real path: `piPatternPath` copies those two steps, leaving out the Windows shell-path one. The globs go through the minimatch pi itself depends on (`piMinimatch`, required from pi's own package through `requireFromPi`), so a pattern means to Sova what it means to pi.

Canary: `P46 own-code-pi-rules: own-code's copies answer as pi does: a directory's extension entries, and each entry on or off by the user's patterns, over a table of shapes and patterns`. It resolves a table of extension shapes and patterns with pi's real `DefaultPackageManager.resolve` and asserts each copy answers as pi does, entry by entry.

### P47 no-idle-warming

pi keeps a chat's prompt cache warm by re-sending the last request's prefix with a one-token cap before the cache entry expires, on models that declare a cache lifetime (`promptCache`: pi's `anthropic` and Radius catalogues). Its mode is a setting, `cacheWarming`: `"streaming"` warms only while a run is going and stops when it settles (`CacheWarmer.onAgentSettled`), and `"idle"`, pi's default from 1.5.1 (through 1.5.0 the default was `"streaming"`), goes on for up to 30 minutes after it whenever pi's sums say a next turn would pay for the warms. An idle warm bypasses `agent.streamFunction` (P8, P25 never see it) and writes a `usage` entry. Sova's chats stay on warming only while a reply streams: an idle chat may never be continued, and a finished worker never is. The warmer asks `settingsManager.getCacheWarmingMode()` at each decision, so `warmOnlyWhileStreaming` replaces that getter on each runtime's own settings object (`servicesForCwd`) to answer `"streaming"` where the settings say `"idle"`, set or by default; `"off"` and `"streaming"` pass as they are. `AgentSession.setCacheWarmingMode` is never called: it saves into settings.json, which the user's terminal pi reads, and the terminal keeps pi's own default. pi's public `cache_warming_decision` hook was the other way: its event carries no phase, a later extension's `send` would override a `stop`, and the idle timer stays armed until its first decision, so a chat's state could only be told by waiting for it.

Canary: `P47 no-idle-warming: pi warms on after a run settles by default, and with the getter answering streaming for idle it stops at the settle, off stays off, and settings.json holds no cacheWarming`.

### P48 auth-lock-path

Login sync (server/sync/logins-stores.ts) writes pi's `auth.json` itself, under the lock pi takes for its own writes: proper-lockfile's `<file>.lock` directory, with pi's own copy of the library (`requireFromPi`), waiting 30 s so it never steals a refresh in flight and touching its lock every 2 s so pi's 10 s waiter never steals ours. pi exports none of this. Which file is locked is pi's rule and moved: through 1.5.0, and in the terminal's 0.87, the path as given (`realpath: false`); from 1.5.1 the file it resolves to (proper-lockfile's default, #11655). The two are one lock unless `auth.json` is itself a link to another file. Then `PiAuthStore.lockSpecs` takes both, the given path's first, compared by the lock directory's real place (`lockDirOf`) so a linked folder above a regular file is never taken twice. pi's own write goes through the link (`writeFileSync` on the path), so the link stays and its target changes; sync's write replaces a file by rename, so it replaces the file the link points at (`PiAuthStore.writeTarget`, resolved again under the locks, the temp file made beside the target), never the link: renaming over the link left a regular file there and the shared file stale. The given path's lock covers only writers on pi through 1.5.0: chats still on 1.0.3 after the upgrade lands, and the terminal's pi until it is updated. Once every chat has reloaded and the terminal is on 1.5.1 or later, that half can go.

Canary: `P48 auth-lock-path: pi locks auth.json on the file it resolves to, so on a linked auth.json its own write waits for the target's lock and not for the link's`.

### P49 session-id-in-file-name

A session's id is read from its file name, the part after the last `_` of `<timestamp>_<id>.jsonl` (about 80 readers, sessions-index `idOf`), so a chat home's flat `sessions/` folder holds the lead and every helper under pi's own names. `SessionManager.create(cwd, dir, {id})` and `forkFrom(src, cwd, dir)` name the file that way in the folder given, and an in-memory manager mints the same kind of id before any file exists (`mintSessionId`), so a chat's id names its home first.

Canary: `P49 session-id-in-file-name: create, an id minted in memory, and forkFrom name the file <timestamp>_<id>.jsonl in the folder given, the id being the header's, and touch no other folder`.

### P50 relocated-session-file

A conversation that moves to another device is rewritten outside pi (`relocateConversation`): its `session` header's `cwd` and `parentSession` (a Copy's `id` too, with the file renamed to `<timestamp>_<new id>.jsonl`) and the `data` of its `custom` entries, every other line kept byte for byte. pi then opens the file as it is: `SessionManager.open` takes the header's id and cwd as the session's, and the branch's entries are the same.

Canary: `P50 relocated-session-file: a file whose header cwd and id were rewritten outside pi, renamed to the new id, opens with SessionManager.open under the new id and cwd, its branch intact`.

### P51 registry-runtime-field

An extension's `ctx.modelRegistry` is pi's `ModelRegistry`, a facade pi builds over the session's own `ModelRuntime` (`new ModelRegistry(this._modelRuntime)` in `AgentSession._buildRuntime`) and holds in a field TypeScript marks private, `runtime`. The llm-inflight extension reads that field (`runtimeOf`) to reach the runtime every call of the process goes through and instrument it (P52). If pi renames or hides the field, `runtimeOf` answers undefined, nothing is counted, and the extension marks its process degraded (its count says partial, never a silent 0).

Canary: `P51 registry-runtime-field: an extension's ctx.modelRegistry is a ModelRegistry over the session's own runtime, held in its private runtime field`.

### P52 runtime-instance-wrap

`instrumentModelRuntime` replaces a live `ModelRuntime`'s `stream` and `streamSimple` (and `classify`, `generateImages`, `streamDeferred`, `cancelDeferred` where present) with own properties that call the original unchanged and count the call in flight. Sova's server does it to the one runtime it shares (`getModelRuntime`), the llm-inflight extension to the one behind `ctx.modelRegistry` (P51). It relies on the instance's methods being replaceable, on the session's stream function (`createAgentSession`) looking up `modelRuntime.streamSimple` at each request rather than holding the method, and on `complete`, `completeSimple` and `fetchDeferred` calling `this.stream*`, and `ModelRegistry`'s forwarding calling the runtime's, so each call is counted exactly once.

Canary: `P52 runtime-instance-wrap: own-property wrappers over a live ModelRuntime's stream methods count every call once: a session's turn, completeSimple, and ctx.modelRegistry.complete`.

### P53 docs-section

pi's system prompt points the model at pi's own documentation in a section named `docs` (`BuildSystemPromptOptions.sections`), built from `getReadmePath`, `getDocsPath` and `getExamplesPath`. Every main chat Sova hosts (the slim-tools flag) gets a shorter `docs` written from the same three getters (`foldPiDocs`), into the base options with the engine's `mode` section (P39) and into each run's (`modeCtx`). It relies on pi naming that section `docs` and on a `docs` section an extension sets replacing pi's text whole. If pi renames the section, a main chat carries both pointers (pi's and Sova's shorter one); a worker and the Overseer, which have no flag, never get Sova's.

Canary: `P53 docs-section: pi's docs pointer is the prompt section named docs, naming getReadmePath, getDocsPath and getExamplesPath, and a docs section set in the base options replaces it`.

### P54 no-retry-no-compaction

An Antigravity chat (provider `antigravity-cli`, §app/antigravity-provider) must never have a broken reply retried by pi: agy cannot continue its own broken turn, so pi's retry would hand the half-finished conversation to a fresh request, the replay Google's terms rule out. Nor is it compacted in this version (no replay). pi decides both from its settings manager: `getRetrySettings()` at each failed reply (`_willRetryAfterAgentEnd`, `_prepareRetry`, which emits `auto_retry_start`), `getCompactionSettings(model)` before an automatic compaction. `noRetryOnAntigravity` replaces those two getters on each runtime's own settings object (`openPiSession`, once the session exists, so it can read the session's model) to answer `enabled: false` while the session's model, or the model asked about, is on `antigravity-cli`, and passes every other provider through. Nothing is written to settings.json. The provider also refuses any request that would replay (the bridge's refusals), so a retry from any other path ends with the same sentence.

Canary: `P54 no-retry-no-compaction: pi auto-retries a retryable error after asking getRetrySettings and compacts by getCompactionSettings(model); with both getters answering off for an antigravity-cli session there is one request, no auto_retry_start, and other providers keep both`.

### P55 native-provider-over-builtin

Sova's Fireworks models (§app/fireworks-provider) differ per key, and so does the address they are called at. `registerProvider({ models })` would list them, but fixes each model's address when it registers, so an open chat would keep an old one, and it drops the user's own `models.json` entries. So `installFireworks` registers a native provider under pi's own `fireworks` id, wrapping the one pi made (`getProvider`, taken first) for its sign-in and its two API clients. It relies on this:

- The native provider replaces the built-in one whole: an empty list offers nothing. Each request reaches its `streamSimple` with the model object the session holds and, in `options.apiKey`, the key pi resolved for that very request, so the address is chosen there and an open chat needs nothing done to it.
- `composeModelProvider` lays `models.json` over the native list. An entry wins on the same id, and takes an `api` or `baseUrl` it doesn't name from the list: the model of its id, else one of its API, else the first `openai-completions` one. When there is nothing to take them from, the composition throws and pi drops every entry. So each entry gets a stand-in holding what pi's own list would have given it. Sova reads the entries' ids from the file as pi does (`plainJson` is pi's `stripJsonComments`, which it doesn't export) and never writes it. pi loads the file only at a refresh, so until the next one it lays the entries it last loaded, and sends the key it last loaded from there: the stand-ins cover both versions, a request on a checked model takes the key as written now, and Sova's refresh waits while the file can't be parsed, which pi would load as empty.
- Sova's own models are told from the user's by a symbol on them, which pi's copies keep.
- pi refuses a message itself, with its terminal's advice and no reply in the chat, while the model's provider has no key, and restores a chat's recorded model only while it has one: otherwise the chat moves to another provider. So `openPiSession` hands pi the recorded Fireworks model (`recordedFireworksModel`), and while a chat here is on one the provider's `auth.apiKey` answers as set up with no key to give. The request then reaches `streamSimple` without `options.apiKey`, where Sova refuses it in its own words.
- `getAvailableSnapshot` is unfiltered from any provider's registration until the next refresh, and `getAvailable` can answer it meanwhile. So `filterModels` alone can't hide a model: only offered ones are listed, and a chat on another gets that model handed to it (`AgentSession` takes a model object no list holds). The one exception is a provider `models.json` configures: pi then sends a request to the native provider only when some listed model has its API, so the chat's own model is listed there too. P56 leaves it out of what is offered.

Canary: `P55 native-provider-over-builtin: a native provider registered over a built-in one replaces its list, hears each request's resolved key, and has models.json laid over it, whose entries take a missing api and address from its list and are all dropped when it is empty`.

### P56 available-list-wrap

pi keeps what is available as a list made at its last refresh. `getAvailableSnapshot` always answers that one, and `getAvailable` does when another refresh overtook its own. So a chat open since before a key change went on offering the old key's models, and refused the new one's, until its once-a-second look at `auth.json` (§app.fireworks-provider/refresh says a finished check takes effect at once), and any model listed only to be filtered out showed for a moment at each refresh. `installFireworks` puts own properties over both methods on the runtime: each calls the original, then replaces the Fireworks models in its answer with the provider's, made from the key and the saved check as they are right then. Both are read synchronously, since `ModelRegistry.getAvailable`, which the agents' model list reads, is synchronous too. Other providers' models pass through.

Canary: `P56 available-list-wrap: getAvailableSnapshot keeps an earlier key's models after the key in auth.json changed, ModelRegistry.getAvailable looks that method up on its runtime at each call, and an own property put in its place answers both`.

### P57 provider-registration-wrap

An extension's `registerProvider` under a native provider's id deletes that provider, even when the call carries only a stream, and pi's own list and addresses come back. Two of Sova's extensions make that call, at each session's start and before each turn. provider-limits does for every provider with a request limit, so a limit on Fireworks brought back pi's 27 models at the standard address. model-levels does, with a fixed list, for a provider whose listed models are all in `models.json`: Fireworks while no checked model is offered, so the checked ones never joined the hand-written ones. `installFireworks` puts own properties over two methods of the runtime, for `fireworks` alone and only while Sova's provider is the one registered:

- `getRegisteredProviderConfig` answers with a stream of Sova's, which the extension wraps in its queue. It wraps a registered stream only when the `api` beside it is the one it picks, so both come from here; the stream itself serves every API.
- `registerProvider` takes the wrapped stream, told by the extension's mark (`Symbol.for("sova.provider-limits.gated")`) and having no models, and doesn't pass it on. Requests then go through it on both of pi's clients. Sova's stream is inside the queue, so the key and address are settled when a request's turn comes; one that would be refused before that is refused without waiting.
- `registerProvider` also lets go a list whose every model has model-levels' mark (`Symbol.for("sova:model-levels.sig")`). Those are the hand-written models, which stay listed as written, without the thinking levels that extension would add; it adds none while checked models are offered either.

Any other registration of `fireworks` goes to pi, which has it in Sova's place from then on; P56's wraps step aside too.

Canary: `P57 provider-registration-wrap: registering a stream alone under a native provider's id drops that provider and brings the built-in list back, and an extension's registerProvider and its registry's getRegisteredProviderConfig look both methods up on the runtime at each call, so own properties put in their place answer both`.

### P58 whole-read-overtaken

A whole `getAvailable()` (no provider named) runs a pass over every provider and answers the list it leaves. A refresh of one provider started meanwhile (`refresh({ providers })`, and pi's own sign-in and sign-out, through `refreshProviderAvailability`) bumps `availabilityRefreshSeq`, so the pass drops its result and the read answers the list from before: without a sign-in or sign-out saved before the read began. A second whole read started meanwhile does the same to the first. `installFireworks` refreshes `fireworks` at each tick of its watch on `auth.json`, so for up to a second after Sign In or Sign Out the model list (`GET /api/models`) could answer the old one. It now runs every whole read on the queue all its own refreshes take (`sync`, `hold` when a chat opens on a model not offered, `key` when the key names a variable `models.json` changed), one at a time: none of them lands inside one, and two whole reads never overlap. A refresh outside that queue can still overtake one: pi's own sign-in and sign-out, a provider an extension registers (provider-limits and model-levels, at each session start and before each turn), Sova's refresh of the Claude Code provider (`getModelRuntime`). So a whole read, in its turn, reads `availabilityRefreshSeq`, a field TypeScript marks private, right after it starts its pass (pi bumps it by one there, before its first wait) and again when the pass ends; a read whose count moved was voided and runs again, up to 4 passes (`WHOLE_PASSES`), then answers what pi has. If pi renames or drops the field, a read runs one pass, as before, and the canary fails first.

Canary: `P58 whole-read-overtaken: a whole getAvailable() that a refresh of one provider overtakes answers the list from before, a sign-in saved before the read began left out`.

### P59 auth-json-shape

pi keeps its credentials in one JSON object at `<agent dir>/auth.json`, keyed by provider id: an api_key's entry is `{ type: "api_key", key }` (a key starting with `!` is a command pi runs; Sova's reads keep its text and never run it), and an OAuth sign-in's entry is another shape (`openai-codex`'s `{ type: "oauth", access, refresh, expires, ... }`). Sova's Settings → Accounts owner (`sign-in.ts`) reads the object's own provider ids to answer the stored API-key map (`authInForce`, each entry read with pi's `readStoredCredential`, never resolving a key, oauth entries left out), narrows it to one provider with its inherited key (`apiKeyInForce`: the saved key, else the provider's environment variable, else models.json's key when the caller reads one), and reads the openai-codex sign-in's numbers and email claim and which providers have a key stored for the usage view (`piAuthFacts`). Chats and workers read the file through pi itself.

Canary: `P59 auth-json-shape: pi's AuthStorage writes an api_key and an oauth entry into a JSON object keyed by provider id, and Sova's owner reads the api-keys map and the sign-in's facts from it, skipping the oauth entry for the key map`.

### P60 prompt-last-section

The user's own text for a model (Settings → Models) ends the prompt of every chat and worker it applies to, and a run says one text from its first request to its last. pi's prompt options alone give neither:

- A run `agent.continue()` starts (the web queue's wake) makes its first request on the prompt the transcript last recorded. No `before_agent_start` fires, `agent_settled` never does, `ctx.isIdle()` is true in its `agent_start`, its later requests are built from the base options (P39), and the options it leaves in `_runSystemPromptOptions` build the next such run's.
- pi diffs sections by name onto the transcript, so a section keeps the place it first had there, and one that joins later (a link's, a forked worker's own instructions) lands after it.

So `modelInstructionsExtension`, the last extension of a chat, takes the text at `before_agent_start`, or at an `agent_start` of an idle session, and holds it to `agent_settled` (`agent_end` for a woken run). It writes it last into the run's options and into the base ones, again at each `turn_end`, since a tool change replaces the base. And `withHeldInstructions` checks every request in `context_with_system`: one whose replayed prompt lacks the held text, or has a section after it, gets system messages that set it last. Where a section landed after the text they go right behind the message that brought it, the same spot in every later request, so the requests' shared prefix holds. pi sends them and neither saves them nor counts them in its next diff, so a model that takes system messages in mid-conversation reads the text's old place, its removal, then the text; every other provider is sent one prompt with the text once.

One case is accepted as it is. In a row of runs the wake starts after an edit, each answered without a tool call, pi records no prompt change, so each request says the text anew after the last reply. A model that takes system messages in mid-conversation is then sent the one exchange before it again at each wake, never the main prompt, until a run the user starts, or a tool call, has pi record it (server/model-instructions-wire.test.ts).

Canary: `P60 prompt-last-section: a run agent.continue() starts sends its first request on the transcript's prompt, with no before_agent_start or agent_settled and the session idle in its agent_start, and leaves its prompt options for the next such run; pi replays a section where the transcript first had it; a context_with_system handler sees each request's system messages, and what it adds is sent, never saved`.

### T1 scripted-model (test-only)

The test double replaces `_modelRuntime.hasConfiguredAuth`, `agent.getApiKey` and `agent.streamFunction` on a live session, and pi then runs its turns on the script.

Canary: `T1 scripted-model: the members the test double replaces exist, and it runs a turn`.
