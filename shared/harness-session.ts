// The harness contract, the driving session (§app/harness, §app.harness/session). Types only: imports
// nothing but its siblings, emits nothing. What a hosted chat (server/chat-manager.ts) drives its agent
// through instead of pi's AgentSession; pi's implementation is server/harness/pi/session.ts. Sized to the
// chat's real call sites (history surgery and extension commands included, §app.harness/session-history), the
// dialog bridge its extensions' UI calls reach it through (§app.harness/session-open), and what the special
// loadouts and the stream guard watch a session through (§app.harness/session-special).
import type { EntryId, ModelRef } from "./harness-core";
import type { HEntry, SessionRead } from "./harness-history";
import type { SessionState } from "./harness-state";
import type { JsonSchema, ToolSpec } from "./harness-tools";

/** Who an input is from, as the extensions' input handlers are told: a person (`user`), Sova's own queue
    or a server-started message (`queued`), or Sova acting for itself (`system`: a link, a topic batch).
    pi: `interactive`, `rpc` and `extension`. */
export type InputSource = "user" | "queued" | "system";

/** An image sent with a message, as the session stores it. */
export interface ImageInput {
  type: "image";
  data: string;
  mimeType: string;
}

/** How a message is handed to the agent. Absent keys are the harness's defaults; the keys given are passed
    on in the order the caller wrote them. */
export interface SendOptions {
  images?: ImageInput[];
  source?: InputSource;
  /** Mid-run delivery (a steer, or a follow-up after the run); idle it is ignored. */
  delivery?: "steer" | "followUp";
  /** false: the text goes verbatim, no skill or template expansion and no command dispatch (a replay, a
      link, a topic batch). */
  expand?: boolean;
  /** Called once the message is accepted (its input handlers ran, or it was swallowed or deferred);
      `send` itself resolves only when the turn ends. */
  onAccepted?: () => void;
}

/**
 * One steer being handed to the agent, followed by identity so it can be taken back on its own while the
 * agent has not taken it (server/queue.ts, §chat.transcript/a-queued-message). Its message is the first steer
 * `run`'s call queues (told by the call's async context, never by text), so a twin of the same words, or
 * another sender's steer queued meanwhile, is never it.
 */
export interface SteerTicket {
  /** Hand the steer over inside `handOff`; returns what `handOff` returns. */
  run<T>(handOff: () => T): T;
  /**
   * Take it back out, synchronously: nothing can take it meanwhile. `removed`: it is out of the agent's
   * queue (and of what a clear hands back) and the agent never gets it. `later`: the hand-off is still
   * running (its input handlers); when it settles, the message is taken out if the hand-off queued
   * exactly one, and a later `remove()` says `removed` (else `taken` or `unknown`). `taken`: the agent's queue no longer holds it (its loop took it, or a clear did).
   * `unknown`: there is no one message to name (the hand-off queued none, or more than one).
   */
  remove(): "removed" | "later" | "taken" | "unknown";
}

/** The agent's own queues. `hasQueued` is the real queue (false is the only proof of delivery); the
    mirror totals are a change detector only (server/queue.ts SdkQueueView, which this satisfies). */
export interface HarnessQueue {
  hasQueued(): boolean;
  mirrorTotal(): number;
  mirrorFor(kind: "steer" | "followUp"): number;
  mirrorHas(kind: "steer" | "followUp", text: string): boolean;
  /** A ticket for the next steer handed over (SteerTicket). A harness that can't take one queued steer back
      on its own has none: its handed steers then stay out of reach, as follow-ups are. */
  steerTicket?(): SteerTicket;
  /** Empties both queues and returns their texts. */
  clear(): { steering: string[]; followUp: string[] };
  /** Runs what the agent already holds (steering first, then follow-ups); never called with an empty
      queue. Resolves at turn end. */
  continue(): Promise<void>;
}

/** The session's model, or a model it may switch to. */
export interface HarnessModel {
  readonly ref: ModelRef;
  readonly provider: string;
  readonly id: string;
  /** It takes images as input. */
  readonly images: boolean;
}

