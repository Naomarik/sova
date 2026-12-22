import assert from "node:assert/strict";
import { test } from "node:test";
import { fixedNameRefusal } from "../../shared/fixed-names";
import { SESSION_TITLE_MAX, type SlashCommand } from "../../shared/protocol";
import { typedPlaybook } from "./playbook-card";
import { RENAME_COMMAND, TUI_ONLY_COMMANDS, enterRunsLocal, localCommand, menuCommands, renameCommand, renameStep, slashMenuSuppressed, sourceChip, tuiOnlyCommand, typedRename, withRenameRow } from "./slash";

test("localCommand claims a bare /agents and /subagents", () => {
  assert.equal(localCommand("/agents"), "subagents");
  assert.equal(localCommand("/subagents"), "subagents");
  assert.equal(localCommand("  /agents\n"), "subagents");
});

test("localCommand leaves everything else to the runtime", () => {
  assert.equal(localCommand("/subagents now"), null); // the runtime's (it opens its terminal monitor)
  assert.equal(localCommand("/agents please"), null);
  assert.equal(localCommand("/team"), null);
  assert.equal(localCommand("agents"), null);
  assert.equal(localCommand("what do the /agents do?"), null);
  assert.equal(localCommand(""), null);
});

test("localCommand claims a bare /new", () => {
  assert.equal(localCommand("/new"), "new");
  assert.equal(localCommand("  /new\n"), "new");
});

test("localCommand leaves /new with arguments, or a longer name, to the runtime", () => {
  assert.equal(localCommand("/new x"), null);
  assert.equal(localCommand("/new session please"), null);
  assert.equal(localCommand("/newer"), null);
  assert.equal(localCommand("new"), null);
  assert.equal(localCommand("start a /new one"), null);
});

test("enterRunsLocal: plain Enter on a bare local command runs it", () => {
  assert.equal(enterRunsLocal("/new", "Enter", false), true);
  assert.equal(enterRunsLocal("/agents", "Enter", false), true);
  assert.equal(enterRunsLocal(" /new\n", "Enter", false), true);
  assert.equal(enterRunsLocal("/new", "Enter", true), false); // Shift+Enter: a newline
  assert.equal(enterRunsLocal("/new", "Tab", false), false); // Tab stays the menu's
  assert.equal(enterRunsLocal("/new x", "Enter", false), false);
  assert.equal(enterRunsLocal("/ne", "Enter", false), false);
});

test("slashMenuSuppressed only for a whole bare local command", () => {
  assert.equal(slashMenuSuppressed("/new"), true);
  assert.equal(slashMenuSuppressed("/agents"), true);
  assert.equal(slashMenuSuppressed("/ne"), false);
  assert.equal(slashMenuSuppressed("/"), false);
  assert.equal(slashMenuSuppressed("/newer"), false);
  assert.equal(slashMenuSuppressed("/new x"), false);
});

test("localCommand claims a bare /tree", () => {
  assert.equal(localCommand("/tree"), "tree");
  assert.equal(localCommand("  /tree\n"), "tree");
});

test("localCommand leaves /tree with arguments, or a longer name, to the runtime", () => {
  assert.equal(localCommand("/tree x"), null);
  assert.equal(localCommand("/tree show me the branches"), null);
  assert.equal(localCommand("/trees"), null);
  assert.equal(localCommand("tree"), null);
  assert.equal(localCommand("draw a /tree"), null);
});

test("enterRunsLocal and slashMenuSuppressed treat a bare /tree like /new", () => {
  assert.equal(enterRunsLocal("/tree", "Enter", false), true);
  assert.equal(enterRunsLocal(" /tree\n", "Enter", false), true);
  assert.equal(enterRunsLocal("/tree", "Enter", true), false);
  assert.equal(enterRunsLocal("/tree", "Tab", false), false);
  assert.equal(enterRunsLocal("/tree x", "Enter", false), false);
  assert.equal(enterRunsLocal("/tre", "Enter", false), false);
  assert.equal(slashMenuSuppressed("/tree"), true);
  assert.equal(slashMenuSuppressed("/tre"), false);
  assert.equal(slashMenuSuppressed("/trees"), false);
  assert.equal(slashMenuSuppressed("/tree x"), false);
});

test("/tree with arguments is an ordinary send, not a local command", () => {
  assert.equal(localCommand("/tree --depth 2"), null);
  assert.equal(enterRunsLocal("/tree --depth 2", "Enter", false), false); // Enter sends it
  assert.equal(slashMenuSuppressed("/tree --depth 2"), false); // and the "/" menu stays available
});

test("localCommand claims a bare /timeline, and leaves the rest to the runtime", () => {
  assert.equal(localCommand("/timeline"), "timeline");
  assert.equal(localCommand("  /timeline\n"), "timeline");
  assert.equal(localCommand("/timeline of the session"), null);
  assert.equal(localCommand("/timelines"), null);
  assert.equal(localCommand("timeline"), null);
});

