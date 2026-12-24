// The command palette's model (§app/command-palette): its rows, tabs, filter and groups, the active
// row (nothing acts unless chosen), and each row's own menu.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  actionRows,
  activeAfter,
  BESIDE_REASON,
  besideOf,
  commandActs,
  cycleTab,
  enterTarget,
  escapeStep,
  filterRows,
  focusAfterClose,
  flatRows,
  keepRows,
  keyboardSetRows,
  moreLine,
  moveActive,
  NO_ROW,
  focusOnOpen,
  PALETTE_TABS,
  paletteGroups,
  projectActs,
  projectRows,
  REASON,
  sameRows,
  sessionActs,
  sessionDesc,
  sessionRows,
  tabArrow,
  viewRows,
  type ActionFacts,
  type PaletteChat,
  type PaletteRow,
  type PaletteSession,
} from "./palette";
import { CHAT_REASON } from "../commands/chat-acts";

const chat: PaletteChat = { off: null, composer: true, hideTools: false, hideThinking: false, playbooks: true, archive: null, rename: null, model: true, project: null, reply: null };
const facts = (c: Partial<PaletteChat> | null = {}, unfolded = true): ActionFacts => ({ chat: c ? { ...chat, ...c } : null, unfolded });

const session = (n: number, more: Partial<PaletteSession> = {}): PaletteSession => ({
  path: `/s/${n}.jsonl`,
  title: `Chat ${n}`,
  cwd: `/home/u/work/repo${n}`,
  lastActiveAt: new Date(2026, 0, 1, 0, n).toISOString(),
  ...more,
});

// ---- rows ----

test("a session row: its title, then its project (else its folder), its active branch, and 'this chat'", () => {
  const s = session(1, { project: { projectName: "sova" }, branches: [{ branch: "old", status: "merged" }, { branch: "feat/kb", status: "active" }] });
  assert.equal(sessionDesc(s, null), "sova · feat/kb");
  assert.equal(sessionDesc(s, s.path), "sova · feat/kb · this chat");
  assert.equal(sessionDesc(session(2), null), "repo2");
  const quiet = [session(4, { checkChat: { extension: "x" } }), session(5, { queueChat: { role: "reviewer" } })];
  const rows = sessionRows([s, session(2, { archived: true }), ...quiet, session(3)], null);
  assert.deepEqual(rows.map((r) => [r.key, r.label]), [["s:/s/1.jsonl", "Chat 1"], ["s:/s/3.jsonl", "Chat 3"]]); // archived, check and merge queue chats left out, order kept
});

test("projects: archived ones left out; a placed one says its organization", () => {
  const rows = projectRows([
    { id: "prj_a", name: "sova", space: { kind: "own" } },
    { id: "prj_b", name: "old", archived: { at: "x" }, space: { kind: "own" } },
    { id: "prj_c", name: "dataico", space: { kind: "org", orgName: "Acme" } },
  ]);
  assert.deepEqual(rows.map((r) => [r.id, r.label, r.desc]), [["prj_a", "sova", undefined], ["prj_c", "dataico", "Acme"]]);
});

