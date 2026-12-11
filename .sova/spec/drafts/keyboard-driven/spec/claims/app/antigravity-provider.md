# §app/antigravity-provider — The Antigravity provider
> Part of the Sova design spec · [overview](../design/overview.md)

Chats, workers and team members can run on the user's own Google AI plan through Google's
Antigravity program (`agy`), installed and signed in by the user in the normal way. Its models are
the `antigravity-cli` provider (beside `claude-code-cli`, §app/claude-code-provider), offered only
while the Experimental switch is on (§app.antigravity-provider/switch). The program is the user's
own, unmodified copy, found on `PATH` (or at a path the user sets); Sova never downloads, updates or
patches it, and needs version 1.5.1 or later.

This is not built like Claude Code's "only the model" bridge, and its promises must never be read
that way. Each reply is one continuous run of Google's program: it receives the user's message,
thinks, calls Sova's tools itself as often as it needs, and finishes. Sova answers each tool call it
makes and keeps the record. Sova never takes a reply's tool call out to run in a loop of its own and
send back as a new request, never asks the program for a bare one-off answer, and never hands a
half-finished reply to a fresh conversation to finish. This is Sova's reading of Google's terms of
December 1 (§6), not something Google confirmed; the sign-in, account and identity rules below
(§app.antigravity-provider/sign-in) come from the same terms, and the user's Antigravity access
depends on them.

An Antigravity chat is an ordinary Sova chat with a different model: its record is Sova's own,
written as every chat's is, so the session list, search, titles, sharing and unread marks need
nothing new. It is built inside Sova (a pi-free core in `server/antigravity/`, its pi glue in
`server/harness/pi/`), never as a new pi-config extension (§app.harness/new-work). The protocol
(ACP, JSON-RPC over the program's standard input and output) is spoken directly, with no added
library.

## §app.antigravity-provider/switch — Off until turned on in Experimental

Settings → Experimental has a switch, **Antigravity (Google)**, off by default, stored as
`experimental.antigravity` in Sova's settings file (§app.claude-code-provider/always-on). Its hint
says it runs chats, workers and team members on the user's Google AI plan through the Antigravity
program they installed, with its own sign-in, which Sova never reads
(§design.copy-deck/settings-experimental).

- **Off** (the default, and always on a hermetic dev or test server unless a test turns it on), nothing
  changes anywhere: no `antigravity-cli` model is listed in `GET /api/models`, any picker or
  `agent_models`, Google's program is never started (no status check, no model list, no usage
  check), and nothing is written for it. A chat that already has messages on an Antigravity model
  stays readable and reopens on that same model (it is never moved to another one); a new or empty
  chat never opens on an Antigravity model, even when the saved default is one, and takes another
  model instead. An Antigravity chat's Send waits with the composer's reason: "Antigravity is off. Turn it on in Settings →
  Experimental, or pick another model for this chat." before its first message, "Antigravity is
  off. Turn it on in Settings → Experimental to send in this chat, or start a new chat on another
  model." once it has messages; its model picker stays usable but lists no Antigravity model. A
  send that reaches the server anyway, or a pick of an Antigravity model, is refused with the first
  sentence, and nothing reaches the program. A worker or team member asked to start on one is
  refused.
- **On**, the provider is registered for every hosted chat and for the model list, and the
  program is asked once whether it is signed in and which models it offers
  (§app.antigravity-provider/catalog). After a save the browser reads the model list again at
  once and, when the switch was turned on, again 5 seconds later, once the server's check has run.
  A change takes effect for chats at their next start or reload.

## §app.antigravity-provider/continuous-run — Google's program runs every reply

A chat on Antigravity talks to one `agy acp` child of its chat process. Each user turn is exactly
one `session/prompt` (a steer sent while a reply runs is a second one, as the program allows); the
program's own loop runs the whole reply. Its text and thinking stream into the chat as they arrive,
as any model's do.