/** A slash command the runtime offers (an extension's, a prompt template, a skill). */
export interface HarnessCommand {
  name: string;
  description?: string;
  source: "extension" | "prompt" | "skill";
  /** A template's or skill's scope (project, user, …), "path" for an explicit one. */
  location?: string;
  path?: string;
}

/** A tool the session declares to its model now: its name, the description as declared (after any
    change the loadout makes to it), its parameters' schema, and where it comes from: the harness
    itself (`builtin`), an extension (`origin`: its name), or Sova's own runtime (`sova`; `origin`: the
    name Sova registered it under, when it has one). */
export interface HarnessToolInfo {
  name: string;
  description: string;
  parameters: JsonSchema;
  source: "builtin" | "extension" | "sova";
  origin?: string;
}

/** What a runtime loaded for its prompt, as paths: the context files, the skills, the system prompt's
    source file and the files appended to it. */
/** A skill the loader dropped or passed over, and why. */
export interface HarnessSkillProblem {
  name: string;
  path: string;
  reason: "no-description" | "front-matter" | "unreadable" | "same-name";
  /** `same-name`: the file that loaded under that name. */
  winnerPath?: string;
}

export interface HarnessResources {
  context: readonly { path: string }[];
  skills: readonly { name: string; filePath: string; description?: string; manualOnly?: boolean }[];
  systemPrompt?: string;
  appendSystemPrompt: readonly string[];
  /** Skills that didn't load. Absent or empty: none. */
  skillProblems?: readonly HarnessSkillProblem[];
}

/** A live event's wire-1 frame, the shape every consumer that didn't ask for wire 2 reads
    (shared/protocol.ts V1EventFrame). Made by the adapter; Sova forwards it. */
export interface HarnessFrame {
  type: "event";
  event: unknown;
  entryId?: string;
}

/** A message the agent started or ended: its role, its text blocks joined (user messages only), the note
    type of an extension's note (`noteType`, a custom message only) and the object the harness holds it as
    (its identity, for `persistedId` and for telling who sent a user message, server/user-turns.ts, which also
    reads its role and text). */
interface HarnessMessageEvent {
  role: "user" | "assistant" | "other";
  text?: string;
  noteType?: string;
  handle: object | undefined;
}

/** A piece of a streaming reply: a part (thinking, text, a tool call) starting or ending, or the characters
    of a tool call's arguments, of text or of thinking (the runaway-stream guard counts those; reply timing,
    server/reply-timing.ts, times each part from its start to its end). `index` is the content block's. */
export type HarnessStreamDelta =
  | { kind: HarnessPartEdge; index?: number }
  /** The model goes on thinking with its text hidden: a sign of life, with no characters to count, time or show. */
  | { kind: "thinking.sign"; index?: number }
  | { kind: "tool-call" | "text" | "thinking"; index?: number; delta: string };

/** A part of a streaming reply starting or ending. */
export type HarnessPartEdge = "tool-call.start" | "tool-call.end" | "text.start" | "text.end" | "thinking.start" | "thinking.end";

/**
 * How a finished assistant reply ended and what it was, read at its `message.end` (reply timing reads it;
 * nothing else needs the harness's message shape for it). `stop`: `stop`, `length`, `toolUse` (finished),
 * `error`, `aborted`, or `other`. `output` counts every output token, thinking included; `reasoning` is the
 * provider's thinking-token count exactly as reported: absent when the provider reports none (a 0 may
 * still mean "not reported" for some providers: the reader decides). `effort`: the thinking level the
 * reply was requested at (`off` when none), `providerEffort` the provider-native level it ran at, when
 * known. `invalid`: why the reply's timing is not a measurement (a provider retried inside it: the
 * rejected attempt's time is in it), absent when it is one.
 */
export interface HarnessReplySummary {
  provider: string;
  model: string;
  responseModel?: string;
  stop: "stop" | "length" | "toolUse" | "error" | "aborted" | "other";
  output: number;
  reasoning?: number;
  effort?: string;
  providerEffort?: string;
  invalid?: string;
}

/**
 * One live event of the session, in Sova's words: exactly one per harness event, delivered inside the
 * harness's own listener, in its order and tick. `frame()` makes the event's wire-1 frame (call it once).
 */