test("enterRunsLocal and slashMenuSuppressed treat a bare /timeline like /tree", () => {
  assert.equal(enterRunsLocal("/timeline", "Enter", false), true);
  assert.equal(enterRunsLocal("/timeline", "Enter", true), false);
  assert.equal(enterRunsLocal("/timeline show me", "Enter", false), false);
  assert.equal(slashMenuSuppressed("/timeline"), true);
  assert.equal(slashMenuSuppressed("/timelines"), false);
  assert.equal(slashMenuSuppressed("/time"), false);
});

test("/clear is local only where the Overseer turns it on", () => {
  assert.equal(localCommand("/clear"), null, "any other chat: the runtime's, as before");
  assert.equal(localCommand("/clear", { clear: true }), "clear");
  assert.equal(localCommand("/clear now", { clear: true }), null, "with arguments it is text");
  assert.equal(enterRunsLocal("/clear", "Enter", false, { clear: true }), true);
  assert.equal(slashMenuSuppressed("/clear"), false);
  assert.equal(slashMenuSuppressed("/clear", { clear: true }), true);
});

test("/mode is local only where the Overseer turns it on, arguments and all", () => {
  assert.equal(localCommand("/mode"), null, "any other chat: the runtime's, as before");
  assert.equal(localCommand("/mode delegate"), null);
  assert.equal(localCommand("/mode", { mode: true }), "mode");
  assert.equal(localCommand(" /mode delegate\n", { mode: true }), "mode", "a switch is refused, not sent");
  assert.equal(localCommand("/mode spec on", { mode: true }), "mode");
  assert.equal(localCommand("/modes", { mode: true }), null, "a longer name is not /mode");
  assert.equal(localCommand("what /mode are you in?", { mode: true }), null);
  assert.equal(localCommand("/clear", { mode: true }), null, "one option never turns on the other");
  assert.equal(localCommand("/mode", { clear: true }), null);
  assert.equal(enterRunsLocal("/mode delegate", "Enter", false, { mode: true }), true);
  assert.equal(enterRunsLocal("/mode", "Enter", true, { mode: true }), false);
  assert.equal(slashMenuSuppressed("/mode"), false);
  assert.equal(slashMenuSuppressed("/mode", { mode: true }), true);
});

test("menuCommands leaves TUI-only commands and every form of team out of the menu", () => {
  const names = ["compact", "sessions", "sessions-back", "palette", "usage", "subagents", "agents", "websearch", "team", "team:x", "team-y", "teammate", "remote", "btw:new", "skill:omarchy"];
  const shown = menuCommands(names.map((name) => ({ name, source: "extension" as const }))).map((c) => c.name);
  assert.deepEqual(shown, ["compact", "teammate", "remote", "btw:new", "skill:omarchy"]);
});

test("/agents, like /subagents, only opens the terminal monitor: TUI-only, left out of the menu, still a local command typed bare", () => {
  assert.ok(TUI_ONLY_COMMANDS.has("agents") && TUI_ONLY_COMMANDS.has("subagents"));
  const shown = menuCommands(["agents", "subagents", "compact"].map((name) => ({ name, source: "extension" as const }))).map((c) => c.name);
  assert.deepEqual(shown, ["compact"]);
  assert.equal(tuiOnlyCommand("/agents"), "agents");
  assert.equal(localCommand("/agents"), "subagents");
  assert.equal(enterRunsLocal("/agents", "Enter", false), true);
});

test("tuiOnlyCommand names a bare TUI-only command typed in full, nothing else", () => {
  assert.equal(tuiOnlyCommand("/sessions"), "sessions");
  assert.equal(tuiOnlyCommand("  /usage-refresh "), "usage-refresh");
  assert.equal(tuiOnlyCommand("/subagents now"), null);
  assert.equal(tuiOnlyCommand("/agents x"), null);
  assert.equal(tuiOnlyCommand("/sess"), null);
  assert.equal(tuiOnlyCommand("/team"), null);
  assert.equal(tuiOnlyCommand("/remote"), null);
  assert.equal(tuiOnlyCommand("/extensions"), null, "no add-on registers /extensions any more: an extension's own /extensions is the runtime's");
});

test("a row's source chip: a playbook's row says playbook, whatever source it rides on", () => {
  assert.equal(sourceChip({ name: "ab-cycle", source: "builtin", playbook: { source: "sova", id: "ab-cycle" } }), "playbook");
  assert.equal(sourceChip({ name: "compact", source: "builtin" }), "built-in");
  assert.equal(sourceChip({ name: "x", source: "extension" }), "ext");
});