When the program calls one of Sova's tools, the call is held: the pi message ends as a tool call,
pi runs the tool, so every hook, the sandbox, worktree write limits, tool rows and the chat's tool
servers (§app/mcp) apply as for any model, and the result leaves Sova only as the answer to the
call the program made; then the same reply carries on. A tool result is never sent as a new prompt.
A user message the program refused, or never took because it exited first (it said nothing about
the conversation after the message was sent), is not counted as given: the reply ends with the
error, the message stays in the transcript, and the user's next message delivers it first, then
the new one, in the same prompt. Nothing is sent again until the user sends, and once the program
has streamed anything for a message, that message counts as taken and is never sent again. (If
the program kept a refused message and then exited without a word, the next prompt carries the
user's own message a second time; never a reply.)
Sova's tools reach the program through a small Sova-owned relay program that the Antigravity
program starts as a tool server and that connects to the chat process over a private local socket
(a folder only the user can open, a fresh secret per launch); there is no network address a preview
or share link could point at.

The chat's instructions are appended to the program's own once, at the conversation's start: pi's
system prompt sections as written (Sova's rules, the project's instructions, skills, the working
folder, modes and the spec block), minus pi's own opening, its documentation pointer and its
one-line tools list, as the user decided (Google refused requests that carried those two). They go
with a reference of Sova's tools (each one's description and arguments),
since tools that load on demand reach the model by name only. When the instructions or the tools
change mid-chat, the next prompt tells the program so. Stop cancels the
running reply (one `session/cancel` per Stop); images, the thinking level and the context gauge work as for
other models.

The provider refuses a request that is not a chat turn: a call with no tools or no announced
session (a compaction summary, a branch summary, any one-off) ends with a typed error and never
starts the program (§app.antigravity-provider/no-background-jobs). The program announces itself
to Sova honestly: the client name it is given is `sova` (title "Sova"), never another app's.

## §app.antigravity-provider/built-ins-off — Only Sova's tools ever run

Antigravity's own tools (files, shell, search, web, browser and helper agents) never run in a Sova
chat. Sova starts the program with a custom agent of its own that lists no built-in tools, and with
a pre-tool rule in Sova's settings folder (§app.antigravity-provider/settings-folder) that refuses
every tool that is not one of Sova's before it runs and lets Sova's through. The few built-ins the
program still declares under an agent with no tools (`call_mcp_tool`, `list_resources`,
`read_resource`, `manage_task`) are covered by the rule: only `call_mcp_tool` naming Sova's server
passes; the rest are refused, and so is any other tool server. If the rule can't decide, it
refuses. Refusing the program's
permission requests alone is never relied on: some built-ins run without asking.

Sova writes its agent and the pre-tool rule into its settings folder before each launch, and
before a chat's first reply checks that the session it opened runs Sova's agent (a wrong agent
name silently gives the default one, which the session's command list shows). If it can't confirm either way of keeping built-ins off, the chat does
not start: it ends with an error that says Antigravity's own tools could not be turned off, so the
chat was not started, and nothing is sent to the model. A permission request for anything but
Sova's tool server is refused and recorded as a built-in attempt.

Because only Sova's tools run, the program itself is not boxed in (as Claude Code's is not,
§chat.sandbox/what-on-enforces): the sandbox and worktree write limits confine every tool it can call.

## §app.antigravity-provider/settings-folder — A settings folder of Sova's own

The program runs on a settings folder of Sova's own, `<state root>/antigravity/profile`, passed as
`--gemini-dir`, holding only files Sova wrote: Sova's agent definition, the pre-tool rule, and the
entry for Sova's tool server (`config/mcp_config.json`, its tools loading on demand, with a call
timeout of a day, so a long tool such as a worker wait is not cut off by the program). The user's own `~/.gemini` settings, rules, skills,
hooks, agents and tool servers never load in a Sova chat, and Sova writes nothing there. The
program finds the user's normal sign-in from this folder by itself (§app.antigravity-provider/sign-in).