export type HarnessEvent = { frame(): HarnessFrame } & (
  | { type: "run.start" }
  | { type: "run.end" }
  /** The run is over and nothing more streams until the next start. */
  | { type: "run.settled" }
  | { type: "turn.start" }
  | { type: "turn.end" }
  /** The agent's own model request is about to go out (after any wait for a provider slot), at `at` (ms
      epoch). Only the conversation's requests, never a side call's (a title, a compaction summary, a cache
      warm). Not a pi event: its `frame()` is never forwarded (no wire carries it). */
  | { type: "request.start"; at: number }
  | ({ type: "message.start" } & HarnessMessageEvent)
  /** A streaming message changed: its role, the message so far (`handle`, read with the transcript's
      text helpers) and the piece that arrived, when it is one the stream guard counts. */
  | { type: "message.update"; role: "user" | "assistant" | "other"; handle: object | undefined; stream?: HarnessStreamDelta }
  /** Listeners run before the message's entry is written; one microtask later it is (persistedId). */
  | ({ type: "message.end"; reply?: HarnessReplySummary } & HarnessMessageEvent)
  /** `nested`: a call another tool made (pi's parentToolCallId), which writes no entry of its own. `callId` and
      `name`: the call and its tool, when the harness names them. */
  | { type: "tool.start"; nested?: true; callId?: string; name?: string; /** The call's `op` argument, when it has a
      string one (a folded agent_ops call: its wait op waits on workers, server/tool-run-record.ts). */ op?: string }
  | { type: "tool.update"; nested?: true }
  | { type: "tool.end"; nested?: true; callId?: string; name?: string }
  /** The agent's queue mirror changed: its texts now. */
  | { type: "queue"; steering: readonly string[]; followUp: readonly string[] }
  | { type: "compaction.start" }
  /** `wrote`: a compaction entry was written; `willRetry`: the request that overflowed runs again. */
  | { type: "compaction.end"; wrote: boolean; willRetry: boolean }
  | { type: "retry.start" }
  | { type: "retry.end" }
  /** An entry appended outside the agent loop's own messages (an extension's state, a note). */
  | { type: "entry.appended"; entry: HEntry | null }
  /** An event Sova has no word for. */
  | { type: "other" }
);

/** Why a rewind was refused (shared/protocol.ts RewindRefusal). */
export type RewindRefusal = "streaming" | "compacting" | "busy" | "recent" | "not_on_branch" | "cancelled" | "queued" | "internal";
export type RewindOutcome = { ok: true; editorText: string } | { ok: false; reason: RewindRefusal; message: string };

/** Why a compaction was refused (shared/protocol.ts CompactRefusal). */
export type CompactRefusal = "streaming" | "compacting" | "queued" | "busy" | "recent" | "already" | "nothing" | "cancelled" | "internal";
export type CompactOutcome = { ok: true; entryId: EntryId; tokensBefore: number } | { ok: false; reason: CompactRefusal; message: string };

/** What a history operation asks its caller: the write guards, what a guard's throw means, and whether a
    message is still on its way out. */
export interface WriteGuardHooks {
  /** Runs the write guards; throws when this session may not be written now. */
  guard(): void;
  /** A throw from `guard` (or a check the caller runs) as a refusal and its message; null: not a refusal,
      a failure. */
  refusal(err: unknown): { reason: "busy" | "recent"; message: string } | null;
  /** A message is still on its way into the agent (the caller's queue, or the agent's own). */
  queued(): boolean;
}
export interface RewindHooks extends WriteGuardHooks {
  /** Just before the marker is written: flush the open-time appends. */
  beforeMarker(): void;
}
export interface CompactHooks extends WriteGuardHooks {
  /** The model policy: throws when the session's model may not be used for the summary. */
  allowed(): void;
  /** At the moment the compaction is written, after the guards ran again: flush the open-time appends. */
  beforeWrite(): void;
}

/** The extension commands Sova runs directly (never through a send, so no command text reaches the
    model), each named as the extension that owns it registers it. */