test("views: the pages, Settings and each tab, each extension; Session details' tabs only with a chat open, keyed Alt+1..8", () => {
  const settingsTabs = [{ id: "general", label: "General" }, { id: "keyboard", label: "Keyboard" }];
  const detailsTabs = Array.from({ length: 9 }, (_, i) => ({ id: `t${i}`, label: `T${i}` }));
  const extensions = [{ id: "notes", title: "Notes" }];
  const closed = viewRows({ settingsTabs, detailsTabs, chatOpen: false, extensions });
  assert.deepEqual(
    closed.map((r) => [r.id, r.label, r.keyId]),
    [
      ["overview", "Overview", "go.overview"],
      ["projects", "Projects", "go.projects"],
      ["orgs", "Organizations", "go.orgs"],
      ["usage", "Usage", "go.usage"],
      ["agents", "Agents", "go.agents"],
      ["overseer", "Overseer", "overseer.open"],
      ["shares", "Shares", "go.shares"],
      ["mesh", "Mesh", "go.mesh"],
      ["settings", "Settings", "settings.open"],
      ["settings:general", "Settings → General", "settings-tab.general"],
      ["settings:keyboard", "Settings → Keyboard", "settings-tab.keyboard"],
      ["ext:notes", "Notes", undefined],
    ],
  );
  assert.equal(viewRows({ settingsTabs, detailsTabs, chatOpen: false }).some((r) => r.id.startsWith("ext:")), false, "no extensions, no rows");
  const open = viewRows({ settingsTabs, detailsTabs, chatOpen: true });
  const details = open.filter((r) => r.id.startsWith("details:"));
  assert.equal(details.length, 9);
  assert.deepEqual(details.map((r) => r.keyId), ["details.tab1", "details.tab2", "details.tab3", "details.tab4", "details.tab5", "details.tab6", "details.tab7", "details.tab8", undefined]);
  // "keys" finds the Keyboard tab by its search words
  assert.deepEqual(filterRows(open, "keys").map((r) => r.id), ["settings:keyboard"]);
});

test("actions: the brief's list in order, the '+' rows folded in, each with its key's row", () => {
  const rows = actionRows(facts());
  assert.deepEqual(rows.map((r) => r.label), [
    "New session",
    "Session details",
    "Jump to the message box",
    "Archive this session",
    "Rename this session",
    "Copy the last reply",
    "Open this chat's project",
    "Switch model",
    "Toggle sessions pane",
    "Hide tool calls",
    "Hide thinking",
    "Attach images",
    "Playbooks",
    "Back",
    "Forward",
    "Keyboard shortcuts",
    "Edit keys",
    "Switch keyboard set…",
  ]);
  assert.ok(rows.every((r) => r.disabled === null));
  const key = (id: string) => rows.find((r) => r.id === id)?.keyId;
  assert.equal(key("new-session"), "session.new");
  assert.equal(key("details"), "details.toggle");
  assert.equal(key("archive"), "session.archive");
  assert.equal(key("model"), "model.picker");
  assert.equal(key("sidebar"), "sidebar.toggle");
  assert.equal(key("shortcuts"), "shortcuts.open");
  // The rows with no default key show none until the person gives them one (commands/keys `keyHint`).
  assert.deepEqual(
    ["focus", "rename", "copy-reply", "project", "hide-tools", "hide-thinking", "attach", "playbooks", "back", "forward"].map(key),
    ["chat.focus", "session.rename", "chat.copy-reply", "chat.project", "chat.hide-tools", "chat.hide-thinking", "chat.attach", "chat.playbooks", "nav.back", "nav.forward"],
  );
});

test("the hide rows say what a pick will do, each flipping on its own", () => {
  const labels = (c: Partial<PaletteChat>) => actionRows(facts(c)).filter((r) => r.id.startsWith("hide-")).map((r) => r.label);
  assert.deepEqual(labels({ hideTools: true }), ["Show tool calls", "Hide thinking"]);
  assert.deepEqual(labels({ hideThinking: true }), ["Hide tool calls", "Show thinking"]);
});

test("disabled: every row that needs a chat says so without one; the others always act", () => {
  const why = (f: ActionFacts) => Object.fromEntries(actionRows(f).map((r) => [r.id, r.disabled]));
  const none = why(facts(null));
  const needChat = ["details", "focus", "archive", "rename", "copy-reply", "project", "model", "hide-tools", "hide-thinking", "attach", "playbooks"];
  const always = ["new-session", "sidebar", "back", "forward", "shortcuts", "edit-keys", "keyboard-set"];
  assert.deepEqual([...needChat, ...always].sort(), Object.keys(none).sort(), "every action is in one list");
  for (const id of needChat) assert.equal(none[id], REASON.noChat, id);
  for (const id of always) assert.equal(none[id], null, id);
});

