// Run: npx tsx --test server/session-profiles-runtime.test.ts (or pnpm test). Uses a throwaway
// PI_CODING_AGENT_DIR in the OS temp dir; ~/.pi is never read or written.
//
// Session profiles in real runtimes (§chat.profiles/enforcement, /applying, /singleton,
// /session-tools, /limits, /delivery): runs are real SDK runs up to the model call, and only the
// model is a stub (the test dir has no credentials), as in overseer-runtime.test.ts.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { after, describe, test } from "node:test";
import type { ChatServerMessage, SessionSummary } from "../shared/protocol";
import { piSession } from "./harness/pi/testing/handle";

const agentDir = realpathSync(mkdtempSync(join(tmpdir(), "sova-profiles-runtime-")));
process.on("exit", () => rmSync(agentDir, { recursive: true, force: true }));
process.env.PI_CODING_AGENT_DIR = agentDir;
// Stand-ins for the subagents extension's tools and others (the removals must take them; link_send is no
// capability's, so no removal takes it), and Sova's
// mode engine (in every chat, no settings entry), so strict mode really rewrites the active tools.
mkdirSync(join(agentDir, "extensions"), { recursive: true });
writeFileSync(
  join(agentDir, "extensions", "fake-tools.ts"),
  `export default function (pi) {
  const reg = (name) => pi.registerTool({ name, label: name, description: name, parameters: { type: "object", properties: {}, additionalProperties: true }, execute: async () => ({ content: [{ type: "text", text: name }], details: {} }) });
  for (const n of ["agent_spawn", "agent_list", "team_create", "link_send", "web_search", "web_fetch", "wake_nudge", "worktree"]) reg(n);
  // An extension that later re-registers and re-activates bash, as the sandbox does.
  pi.on("session_start", () => {
    pi.registerTool({ name: "bash", label: "bash", description: "sandboxed bash", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [{ type: "text", text: "ran" }], details: {} }) });
    pi.setActiveTools([...pi.getActiveTools(), "bash", "edit", "write", "agent_spawn"]);
  });
}
`,
);
writeFileSync(
  join(agentDir, "settings.json"),
  JSON.stringify({ retry: { baseDelayMs: 1 } }),
);
const sessionsDir = join(agentDir, "sessions", "--tmp-profiles--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(agentDir, "cwd");
mkdirSync(cwd, { recursive: true });

await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { acquireChat, disposeAllChats, disposeHeldChat, heldChat, setWorkerSpec } = await import("./chat-manager");
const { canonicalPath } = await import("./paths");
const { archiveSession, getSessionSummary } = await import("./sessions-index");
const { normalizeEntries } = await import("./transcript");
const { readActiveBranch } = await import("./harness/pi/reader");
const { applyProfile } = await import("./session-profile-routes");
const { sessionActionsFile } = await import("./session-powers");
const { parseProfile, PROFILE_ENTRY, SESSION_SENT_ENTRY } = await import("../shared/profiles");
const { findProfile } = await import("./profile-sources");
const { approve } = await import("./profile-trust");
const { overseerTools, TurnLimits } = await import("./overseer-tools");
const { DEFAULT_CAPS } = await import("./overseer-store");
const { addWebSession } = await import("./web-sessions");
const { markOwned } = await import("./write-guard");

after(async () => {
  await disposeAllChats();
});

/** The project fixtures (§chat.profiles/projects): `cwd` is a plain folder, so its own project. Its
    One at a time captain reads, messages and sees all, and the Overseer may start it once approved.
    Its mini overseer reads and messages sessions in its project, can't edit, and the Overseer may start it.
    Its read-only reviewer reads sessions, has no shell, edits or workers, and the Overseer may start it. */
const CAPTAIN = { id: "captain", label: "Release captain", icon: "branch", remove: ["workers", "web"], grant: ["sessions.read", "sessions.message", "sessions.all"], singleton: true, overseerMayStart: true };
mkdirSync(join(cwd, ".sova", "profiles"), { recursive: true });
const MINI = { id: "mini-overseer", label: "Mini overseer", icon: "network", remove: ["edit", "workers"], grant: ["sessions.read", "sessions.message"], overseerMayStart: true };
const REVIEWER = { id: "reviewer", label: "Read-only reviewer", icon: "eye", remove: ["shell", "edit", "workers"], grant: ["sessions.read"], overseerMayStart: true };
const FIXTURES: Record<string, object> = { captain: CAPTAIN, "mini-overseer": MINI, reviewer: REVIEWER };
for (const f of Object.values(FIXTURES) as (typeof MINI)[]) {
  writeFileSync(join(cwd, ".sova", "profiles", `${f.id}.json`), JSON.stringify(f));
  approve((await findProfile({ source: "project", id: f.id }, cwd))!, { grant: f.grant as never, overseerMayStart: true });
}
/** A project fixture's snapshot. */
const profile = (id: string) => ({ ...(parseProfile(FIXTURES[id]) as object), source: "project", project: cwd, projectName: "cwd" });
const CAPTAIN_PICK = { source: "project" as const, id: "captain" };
let n = 0;
/** A web session file: its header, and a profile entry when given. */
function makeSession(p?: unknown, where = cwd, talked = false): string {
  const id = `0199aaaa-0000-7000-8000-${String(++n).padStart(12, "0")}`;
  const path = canonicalPath(join(sessionsDir, `2026-09-30T00-00-${String(n).padStart(2, "0")}-000Z_${id}.jsonl`));
  const lines: unknown[] = [{ type: "session", version: 3, id, timestamp: "2026-09-30T00:00:00.000Z", cwd: where }];
  if (p !== undefined) lines.push({ type: "custom", id: `p${n}`, parentId: null, timestamp: "2026-09-30T00:00:00.100Z", customType: PROFILE_ENTRY, data: { v: 1, profile: p } });
  // A session the list shows (an empty one is never listed): one exchange.
  if (talked) {
    const parent = p !== undefined ? `p${n}` : null;
    lines.push({ type: "message", id: `u${n}`, parentId: parent, timestamp: "2026-09-30T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: `task ${n}` }], timestamp: 0 } });
    lines.push({
      type: "message", id: `a${n}`, parentId: `u${n}`, timestamp: "2026-09-30T00:00:02.000Z",
      message: { role: "assistant", content: [{ type: "text", text: "done" }], provider: "stub", model: "stub", api: "stub", stopReason: "stop", timestamp: 0, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } },
    });
  }
  writeFileSync(path, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  markOwned(path);
  addWebSession(id);
  return path;
}
const idOfPath = (path: string) => JSON.parse(readFileSync(path, "utf8").split("\n")[0]!).id as string;
const entries = (path: string) =>
  readFileSync(path, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));

type Chat = Awaited<ReturnType<typeof acquireChat>>;
const TEST_MODEL = {
  id: "stub", name: "stub", api: "stub", provider: "stub", baseUrl: "http://127.0.0.1:9", reasoning: false, input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 100_000, maxTokens: 1000,
};
type StubReply = { toolCall: { name: string; arguments: Record<string, unknown> } } | void;
/** Per session id: its model calls, in order (a hook may hold the reply back). */
const calls = new Map<string, Array<() => Promise<StubReply> | StubReply>>();
/** Let a runtime run without credentials: auth passes, and the model is a stub. */
function fakeRuns(chat: Chat): void {
  const session = piSession(chat) as unknown as {
    _modelRuntime: { hasConfiguredAuth(p: string): boolean };
    agent: { state: { model: unknown }; getApiKey: unknown; streamFunction: unknown };
    sessionManager: { getSessionId(): string };
  };
  const sid = session.sessionManager.getSessionId();
  session._modelRuntime.hasConfiguredAuth = () => true;
  session.agent.state.model = TEST_MODEL;
  session.agent.getApiKey = async () => "stub";
  session.agent.streamFunction = async () => {
    const reply = (await calls.get(sid)?.shift()?.()) ?? undefined;
    const call = reply?.toolCall;
    const message = {
      role: "assistant", api: "stub", provider: "stub", model: "stub", timestamp: Date.now(),
      content: call ? [{ type: "toolCall", id: `tc-${Date.now()}-${Math.random()}`, name: call.name, arguments: call.arguments }] : [{ type: "text", text: "ok" }],
      stopReason: call ? "toolUse" : "stop",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    return { async *[Symbol.asyncIterator]() { yield { type: "done", reason: call ? "toolUse" : "stop", message }; }, result: async () => message };
  };
}
async function until(cond: () => boolean, ms = 30_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}
const sink = () => {
  const got: ChatServerMessage[] = [];
  return { got, client: { send: (m: ChatServerMessage) => void got.push(m) } };
};
const send = (target: string, text: string, extra: Record<string, unknown> = {}) => ({ toolCall: { name: "session_send", arguments: { session: target, text, ...extra } } });
const auditLines = () => {
  try {
    return readFileSync(sessionActionsFile(), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

describe("removals hold in the runtime (excludeTools)", () => {
  test("a Read-only reviewer has no shell, edits or workers, even after strict mode and a re-registration", async () => {
    const path = makeSession(profile("reviewer"));
    const chat = await acquireChat(path, true);
    const active = () => piSession(chat).getActiveToolNames();
    for (const t of ["bash", "edit", "write", "agent_spawn", "agent_list", "team_create"]) assert.ok(!active().includes(t), `${t} must be gone`);
    for (const t of ["read", "session_list", "session_detail", "session_read"]) assert.ok(active().includes(t), `${t} must be there`);
    assert.ok(!active().includes("session_send"), "reading does not grant sending");
    // Strict delegate hides edit/write and restores its snapshot on the way out: nothing comes back.
    const cmd = piSession(chat).extensionRunner.getCommand("mode")!;
    const ctx = piSession(chat).extensionRunner.createCommandContext();
    await cmd.handler("delegate", ctx);
    await cmd.handler("strict on", ctx);
    await cmd.handler("strict off", ctx);
    await cmd.handler("normal", ctx);
    piSession(chat).setActiveToolsByName(["read", "bash", "edit", "agent_spawn"]);
    for (const t of ["bash", "edit", "write", "agent_spawn"]) assert.ok(!active().includes(t), `${t} came back`);
    assert.ok(!piSession(chat).getAllTools().some((t) => t.name === "bash"), "not even in the registry");
  });

  test("the shipped Merge reviewer reads and searches only: of pi's built-in tools exactly read, grep, find and ls", async () => {
    const raw = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../profiles/system/merge-reviewer.json"), "utf8"));
    const chat = await acquireChat(makeSession({ ...(parseProfile(raw) as object), source: "sova" }), true);
    const builtins = ["read", "bash", "powershell", "edit", "write", "grep", "find", "ls"];
    const active = () => piSession(chat).getActiveToolNames();
    assert.deepEqual(active().filter((t) => builtins.includes(t)).sort(), ["find", "grep", "ls", "read"]);
    for (const t of ["bash", "edit", "write", "background_job"]) assert.ok(!active().includes(t), `${t} must be gone`);
    assert.ok(!piSession(chat).getAllTools().some((t) => t.name === "bash" || t.name === "edit" || t.name === "write"), "not even in the registry");
    // The Read-only reviewer fixture removes the shell too: it searches as well.
    const ro = await acquireChat(makeSession(profile("reviewer")), true);
    for (const t of ["grep", "find", "ls"]) assert.ok(piSession(ro).getActiveToolNames().includes(t), t);
  });

  test("the reviewer's two other profiles: with a shell has bash and no edit tools; the fixer has both; neither has workers, web or worktrees", async () => {
    const open = async (id: string) => {
      const raw = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), `../profiles/system/${id}.json`), "utf8"));
      return piSession(await acquireChat(makeSession({ ...(parseProfile(raw) as object), source: "sova" }), true)).getActiveToolNames();
    };
    const shell = await open("merge-reviewer-shell");
    const fix = await open("merge-reviewer-fix");
    assert.ok(shell.includes("bash"), "shell: bash");
    for (const t of ["edit", "write"]) assert.ok(!shell.includes(t), `shell: no ${t}`);
    for (const t of ["bash", "edit", "write"]) assert.ok(fix.includes(t), `fixer: ${t}`);
    for (const active of [shell, fix]) for (const t of ["agent_spawn", "team_create", "web_search", "search_web", "read_link", "worktree", "wake_nudge"]) assert.ok(!active.includes(t), `no ${t}`);
  });

  test("a Default session is exactly as before: every tool but the look-alike web tools, and no session tools", async () => {
    const chat = await acquireChat(makeSession(), true);
    const active = piSession(chat).getActiveToolNames();
    for (const t of ["bash", "edit", "write", "agent_spawn", "search_web", "read_link"]) assert.ok(active.includes(t), t);
    for (const t of ["web_search", "web_fetch"]) assert.ok(!active.includes(t), `no ${t}`);
    assert.ok(!active.some((t) => t.startsWith("session_")));
    for (const t of ["grep", "find", "ls"]) assert.ok(!active.includes(t), `${t}: pi's own default set, unchanged`);
  });

  test("Search and Read: a new chat has both; a profile without Web has neither; a chat that started without them never gains them", async () => {
    const fresh = piSession(await acquireChat(makeSession(), true)).getActiveToolNames();
    for (const t of ["search_web", "read_link"]) assert.ok(fresh.includes(t), `new chat: ${t}`);
    const noWeb = piSession(await acquireChat(makeSession({ ...(parseProfile({ id: "no-web", label: "No web", icon: "grid", remove: ["web"], grant: [] }) as object), source: "project", project: cwd, projectName: "cwd" }), true));
    for (const t of ["search_web", "read_link", "web_search"]) {
      assert.ok(!noWeb.getActiveToolNames().includes(t), `Web off: no ${t}`);
      assert.ok(!noWeb.getAllTools().some((d) => d.name === t), `Web off: ${t} not even in the registry`);
    }
    // A chat already talking when Search and Read came (its transcript declared neither): its tool set stays as it was.
    const old = piSession(await acquireChat(makeSession(undefined, cwd, true), true)).getActiveToolNames();
    for (const t of ["search_web", "read_link"]) assert.ok(!old.includes(t), `old chat: no ${t}`);
    assert.ok(old.includes("bash"), "the rest of its tools as before");
    assert.ok(old.includes("web_search") && old.includes("web_fetch"), "from before pi recorded its tools: nothing taken away");
  });

  test("the look-alike web tools: a new chat never gets them, whatever its Web setting, and a chat keeps what it started with through reloads", async () => {
    const LOOKALIKES = ["web_search", "web_fetch", "fetch_content", "get_search_content", "source_check"];
    const none = (chat: Chat, what: string) => {
      for (const t of LOOKALIKES) {
        assert.ok(!piSession(chat).getActiveToolNames().includes(t), `${what}: no ${t}`);
        assert.ok(!piSession(chat).getAllTools().some((d) => d.name === t), `${what}: ${t} not even in the registry`);
      }
    };
    const reopen = async (path: string) => {
      await disposeHeldChat(path, "reload");
      return acquireChat(path, true);
    };
    /** A system entry declaring these tools, as pi records a request's loadout. */
    const declared = (path: string, ...names: string[]) => {
      const lines = readFileSync(path, "utf8").trim().split("\n");
      const tools = names.map((name) => ({ name, description: name, parameters: { type: "object", properties: {} } }));
      lines.splice(1, 0, JSON.stringify({ type: "message", id: `sys-${names.join("-")}`, parentId: null, timestamp: "2026-09-30T00:00:00.050Z", message: { role: "system", content: "", sections: {}, toolsAdded: tools, timestamp: 0 } }));
      writeFileSync(path, lines.join("\n") + "\n");
      return path;
    };
    // A new chat: none. Its first request declares Search and Read alone, and a reload still gives none.
    const freshPath = makeSession();
    const fresh = await acquireChat(freshPath, true);
    none(fresh, "new chat");
    fakeRuns(fresh);
    await fresh.acceptPrompt("hello", undefined, "server").turn;
    await piSession(fresh).waitForIdle();
    const { transcriptTools } = await import("./harness/pi/system-replay");
    const recorded = transcriptTools(readFileSync(freshPath, "utf8"));
    assert.ok(recorded.added.has("search_web") && recorded.added.has("read_link"), "its request declared Search and Read");
    for (const t of LOOKALIKES) assert.ok(!recorded.added.has(t), `its request declared no ${t}`);
    none(await reopen(freshPath), "the same chat after a reload");
    // A transcript that declared Search, Read and web_fetch keeps web_fetch, through reloads.
    const kept = declared(makeSession(undefined, cwd, true), "read", "bash", "search_web", "read_link", "web_fetch");
    assert.ok(piSession(await acquireChat(kept, true)).getActiveToolNames().includes("web_fetch"), "a chat that started with web_fetch keeps it");
    assert.ok(piSession(await reopen(kept)).getActiveToolNames().includes("web_fetch"), "and after a reload");
    // A transcript that declared Search and Read alone, reloaded: none.
    none(await acquireChat(declared(makeSession(undefined, cwd, true), "read", "bash", "search_web", "read_link"), true), "a chat that started without them");
    // Web off: none, from a new chat on.
    const noWeb = { ...(parseProfile({ id: "no-web", label: "No web", icon: "grid", remove: ["web"], grant: [] }) as object), source: "project", project: cwd, projectName: "cwd" };
    none(await acquireChat(makeSession(noWeb), true), "Web off");
    // A Lookbook session, even one whose loadout names an extension that registers them: none.
    for (const kind of ["design", "worker"] as const) {
      const path = makeSession();
      setWorkerSpec(path, { kind, parent: { sessionId: "p", path: "/p.jsonl", workerId: "ag_01" }, cwd, model: null, thinking: null, builtins: kind === "design" ? [] : null, extensions: [join(agentDir, "extensions", "fake-tools.ts")], flags: {}, appendSystemPrompt: null, env: {}, agentDir: null, lowered: true } as never);
      const w = await acquireChat(path, true);
      assert.ok(piSession(w).getActiveToolNames().includes("agent_spawn") || kind === "design", `${kind}: its named extension loaded`);
      none(w, kind);
      setWorkerSpec(path, null);
    }
  });
});

describe("applying a pick (§chat.profiles/applying)", () => {
  test("a pick writes the entry and reopens the runtime with it; once a message is sent it is refused", async () => {
    const path = makeSession();
    const first = await acquireChat(path, true);
    const { got, client } = sink();
    first.attach(client);
    assert.equal((got.find((m) => m.type === "profile") as { profile: unknown } | undefined)?.profile, null, "a pristine Default session hears its profile");
    assert.deepEqual(await applyProfile(path, "reviewer"), { ok: true });
    assert.ok(got.some((m) => m.type === "error" && m.code === "reloaded"), "open tabs reconnect");
    assert.ok(first.disposed);
    assert.equal(entries(path).filter((e) => e.customType === PROFILE_ENTRY).length, 1);
    const again = await acquireChat(path, true);
    assert.ok(!piSession(again).getActiveToolNames().includes("bash"));
    assert.equal((await getSessionSummary(path))?.profile?.id, "reviewer");
    // Back to Default: a new entry, newest wins.
    assert.deepEqual(await applyProfile(path, null), { ok: true });
    assert.ok(piSession(await acquireChat(path, true)).getActiveToolNames().includes("bash"));
    assert.equal((await getSessionSummary(path))?.profile, undefined);
    // A message on the branch fixes it.
    const withMsg = makeSession(profile("reviewer"));
    const lines = entries(withMsg);
    lines.push({ type: "message", id: "u1", parentId: "p" + n, timestamp: "2026-09-30T00:00:01.000Z", message: { role: "user", content: [{ type: "text", text: "hi" }], timestamp: 0 } });
    writeFileSync(withMsg, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    markOwned(withMsg);
    const r = await applyProfile(withMsg, "mini-overseer");
    assert.deepEqual(r.ok ? null : [r.status, r.error], [409, "The profile is fixed once a message is sent."]);
  });

  test("the entry draws no row before the first message, so the empty state stays", async () => {
    const path = makeSession(profile("reviewer"));
    const items = normalizeEntries(await readActiveBranch(path));
    assert.equal(items.length, 1);
    assert.deepEqual(items[0]?.profileMark?.profile?.id, "reviewer");
    // …and it is listed, so a session that holds a profile is never out of reach.
    assert.equal((await (await import("./sessions-index")).listSessions()).find((x) => x.path === path)?.profile?.id, "reviewer");
  });
});

describe("One at a time (§chat.profiles/singleton)", () => {
  test("a second pick is refused naming the holder; after the holder is archived it is allowed", async () => {
    const a = makeSession();
    const b = makeSession();
    assert.deepEqual(await applyProfile(a, CAPTAIN_PICK), { ok: true });
    const refused = await applyProfile(b, CAPTAIN_PICK);
    assert.ok(!refused.ok);
    assert.equal(!refused.ok && refused.error, "Release captain is already running. It's set to One at a time, so only 1 session can use it.");
    assert.equal(!refused.ok && refused.running?.path, a);
    assert.ok(!entries(b).some((e) => e.customType === PROFILE_ENTRY), "nothing was written");
    await disposeAllChats();
    assert.equal((await archiveSession(a, true)).ok, true);
    assert.deepEqual(await applyProfile(b, CAPTAIN_PICK), { ok: true });
    await archiveSession(b, true);
  });

  test("the same id in another project is another profile: both run at once", async () => {
    const other = join(agentDir, "other-project");
    mkdirSync(join(other, ".sova", "profiles"), { recursive: true });
    writeFileSync(join(other, ".sova", "profiles", "captain.json"), JSON.stringify(CAPTAIN));
    approve((await findProfile({ source: "project", id: "captain" }, other))!, { grant: CAPTAIN.grant as never, overseerMayStart: true });
    const a = makeSession();
    const b = makeSession(undefined, other);
    assert.deepEqual(await applyProfile(a, CAPTAIN_PICK), { ok: true });
    assert.deepEqual(await applyProfile(b, CAPTAIN_PICK), { ok: true }, "a second project's captain is its own One at a time slot");
    const snap = (path: string) => entries(path).find((e) => e.customType === PROFILE_ENTRY).data.profile;
    assert.equal(snap(a).project, cwd);
    assert.equal(snap(b).project, other);
    await disposeAllChats();
    await archiveSession(a, true);
    await archiveSession(b, true);
  });

  test("an unapproved project profile that grants powers is refused, and nothing is written", async () => {
    const fresh = join(agentDir, "fresh-project");
    mkdirSync(join(fresh, ".sova", "profiles"), { recursive: true });
    writeFileSync(join(fresh, ".sova", "profiles", "captain.json"), JSON.stringify(CAPTAIN));
    const a = makeSession(undefined, fresh);
    const r = await applyProfile(a, "captain");
    assert.ok(!r.ok && r.approval && r.status === 409);
    assert.match(!r.ok ? r.error : "", /^Release captain is a profile from fresh-project's files that can read other sessions, message other sessions, see all Sova sessions and be started by the Overseer\. Approve it/);
    assert.ok(!entries(a).some((e) => e.customType === PROFILE_ENTRY));
  });

  test("a profile file still naming a playbook (the retired key) applies as if it weren't there: no link in its snapshot, nothing sent", async () => {
    const pbRoot = join(agentDir, "pb-project");
    mkdirSync(join(pbRoot, ".sova", "profiles"), { recursive: true });
    mkdirSync(join(pbRoot, ".sova", "playbooks", "tidy"), { recursive: true });
    writeFileSync(join(pbRoot, ".sova", "playbooks", "tidy", "PLAYBOOK.md"), "---\ntitle: Tidy\n---\n\n# Tidy\n");
    writeFileSync(join(pbRoot, ".sova", "profiles", "tidier.json"), JSON.stringify({ id: "tidier", label: "Tidier", remove: ["web"], playbook: "tidy" }));
    const a = makeSession(undefined, pbRoot);
    assert.deepEqual(await applyProfile(a, { source: "project", id: "tidier" }), { ok: true });
    await disposeAllChats();
    const es = entries(a);
    assert.equal(es.find((e) => e.customType === PROFILE_ENTRY).data.profile.playbook, undefined);
    assert.ok(!es.some((e) => e.type === "message" && e.message.role === "user"), "nothing is sent");
  });

  test("race at Send: the first message is refused, nothing written, naming the session that has it", async () => {
    const a = makeSession(profile("captain"));
    const b = makeSession(profile("captain"));
    const chat = await acquireChat(b, true);
    const { got, client } = sink();
    const before = readFileSync(b, "utf8");
    chat.handle(client, { type: "prompt", text: "merge everything", clientId: "c1" });
    await until(() => got.some((m) => m.type === "error"));
    const err = got.find((m) => m.type === "error") as Extract<ChatServerMessage, { type: "error" }>;
    assert.equal(err.message, "Release captain started in another session. Nothing was sent. Open it or pick another profile.");
    assert.equal(err.clientId, "c1", "the composer gets its draft back");
    assert.ok(err.profileRunning && [a, b].includes(err.profileRunning.path) && err.profileRunning.path !== b);
    assert.equal(readFileSync(b, "utf8"), before);
    await disposeAllChats();
    await archiveSession(a, true);
    await archiveSession(b, true);
  });
});

describe("session_send between sessions (§chat.profiles/session-tools, /delivery, /limits)", () => {
  test("a captain messages an idle session and a busy one; the marks, header, queue row, hop and audit are right", async () => {
    await disposeAllChats();
    const captain = makeSession({ ...profile("captain"), singleton: false, id: "captain-a" });
    const mini = makeSession(profile("mini-overseer"), cwd, true);
    const other = makeSession(undefined, cwd, true);
    const busy = makeSession(undefined, cwd, true);
    const [cid, mid, oid, bid] = [captain, mini, other, busy].map(idOfPath) as [string, string, string, string];
    const chats = await Promise.all([captain, mini, other, busy].map((p) => acquireChat(p, true)));
    for (const c of chats) fakeRuns(c);
    const [cap, miniChat, otherChat, busyChat] = chats as [Chat, Chat, Chat, Chat];
    // Keep `busy` mid-turn until released.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    calls.set(bid, [() => held]);
    busyChat.acceptPrompt("long task");
    await until(() => piSession(busyChat).isStreaming);
    const { got: busyGot, client: busyClient } = sink();
    busyChat.attach(busyClient);
    // The captain sends to the mini overseer (which relays to `other` with hop 2), and to `busy`.
    calls.set(cid, [() => send(mid, "please relay"), () => send(bid, "you're next"), () => undefined]);
    calls.set(mid, [() => send(oid, "relayed"), () => undefined]);
    calls.set(oid, [() => undefined]);
    const { client } = sink();
    cap.handle(client, { type: "prompt", text: "merge everything that's ready" });
    await until(() => entries(other).some((e) => e.customType === SESSION_SENT_ENTRY), 6000);
    await until(() => busyGot.some((m) => m.type === "queue" && m.items.some((i) => i.fromSession)));
    const row = (busyGot.filter((m) => m.type === "queue").at(-1) as Extract<ChatServerMessage, { type: "queue" }>).items[0]!;
    assert.deepEqual(row.fromSession, { sessionId: cid, title: "merge everything that's ready" });
    release();
    await until(() => entries(busy).some((e) => e.customType === SESSION_SENT_ENTRY));
    for (const c of chats) await piSession(c).waitForIdle();

    const markOf = (path: string) => {
      const es = entries(path);
      const m = es.find((e) => e.customType === SESSION_SENT_ENTRY)!;
      const target = es.find((e) => e.id === m.data.targetId)!;
      return { data: m.data, text: target.message.content.map((c: { text?: string }) => c.text ?? "").join("") as string };
    };
    const toMini = markOf(mini);
    assert.deepEqual(toMini.data, { v: 1, targetId: toMini.data.targetId, from: { sessionId: cid, title: "merge everything that's ready" }, hop: 1 });
    assert.equal(toMini.text, `[from session "merge everything that's ready" (${cid}), hop 1]\nplease relay`);
    assert.equal(markOf(other).data.hop, 2, "a send in a run a session's message opened carries its hop plus 1");
    assert.equal(markOf(other).data.from.sessionId, mid);
    assert.equal(markOf(busy).data.hop, 1);
    // On reload: the transcript row carries the mark.
    await disposeAllChats();
    const items = normalizeEntries(await readActiveBranch(other));
    assert.equal(items.find((i) => i.sessionMark)?.sessionMark?.from.sessionId, mid);
    // The audit: every send, with its hop, never its text.
    const sends = auditLines().filter((l) => l.tool === "session_send");
    assert.deepEqual(
      sends.map((l) => [l.sessionId, l.target, l.hop, l.outcome]),
      [
        [cid, mid, 1, "ok"],
        [mid, oid, 2, "ok"],
        [cid, bid, 1, "ok"],
      ].sort((x, y) => sends.findIndex((l) => l.target === x[1]) - sends.findIndex((l) => l.target === y[1])),
    );
    assert.ok(!JSON.stringify(sends).includes("please relay"));
    void miniChat;
    void otherChat;
  });

  test("refusals: itself, a hidden or unseen session, and the hop limit; each takes nothing and is audited", async () => {
    await disposeAllChats();
    const hopOne = { ...profile("captain"), singleton: false, id: "captain-copy", limits: { ...(profile("captain") as unknown as { limits: object }).limits, hops: 1 } };
    const a = makeSession(hopOne);
    const elsewhere = makeSession(undefined, agentDir, true);
    const narrow = makeSession(profile("mini-overseer"));
    const [aid, eid] = [a, elsewhere].map(idOfPath) as [string, string];
    const chat = await acquireChat(a, true);
    const tool = (name: string) => piSession(chat).agent.state.tools.find((t) => t.name === name)!;
    const run = (params: Record<string, unknown>) =>
      tool("session_send")
        .execute("tc", params as never)
        .then(
          (r) => (r.content[0] as { text: string }).text,
          (e: Error) => `ERROR: ${e.message}`,
        );
    assert.equal(await run({ session: aid, text: "x" }), "ERROR: That is this session; it never reads or messages itself.");
    assert.equal(await run({ session: "nope", text: "x" }), "ERROR: No session with id nope that this session can see.");
    const limits = chat.profileState!.limits!;
    const before = limits.counts();
    (chat.profileState!.run as { hop: number }).hop = 1;
    assert.match(await run({ session: eid, text: "x" }), /^ERROR: Hop limit: this message would be hop 2, and this profile allows up to 1/);
    assert.deepEqual(limits.counts(), before, "a refusal takes nothing");
    // The mini overseer sees only its folder.
    const miniChat = await acquireChat(narrow, true);
    const list = await piSession(miniChat).agent.state.tools.find((t) => t.name === "session_list")!.execute("tc", {} as never);
    assert.ok(!(list.content[0] as { text: string }).text.includes(eid), "a session in another folder is not listed");
    assert.ok(auditLines().some((l) => l.sessionId === aid && l.outcome === "refused" && /Hop limit/.test(l.error)));
  });

  test("a wake-up turn may send, on the day's allowance", async () => {
    await disposeAllChats();
    const a = makeSession({ ...profile("captain"), singleton: false, id: "captain-wake" });
    const b = makeSession(undefined, cwd, true);
    const [aid, bid] = [a, b].map(idOfPath) as [string, string];
    const [ca, cb] = [await acquireChat(a, true), await acquireChat(b, true)];
    fakeRuns(ca);
    fakeRuns(cb);
    calls.set(aid, [() => send(bid, "checking in"), () => undefined]);
    calls.set(bid, [() => undefined]);
    ca.acceptPrompt("[wake_nudge n1] check the teams");
    await until(() => entries(b).some((e) => e.customType === SESSION_SENT_ENTRY));
    await piSession(ca).waitForIdle();
    assert.deepEqual(ca.profileState!.limits!.counts().own, 1);
    assert.deepEqual(ca.profileState!.limits!.counts().turn, 0);
  });
});

describe("the Overseer and the one profile id (§chat.subagent-profiles/overseer): permission-neutral", () => {
  const w = (model: string) => ({ backend: "pi", model, effort: "high" });
  const LIB = { id: "gpt-crew", name: "GPT crew", delegate: { planning: { primary: w("openai-codex/gpt-6.1-sol"), fallback: null }, investigation: { primary: w("openai-codex/gpt-6.1-sol"), fallback: null }, routine: { primary: w("zai/glm-5.3"), fallback: null }, complex: { primary: w("openai-codex/gpt-6.1-sol"), fallback: null } }, teams: null, members: null, specWriter: null };
  const CHAT = { id: "chat1", path: "/s/chat1.jsonl", title: "A chat", cwd, archived: false } as SessionSummary;
  function harness(answer: (path: string) => Response | undefined = () => undefined) {
    const requests: string[] = [];
    const host = {
      request: async (path: string, init?: RequestInit) => {
        requests.push(`${init?.method ?? "GET"} ${path} ${init?.body ?? ""}`);
        const own = answer(path);
        if (own) return own;
        if (path.startsWith("/api/sessions/prompt")) return Response.json({ queued: false, kind: "prompt" });
        if (path.startsWith("/api/settings/subagents")) return Response.json({ profiles: [{ id: "off", name: "Off", footprint: "x" }, { id: "gpt-crew", name: "GPT crew", footprint: "y" }], default: "off" });
        if (path.startsWith("/api/subagents")) return Response.json({ ok: true });
        return Response.json({ id: "new", path: "/s/new.jsonl", title: "Untitled", cwd }, { status: 201 });
      },
      overseerId: () => "ov",
      confirmed: () => null,
      caps: () => DEFAULT_CAPS,
      sessions: async () => [CHAT],
      session: async (id: string) => (id === CHAT.id ? CHAT : null),
      started: () => {},
      open: async () => {},
      runningStarted: () => 0,
      counted: () => false,
      attended: () => true,
    } as unknown as Parameters<typeof overseerTools>[0];
    const tools = overseerTools(host, new TurnLimits());
    const run = (name: string, p: Record<string, unknown>) => tools.find((t) => t.name === name)!.execute("tc", p as never, undefined, undefined, undefined as never);
    return { run, requests };
  }

  test("sova_create_session: a profile with only a Models part needs no mark: it starts as Off with that profile's helpers", async () => {
    mkdirSync(join(agentDir, "sova"), { recursive: true });
    writeFileSync(join(agentDir, "subagent-profiles.json"), JSON.stringify({ version: 1, profiles: [LIB] }));
    const h = harness();
    const r = await h.run("sova_create_session", { cwd, profile: "gpt-crew" });
    const create = h.requests.find((x) => x.startsWith("POST /api/sessions "))!;
    assert.match(create, /"subagent_profile":"gpt-crew"/, "its helpers are the session's pick");
    assert.doesNotMatch(create, /"profile":/, "no session profile: no When a Chat Starts part, so no tool or power changes");
    assert.match((r.content[0] as { text: string }).text, /Profile: GPT crew, its models and helpers \(this session only\)\./);
    // A saved profile with powers and no mark is still refused, as before: the id names its session half.
    writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "spec-auditor", label: "Spec auditor", icon: "eye", remove: ["edit"], grant: ["sessions.read"], subagents: "gpt-crew", overseerMayStart: false }] }));
    const g = harness();
    await assert.rejects(g.run("sova_create_session", { cwd, profile: "spec-auditor" }), /isn't marked "The Overseer may start it"/);
    await assert.rejects(g.run("sova_create_session", { cwd, profile: "gpt-crew", subagent_profile: "off" }), /Give profile or subagent_profile, not both/);
    assert.deepEqual(g.requests, [], "refused before anything is asked or created");
  });

  test("sova_set_session: profile switches the whole Models part through the switch route; refusals change nothing", async () => {
    const h = harness((path) => (path.startsWith("/api/sessions/profile-switch") ? Response.json({ applies: "after-turn", state: { current: { id: "off", name: "Off", edited: false }, pending: { id: "gpt-crew", name: "GPT crew", helpers: 4, setsModel: false } } }) : undefined));
    const r = await h.run("sova_set_session", { session: "chat1", profile: "gpt-crew" });
    assert.deepEqual(h.requests.filter((x) => x.includes("profile-switch")), [`POST /api/sessions/profile-switch?path=${encodeURIComponent("/s/chat1.jsonl")} {"profile":"gpt-crew"}`]);
    assert.match((r.content[0] as { text: string }).text, /profile GPT crew when its reply ends/);
    // All or nothing: a refused switch (no credentials) changes nothing else either, a title included.
    const refused = harness((path) => (path.startsWith("/api/sessions/profile-switch") ? Response.json({ error: "No credentials here for gpt-6.1-sol.", name: "GPT crew" }, { status: 400 }) : undefined));
    await assert.rejects(refused.run("sova_set_session", { session: "chat1", profile: "gpt-crew", title: "New name" }), /Couldn't switch to GPT crew: No credentials here for gpt-6.1-sol\. Nothing was changed\./);
    assert.equal(refused.requests.filter((x) => x.includes("/api/sessions/title")).length, 0, "the title wasn't changed before the refused switch");
    const unknown = harness((path) => (path.startsWith("/api/sessions/profile-switch") ? Response.json({ error: "Unknown profile: nope" }, { status: 404 }) : undefined));
    await assert.rejects(unknown.run("sova_set_session", { session: "chat1", profile: "nope" }), /Unknown profile: nope\. sova_list_profiles lists them\./);
    // A profile switch carries its own model and helpers: naming another beside it is refused before anything.
    const both = harness();
    for (const extra of [{ model: "a/b" }, { thinking: "high" }, { subagent_profile: "off" }])
      await assert.rejects(both.run("sova_set_session", { session: "chat1", profile: "gpt-crew", ...extra }), /Give profile alone/, JSON.stringify(extra));
    assert.equal(both.requests.length, 0);
  });

  test("sova_list_profiles and its older name answer the same joined list, from the route", async () => {
    const joined = [
      { id: "off", kind: "off", name: "Off", footprint: "Keeps the chat's own model", isDefault: true },
      { id: "claude", kind: "pair", name: "Claude", footprint: "Opus 5.5", libraryId: "claude-lib", session: { overseerMayStart: false } },
      { id: "gpt-crew", kind: "library", name: "GPT crew", footprint: "gpt-6.1-sol", libraryId: "gpt-crew" },
    ];
    const h = harness((path) => (path.startsWith("/api/profiles") ? Response.json({ joined }) : undefined));
    const a = ((await h.run("sova_list_profiles", {})).content[0] as { text: string }).text;
    const b = ((await h.run("sova_list_subagent_profiles", {})).content[0] as { text: string }).text;
    assert.equal(a, b);
    assert.equal(a.split("\n")[1], 'claude: Claude · Opus 5.5 · When a Chat Starts + Models · subagent_profile claude-lib · not marked "The Overseer may start it"');
    assert.match(a, /^off: Off · .* · default$/m);
    // An older peer with no joined list: its library, Models part only.
    const old = harness((path) => (path.startsWith("/api/profiles") ? Response.json({ profiles: [] }) : undefined));
    assert.match(((await old.run("sova_list_profiles", {})).content[0] as { text: string }).text, /^gpt-crew: GPT crew · y · Models part only · needs no mark$/m);
  });
});

describe("the Overseer may start only profiles marked for it (§app.overseer/tools)", () => {
  function harness(sessions: SessionSummary[]) {
    const requests: string[] = [];
    const host = {
      request: async (path: string, init?: RequestInit) => {
        requests.push(`${path} ${init?.body ?? ""}`);
        if (path.startsWith("/api/sessions/prompt")) return Response.json({ queued: false, kind: "prompt" });
        return Response.json({ id: "new", path: "/s/new.jsonl", title: "Untitled", cwd }, { status: 201 });
      },
      overseerId: () => "ov",
      confirmed: () => null,
      caps: () => DEFAULT_CAPS,
      sessions: async () => sessions,
      started: () => {},
      runningStarted: () => 0,
      counted: () => false,
      attended: () => true,
    } as unknown as Parameters<typeof overseerTools>[0];
    const create = overseerTools(host, new TurnLimits()).find((t) => t.name === "sova_create_session")!;
    const call = (p: Record<string, unknown>) => create.execute("tc", p as never, undefined, undefined, undefined as never);
    return { call, requests };
  }

  test("a saved profile not marked is refused before anything is created", async () => {
    mkdirSync(join(agentDir, "sova"), { recursive: true });
    writeFileSync(join(agentDir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ id: "spec-auditor", label: "Spec auditor", icon: "eye", remove: ["edit"], grant: ["sessions.read"], overseerMayStart: false }] }));
    const h = harness([]);
    await assert.rejects(h.call({ cwd, profile: "spec-auditor" }), /isn't marked "The Overseer may start it"/);
    await assert.rejects(h.call({ cwd, profile: "nope" }), /Unknown profile: nope\. sova_list_profiles lists them\. No session was created\./);
    // A project profile the user hasn't approved: refused the same way, before anything or any cap.
    const fresh = join(agentDir, "fresh-overseer");
    mkdirSync(join(fresh, ".sova", "profiles"), { recursive: true });
    writeFileSync(join(fresh, ".sova", "profiles", "captain.json"), JSON.stringify(CAPTAIN));
    await assert.rejects(h.call({ cwd: fresh, profile: "captain" }), /Release captain is a profile from fresh-overseer's files .* Approve it .* No session was created\./);
    assert.deepEqual(h.requests, []);
  });

  test("a live One at a time profile answers with its card and creates nothing; a free one is passed to the route", async () => {
    const holder = { id: "cap1", path: "/s/cap1.jsonl", title: "Release round", archived: false, profile: { id: "captain", label: "Release captain", icon: "branch", singleton: true, source: "project", project: cwd } } as SessionSummary;
    const busy = harness([holder]);
    const r = await busy.call({ cwd, profile: "captain" });
    assert.deepEqual((r.details as { refused?: string; running?: { id: string } }).refused, "singleton");
    assert.equal((r.details as { open: string }).open, "Open the Running Release Captain");
    assert.deepEqual(busy.requests, []);
    const free = harness([]);
    await free.call({ cwd, profile: "reviewer" });
    assert.match(free.requests[0] ?? "", /^\/api\/sessions .*"profile":\{"source":"project","id":"reviewer"\}/);
  });

  test("a profile still naming a playbook (the retired key) starts no playbook: only its own prompt goes, and a missing playbook refuses nothing", async () => {
    const pbRoot = join(agentDir, "pb-overseer");
    mkdirSync(join(pbRoot, ".sova", "profiles"), { recursive: true });
    mkdirSync(join(pbRoot, ".sova", "playbooks", "tidy"), { recursive: true });
    writeFileSync(join(pbRoot, ".sova", "playbooks", "tidy", "PLAYBOOK.md"), "---\ntitle: Tidy\n---\n\n# Tidy\n\nSweep.\n");
    writeFileSync(join(pbRoot, ".sova", "profiles", "tidier.json"), JSON.stringify({ id: "tidier", label: "Tidier", remove: ["web"], playbook: "tidy", overseerMayStart: true }));
    writeFileSync(join(pbRoot, ".sova", "profiles", "lost.json"), JSON.stringify({ id: "lost", label: "Lost", remove: ["web"], playbook: "gone", overseerMayStart: true }));
    for (const id of ["tidier", "lost"]) approve((await findProfile({ source: "project", id }, pbRoot))!, { grant: [], overseerMayStart: true });
    const h = harness([]);
    await h.call({ cwd: pbRoot, profile: "tidier", prompt: "only src/" });
    const sent = h.requests.find((r) => r.startsWith("/api/sessions/prompt "));
    assert.ok(sent, "the first prompt went out");
    assert.equal(JSON.parse(sent!.slice("/api/sessions/prompt ".length)).text, "only src/", "exactly its own prompt, no playbook turn");
    // Without a prompt it is no prompt: nothing but the create.
    const lost = harness([]);
    await lost.call({ cwd: pbRoot, profile: "lost" });
    assert.ok(!lost.requests.some((r) => r.startsWith("/api/sessions/prompt ")), "no first message for a retired link");
  });
});
