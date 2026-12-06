# tools: a new tool for the agent to call, and how it gets approved

Recommend a project tool first: it asks before it turns on, stops if its files change, and belongs to one project. Offer an add-on tool only when the person asks for a tool in every chat, and say first that it asks nothing and runs with full access. Don't offer an add-on kept in a project. Offer building an MCP server alongside the project tool, still recommending the project tool first: choose the server when the person names MCP, already has a server, or wants the same tools in other programs too.

No tool or add-on you make restarts or updates Sova: that stays the person's click, in Settings → General.

## Project tool

- Change: a program of the project that the agent can call by name, on in one chat at a time, from one project mode.
- Lives: in the project, in `<project>/.sova/minor-modes/<id>/`: `MODE.md` declares the tool, and the program sits beside it. A chat in a worktree sees the modes on its own branch.
- Approves: the person, with Approve and Turn On in that chat's mode menu, after reading each command line. The Overseer's turning a mode on also counts as approval of its tools. Every other caller is refused, you included: stop and name the click. Approval covers every file in the folder but `MODE.md`, and each checkout asks once for each version.
- By: Land. The folder is made on a branch. If a worker makes it, copy the rules paragraph and the whole example below into its brief, word for word: it sees nothing else of this entry. With no queue the person merges it, and with no Git the change is made by hand.
- Live: in the mode menu the next time it's opened in a chat on that checkout; the tool reaches the agent on its next run after the person turns the mode on. If a file in the folder changes, the tool stops until the person turns the mode off and on and approves again. Editing only the instructions in `MODE.md` doesn't ask again, and reaches the chat at that off and on.
- Check: you can't see the mode menu, and running the program by hand proves only the program, so don't say it's ready. When you tell the person to turn it on, add: "If its row reads Can't turn on, send me its words." Then fix the file from those words. Once on, the agent sees the tool as `<id with - as _>__<name>`; call it.

Limits to say before they agree: it refuses to run while the chat's sandbox is On. It has no project modes on a remote machine, in the Overseer's chat or in gathering chats. It runs with the chat's own reach, not walled off. A bare program name such as `node` is the computer's own and approval doesn't cover it. A worker gets it only with `workers: yes`.

The rules: an id is lowercase letters, digits and hyphens, at most 30, and can't be `align`, `spec`, `vis` or `memory`. A tool's name is lowercase words joined by single underscores, at most 32. `MODE.md` allows only `description`, `workers`, `tools`, `commands` and `hooks`, and needs instructions after the frontmatter. Its frontmatter is `key: value` lines, not YAML: when `tools` spans several lines, every line after the first must start with a space, the closing `]` included. A `]` at the start of a line stops the mode turning on. In `command`, every element with a `/` must be a `./` path to a file in the mode folder. `timeoutS` is 1 to 600, default 60. Arguments arrive as JSON on standard input, the program runs in the chat's folder, and its exit code, output and errors go back to the agent, each cut at 256 KB.

A complete example, `<project>/.sova/minor-modes/todo-count/MODE.md`:

```markdown
---
description: Count the TODO lines in a file
tools: [
  {
   "name": "count",
   "description": "Count the lines holding TODO in one file. Pass its path relative to the chat's folder.",
   "params": {
    "type": "object",
    "properties": { "file": { "type": "string", "description": "The file to read" } },
    "required": ["file"]
   },
   "command": ["node", "./count.mjs"],
   "timeoutS": 10
  }
 ]
---

When the person asks how many TODOs a file has, call todo_count__count with that file.
```

And `count.mjs` beside it:

```js
// The call's arguments arrive as JSON on standard input; the working folder is the chat's folder.
import { readFileSync } from "node:fs";
const { file } = JSON.parse(readFileSync(0, "utf8"));
const lines = readFileSync(file, "utf8").split("\n").filter((line) => line.includes("TODO"));
console.log(`${file}: ${lines.length} TODO lines`);
```

## Add-on tool for all your chats

- Change: a tool in every ordinary chat on this computer, from a pi extension in the person's own folder. Offer it only when they ask for that reach.
- Lives: `<agent dir>/extensions/<name>.ts`, where the agent dir is `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`. Check first that the path doesn't link into Sova's own folder.
- Approves: nobody. Sova never asks, and the person's OK on the file is all there is. Say before that OK: it runs inside each chat with the person's full access, the sandbox doesn't confine it, it can read prompts and credentials, and a profile can't take it away.
- By: OK.
- Live: new chat. This chat and every other open chat keep what they started with, so never promise the tool here.
- Check: start a new chat and look for the tool in the Tools group of its setup card, or ask that chat to call it.

Workers, the Overseer, Project Overseers, gathering chats and the Project Assistant don't get it. A sandboxed chat can't write this folder.

A complete example, `<agent dir>/extensions/count-lines.ts`:

```js
export default function (pi) {
  pi.registerTool({
    name: "count_lines",
    label: "Count lines",
    description: "Count the lines of a text the agent passes in.",
    parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    async execute(_callId, params) {
      const count = params.text.split("\n").length;
      return { content: [{ type: "text", text: `${count} lines` }], details: { count } };
    },
  });
}
```

## One worker's tools

- Change: which tools one worker has, or which add-ons it loads, for that worker alone.
- Lives: in the worker's start request, as its `tools` and `extensions`. `tools` lists built-ins, and an empty list means none. `extensions` takes a path, `npm:name` or `git:...` that's already installed.
- Approves: the chat that starts the worker, and the person by asking for it. Model limits and the sandbox still hold.
- By: None. No screen or file sets this: the person says it in the chat, and you put it in that worker's start request.
- Live: that worker, from its start.
- Check: the worker's view in the Subagents pane.

## Web search and reading links

- Change: nothing to build. Every chat whose profile keeps Web already has Search and Read, served by Sova. The one choice is the local search service: a search engine Sova runs in a container on this computer, off by default. On, Search falls back to it when Exa is busy, and Read reads pages through it.
- Lives: Settings → Search on this computer.
- Approves: the person, with its switch: it runs a container (Docker or Podman) and uses about 150 to 300 MB of memory while it runs.
- By: Screen: the switch in Settings → Search. Or `settings.search.set` through the named commands (`scripts`), when the person asks you to.
- Live: at once for every chat with Web. Sova builds its image when it is turned on and starts it at the first search that needs it.
- Check: `settings.search.get` reads its state (off, building, on, starting, running, or can't start and why), the container engine, the search sources and the helper programs Read uses (`pdftotext`, `yt-dlp`, `gh`).

## MCP server

- Change: a server that gives chats more tools: an address the person already has, or a command server you build as a program of the project.
- Lives: a project's servers in the shared `.mcp.json` at the root of its checkout, under `mcpServers`, in the shape other tools read, so one already written for Claude Code works. This computer's own servers are in `mcp.json` in the agent dir, which Settings → MCP Servers lists. A chat in a worktree reads that worktree's `.mcp.json`. A repository's `.pi/mcp.json` is ignored, and the name `sova` is refused.
- Approves: the person, with Approve on the server's row: on the project page's Settings tab for a project's server, in Settings → MCP Servers for this computer's. Every caller but the page is refused, you included: you can't approve, check or sign in, so stop and name the click. Approval covers that exact entry and the files of the folder any `./` path in it names; a changed entry, a changed file there or another checkout asks again. Adding or editing a server on the page counts as approving.
- By: Land for a project's `.mcp.json`, made on a branch. OK for this computer's `mcp.json`: an entry written there reads Waiting for You until approved. Or Screen: the person adds it with Add Server in Settings → MCP Servers, which approves and checks it at once.
- Live: in new chats, once approved and its row reads Connected. A chat's tools are fixed at its first message, so never promise them in this chat or in any chat already open.
- Check: you can't see the rows. Read `mcp.servers.list` and `mcp.server.status` through the named commands (`scripts`): each server's state, tool count and tool names, never a secret. If it reads Failed, ask the person for the row's error lines and fix the program from them.

A value never holds a secret. It says `${NAME}`, the row asks for NAME, and the person types it into the row's Secret field, never into a file or this chat. In a project's file `${NAME}` names only a saved secret, never an environment variable. A server gets a clean environment: the basics a program needs and only what its entry names.

Limits to say before they agree: each tool runs with no question asked per call; the row's per-tool switches are the control. In a chat with its sandbox On a command server runs inside the sandbox and may fail there, and address servers stay off. A chat on a remote machine gets none. The Overseer, project overseers, gathering chats and the Project Assistant get none, a profile can take them away, and a worker gets only the servers its chat names when starting it. A `.mcp.json` in a folder that is no project runs nothing.

A command server reads JSON-RPC from standard input and answers on standard output, one message per line: `initialize`, `tools/list` and `tools/call`. Use the project's own MCP library if it has one. A complete entry, `<project>/.mcp.json`:

```json
{
  "mcpServers": {
    "todo-count": {
      "command": "node",
      "args": ["./tools/todo-mcp.mjs"],
      "env": { "TODO_API_KEY": "${TODO_API_KEY}" }
    }
  }
}
```

## Add-on kept in a project

- Change: nothing you offer. An add-on in a project's `.pi/extensions` would run in every chat in that folder with no approval, so Create doesn't make one.
- Lives: not offered.
- Approves: nobody would, which is why it isn't offered.
- By: None. Offer a project tool, or an add-on tool for all the person's chats.
- Live: not offered.
- Check: there's nothing to check.

## A tool that runs inside Sova's server

- Change: nothing. Sova's server tools come only from Sova's own code.
- Lives: Sova's own code, which you never change.
- Approves: nobody: there's no change to approve.
- By: None. The nearest way is a project tool.
- Live: never, today.
- Check: there's nothing to check.