test("disabled: the chat's own reasons, the composer's for attach and playbooks, never for hiding", () => {
  const off = "This session is open in a terminal, so Sova won't write to it.";
  const why = (c: Partial<PaletteChat>, unfolded = true) => Object.fromEntries(actionRows(facts(c, unfolded)).map((r) => [r.id, r.disabled]));
  const w = why({ off, playbooks: false, archive: "Can't archive: busy.", rename: "Sova names it.", model: false });
  assert.deepEqual([w.attach, w.playbooks, w["hide-tools"], w["hide-thinking"]], [off, off, null, null]);
  assert.deepEqual([w.archive, w.rename, w.model], ["Can't archive: busy.", "Sova names it.", REASON.noModel]);
  assert.equal(why({ playbooks: false }).playbooks, REASON.noPlaybooks);
  assert.equal(why({ composer: false }).attach, REASON.noComposer);
  assert.equal(why({ composer: false }).focus, REASON.noComposer);
  assert.equal(why({ off }).focus, null, "a read-only box still takes the caret");
  assert.equal(why({ reply: CHAT_REASON.noReply })["copy-reply"], CHAT_REASON.noReply);
  assert.equal(why({ project: CHAT_REASON.noProject }).project, CHAT_REASON.noProject);
  assert.equal(why({}, false).sidebar, REASON.narrow);
});

test("keyboard sets: each set a row, the active one checked", () => {
  const rows = keyboardSetRows([{ id: "d", name: "Default" }, { id: "v", name: "Vim-ish" }], "v");
  assert.deepEqual(rows.map((r) => [r.label, !!r.checked]), [["Default", false], ["Vim-ish", true]]);
});

// ---- tabs ----

test("← → cycle the five tabs, wrapping", () => {
  assert.deepEqual([...PALETTE_TABS], ["all", "sessions", "projects", "views", "actions"]);
  assert.equal(cycleTab("all", 1), "sessions");
  assert.equal(cycleTab("actions", 1), "all");
  assert.equal(cycleTab("all", -1), "actions");
});

test("tab arrows: Alt or Ctrl changes tab wherever the caret is; a plain arrow only at that edge with nothing selected; ⌘ and Shift never", () => {
  // Every caret place in "abc", a selection among them, both arrows, every set of modifiers.
  const carets = [
    { start: 0, end: 0, length: 3 },
    { start: 1, end: 1, length: 3 },
    { start: 3, end: 3, length: 3 },
    { start: 0, end: 3, length: 3 },
    { start: 0, end: 0, length: 0 },
  ];
  for (const caret of carets)
    for (const key of ["ArrowLeft", "ArrowRight"] as const)
      for (let m = 0; m < 16; m++) {
        const mods = { alt: !!(m & 1), ctrl: !!(m & 2), meta: !!(m & 4), shift: !!(m & 8) };
        const dir = key === "ArrowRight" ? 1 : -1;
        const atEdge = caret.start === caret.end && (key === "ArrowRight" ? caret.end === caret.length : caret.start === 0);
        const want = mods.meta || mods.shift ? null : mods.alt || mods.ctrl ? dir : atEdge ? dir : null;
        assert.equal(tabArrow(key, caret, mods), want, `${key} ${JSON.stringify(caret)} ${JSON.stringify(mods)}`);
      }
  assert.equal(tabArrow("ArrowDown", { start: 3, end: 3, length: 3 }), null);
  assert.equal(tabArrow("ArrowDown", { start: 3, end: 3, length: 3 }, { alt: true }), null);
});

// ---- filter and groups ----

const all = (): PaletteRow[] => [
  ...sessionRows([session(1, { title: "Kanagawa theme" }), session(5, { title: "Keyboard-driven Sova" }), session(3, { title: "Merge queue retry" })], null),
  ...projectRows([{ id: "prj_s", name: "sova", space: { kind: "own" } }]),
  ...viewRows({ settingsTabs: [{ id: "models", label: "Models" }], detailsTabs: [], chatOpen: false }),
  ...actionRows(facts()),
];

