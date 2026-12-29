import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APPROVAL_FOOT, approvalFootFor, approvalLead, approvalLeadFor, minorGroups, CHOOSE_DEFAULT_NOTE, type FootFacts, barePrograms, bareProgramsNote, commandLine, createLimits, filterProfiles, FOOT_NOTE, footNote, nextProjectModes, projectGroupLabel, SCRATCH_FOOT_NOTE, projectRowState, isDefaultMode, modeSummary, noProfileMatch, perChatLine, savableMode, SWITCH_NOTE } from "./mode-menu";

const def = (mode: string, minorModes: string[], strict = false) => ({ mode, minorModes, strict });

test("already the default: the same mode AND the same minors in the same order", () => {
  assert.equal(isDefaultMode(def("delegate", ["align"]), def("delegate", ["align"])), true);
  assert.equal(isDefaultMode(def("normal", []), def("normal", [])), true);
  // A different major, a different minor, one extra, one missing, or a different order: all moves.
  assert.equal(isDefaultMode(def("delegate", ["align"]), def("normal", ["align"])), false);
  assert.equal(isDefaultMode(def("delegate", ["align"]), def("delegate", ["spec"])), false);
  assert.equal(isDefaultMode(def("delegate", ["align", "spec"]), def("delegate", ["align"])), false);
  assert.equal(isDefaultMode(def("delegate", ["align"]), def("delegate", ["align", "spec"])), false);
  assert.equal(isDefaultMode(def("delegate", ["align", "spec"]), def("delegate", ["spec", "align"])), false);
  // strict is one of the three fields a save writes (as `/mode default` does), so it counts too.
  assert.equal(isDefaultMode(def("delegate", ["align"], false), def("delegate", ["align"], true)), false);
  assert.equal(isDefaultMode(def("delegate", ["align"], true), def("delegate", ["align"], false)), false);
  assert.equal(isDefaultMode(def("delegate", ["align"], true), def("delegate", ["align"], true)), true);
});

test("unknown is never 'already the default': the button stays pressable", () => {
  // Nothing read yet, or this chat's mode hasn't arrived: a disabled button would claim knowledge.
  assert.equal(isDefaultMode(null, def("delegate", ["align"])), false);
  assert.equal(isDefaultMode(def("delegate", ["align"]), null), false);
  assert.equal(isDefaultMode(null, null), false);
});

test("modeSummary is the extension's own form: major, strict only when on, then the minors in order", () => {
  assert.equal(modeSummary(def("delegate", [])), "delegate");
  assert.equal(modeSummary(def("delegate", ["align", "spec"])), "delegate · align · spec");
  assert.equal(modeSummary(def("delegate", ["align"], true)), "delegate · strict · align");
});