test("renameCommand: only a whole /rename message, the rest of it the name on one line", () => {
  assert.deepEqual(renameCommand("/rename"), { name: null });
  assert.deepEqual(renameCommand("  /rename  \n"), { name: null });
  assert.deepEqual(renameCommand("/rename Fix the login"), { name: "Fix the login" });
  assert.deepEqual(renameCommand("/rename \"quoted\" name "), { name: "\"quoted\" name" });
  assert.deepEqual(renameCommand("/rename first line\nsecond\t line"), { name: "first line second line" });
  assert.deepEqual(renameCommand("/rename\nOn the next line"), { name: "On the next line" });
  // Anything else is an ordinary message.
  assert.equal(renameCommand("/renamed"), null);
  assert.equal(renameCommand("/renamex y"), null);
  assert.equal(renameCommand("please /rename x"), null);
  assert.equal(renameCommand("rename x"), null);
  assert.equal(renameCommand("/name x"), null);
  // Not one of the bare local commands: those stay as they were.
  assert.equal(localCommand("/rename"), null);
  assert.equal(slashMenuSuppressed("/rename"), false);
});

test("renameStep: each refusal, the title field, and the rename", () => {
  const chat = { title: "Old name" };
  assert.deepEqual(renameStep("New name", chat), { kind: "rename", title: "New name" });
  assert.deepEqual(renameStep(null, chat), { kind: "field" });
  assert.deepEqual(renameStep("Old name", chat), { kind: "refuse", text: "Already named \u201cOld name\u201d.", keep: false });
  // 80 is the store's limit: at it renames, past it stays in the box.
  assert.equal(renameStep("x".repeat(SESSION_TITLE_MAX), chat).kind, "rename");
  assert.deepEqual(renameStep("x".repeat(SESSION_TITLE_MAX + 1), chat), { kind: "refuse", text: "A title is at most 80 characters.", keep: true });
  // A fixed name refuses every form, bare included, with that chat's own sentence.
  for (const name of ["New name", null, "x".repeat(200)]) {
    assert.deepEqual(renameStep(name, { title: "Overseer", fixedName: "overseer" }), { kind: "refuse", text: fixedNameRefusal("overseer"), keep: false });
  }
});

test("withRenameRow: Sova's row, listed only where the name can change, and nothing of yours named rename", () => {
  const own: SlashCommand = { name: "rename", source: "prompt", description: "my template" };
  const pb: SlashCommand = { name: "rename", source: "builtin", playbook: { source: "user", id: "rename" } };
  const other: SlashCommand = { name: "review", source: "extension" };
  const rows = withRenameRow([own, other, pb], true, true);
  assert.deepEqual(rows, [other, RENAME_COMMAND]);
  assert.equal(sourceChip(RENAME_COMMAND), "built-in");
  assert.equal(RENAME_COMMAND.description, "Rename this chat");
  // A playbook of yours named rename can no longer be what "/rename x" opens.
  assert.equal(typedPlaybook("/rename x", [pb]) !== null, true, "the playbook row alone would take it");
  assert.equal(typedPlaybook("/rename x", rows), null);
  // A fixed name: no row of Sova's, and none of yours either (typed, Sova refuses it).
  assert.deepEqual(withRenameRow([own, other, pb], true, false), [other]);
  // No sessions-list row: the page doesn't answer it, so the list is the chat's own.
  assert.deepEqual(withRenameRow([own, other], false, true), [own, other]);
  // Before the chat lists its commands, the menu has Sova's row to offer.
  assert.deepEqual(withRenameRow([], true, true), [RENAME_COMMAND]);
});

test("typedRename: whatever holds Send doesn't hold it; a box you can't type in, picks or a chat that doesn't answer it do", () => {
  const box = { answers: true, readOnly: false, picks: false, blocked: false };
  assert.deepEqual(typedRename("/rename X", box), { name: "X" });
  // Connecting, compacting, a model switch, the model turned off, a turn being saved: Send waits, /rename doesn't.
  assert.deepEqual(typedRename("/rename X", { ...box, blocked: true }), { name: "X" });
  assert.equal(typedRename("/rename X", { ...box, readOnly: true }), null);
  assert.equal(typedRename("/rename X", { ...box, picks: true }), null);
  assert.equal(typedRename("/rename X", { ...box, answers: false }), null);
  assert.equal(typedRename("hello", box), null);
});

test("renameStep refuses a control character in the page, with a sentence, and keeps the text", () => {
  assert.deepEqual(renameStep("bell\u0007name", { title: "Old" }), { kind: "refuse", text: "A title can't hold control characters.", keep: true });
  assert.deepEqual(renameStep("del\u007fname", { title: "Old" }), { kind: "refuse", text: "A title can't hold control characters.", keep: true });
  // Whitespace of any kind is not refused: renameCommand already made it one space.
  assert.deepEqual(renameStep(renameCommand("/rename a\tb\r\nc")!.name, { title: "Old" }), { kind: "rename", title: "a b c" });
});