test("empty search on All: Recent (newest sessions first) then the common Actions", () => {
  const groups = paletteGroups(all(), "all", "  ", { recent: 2, perGroup: 6, perTab: 100 });
  assert.deepEqual(groups.map((g) => g.label), ["Recent", "Actions"]);
  assert.deepEqual(groups[0]!.rows.map((r) => r.label), ["Keyboard-driven Sova", "Merge queue retry"]);
  assert.deepEqual(groups[1]!.rows.map((r) => r.label), ["New session", "Session details", "Switch model", "Keyboard shortcuts"]);
});

test("a search groups the matches by kind, sessions first, best match first in each", () => {
  const groups = paletteGroups(all(), "all", "s");
  assert.deepEqual(groups.map((g) => g.label), ["Sessions", "Projects", "Views", "Actions"]);
  const k = paletteGroups(all(), "all", "keyboard");
  assert.deepEqual(k.map((g) => [g.label, g.rows.map((r) => r.label)]), [
    ["Sessions", ["Keyboard-driven Sova"]],
    // "Edit keys" matches only by its search words, so it comes after both labels that say it
    ["Actions", ["Keyboard shortcuts", "Switch keyboard set…", "Edit keys"]],
  ]);
});

test("All caps each group and counts the rest, which its own tab shows", () => {
  const many = sessionRows(Array.from({ length: 9 }, (_, i) => session(i, { title: `Fix ${i}` })), null);
  const [g] = paletteGroups(many, "all", "fix", { recent: 5, perGroup: 6, perTab: 8 });
  assert.equal(g!.rows.length, 6);
  assert.equal(g!.more, 3);
  assert.equal(moreLine(g!, "all"), "3 more in Sessions");
  const tab = paletteGroups(many, "sessions", "fix");
  assert.equal(tab[0]!.rows.length, 9);
  assert.equal(moreLine(tab[0]!, "sessions"), null);
  // a kind's own tab draws its first ones and says a search finds the rest
  const long = paletteGroups(many, "sessions", "", { recent: 5, perGroup: 6, perTab: 8 });
  assert.equal(long[0]!.rows.length, 8);
  assert.equal(moreLine(long[0]!, "sessions"), "1 more. Type to find them.");
});

test("a kind's tab lists only that kind: all of it with no search, its matches with one", () => {
  assert.deepEqual(paletteGroups(all(), "sessions", "").map((g) => [g.label, g.rows.length]), [["Sessions", 3]]);
  assert.deepEqual(paletteGroups(all(), "projects", "").flatMap((g) => g.rows.map((r) => r.label)), ["sova"]);
  assert.deepEqual(paletteGroups(all(), "views", "models").flatMap((g) => g.rows.map((r) => r.label)), ["Settings → Models"]);
  assert.deepEqual(paletteGroups(all(), "projects", "zzz"), []);
});

test("filter: the label's start beats a word's start beats a word inside it beats the second words", () => {
  const rows: PaletteRow[] = [
    { key: "a", kind: "action", id: "a", label: "Attach images", disabled: null },
    { key: "b", kind: "action", id: "b", label: "Hide tool calls", disabled: null },
    { key: "c", kind: "action", id: "c", label: "Too late", disabled: null },
    { key: "d", kind: "session", id: "d", label: "Other", desc: "tools · main", disabled: null },
  ];
  assert.deepEqual(filterRows(rows, "too").map((r) => r.key), ["c", "b", "d"]);
  assert.deepEqual(filterRows(rows, "t").map((r) => r.key), ["c", "b", "a", "d"]);
  assert.deepEqual(filterRows(rows, "  ATT ").map((r) => r.key), ["a"]);
  assert.deepEqual(filterRows(rows, "undo"), []);
  assert.equal(filterRows(rows, "   ").length, 4);
});