export type CommandOwner = "claude-login" | "sandbox" | "agent-resume";

/** An extension's own command, as the session found it: run its handler with a context the session made. */
export interface OwnedCommand {
  handler(args: string, ctx: unknown): Promise<void>;
}

/** How a shell run ended (the harness's result, before Sova saves anything of its own). */
export interface ShellResult {
  /** The output as the harness keeps it (already cut to `truncated`). */
  output: string;
  /** Absent when the command was killed or the harness gave none. */
  exitCode?: number;
  cancelled: boolean;
  truncated?: { by: "lines" | "bytes"; max: number };
  fullOutputPath?: string;
  /** Stopped because its output passed the run's `maxBytes` (`cancelled` too). */
  limited?: true;
  /** The run's entry, once the harness wrote it: at once when no run is in progress, else after that run
      (a command that ends mid-reply is saved after the reply). When the session goes away first it
      may never resolve, so a caller bounds its wait (a closing chat waits SHELL_CLOSE_WAIT_MS); null is a
      harness's way to say it never will. */
  saved: Promise<HEntry | null>;
}

/** The user's own shell commands (shell mode, §chat.shell-mode/running): any number at once, each on its
    own, in the session's folder, with the agent's shell, environment, sandbox and remote target. */
export interface HarnessShell {
  /** Run `command`. `onStart` is called once, just before it starts; `onOutput` hears each piece of output as
      it comes. `private`: it never reaches the model. `signal` stops this run alone and everything it
      started (aborted before it starts: it never starts, and resolves `refused` with `stopped`). `maxBytes`:
      a run whose output passes it is stopped, `limited` on its result. Resolves when the command ends, or
      with `refused` (and no `onStart`: nothing ran, nothing is saved) when it can't run as the agent's
      commands would: the session's sandbox is On and can't be prepared (`sandbox`), or an extension's
      command hook failed (`failed`). Sova's own refusals come before the call. */
  run(
    command: string,
    o: { id: string; private?: boolean; signal?: AbortSignal; maxBytes?: number; onStart(): void; onOutput(chunk: string): void },
  ): Promise<ShellResult | { refused: string; why: "sandbox" | "failed" | "stopped" }>;
}

/** A held session, driven: its reads (SessionRead), its state, its input, its queue and its events. */
export interface HarnessSession extends SessionRead {
  readonly state: SessionState;
  /** Whether a whole entry with this id is in the session (the foreign-write guard's ownership check). */
  hasEntry(id: EntryId): boolean;
  /** The id of the leaf entry whose message is `handle` (the object a message event carried), else null:
      the entry a just-ended message was written as. */
  persistedId(handle: unknown): EntryId | null;

  // ── run state
  isRunning(): boolean;
  /** The harness's own compaction flag (a compaction Sova started is tracked by Sova too). */
  isCompacting(): boolean;
  /** Inside the run's settle event: a send now is deferred, resolving at once while its turn runs after. */
  inSettleWindow(): boolean;
  model(): HarnessModel | null;
  thinking(): string;

  // ── input
  /** Resolves when the turn ends (idle), or once queued (mid-run, with `delivery`). */
  send(text: string, o?: SendOptions): Promise<void>;
  /** Queue a steer into the running turn (a `/command` is refused by the harness: send it instead). */
  steer(text: string, images?: ImageInput[], o?: { source?: InputSource }): Promise<void>;
  readonly queue: HarnessQueue;
  /** Stop the run (and a compaction); leaves the queue alone and never stops a shell run (`shell.stop`). */
  abort(): Promise<void>;
  /** The user's own shell commands. */
  readonly shell: HarnessShell;

  // ── history surgery (each reports a refusal, never throws one)
  /** Move the leaf to just before the user input `entryId` on the active branch and write a marker that
      keeps the move across a reopen; `editorText` is that input's text. Refused mid-run, mid-compaction,
      with a message on its way out, or when a guard throws; a refusal writes nothing. */
  rewindTo(entryId: EntryId, hooks: RewindHooks): Promise<RewindOutcome>;
  /** Compact the session now, behind the same refusals; the compaction is the only write, guarded and
      preceded by `beforeWrite` at the moment it happens. */
  compact(instructions: string | undefined, hooks: CompactHooks): Promise<CompactOutcome>;

