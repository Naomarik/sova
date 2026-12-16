// Run: pnpm test server/custom-board.test.ts. A throwaway agent dir holding this tree's claude-code extension and a
// throwaway Claude Code directory, signed in; ~/.pi and ~/.claude are never read or written.
//
// The Custom… board on the empty chat screen (§chat.profiles/applying): switching a tool off or on moves that tool only,
// and switching it back returns the chat to the profile it was on, whatever the page sends with the edit.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";

const REPO = resolve(import.meta.dirname, "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-custom-board-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
const cwd = join(root, "cwd");
const sessionsDir = join(agentDir, "sessions", "--tmp-board--");
for (const d of [join(agentDir, "extensions"), join(agentDir, "sova"), join(agentDir, "sessions", "live"), sessionsDir, claudeDir, cwd]) mkdirSync(d, { recursive: true });
symlinkSync(join(REPO, "pi-config", "extensions", "claude-code"), join(agentDir, "extensions", "claude-code"));
writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
const mock = (id: string) => ({ id, reasoning: true, contextWindow: 100000, maxTokens: 4000 });
writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers: { mock: { baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "mock", models: [mock("plain"), mock("night"), mock("hand")] } } }));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "mock", defaultModel: "plain" }));
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;

await import("./testing/in-process-chats");
const { acquireChat, disposeAllChats, disposeHeldChat, getModelRuntime, warmClaudeCodeProvider } = await import("./chat-manager");
const { acquireChatHandle } = await import("./chat-handle");
const { canonicalPath } = await import("./paths");
const { startOnDefault } = await import("./default-start");
const { defaultProfileFile } = await import("./default-profile");
const { addWebSession } = await import("./web-sessions");
const { markOwned } = await import("./write-guard");
const { applyProfile } = await import("./session-profile-routes");
const { lockedReason, nextBoard, normalizeCaps } = await import("../shared/profiles");
type Removable = import("../shared/profiles").Removable;
const sp = await import("../pi-config/extensions/subagents/subagent-profiles.ts");
await warmClaudeCodeProvider(await getModelRuntime(), agentDir);
after(() => disposeAllChats());