// ---- the active row ----

test("nothing is active with an empty search; Enter with none, or on a disabled row, acts on nothing", () => {
  const rows = flatRows(paletteGroups(all(), "all", ""));
  assert.equal(activeAfter(rows, ""), NO_ROW);
  assert.equal(enterTarget(rows, NO_ROW), null);
  assert.equal(enterTarget([], 0), null);
  const blocked = actionRows(facts(null));
  assert.equal(enterTarget(blocked, 1), null); // Session details, no chat
});

test("typing makes the first row that can act the active one", () => {
  const rows = actionRows(facts(null)).filter((r) => r.id === "details" || r.id === "new-session").reverse();
  assert.equal(rows[0]!.disabled, REASON.noChat);
  assert.equal(activeAfter(rows, "s"), 1);
  assert.equal(activeAfter(rows.slice(0, 1), "s"), NO_ROW);
});

test("a rebuild keeps every row that didn't change as the object it was, and a rebuild that changed nothing is the same list", () => {
  const kept = new Map<string, PaletteRow>();
  const first = keepRows(kept, all());
  const again = keepRows(kept, all());
  assert.ok(again.every((r, i) => r === first[i]));
  assert.ok(sameRows(first, again), "nothing to redraw");
  // One session renamed, one action's reason changed: only those two rows are new objects.
  const rows = all().map((r) => (r.key === "s:/s/5.jsonl" ? { ...r, label: "Renamed" } : r.key === "a:archive" ? { ...r, disabled: "Turn active" } : r));
  const changed = keepRows(kept, rows);
  assert.deepEqual(changed.filter((r, i) => r !== again[i]).map((r) => r.key), ["s:/s/5.jsonl", "a:archive"]);
  assert.equal(sameRows(again, changed), false);
  // Reordered (a session moving up in Recent): the same objects, in the new order.
  const moved = keepRows(kept, [...changed].reverse());
  assert.ok(moved.every((r) => changed.includes(r)));
  assert.equal(sameRows(changed, moved), false);
});

test("on opening, the search field takes focus; a phone's dialog does instead; opened on a rename, with no field drawn, nothing does here", () => {
  // Stand-ins for the elements CommandPalette's onMount hands over; each records the focus it got.
  const focused: string[] = [];
  const el = (name: string) => ({ focus: () => void focused.push(name) });
  const dialog = el("dialog");
  const field = el("field");
  const cases: [phone: boolean, field: { focus(): void } | undefined, expect: string[]][] = [
    [false, field, ["field"]],
    [true, field, ["dialog"]],
    [false, undefined, []], // the rename key's opening: no search field, no throw; its title field focuses itself
    [true, undefined, ["dialog"]],
  ];
  for (const [phone, f, expect] of cases) {
    focused.length = 0;
    assert.doesNotThrow(() => focusOnOpen(phone, dialog, f));
    assert.deepEqual(focused, expect, `phone=${phone} field=${!!f}`);
  }
});

test("arrows: from none ↓ is the first and ↑ the last, both wrap", () => {
  assert.equal(moveActive(NO_ROW, 4, 1), 0);
  assert.equal(moveActive(NO_ROW, 4, -1), 3);
  assert.equal(moveActive(3, 4, 1), 0);
  assert.equal(moveActive(0, 4, -1), 3);
  assert.equal(moveActive(NO_ROW, 0, 1), NO_ROW);
});

// ---- a row's menu ----

const groups = { name: (id: string) => (id === "g1" ? "Release work" : null), href: (id: string, path: string) => `#/g/${id}/${path}` };