test("the mode menu offers no Make Default: the default is chosen in Settings → Profiles", () => {
  const source = readFileSync(new URL("../components/ModeMenu.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(source, /putDefaultProfile|the Default`|defaultLabel/);
  // After a press the foot says what new chats start with, from the save's own answer (the listing it returns).
  const update = source.slice(source.indexOf("const updateProfile ="), source.indexOf("const chooseProfile ="));
  assert.match(update, /const answer = await updateProfileFromChat\(.*\);\n\s*(\s*\/\/.*\n)*\s*batch\(\(\) => \{\n\s*setListing\(answer\);\n\s*setSavedTo\(name\);/);
  assert.match(source, /<p class="mode-menu-foot-line" [^>]*aria-live="polite">/, "the line is announced as it changes");
  assert.doesNotMatch(source.slice(source.indexOf("const updateProfile ="), source.indexOf("const chooseProfile =")), /announce\(/, "the foot line is the one announcement of a save or a reset");
});

test("the picker search is a case-insensitive name match that keeps list order", () => {
  const list = [{ name: "Off" }, { name: "My setup" }, { name: "Opus everywhere" }, { name: "opus fallback" }];
  assert.deepEqual(filterProfiles(list, "").map((p) => p.name), ["Off", "My setup", "Opus everywhere", "opus fallback"]);
  assert.deepEqual(filterProfiles(list, "OPUS").map((p) => p.name), ["Opus everywhere", "opus fallback"]);
  assert.deepEqual(filterProfiles(list, "off").map((p) => p.name), ["Off"], "Off answers a search like any other row");
  assert.deepEqual(filterProfiles(list, "nothing matches this"), []);
});

test("an empty search says so, and the foot says where new chats start", () => {
  assert.equal(noProfileMatch("xyz"), "No profile matches \u201cxyz\u201d.");
  assert.equal(noProfileMatch("  xyz  "), "No profile matches \u201cxyz\u201d.");
  assert.equal(FOOT_NOTE, "A switch here is this chat's own. New chats start from the default profile.");
});

// ── Project minor modes ───────────────────────────────────────────────────

test("project modes never make a chat 'not the default': no save writes them", () => {
  // The same built-in mode with project modes on is still exactly what a save would write.
  assert.equal(isDefaultMode(def("delegate", ["align"]), { ...def("delegate", ["align"]), projectModes: ["deploy-notes"] }), true);
  assert.equal(modeSummary({ ...def("normal", []), projectModes: ["deploy-notes"] }), "normal");
});

const pm = (over: Record<string, unknown> = {}) => ({ tools: [] as { name: string; description: string; command: string[] }[], ...over });

test("each row state is told apart, and only a broken mode refuses a press", () => {
  const states = [
    [projectRowState(pm(), false), "ok", true],
    [projectRowState(pm(), true), "ok", true],
    [projectRowState(pm({ problem: "MODE.md: missing description" }), false), "broken", false],
    [projectRowState(pm({ removed: true }), true), "removed", true],
    [projectRowState(pm({ changed: true }), true), "changed", true],
    [projectRowState(pm({ needsApproval: true, tools: [{ name: "a", description: "", command: ["./a"] }] }), false), "approval", true],
    [projectRowState(pm({ needsApproval: true }), true), "tools-changed", true],
  ] as const;
  for (const [s, kind, can] of states) {
    assert.equal(s.kind, kind);
    assert.equal(s.canToggle, can, kind);
    assert.equal(s.note === null, kind === "ok", `${kind}: a note exactly when the row isn't ok`);
  }
  // The broken note carries the problem itself.
  assert.match(projectRowState(pm({ problem: "MODE.md: line 3: unknown key" }), false).note!, /MODE\.md: line 3: unknown key/);
  // An ON mode whose files broke since can still be turned off: the press is how it goes away.
  assert.equal(projectRowState(pm({ problem: "bad" }), true).canToggle, true);
  // Removed wins over changed while on: the folder is gone, there's nothing to reload.
  assert.equal(projectRowState(pm({ removed: true, changed: true }), true).kind, "removed");
});

test("the approval counts its tools in digits", () => {
  const t = { name: "x", description: "", command: ["./x"] };
  assert.equal(projectRowState(pm({ needsApproval: true, tools: [t] }), false).note, "Asks before turning on: it runs 1 tool.");
  assert.equal(projectRowState(pm({ needsApproval: true, tools: [t, t, t] }), false).note, "Asks before turning on: it runs 3 tools.");
  assert.match(approvalLead("deploy", "shop", [t]), /^deploy comes from shop's files\. .*this tool/);
  assert.match(approvalLead("deploy", undefined, [t, t]), /this project's files\. .*these 2 tools/);
});

test("a press sends the whole ON set, toggling only its own id", () => {
  assert.deepEqual(nextProjectModes([], "a"), ["a"]);
  assert.deepEqual(nextProjectModes(["a", "b"], "a"), ["b"]);
  assert.deepEqual(nextProjectModes(["b"], "a"), ["b", "a"]);
});

test("a command reads as one line, quoting only what a shell would split", () => {
  assert.equal(commandLine(["./bin/check", "--fast"]), "./bin/check --fast");
  assert.equal(commandLine(["python3", "tool.py", "a b"]), "python3 tool.py 'a b'");
  assert.equal(commandLine(["echo", "it's"]), "echo 'it'\\''s'");
  assert.equal(commandLine(["x", ""]), "x ''");
});

test("the group label names the project when it has one", () => {
  assert.equal(projectGroupLabel("shop"), "This project · shop");
  assert.equal(projectGroupLabel(undefined), "This project");
});

test("the approval says it covers the whole folder, and names the machine's own programs it doesn't cover", () => {
  assert.match(APPROVAL_FOOT, /every file in this folder/);
  const t = (...command: string[]) => ({ name: "t", description: "", command });
  // A program from the folder is covered: nothing to name.
  assert.equal(bareProgramsNote([t("./run.sh", "--fast")]), null);
  assert.deepEqual(barePrograms([t("node", "./check.js"), t("sh", "./a.sh"), t("node", "./b.js"), t("./c")]), ["node", "sh"]);
  assert.equal(bareProgramsNote([t("python3", "./tool.py")]), "python3 is this machine's own program, so the approval doesn't cover it.");
  assert.equal(bareProgramsNote([t("node", "./a.js"), t("sh", "./b.sh")]), "node and sh are this machine's own programs, so the approval doesn't cover them.");
  assert.equal(bareProgramsNote([t("node"), t("sh"), t("bun")]), "node, sh, and bun are this machine's own programs, so the approval doesn't cover them.");
});

test("Create is never a default: a save writes the chat's last other mode, and the foot says which", () => {
  const inCreate = (saveMode?: string) => ({ mode: "create", minorModes: ["align"], strict: true, ...(saveMode ? { saveMode } : {}) });
  assert.equal(savableMode(inCreate("delegate")).mode, "delegate");
  assert.equal(savableMode(inCreate()).mode, "normal", "a chat that has been in no other mode saves normal");
  assert.equal(savableMode({ mode: "delegate", minorModes: [], strict: false }).mode, "delegate");
  assert.equal(isDefaultMode({ mode: "delegate", minorModes: ["align"], strict: true }, savableMode(inCreate("delegate"))), true, "compared by what a save writes");
  assert.equal(isDefaultMode({ mode: "create", minorModes: ["align"], strict: true }, savableMode(inCreate("delegate"))), false);
  assert.equal(footNote(inCreate("delegate"), "Claude"), "Create is chosen in each chat, so no profile starts in it. Update Claude saves delegate · align.");
  assert.equal(footNote(inCreate("delegate")), "Create is chosen in each chat, so no profile starts in it.");
  assert.ok(!footNote(inCreate("delegate"), "Claude").includes("Update Claude saves create"), "Update never saves Create");
});

test("the foot says what new chats really start with: after a press, off the default, while this chat differs", () => {
  const n = { name: "Claude", mode: "delegate", minorModes: ["align", "spec"] };
  const chat = { mode: "delegate", minorModes: ["align", "spec"], strict: false };
  const facts = (over: Partial<FootFacts> = {}): FootFacts => ({ newChats: n, onDefault: true, differs: false, saved: null, ...over });
  // Right after Update {name}: the confirmation, worded from what was saved (the answer's newChats).
  assert.equal(footNote(chat, null, facts({ saved: "Claude" })), "Saved. New chats start in delegate · align · spec.");
  assert.equal(footNote(chat, null, facts({ saved: "Work", onDefault: false })), "Saved to Work. New chats still start from Claude.");
  // This chat's profile isn't the default: the default named, and where it is chosen, whether or not this chat differs.
  assert.equal(CHOOSE_DEFAULT_NOTE, "Choose the default in Settings → Profiles.");
  assert.equal(footNote(chat, null, facts({ onDefault: false })), "New chats start from Claude. Choose the default in Settings → Profiles.");
  assert.equal(footNote(chat, null, facts({ onDefault: false, differs: true })), "New chats start from Claude. Choose the default in Settings → Profiles.");
  // While this chat differs: what new chats start with now, and the model and effort when they are what differs.
  const plain = { ...n, mode: "normal", minorModes: [] };
  assert.equal(footNote({ ...chat, mode: "normal" }, null, facts({ newChats: plain, differs: true })), "New chats start in normal.");
  assert.equal(footNote(chat, null, facts({ differs: true, modelLine: "Opus 5.5 · medium" })), "New chats start in delegate · align · spec, on Opus 5.5 · medium.");
  // Otherwise the general sentence, naming the default.
  assert.equal(footNote(chat, null, facts()), "A switch here is this chat's own. New chats start from Claude.");
  assert.equal(footNote(chat, null, facts({ onDefault: null })), "A switch here is this chat's own. New chats start from Claude.", "unknown either side is not 'off the default'");
  // An older server sends no newChats: the general sentence, never a confirmation it can't word.
  assert.equal(footNote(chat, null, facts({ newChats: null, saved: "Claude", onDefault: true })), FOOT_NOTE);
  // In Create a press's confirmation still wins; before one, Create's own sentence.
  assert.equal(footNote({ ...chat, mode: "create", saveMode: "delegate" }, "Claude", facts({ differs: true })), "Create is chosen in each chat, so no profile starts in it. Update Claude saves delegate · align · spec.");
  assert.equal(footNote({ ...chat, mode: "create", saveMode: "delegate" }, null, facts({ saved: "Claude" })), "Saved. New chats start in delegate · align · spec.");
});

test("after a reset the foot says what new chats start in now, even though this chat differs again", () => {
  const n = { name: "Claude", mode: "normal", minorModes: [] as string[] };
  const chat = { mode: "delegate", minorModes: ["align"], strict: false };
  const facts = (over: Partial<FootFacts> = {}): FootFacts => ({ newChats: n, onDefault: true, differs: true, saved: null, reset: "Claude", ...over });
  assert.equal(footNote(chat, "Claude", facts()), "Claude reset. New chats start in normal.");
  // What the server answered, never an assumed "normal": modes changed elsewhere, or a new user's own starting modes.
  assert.equal(footNote(chat, "Claude", facts({ newChats: { ...n, mode: "delegate", minorModes: ["align", "vis"] } })), "Claude reset. New chats start in delegate · align · vis.");
  assert.equal(footNote(chat, "Claude", facts({ onDefault: false, newChats: { ...n, name: "Work" } })), "Claude reset. New chats still start from Work.");
  assert.equal(footNote(chat, "Claude", facts({ modelLine: "Opus 5.5 · medium" })), "Claude reset. New chats start in normal, on Opus 5.5 · medium.");
  assert.equal(footNote({ ...chat, mode: "create", saveMode: "delegate" }, "Claude", facts()), "Claude reset. New chats start in normal.", "before Create's own sentence");
  // Nothing claimed that isn't known, and never that a scratch session follows it.
  assert.equal(footNote(chat, "Claude", facts({ newChats: null, onDefault: true })), "Claude reset. New chats start from the default profile.");
  assert.equal(footNote(chat, null, facts({ scratch: true })), `Claude reset. ${SCRATCH_FOOT_NOTE}`);
});

test("only what a profile can't hold is on: the foot says why there is no Update button", () => {
  const on = (over: Partial<NonNullable<FootFacts["perChat"]>> = {}) => ({ memory: false, project: false, yours: false, ...over });
  assert.equal(perChatLine(on()), null);
  assert.equal(perChatLine(on({ memory: true })), "Memory is chosen in each chat.");
  assert.equal(perChatLine(on({ project: true })), "Project modes are chosen in each chat.");
  assert.equal(perChatLine(on({ yours: true })), "Your modes are chosen in each chat.");
  assert.equal(perChatLine(on({ memory: true, project: true })), "Memory and project modes are chosen in each chat.");
  assert.equal(perChatLine(on({ memory: true, project: true, yours: true })), "Memory, project modes, and your modes are chosen in each chat.");
  const n = { name: "Claude", mode: "normal", minorModes: [] };
  const chat = { mode: "normal", minorModes: ["memory"], strict: false };
  const facts = (over: Partial<FootFacts> = {}): FootFacts => ({ newChats: n, onDefault: true, differs: false, saved: null, perChat: on({ memory: true }), ...over });
  assert.equal(footNote(chat, null, facts()), "Memory is chosen in each chat. New chats start from Claude.");
  assert.equal(footNote(chat, null, facts({ onDefault: false, newChats: { ...n, name: "Work" } })), "Memory is chosen in each chat. New chats start from Work.");
  // With something to save the button is there, so the line isn't; nor after a press, in Create or in a scratch session.
  assert.equal(footNote(chat, "Claude", facts({ differs: true })), "New chats start in normal.");
  assert.equal(footNote(chat, null, facts({ saved: "Claude" })), "Saved. New chats start in normal.");
  assert.equal(footNote({ ...chat, mode: "create" }, null, facts()), "Create is chosen in each chat, so no profile starts in it.");
  assert.equal(footNote(chat, null, facts({ scratch: true })), SCRATCH_FOOT_NOTE);
});

test("with no default profile no line names one: each says the modes new chats start in, an existing user's and a new one's", () => {
  const people: [string, string, string[]][] = [["normal", "normal", []], ["delegate · spec", "delegate", ["spec"]], ["delegate · align · vis", "delegate", ["align", "vis"]]];
  for (const [starts, mode, minorModes] of people) {
    const chat = { mode: "normal", minorModes: ["memory"], strict: false };
    const facts = (over: Partial<FootFacts> = {}): FootFacts => ({ newChats: { name: "", mode, minorModes }, onDefault: null, differs: false, saved: null, ...over });
    const on = (over: Partial<NonNullable<FootFacts["perChat"]>>) => facts({ perChat: { memory: false, project: false, yours: false, ...over } });
    assert.equal(footNote(chat, null, facts()), `A switch here is this chat's own. New chats start in ${starts}.`);
    assert.equal(footNote(chat, null, on({ memory: true })), `Memory is chosen in each chat. New chats start in ${starts}.`);
    assert.equal(footNote(chat, null, on({ project: true })), `Project modes are chosen in each chat. New chats start in ${starts}.`);
    assert.equal(footNote(chat, null, on({ yours: true })), `Your modes are chosen in each chat. New chats start in ${starts}.`);
    assert.equal(footNote(chat, null, on({ memory: true, project: true, yours: true })), `Memory, project modes, and your modes are chosen in each chat. New chats start in ${starts}.`);
    assert.equal(footNote(chat, "Work", facts({ differs: true })), `New chats start in ${starts}.`);
    // After a press, also should this chat's profile be called off a default that isn't there.
    for (const onDefault of [null, false]) {
      assert.equal(footNote(chat, null, facts({ saved: "Work", onDefault })), `Saved. New chats start in ${starts}.`);
      assert.equal(footNote(chat, null, facts({ reset: "Claude", onDefault })), `Claude reset. New chats start in ${starts}.`);
      assert.equal(footNote(chat, null, facts({ onDefault })), `A switch here is this chat's own. New chats start in ${starts}.`);
    }
    assert.equal(footNote({ ...chat, mode: "create" }, null, facts()), "Create is chosen in each chat, so no profile starts in it.");
    assert.equal(footNote(chat, null, facts({ scratch: true })), SCRATCH_FOOT_NOTE);
  }
});

test("what new chats start in not known (an older server, or not read yet): no claim, but for a default known to be there", () => {
  const chat = { mode: "normal", minorModes: [], strict: false };
  const facts = (over: Partial<FootFacts> = {}): FootFacts => ({ newChats: null, onDefault: null, differs: false, saved: null, ...over });
  assert.equal(SWITCH_NOTE, "A switch here is this chat's own.");
  for (const f of [undefined, facts(), facts({ saved: "Claude" })]) assert.equal(footNote(chat, null, f), SWITCH_NOTE);
  assert.equal(footNote(null), SWITCH_NOTE);
  assert.equal(footNote(chat, null, facts({ reset: "Claude" })), "Claude reset.");
  for (const onDefault of [true, false]) {
    assert.equal(footNote(chat, null, facts({ onDefault })), FOOT_NOTE);
    assert.equal(footNote(chat, null, facts({ onDefault, reset: "Claude" })), "Claude reset. New chats start from the default profile.");
  }
});

test("a scratch session's foot says what scratch sessions start without, in place of what new chats start with", () => {
  assert.equal(SCRATCH_FOOT_NOTE, "Scratch sessions start without Delegate, align and spec.");
  const n = { name: "Claude", mode: "delegate", minorModes: ["align", "spec"] };
  const facts = (over: Partial<FootFacts> = {}): FootFacts => ({ newChats: n, onDefault: true, differs: false, saved: null, scratch: true, ...over });
  const chat = { mode: "normal", minorModes: ["vis"], strict: false };
  assert.equal(footNote(chat, null, facts()), SCRATCH_FOOT_NOTE);
  assert.equal(footNote(chat, null, facts({ onDefault: false })), SCRATCH_FOOT_NOTE, "never sends you to choose the default");
  assert.equal(footNote(chat, null, facts({ newChats: null })), SCRATCH_FOOT_NOTE, "an older server's listing too");
  assert.equal(footNote({ ...chat, mode: "create" }, null, facts()), SCRATCH_FOOT_NOTE, "in Create too");
  assert.equal(footNote(chat, null, facts({ scratch: false })), "A switch here is this chat's own. New chats start from Claude.", "an ordinary chat as before");
});

test("the menu hands its scratch fact to both the Update offer and the foot; the chat view gives it from the summary", () => {
  const menu = readFileSync(new URL("../components/ModeMenu.tsx", import.meta.url), "utf8");
  assert.equal(menu.match(/scratch: !!props\.control\.scratch\?\.\(\)/g)?.length, 2, "updateOffered's and footNote's");
  const view = readFileSync(new URL("../components/ChatView.tsx", import.meta.url), "utf8");
  assert.match(view, /scratch: \(\) => !!props\.summary\?\.\(\)\?\.scratch/);
});

test("what a chat that can do less can't do in Create: nothing when it can do everything", () => {
  assert.equal(createLimits({ sandboxOn: false, remote: false }), null);
  assert.match(createLimits({ sandboxOn: true, remote: false })!, /write files on this computer or reach Sova's commands/);
  assert.match(createLimits({ sandboxOn: false, remote: true })!, /project modes or cards/);
  const both = createLimits({ sandboxOn: true, remote: true })!;
  assert.ok(both.includes("sandbox On") && both.includes("remote machine"), "both reasons");
});

test("the menu's profile pick goes through menuPick, told whether the first message is sent", () => {
  const source = readFileSync(new URL("../components/ModeMenu.tsx", import.meta.url), "utf8");
  const choose = source.slice(source.indexOf("const chooseProfile ="), source.indexOf("const saveCurrent ="));
  assert.match(choose, /await menuPick\(r, !!props\.control\.beforeFirstMessage\?\.\(\), \{/);
  assert.doesNotMatch(choose.replace(/switchTo: \(id\) => switchProfile\(/, ""), /switchProfile\(/, "no switch around menuPick");
});

test("an extension's mode: its extension names the group, the state line and the approval", () => {
  const extension = { id: "kit", title: "The Kit" };
  const words = { tools: [], extension };
  const runs = { tools: [{ name: "say", description: "", command: ["sh", "./say.sh"] }], extension };
  assert.equal(projectRowState({ ...words, needsApproval: true }, false).note, "Asks before turning on: it gives the model instructions.");
  assert.equal(projectRowState({ ...runs, needsApproval: true }, false).note, "Asks before turning on: it runs 1 tool.");
  const again = "Approving it turns it on again in every chat that had it on.";
  assert.equal(projectRowState({ ...words, needsApproval: true, wasOn: true }, false).note, `Waits for your approval: it gives the model instructions. ${again}`);
  assert.equal(projectRowState({ ...runs, needsApproval: true, wasOn: true }, false).note, `Waits for your approval: it runs 1 tool. ${again}`);
  for (const on of [true, false]) {
    const changed = projectRowState({ ...runs, paused: "changed" }, on);
    assert.deepEqual([changed.kind, changed.note, changed.canToggle], ["paused", "The Kit changed. Its tools are paused until you approve it in Settings → Extensions.", on]);
  }
  assert.deepEqual(projectRowState({ ...runs, paused: "gone" }, true), { kind: "paused", note: "The Kit no longer has this mode. Turn it off to remove it.", canToggle: true });
  assert.equal(approvalLeadFor("look", "shop", words), "look comes from the extension The Kit. Turning it on gives the model its instructions in this chat. It runs nothing.");
  assert.match(approvalLeadFor("look", "shop", runs), /^look comes from the extension The Kit\. Turning it on lets the model run this tool/);
  const foot = "Approval covers this mode's whole folder, its instructions too. Approving an update of The Kit covers it too.";
  assert.equal(approvalFootFor({ id: "look", ...runs }), `${foot} If other chats had look on, this approval turns it on again there.`);
  assert.equal(approvalFootFor({ id: "look", ...runs }, true), foot, "its hooks alone: it is on already");
});

test("the menu's groups: this project's, yours, then one per extension by its title, each by id", () => {
  const minors = [
    { id: "z", extension: { id: "b", title: "Alpha" } },
    { id: "b" },
    { id: "a", extension: { id: "a", title: "Zeta" } },
    { id: "y", personal: true as const },
    { id: "a", extension: { id: "b", title: "Alpha" } },
    { id: "a" },
  ];
  assert.deepEqual(minorGroups(minors).map((g) => [g.label, g.rows.map((r) => r.id)]), [["project", ["a", "b"]], ["personal", ["y"]], [{ extension: "Alpha" }, ["a", "z"]], [{ extension: "Zeta" }, ["a"]]]);
});