Each session's working folder is an empty per-chat folder Sova owns under the system's temporary
folder (`<temp>/sova-agy-<uid>/<chat>`): never inside a project or Sova's state, and never where an
`AGENTS.md` or `GEMINI.md` sits in it or any folder above it, so the program discovers no project
files or rules of its own (Sova already hands it the project's instructions); Sova's tools still run in the chat's real folder. Each
running copy of the program gets its own temporary folder on disk under Sova's state (the system's
temporary folder may be held in memory), removed when that copy exits.

## §app.antigravity-provider/sign-in — The user's own sign-in, never touched

- **Never read.** No Sova code opens, reads, copies or logs Antigravity's or Google's
  credentials: no token file under the program's settings or data folders (other than the files
  Sova itself wrote), no keyring or Secret Service query, no dump of the program's environment.
- **Never Google directly.** Sova makes no request to any Google host. The model list, sign-in
  status and usage come only from running the program.
- **Only the plan.** The program's environment is the chat's minus Sova's and pi's own variables
  and minus `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_APPLICATION_CREDENTIALS`, every
  `GOOGLE_GENAI_*`, `GOOGLE_VERTEX_*`, `GOOGLE_CLOUD_*`, `CLOUDSDK_*` and `AGY_ACP_*`, and the
  `SSH_*` variables, so a key set for other tools is never billed instead of the
  plan, and nothing moves where the program keeps its sign-in.
- **One account.** There is no Antigravity sign-in screen, account list or switching in Sova:
  whatever account the user signed the program into is the one used.
- **Status.** While the switch is on, Settings → Accounts has an **Antigravity** tab
  (§app.provider-keys/tabs). Its intro: "Sova asks Google's Antigravity program (agy) whether
  you're signed in. It never reads the sign-in itself." Its chip and tab mark say Signed in, Not
  signed in, Not installed, Update Antigravity, Couldn't check or Not checked yet, with one line:
  - not installed: "Sova didn't find the agy program on this computer. Install Antigravity, then
    Check Again."
  - too old (below 1.5.1): "agy {version} is older than {min}, the oldest Sova runs. Update
    Antigravity (run `agy update` in your terminal), then Check Again."
  - not signed in: "Run `agy` in your terminal and sign in, then Check Again."
  - signed in: "agy {version} · {plan} · {n} models in the picker"
  - a failed check: "{reason}. Check Again asks agy once more."
  then "Checked {rel}". **Check Again** ("Checking…" while it runs) starts the program and asks it,
  with no model call; its answer ends the "Checking…", and while the server reports a check this
  tab didn't start (the switch's, another tab's) the tab reads it again every 2 seconds until it is
  done, so the button never stays on "Checking…". It also reads usage again (§app.antigravity-provider/usage); turning the switch on
  runs the same check. The tab reads `GET /api/settings/accounts/antigravity`; Check Again is
  `POST /api/settings/accounts/antigravity/check`.

## §app.antigravity-provider/old-names — The old token-reusing providers are never listed

pi's former built-in providers `google-antigravity` and `google-gemini-cli` (and any provider
reaching Sova under those ids, from a later pi, a `models.json` entry or a user extension) reused
the sign-in to call Google directly. Sova never lists their models (`GET /api/models`, every picker,
`agent_models`), and a session asked to run on one is refused with one sentence saying the
provider is not offered. The design chat's routing list that names those ids is unchanged.

## §app.antigravity-provider/catalog — The models the program offers

The models listed under `antigravity-cli` are the ones the program itself offers, read from a
session it opens with no prompt sent, under the program's own ids and names. The model picker
groups them under "Antigravity" (§chat.model-menu/content-and-order) and shows each by the
program's own name, then its id ("Gemini 4 Neon gemini-4-neon"); a Claude model the plan offers
shows the program's name too ("Claude Opus 5.5"), never Claude Code's catalog name
(§app.claude-code-provider/model-names). The composer's Model row shows the same name with
"Antigravity" as the provider. Refs and ids stay `antigravity-cli/<id>`. Each
model's thinking levels are the ones the program reports for it; a model with none (the
orchestrator models) shows no effort control. The Costs tab names the provider "Antigravity". A
model is always told apart by its provider: the same id under another provider stays another model,
and a design chat picks an Antigravity model only by its full ref (§chat.design-mode/model-picker).
Sova remembers the last list (`<state root>/antigravity-models.json`), so the pickers show the
plan's models without starting the program and offline; it is read again when the switch is turned
on, on Check Again and at each real chat start. A model the program adds appears without a Sova
update.

