# §app/sessions-extension — The sessions extension's live records
> Part of the Sova design spec · [overview](../design/overview.md)

pi's sessions extension (`pi-config/extensions/sessions`) publishes one live record per running
pi session, which Sova's server reads to know what is running (the live registry;
`public/SCHEMA.md` is its contract), failing closed on a record it can't fully read
(§app.sessions-extension/sova-reader). It also reads an optional config file, `sessions.json`, and
ships the `pi-sessions` command that reads the records from a shell.

## §app.sessions-extension/agent-dir — Records live in pi's agent directory

The live-record directory is `<agent dir>/sessions/live`, and the config file is
`<agent dir>/sessions.json`. The agent dir is resolved exactly as pi's own `getAgentDir()` does:
`$PI_CODING_AGENT_DIR` when it is set and not empty (a leading `~` or `~/` expanded to the home
directory, a `file://` URL converted to its path, any other value taken as given), else
`~/.pi/agent`. A writer and its readers therefore agree: a hermetic pi or Sova runtime started
with `PI_CODING_AGENT_DIR=<dir>` writes and reads its live records under `<dir>`, never in the
user's real `~/.pi/agent`, and Sova's server, which resolves the same directory through pi,
finds them there.

What was explicit still wins. A record writer given its own directory uses it. For
`pi-sessions`, `--dir <path>` wins over `$PI_SESSIONS_DIR`, which in turn wins over the
agent-dir default.

## §app.sessions-extension/sova-reader — A record Sova can't fully read still keeps its chat read-only

Sova's server reads each live record in two parts (`server/live-record.ts`). Who has the session
open, the record's `session.pid` and `session.sessionFile`, is read leniently. Everything else is
read as `public/SCHEMA.md` §4 has a reader do: `v` is 1, and `schemaVersion` is absent (an older
writer) or one Sova knows (up to 2).

- **Fail closed.** A record whose details Sova can't trust (saved by a newer writer, or malformed)
  but that names a running process (not Sova's own) and its transcript still marks that session
  open in a terminal: the chat stays read only here (§chat.composer/disabled-states,
  §app.chat-actions/terminal-open), and its row and head show it as a TUI's, with none of the
  record's details (its status reads `unknown`; its mode, activity, outline and workers read as
  absent). Sova never writes a file a terminal may own because it couldn't read who owns it.
- **No owner, no mark.** A record that names no process (not JSON, or no `session.pid` that is a
  whole number above 0) is skipped, as before, and read again when it changes.
- **Hands off.** Sova never moves, renames or deletes anything in the live-record folder, a record
  it can't read included.