const OPUS = "claude-code-cli/claude-opus-5-5";
const half = { remove: [], grant: [], singleton: false, limits: { hops: 3, perMessage: 10, perDay: 40, targetsPerRun: 5, perPair: 6 }, overseerMayStart: true };
const own = { model: "mock/night", thinking: "high", mode: "delegate", minorModes: ["align", "spec"], subagents: "night" };
sp.writeSubagentProfiles(agentDir, { version: 1, profiles: ["claude", "night", "solo"].map((id) => sp.legacyProfile(agentDir, id, id)) });
writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [
  { ...half, ...own, id: "claude", label: "Claude", model: OPUS, thinking: "medium", subagents: "claude" },
  { ...half, ...own, id: "night", label: "Night" },
  // Has tools off and a power of its own.
  { ...half, ...own, id: "reader", label: "Reader", remove: ["shell"], grant: ["sessions.read"] },
  // Workers & teams off with every other tool on, and with Shell off.
  { ...half, ...own, id: "alone", label: "Alone", remove: ["workers"] },
  { ...half, ...own, id: "shut", label: "Shut", remove: ["shell", "workers"] },
  { ...half, id: "bare", label: "Bare" },
] }));
const computer = (c: { chosen?: string; refused?: boolean } = {}) => {
  rmSync(defaultProfileFile(), { force: true });
  if (c.chosen) writeFileSync(defaultProfileFile(), JSON.stringify({ version: 1, profile: c.chosen }));
  writeFileSync(join(agentDir, "model-policy.json"), JSON.stringify({ version: 1, disabledProviders: [], disabledModels: c.refused ? [OPUS] : [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
};

let n = 0;
async function newChat(): Promise<string> {
  const nn = String(++n).padStart(3, "0");
  const id = `0199eeee-0000-7000-8000-000000000${nn}`;
  const path = canonicalPath(join(sessionsDir, `2026-11-25T00-00-00-${nn}Z_${id}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: "2026-11-25T00:00:00.000Z", cwd })}\n`);
  markOwned(path);
  addWebSession(id);
  return path;
}
/** Everything a person sees of the chat but its tools: the profile's name, the model, the effort, the modes, the helpers. */
async function rest(path: string) {
  const chat = await acquireChat(path, true);
  return { model: chat.harness.model()?.ref, thinking: chat.harness.thinking(), modes: [chat.modeState.mode, ...chat.modeState.minorModes].join(" "), helpers: chat.subagentProfileInfo().current.id };
}
const named = async (path: string) => (await (await acquireChatHandle(path)).chatProfileState()).current.name;
const bash = async (path: string) => (await acquireChat(path, true)).harness.activeTools().includes("bash");
type Ref = { source: "user" | "library"; id: string };
const flip = async (path: string, remove: string[], grant: string[] = [], from?: Ref) => {
  const r = await applyProfile(path, { remove, grant, ...(from ? { from } : {}) });
  assert.ok(r.ok, JSON.stringify(r));
};
const pick = async (path: string, ref: { source: "user"; id: string }) => { const r = await applyProfile(path, ref); assert.ok(r.ok, JSON.stringify(r)); };

/** How a chat comes to be on a profile, its name, and the card the page names in its edits. */
const ON: Record<string, { name: string; from: Ref; make: () => Promise<string> }> = {
  "a picked profile, not the default": { name: "Night", from: { source: "user", id: "night" }, make: async () => { computer(); const p = await newChat(); assert.ok((await startOnDefault(p, cwd, false)).ok); await pick(p, { source: "user", id: "night" }); return p; } },
  "a chosen default": { name: "Night", from: { source: "user", id: "night" }, make: async () => { computer({ chosen: "night" }); const p = await newChat(); assert.ok((await startOnDefault(p, cwd, false)).ok); return p; } },
  "a default nobody chose": { name: "Claude", from: { source: "user", id: "claude" }, make: async () => { computer(); const p = await newChat(); assert.ok((await startOnDefault(p, cwd, false)).ok); return p; } },
  "a profile that sets nothing": { name: "Bare", from: { source: "user", id: "bare" }, make: async () => { computer(); const p = await newChat(); await pick(p, { source: "user", id: "bare" }); return p; } },
  "helpers picked alone": { name: "solo", from: { source: "library", id: "solo" }, make: async () => { computer(); const p = await newChat(); const r = await applyProfile(p, "library:solo"); assert.ok(r.ok, JSON.stringify(r)); return p; } },
  "a default whose model is refused": { name: "claude", from: { source: "user", id: "claude" }, make: async () => { computer({ refused: true }); const p = await newChat(); assert.equal((await startOnDefault(p, cwd, false)).ok, false); return p; } },
};
/** What a person changed by hand on the empty screen before the edit. */
const HAND: Record<string, (path: string) => Promise<unknown>> = {
  nothing: async () => {},
  "the model": async (p) => (await acquireChatHandle(p)).setModel("mock/hand"),
  "the effort": async (p) => (await acquireChatHandle(p)).setThinking("low"),
  "the modes": async (p) => (await acquireChatHandle(p)).switchMode({ mode: "normal", minorModes: ["vis"] }),
  "the helpers": async (p) => (await acquireChatHandle(p)).switchSubagentProfile("solo"),
};

test("an edit moves its tool only, and switching it back returns the chat to the profile it was on", async () => {
  for (const [on, { name, from, make }] of Object.entries(ON))
    for (const [what, change] of Object.entries(HAND))
      // The page names the card; an older one may not; a reload and the chat's process reopening come in between.
      for (const [sent, reopen] of [[from, false], [undefined, false], [from, true]] as const) {
        const when = `${on}; by hand: ${what}; ${sent ? "from sent" : "from not sent"}${reopen ? "; reopened in between" : ""}`;
        const path = await make();
        await change(path);
        const was = await rest(path);
        const wasNamed = await named(path);
        // (A chat with no profile of its own is named by its helpers, so switching them renames it.)
        if (what !== "the helpers") assert.equal(wasNamed.toLowerCase(), name.toLowerCase(), when);
        await flip(path, ["shell"], [], sent);
        assert.equal(await bash(path), false, `${when}: the shell is off`);
        assert.deepEqual(await rest(path), was, `${when}: after the edit`);
        assert.match(await named(path), /, edited$/, when);
        if (reopen) await disposeHeldChat(path, "test: reopen");
        await flip(path, [], [], sent);
        assert.equal(await bash(path), true, `${when}: the shell is back`);
        assert.deepEqual([await rest(path), await named(path)], [was, wasNamed], `${when}: after switching it back`);
      }
});

test("an edit pins the modes the chat has, so the saved ones changing later never moves them", async () => {
  const saved = join(agentDir, "mode.json");
  const path = await ON["a profile that sets nothing"]!.make();
  await flip(path, ["web"]);
  writeFileSync(saved, JSON.stringify({ version: 1, mode: "delegate", minorModes: ["spec"] }));
  try {
    await disposeHeldChat(path, "test: reopen");
    assert.equal((await rest(path)).modes, "normal");
  } finally {
    rmSync(saved);
  }
});

test("several tools off and only some back on is still Custom, made from the picked profile", async () => {
  const path = await ON["a picked profile, not the default"]!.make();
  const was = await rest(path);
  for (const remove of [["web", "timers", "shell"], ["web", "timers"], ["web", "workers"]]) {
    await flip(path, remove, [], { source: "user", id: "night" });
    assert.deepEqual([await named(path), await rest(path)], ["Night, edited", was], remove.join());
  }
  await flip(path, []);
  assert.deepEqual([await named(path), await rest(path)], ["Night", was]);
});

test("a picked profile with tools off and powers of its own: switching back means its own board, not an empty one", async () => {
  const path = await ON["a picked profile, not the default"]!.make();
  await pick(path, { source: "user", id: "reader" });
  const was = await rest(path);
  const entry = async () => { const p = (await acquireChatHandle(path)).mirror.profile?.profile; return [p?.label, p?.remove, p?.grant]; };
  const board = (await entry()) as [string, string[], string[]];
  assert.equal(board[0], "Reader");
  await flip(path, [], board[2]);
  assert.deepEqual(await entry(), ["Reader, edited", [], ["sessions.read"]], "every tool on is an edit of it");
  assert.equal(await bash(path), true);
  await flip(path, []);
  assert.deepEqual(await entry(), ["Reader, edited", [], []], "an empty board is an edit of it too, never the default");
  assert.deepEqual(await rest(path), was);
  await disposeHeldChat(path, "test: reopen");
  await flip(path, [...board[1]].reverse(), board[2]);
  assert.deepEqual([await entry(), await rest(path)], [board, was]);
});

test("Workers & teams come back with the last tool as the person last switched them, else as the profile has them", async () => {
  const entry = async (path: string) => { const p = (await acquireChatHandle(path)).mirror.profile?.profile; return [p?.label ?? "none", ...(p?.remove ?? [])].join(" "); };
  const told = async (path: string) => (await acquireChat(path, true)).profileMessage().workers;
  // Where a chat starts: five tools on and Workers off; everything on; Shell off; no profile picked.
  const starts: Record<string, () => Promise<string>> = {
    Alone: async () => { const p = await ON["a picked profile, not the default"]!.make(); await pick(p, { source: "user", id: "alone" }); return p; },
    Night: () => ON["a picked profile, not the default"]!.make(),
    Shut: async () => { const p = await ON["a picked profile, not the default"]!.make(); await pick(p, { source: "user", id: "shut" }); return p; },
    none: () => ON["helpers picked alone"]!.make(),
  };
  // Each board a page asks for in turn, and what the chat is on then. "[]" after a tool is what a page asks that knows no
  // rule (an older one); "workers" there is one that keeps them off: the answer is the same.
  type Turns = [asked: string, on: string, hand: "on" | "off" | undefined][];
  const tables: [string, string, Turns][] = [
    ["Alone", "nobody switched them", [["web", "Alone, edited workers web", undefined], ["", "Alone workers", undefined]]],
    ["Alone", "the page keeps them off", [["web workers", "Alone, edited workers web", undefined], ["workers", "Alone workers", undefined]]],
    ["Alone", "two tools", [["web shell", "Alone, edited shell workers web", undefined], ["shell", "Alone, edited shell workers", undefined], ["", "Alone workers", undefined]]],
    ["Alone", "MCP Servers takes nothing and brings nothing", [["workers mcp", "Alone, edited workers mcp", undefined], ["web mcp", "Alone, edited workers web mcp", undefined], ["mcp", "Alone, edited workers mcp", undefined], ["workers", "Alone workers", undefined]]],
    ["Alone", "switched on by hand", [["", "Alone, edited", "on"], ["web", "Alone, edited workers web", "on"], ["", "Alone, edited", "on"], ["web", "Alone, edited workers web", "on"], ["workers", "Alone, edited", "on"]]],
    ["Alone", "on, then off by hand", [["", "Alone, edited", "on"], ["workers", "Alone workers", "off"], ["web", "Alone, edited workers web", "off"], ["", "Alone workers", "off"]]],
    ["Night", "nobody switched them", [["web", "Night, edited workers web", undefined], ["", "Night", undefined]]],
    ["Night", "switched off by hand", [["workers", "Night, edited workers", "off"], ["web", "Night, edited workers web", "off"], ["", "Night, edited workers", "off"], ["", "Night", "on"]]],
    ["Shut", "they come on with Shell", [["", "Shut, edited", undefined], ["shell", "Shut shell workers", undefined], ["workers", "Shut, edited", undefined]]],
    ["Shut", "switched off by hand, also through the profile's own board", [["", "Shut, edited", undefined], ["workers", "Shut, edited workers", "off"], ["shell", "Shut shell workers", "off"], ["", "Shut, edited workers", "off"]]],
    ["none", "the board it had", [["web", "solo, edited workers web", undefined], ["", "none", undefined], ["workers", "solo, edited workers", "off"], ["web", "solo, edited workers web", "off"], ["", "solo, edited workers", "off"]]],
  ];
  for (const [on, what, turns] of tables)
    for (const reopen of [false, true]) {
      const path = await starts[on]!();
      const was = await rest(path);
      for (const [asked, want, hand] of turns) {
        await flip(path, asked ? asked.split(" ") : []);
        if (reopen) await disposeHeldChat(path, "test: reopen");
        assert.deepEqual([await entry(path), await told(path)], [want, hand], `${on}, ${what}: asked for "${asked}"${reopen ? ", reopened" : ""}`);
      }
      assert.deepEqual(await rest(path), was, `${on}, ${what}: nothing else moved`);
    }
  // Picking a card forgets the person's switch, the card it is on included.
  for (const before of [[""], ["", "workers"]]) {
    const path = await starts.Alone!();
    for (const asked of before) await flip(path, asked ? [asked] : []);
    assert.ok(await told(path));
    await pick(path, { source: "user", id: "alone" });
    assert.deepEqual([await entry(path), await told(path)], ["Alone workers", undefined]);
  }
});

test("the page and the server agree after every switch, from every board, an older page's included", () => {
  type Board = { remove: Removable[]; workers?: "on" | "off" };
  const caps = ["shell", "workers", "web", "mcp"] as const;
  const FIVE = new Set<string>(["shell", "web"]);
  const subsets = caps.reduce<Removable[][]>((all, c) => [...all, ...all.map((s) => [...s, c])], [[]]);
  let checked = 0;
  for (const profile of [null, ...subsets.map((s) => ({ remove: normalizeCaps(s, []).remove }))]) {
    const todo: Board[] = [{ remove: profile?.remove ?? [] }];
    const seen = new Set<string>();
    for (let was = todo.pop(); was; was = todo.pop()) {
      if (seen.has(JSON.stringify(was))) continue;
      seen.add(JSON.stringify(was));
      for (const cap of caps) {
        if (lockedReason(cap, was.remove)) continue;
        const left: Removable[] = was.remove.filter((r) => r !== cap);
        const asked = was.remove.includes(cap) ? left : [...was.remove, cap];
        const shown: ReturnType<typeof nextBoard> = nextBoard(was, { remove: asked, grant: [] }, profile);
        // The server gets what the page shows; an older page asks for Workers back with the last of the five.
        const older: Removable[] = was.remove.includes(cap) && FIVE.has(cap) && !left.some((r) => FIVE.has(r)) ? left.filter((r) => r !== "workers") : asked;
        const sends: Removable[][] = [shown.remove, older];
        for (const sent of sends) assert.deepEqual(nextBoard(was, { remove: sent, grant: [] }, profile), shown, `${JSON.stringify(profile)}: ${JSON.stringify(was)}, ${cap}`);
        checked++;
        todo.push({ remove: shown.remove, ...(shown.workers ? { workers: shown.workers } : {}) });
      }
    }
  }
  assert.ok(checked > 200, String(checked));
});

test("the page is told which profile an edit was made from, whole, and nothing once it is undone", async () => {
  const told = async (path: string) => { const m = (await acquireChat(path, true)).profileMessage(); return [m.profile?.custom ?? false, m.base === undefined ? "absent" : m.base && { source: m.base.source, id: m.base.id, model: m.base.model, thinking: m.base.thinking, subagents: m.base.subagents, mode: m.base.mode, minorModes: m.base.minorModes }]; };
  const picked = await ON["a picked profile, not the default"]!.make();
  assert.deepEqual(await told(picked), [false, "absent"]);
  await flip(picked, ["web"]);
  assert.deepEqual(await told(picked), [true, { source: "user", id: "night", ...own }]);
  await flip(picked, ["web", "timers"]);
  assert.deepEqual(await told(picked), [true, { source: "user", id: "night", ...own }], "the same after a second edit");
  await flip(picked, []);
  assert.deepEqual(await told(picked), [false, "absent"]);
  // On helpers alone there is no profile of its own to name.
  const alone = await ON["helpers picked alone"]!.make();
  await flip(alone, ["web"]);
  assert.deepEqual(await told(alone), [true, null]);
});

test("the page is told the helpers the chat really runs on, whatever it is on, and again when they are switched by hand", async () => {
  const told = async (path: string) => (await acquireChat(path, true)).chatProfileState().current;
  for (const [on, want] of [["a picked profile, not the default", "night"], ["a default nobody chose", "claude"], ["a profile that sets nothing", "claude"], ["helpers picked alone", "solo"], ["a default whose model is refused", "claude"]] as const) {
    const path = await ON[on]!.make();
    const before = await told(path);
    assert.equal(before.helpers, want, on);
    await flip(path, ["web"]);
    assert.equal((await told(path)).helpers, want, `${on}: after an edit`);
    await disposeHeldChat(path, "test: reopen");
    const chat = await acquireChat(path, true);
    const heard: { type: string; state?: { current: { helpers?: string } } }[] = [];
    chat.attach({ send: (m: never) => void heard.push(m) } as never);
    const last = () => heard.filter((m) => m.type === "chat_profile").at(-1)?.state?.current.helpers;
    assert.equal(last(), want, `${on}: a page that opens it`);
    const sent = heard.length;
    await (await acquireChatHandle(path)).switchSubagentProfile("solo");
    assert.equal(last(), "solo", `${on}: switched by hand`);
    if (want !== "solo") assert.ok(heard.length > sent, "sent at once, with no reopen");
    await flip(path, []);
    assert.deepEqual([(await told(path)).helpers, (await told(path)).libraryId === undefined], ["solo", !!before.libraryId === false], `${on}: undone; libraryId still only on helpers alone`);
  }
});

test("a card picked after an edit applies as after the profile the edit was made from", async () => {
  for (const edited of [false, true]) {
    const path = await ON["a picked profile, not the default"]!.make();
    if (edited) await flip(path, ["web"]);
    await pick(path, { source: "user", id: "bare" });
    const now = await rest(path);
    assert.deepEqual([now.model, now.modes, now.helpers], ["mock/plain", "normal", "claude"], `edited before: ${edited}`);
  }
  // A default refused whole gave only its modes: those go back too.
  const path = await ON["a default whose model is refused"]!.make();
  await flip(path, ["web"]);
  await flip(path, []);
  await pick(path, { source: "user", id: "bare" });
  assert.equal((await rest(path)).modes, "normal");
});

test("an explicit pick of no profile, from an older page, is still this computer's default, after an edit too", async () => {
  const path = await ON["a picked profile, not the default"]!.make();
  await flip(path, ["web"]);
  const r = await applyProfile(path, null);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual([await named(path), (await rest(path)).model], ["Claude", OPUS]);
});