## §app.antigravity-provider/no-retry — A broken reply is never retried by itself

When a reply on Antigravity breaks partway (the program exits, Google returns an error, a Stop),
Sova does not try again: pi's automatic retry is off for this provider, the reply ends with the
error shown in the chat ("Antigravity: {the program's own message}", or, when it exited, "Antigravity
stopped in the middle of the reply ({how}). Sova doesn't retry it: send a new message to carry
on."), and the user decides what to do next.

When the program gives up on a reply itself (Google's limit error after the program's own
retries, say), the reply ends as an error, never as a finished one: "Antigravity: {CODE} (code
{n}): {message}" (for example "Antigravity: RESOURCE_EXHAUSTED (code 429): Resource has been
exhausted (e.g. check quota)."). The chat reads as broken, a worker's run ends failed rather than
done, the text the model wrote before the error stays, and nothing is retried. The program reports
such an error only as a line of reply text (`⚠ {CODE} (code {n}): …`) before ending the prompt as
usual; Sova takes that line for the program's error only when it is the turn's last word and
either the model already did something in that turn (text, thinking or a tool call: the program
gave up on a later step) or the turn used no tokens. A whole reply that is only such a line and
cost tokens, or one where more follows the line, stays the model's own text. When the program
sends its error line again (at the next message, or twice), it is never shown as reply text, so a
later reply that succeeds keeps only its own text.

The provider refuses any request
whose history ends in tool results or a partial reply when no live Antigravity turn is behind it,
so a cut reply is never handed to a new conversation to finish.

## §app.antigravity-provider/lifetime — One Antigravity conversation per chat, no replay

A chat keeps one Antigravity conversation. A Sova restart, an idle close (after 10 minutes) or a
reload picks the same conversation back up through the program's own load or resume, and Sova
sets the model and thinking level again, since the program forgets them. The earlier
conversation the program sends back when it loads one is never added to the next reply, even when
it arrives late, inside the next turn. A history that no longer
extends what the conversation heard (an edit, a fork, a compaction), or one begun on another model,
is refused with an error saying to start a new chat; it is never handed over. Nothing of the chat is ever replayed into a new
Antigravity conversation in this version, so:

- **Refused by the server too,** before anything is written, whatever a client sends: a rewind or
  a regenerate ("Antigravity chats can't go back to an earlier message: agy keeps the conversation
  itself."), `/compact` ("Antigravity chats aren't compacted: agy keeps the conversation itself.
  When it's full, start a new chat.") and a fork (`POST /api/sessions/fork` answers 400:
  "Antigravity chats can't be forked: agy keeps the conversation itself, and a fork would need it
  replayed.").
- **Not offered in an Antigravity chat:** the transcript's Rewind and Regenerate (Edit from here)
  and Fork from here are not shown (§chat.transcript/message-actions, §chat.session-fork/from-reply).
  The Timeline's Rewind is shown off, with "Antigravity chats can't go back to an earlier message:
  agy keeps the conversation itself." (§chat.timeline/rewind). `/compact` is refused in the chat as
  an attention row, never sent: "Antigravity chats aren't compacted: agy keeps the conversation
  itself. When it's full, start a new chat.", and nothing compacts automatically. The mode menu's
  memory row (§chat.memory/types: both types rebuild what the model is sent) is shown disabled, its
  description "Not in Antigravity chats: memory rewrites what the model is sent, and agy keeps the
  conversation itself.", with no memory settings gear. The transcript, copy and every other action
  are unchanged.
- **The model, once the chat has messages,** cannot be changed: the model picker of an Antigravity
  chat says why instead of switching, and a chat on another model that already has messages is not
  offered Antigravity models (§chat.model-menu/states). A new, empty chat picks freely.
- **When the context fills** (98% of the program's window, or its own context error), the reply ends with "Antigravity's conversation is full. Start a new
  chat to carry on." instead of compacting.
- **When the conversation can't be picked up** (the program has no record of it), the chat says so
  and that a new chat carries on; it never starts a fresh conversation seeded with the old one.

When compaction is added later, its summary is written by Sova's Summaries model, never by the
program.

## §app.antigravity-provider/tool-budget — No tool is cut silently

The program silently leaves out the largest tools once the tool descriptions put into a session's
prompt pass about 15,000 tokens (about 57,000 characters of name, description and schema), and a
left-out tool cannot be called. Sova's tools avoid that budget: they are named in Sova's settings
folder as tools that load on demand (§app.antigravity-provider/settings-folder), so the prompt
carries only their names, the model reads a tool's description when it calls it, and every tool of
the chat stays callable, whatever the chat's size, the user's own tool servers included.

Sova still adds up, when an Antigravity conversation starts, the tool descriptions that would go
into its prompt whole, and when they would pass that budget the conversation's first reply opens
with "Sova: " and the warning, once per conversation (never again on a picked-up one), naming the
tools that would be cut: "{n} of this chat's tools won't reach Antigravity's model: `a`, `b`. Antigravity
leaves out tools past about 15,000 tokens of tool descriptions, largest first, and can't call one
it left out. Remove a tool server in Settings → MCP Servers, then reload the chat." With every tool loading on demand nothing goes in whole, so the warning does not show. Nothing disappears without a word. The Overseer and the project overseer are never
offered on Antigravity.

## §app.antigravity-provider/workers — Workers and team members on Antigravity

A worker or team member can run on an Antigravity model like any other: any agent may pick one
(`agent_spawn`, `team_create`, a Delegate route, a profile or team-defaults row), and the user
chooses the model in each of those the same way as for other providers. There is no limit on how
many copies of the program run at once; each is its own child with its own temporary folder,
removed at exit. Built-in defaults never name an Antigravity model.

## §app.antigravity-provider/no-background-jobs — No helper jobs on Antigravity

Sova's background jobs (session titles, summary lines and the merge queue's branch summaries,
Decisions, memory summaries and topic outlines) are one-off requests, which Google's terms rule out
for Antigravity. Their Settings pickers never list Antigravity models, and a save naming one is
refused: "{slot}: Antigravity models don't take background jobs. Pick another model." A pick
naming one that is already stored is not run (its fallback is), and the provider refuses such a
call outright (§app.antigravity-provider/continuous-run). The Overseer's model and a project
overseer's own model refuse one the same way: "The Overseer doesn't run on Antigravity models.
Pick another model." The sessions a project overseer starts are ordinary chats and may run on one.

## §app.antigravity-provider/usage — Plan usage, read slowly from the program

Sova keeps the plan's usage up to date by running the program's own usage command
(`agy -p /usage --output-format json`), which makes no model call, about every 20 minutes while the
switch is on and at Check Again, never otherwise, and never by reading the sign-in. Settings →
Accounts → Antigravity shows it under **Usage limits**: per model group a heading with its models,
one meter per window ("Weekly", "5-hour": "{pct}% used", "Resets in …", left out for a window the
program reports no reset time for, such as an unused one), then "Updated {rel} · next
check {in}"; a failed read says "Couldn't read usage: {error}." and the last reading stays. The
Usage page has no Antigravity row in this version. That
command reads the user's normal Antigravity folder and writes its own logs there; it has no way to
use Sova's. When a limit is hit mid-reply, Google's own message and reset time are shown as they
come. Each reply's token usage is recorded like any model's, and its cost is shown as an estimate
at Google's public prices where a price is known, as Claude Code's is (§app/project-costs).