test("open beside: only within this chat's group; otherwise refused with the way to get there", () => {
  const here = { path: "/a", groupId: "g1" };
  assert.deepEqual(besideOf(here, { path: "/b", groupId: "g1" }, groups), { href: "#/g/g1//b" });
  assert.deepEqual(besideOf(null, { path: "/b" }, groups), { refused: BESIDE_REASON.noChat });
  assert.deepEqual(besideOf(here, { path: "/a", groupId: "g1" }, groups), { refused: BESIDE_REASON.self });
  assert.deepEqual(besideOf({ path: "/a" }, { path: "/b", groupId: "g1" }, groups), { refused: BESIDE_REASON.notInGroup });
  assert.deepEqual(besideOf(here, { path: "/b" }, groups), { refused: BESIDE_REASON.otherGroup("Release work") });
  assert.deepEqual(besideOf(here, { path: "/b", groupId: "g2" }, groups), { refused: BESIDE_REASON.otherGroup("Release work") });
  // No group takes a scratch session, so it is never told to move there.
  assert.deepEqual(besideOf(here, { path: "/b", scratch: true }, groups), { refused: "It can't go in Release work, this chat's group: scratch sessions stay in Scratch." });
});

test("a session's menu: Open, Open beside this chat, Session details, Rename…, Archive, each with its reason", () => {
  const acts = sessionActs({ beside: { refused: "no" }, rename: null, archive: "busy" });
  assert.deepEqual(acts.map((a) => [a.label, a.disabled]), [["Open", null], ["Open beside this chat", "no"], ["Session details", null], ["Rename…", null], ["Archive", "busy"]]);
  assert.equal(sessionActs({ beside: { href: "#/g/x" }, rename: null, archive: null })[1]!.disabled, null);
});

test("a project's menu: Open, New session in it; a command's: Run, and Change key… only for a rebindable key", () => {
  assert.deepEqual(projectActs("sova").map((a) => a.label), ["Open", "New session in sova"]);
  const rebindable = (id: string) => id !== "compose.type";
  assert.deepEqual(commandActs({ disabled: null, keyId: "session.new" }, rebindable).map((a) => a.label), ["Run", "Change key…"]);
  assert.deepEqual(commandActs({ disabled: null }, rebindable).map((a) => a.label), ["Run"]);
  assert.deepEqual(commandActs({ disabled: "x", keyId: "compose.type" }, rebindable).map((a) => [a.label, a.disabled]), [["Run", "x"]]);
});

test("Esc closes the innermost thing only: the row menu, then a rename or the keyboard sets, then the palette", () => {
  for (const mode of ["list", "rename", "sets"] as const)
    for (const openedOnRename of [false, true]) {
      assert.equal(escapeStep({ menu: true, mode, openedOnRename }), "close-menu", `${mode} ${openedOnRename}`);
      const want = mode === "list" || (mode === "rename" && openedOnRename) ? "close" : "back";
      assert.equal(escapeStep({ menu: false, mode, openedOnRename }), want, `${mode} ${openedOnRename}`);
    }
});

test("closed over a dialog, focus goes back into it: to what had it there, else the dialog; with none, to what had it", () => {
  type El = { name: string; isConnected: boolean; inside: string[]; contains(o: El): boolean };
  const el = (name: string, isConnected = true, inside: string[] = []): El => ({ name, isConnected, inside, contains: (o) => o.name === name || inside.includes(o.name) });
  const field = el("settings-field");
  const gone = el("removed", false);
  const pageButton = el("page-button");
  const settings = el("settings", true, ["settings-field"]);
  const cases: [El | null, El | null, string | null][] = [
    [field, settings, "settings-field"], // Ctrl/⌘+K from a Settings field: back to it
    [pageButton, settings, "settings"], // what had focus is outside the dialog: the dialog, never the page behind it
    [gone, settings, "settings"], // it left the page meanwhile
    [null, settings, "settings"], // nothing had focus
    [pageButton, null, "page-button"], // no dialog under it
    [gone, null, null],
    [null, null, null],
  ];
  for (const [trigger, top, want] of cases) assert.equal(focusAfterClose(trigger, top)?.name ?? null, want, `${trigger?.name} under ${top?.name}`);
});