  // ── config
  /** A model this session may switch to, by ref: one with configured credentials, else why not. */
  findModel(ref: ModelRef): Promise<{ ok: true; model: HarnessModel } | { ok: false; error: string }>;
  /** Switch to a model `findModel` returned (writes the switch; re-clamps thinking). */
  setModel(model: HarnessModel): Promise<void>;
  /** Set the thinking level; the harness clamps it to the model's ladder (read it back with thinking()). */
  setThinking(level: string): void;
  activeTools(): string[];
  /** Make exactly these tools active (by name); the system prompt is rebuilt with them. */
  setActiveTools(names: readonly string[]): void;
  /** Rebuild the system prompt from the loader's parts as they are now, tools unchanged (the Overseer's
      refreshed prompt at a run's start). */
  refreshSystemPrompt(): void;
  registeredTools(): string[];
  /** The tools the next request declares to the model, in its order, as declared: the active tools less
      any declaration the loadout keeps out of requests, each with the description the loadout gave it. */
  declaredTools(): HarnessToolInfo[];
  /** The system prompt the next request sends, by section name, each section's own text (the opening part
      before any named section is `preamble`). */
  promptSections(): Record<string, string>;
  /** An extension's registered tool, by name, as a Sova tool (the Overseer's subagent tools). */
  registeredTool(name: string): ToolSpec | undefined;
  /** Its commands; `subfolderSkills: false` leaves out the skills a subfolder's block offered (a chat that doesn't
      look below its folder, server/skill-descent.ts). */
  commands(o?: { subfolderSkills?: boolean }): HarnessCommand[];
  /** `owner`'s own command in this runtime, or undefined (not loaded, or a same-named command another
      extension registered). */
  command(owner: CommandOwner): OwnedCommand | undefined;
  /** A fresh context to run an extension command's handler with. */
  commandContext(): unknown;
  /** What the runtime loaded for its prompt, extension-added skill paths included. */
  resources(): HarnessResources;

  // ── writes outside a turn
  /** A user message entered with no turn; its id. Call refreshContext() after the last one. */
  appendUserMessage(text: string, images?: readonly ImageInput[]): EntryId;
  /** Re-read the agent's context from the session after writes outside a run. */
  refreshContext(): void;
  /** A note for the model, shown in the chat, that starts no turn (idle: written now). `details`: data the
      transcript reads (HEntry note `details`), never sent to the model. */
  appendNote(noteType: string, text: string, details?: unknown): Promise<void>;
  /** A hidden note for the run in progress, read at its next step, ahead of anything queued behind the turn. Idle: written now. */
  noteIntoRun(noteType: string, text: string): Promise<void>;

  // ── attribution
  /** `claim` sees the input each user-message entry point hands the agent (prompt, steer, follow-up)
      before the agent takes it; the message object it finds there is the one the message events carry.
      Claimers registered later see it first. Returns the unregister. */
  onUserMessage(claim: (input: unknown) => void): () => void;

  // ── events
  /** One harness listener per call, registered now: a synchronous pass-through, so listeners keep the
      order they were registered in, relative to the harness's own. Returns the unsubscribe. */
  subscribe(fn: (event: HarnessEvent) => void): () => void;
}

/** An extension's dialog as the chat shows it (pi's side: server/harness/pi/ui-bridge.ts). The chat keeps
    the pending dialogs: it broadcasts each request, takes the first answer, and settles on `fallback` when
    nobody can answer, the request times out or its signal aborts. */
export interface DialogBridge {
  /** A dialog that waits for an answer: `parse` turns the answer into the extension's value (a throw, or
      no answer, is `fallback`). `request` carries `method` and the dialog's fields. */
  open<T>(request: Record<string, unknown>, fallback: T, parse: (value: unknown) => T, o?: { signal?: AbortSignal; timeout?: number }): Promise<T>;
  /** A request nobody answers (a notification, a status line). */
  fireAndForget(request: Record<string, unknown>): void;
}
