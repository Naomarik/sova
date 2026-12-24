// Route pins for POST /api/sessions/fork: isolated agent dir, ephemeral listener, no prompts or
// model calls. The source files are hand-written JSONL, aged past the foreign-write window so an
// idle session reads as idle; the live-record cases drop a presence file with an alive foreign
// pid (1) into the temp live dir and remove it after.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { piSession } from "./harness/pi/testing/handle";

const dir = mkdtempSync(join(tmpdir(), "sova-fork-routes-"));
process.env.PI_CODING_AGENT_DIR = dir;
// Sova's mode engine (in every chat, no settings entry) owns the helper pick and the pinned modes; two providers, so a default can name a model a fresh chat isn't on.
writeFileSync(join(dir, "settings.json"), JSON.stringify({}));
writeFileSync(join(dir, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "test" }, openai: { type: "api_key", key: "test" } }));
await import("./testing/in-process-chats"); // chats open in this process (the server hosts none)
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { canonicalPath } = await import("./paths");
const { FORK_CACHE_ENTRY } = await import("../pi-config/extensions/subagents/fork/cache.ts");
const { acquireChat, disposeAllChats } = await import("./chat-manager");

const sessionsDir = join(dir, "sessions", "--tmp-fork-routes--");
mkdirSync(sessionsDir, { recursive: true });
const liveDir = join(dir, "sessions", "live");
mkdirSync(liveDir, { recursive: true });

after(async () => {
  await disposeAllChats();
  rmSync(dir, { recursive: true, force: true });
});

const request = (method: string, path: string, body: unknown) =>
  app.request(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const post = (body: unknown) => request("POST", "/api/sessions/fork", body);

const ts = (n: number) => new Date(Date.UTC(2026, 8, 20, 0, 0, n)).toISOString();
const line = (e: Record<string, unknown>) => JSON.stringify(e);
let n = 0;
function source(lines: string[], ageSec = 300): string {
  const path = join(sessionsDir, `src-${n++}.jsonl`);
  writeFileSync(path, `${lines.join("\n")}\n`);
  const t = Date.now() / 1000 - ageSec;
  utimesSync(path, t, t); // idle: last touched before the foreign-write window
  return canonicalPath(path);
}
function conversation(id: string, extra: string[] = []): string[] {
  return [
    line({ type: "session", version: 3, id, timestamp: ts(0), cwd: dir }),
    line({ type: "message", id: "u1", parentId: null, timestamp: ts(1), message: { role: "user", content: [{ type: "text", text: "first question" }], timestamp: 0 } }),
    line({ type: "message", id: "a1", parentId: "u1", timestamp: ts(2), message: { role: "assistant", content: [{ type: "text", text: "first answer" }], provider: "zai", model: "glm-5.3", api: "openai-completions", stopReason: "stop", timestamp: 0 } }),
    ...extra,
  ];
}
const later = [
  line({ type: "message", id: "u2", parentId: "a1", timestamp: ts(3), message: { role: "user", content: [{ type: "text", text: "second" }], timestamp: 0 } }),
  line({ type: "message", id: "a2", parentId: "u2", timestamp: ts(4), message: { role: "assistant", content: [{ type: "text", text: "second answer" }], stopReason: "stop", timestamp: 0 } }),
];
function liveRecord(path: string, name: string, presence: unknown = {}): void {
  writeFileSync(
    join(liveDir, `${name}.json`),
    JSON.stringify({ v: 1, schemaVersion: 2, session: { pid: 1, sessionFile: path, startedAt: Date.now() - 1000 }, presence }),
  );
}

test("fork route: body and path validation", async () => {
  const path = source(conversation("src-validation"));
  for (const body of [null, [], "text", 1]) assert.equal((await post(body)).status, 400);
  assert.equal((await post({ entryId: "a1" })).status, 400, "no path");
  assert.equal((await post({ path })).status, 400, "no entryId");
  assert.equal((await post({ path: 7, entryId: "a1" })).status, 400);
  assert.equal((await post({ path: join(dir, "not-a-session.txt"), entryId: "a1" })).status, 400);
  assert.equal((await post({ path: "/etc/passwd.jsonl", entryId: "a1" })).status, 400, "outside the sessions dir");
  assert.equal((await app.request("/api/sessions/fork", { method: "POST", body: "not json" })).status, 400);
  assert.equal((await post({ path: join(sessionsDir, "missing.jsonl"), entryId: "a1" })).status, 404);
});

test("fork route: a happy fork is a web-owned session with a parent reference", async () => {
  const path = source(conversation("src-happy", later));
  const before = readFileSync(path, "utf8");
  const res = await post({ path, entryId: "a1" });
  const text = await res.text();
  assert.equal(res.status, 201, text);
  const summary = JSON.parse(text) as Record<string, any>;
  assert.equal(summary.parent, path, "the summary's parent is the canonical source path");
  assert.equal(summary.cwd, dir);
  assert.equal(summary.origin, "web");
  assert.equal(summary.title, "first question");
  assert.notEqual(summary.id, "src-happy");
  // A fork is a new chat: its own home while the Chat homes switch is on (the default; §app.chat-homes/new-chats).
  assert.equal(dirname(summary.path), join(process.env.SOVA_CHAT_HOMES!, summary.id, "sessions"), "the fork is filed in its own home");
  assert.ok(typeof summary.seenAt === "number", "marked seen at birth");
  const [header, ...entries] = readFileSync(summary.path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(header.parentSession, path);
  assert.equal(header.cwd, dir);
  assert.deepEqual(
    entries.filter(e => e.customType !== FORK_CACHE_ENTRY).map((e: any) => e.id),
    ["u1", "a1"],
    "through the selected reply, nothing later",
  );
  assert.equal(readFileSync(path, "utf8"), before, "the source bytes never change");
});

test("fork route: a fork of a scratch session is scratch, in its source's folder; neither goes into a group", async () => {
  const path = source(conversation("src-scratch", later));
  const { isScratch, markScratch } = await import("./scratch-sessions");
  const { SCRATCH_NO_GROUP } = await import("../shared/scratch-sessions");
  markScratch("src-scratch");
  // This fixture's file name doesn't carry its header's id; the routes that key on a path read the name's.
  markScratch(basename(path, ".jsonl"));
  const res = await post({ path, entryId: "a1" });
  const text = await res.text();
  assert.equal(res.status, 201, text);
  const summary = JSON.parse(text) as Record<string, any>;
  assert.equal(summary.scratch, true);
  assert.equal(summary.cwd, dir, "a fork keeps its source's folder");
  assert.equal(isScratch(summary.id), true, "the mark is stored, not only answered");
  const g = (await (await request("POST", "/api/session-groups", { name: "G" })).json()) as { id: string };
  for (const p of [path, summary.path]) {
    const r = await request("POST", "/api/session-groups/assign", { path: p, groupId: g.id });
    assert.equal(r.status, 409);
    assert.deepEqual(await r.json(), { error: SCRATCH_NO_GROUP });
  }
  // An ordinary fork stays ordinary.
  const plain = JSON.parse(await (await post({ path: source(conversation("src-plain", later)), entryId: "a1" })).text()) as Record<string, any>;
  assert.equal(plain.scratch, undefined);
});

test("fork route: the fork's memory starts as a copy of its source's (§chat.memory/log)", async () => {
  const path = source(conversation("src-memory", later));
  const { memoryDir } = await import("./memory/store");
  mkdirSync(memoryDir("src-memory"), { recursive: true });
  writeFileSync(join(memoryDir("src-memory"), "tree.jsonl"), '{"marker":1}\n');
  const res = await post({ path, entryId: "a1" });
  assert.equal(res.status, 201);
  const fork = (await res.json()) as { id: string };
  assert.equal(readFileSync(join(memoryDir(fork.id), "tree.jsonl"), "utf8"), '{"marker":1}\n');
  const bare = await post({ path: source(conversation("src-no-memory", later)), entryId: "a1" });
  assert.equal(bare.status, 201);
  assert.equal(existsSync(memoryDir(((await bare.json()) as { id: string }).id)), false, "a source without memory gives none");
});

test("fork route: held runtime checks streaming, compaction and queued sends without modifying the source", async (t) => {
  const path = source(conversation("src-held"));
  const before = readFileSync(path, "utf8");
  const chat = await acquireChat(path, true);
  try {
    Object.defineProperty(piSession(chat), "isStreaming", { get: () => true, configurable: true });
    const streaming = await post({ path, entryId: "a1" });
    assert.equal(streaming.status, 409);
    assert.match((await streaming.json() as { error: string }).error, /Stop the current turn/);
    Reflect.deleteProperty(piSession(chat), "isStreaming");

    t.mock.method(chat, "isCompacting", () => true);
    const compacting = await post({ path, entryId: "a1" });
    assert.equal(compacting.status, 409);
    assert.match((await compacting.json() as { error: string }).error, /compaction/);
    t.mock.restoreAll();

    t.mock.method(chat, "hasPendingSends", () => true);
    const queued = await post({ path, entryId: "a1" });
    assert.equal(queued.status, 409);
    assert.match((await queued.json() as { error: string }).error, /still on its way out/);
    t.mock.restoreAll();

    const idle = await post({ path, entryId: "a1" });
    assert.equal(idle.status, 201, await idle.text());
    assert.equal(readFileSync(path, "utf8"), before, "opening and forking the held source never writes to it");
  } finally {
    Reflect.deleteProperty(piSession(chat), "isStreaming");
    t.mock.restoreAll();
    await disposeAllChats();
  }
});

test("fork route: a worker-marked source cannot produce an invisible worker fork", async () => {
  const path = source(conversation("src-worker", [
    line({ type: "custom", id: "worker", parentId: "a1", timestamp: ts(3), customType: "subagents-worker-session", data: { v: 1 } }),
  ]));
  const before = readFileSync(path, "utf8");
  const response = await post({ path, entryId: "a1" });
  assert.equal(response.status, 400);
  assert.match((await response.json() as { error: string }).error, /Subagent sessions/);
  assert.equal(readFileSync(path, "utf8"), before);
});

test("fork route: a session changed within the foreign-write window refuses", async () => {
  const path = source(conversation("src-recent"), 2); // 2s old: an unidentified writer may own it
  const res = await post({ path, entryId: "a1" });
  assert.equal(res.status, 409);
  assert.match((await res.json() as { error: string }).error, /changed 2?s ago/);
});

test("fork route: a TUI-live source refuses", async () => {
  const path = source(conversation("src-live"));
  liveRecord(path, `p1-live-${n}`);
  try {
    const res = await post({ path, entryId: "a1" });
    assert.equal(res.status, 409);
    assert.match((await res.json() as { error: string }).error, /open in another pi process/);
  } finally {
    rmSync(join(liveDir, `p1-live-${n}.json`), { force: true });
  }
});

test("fork route: working subagents refuse even before the TUI check", async () => {
  const path = source(conversation("src-workers"));
  const name = `p1-workers-${n}`;
  liveRecord(path, name, { workerCounts: { working: 2, total: 2 }, activity: { state: "working", since: 1 } });
  try {
    const res = await post({ path, entryId: "a1" });
    assert.equal(res.status, 409);
    assert.match((await res.json() as { error: string }).error, /Subagents are working/);
  } finally {
    rmSync(join(liveDir, `${name}.json`), { force: true });
  }
});

test("fork route: boundary refusals answer 400 with the server's sentence", async () => {
  const path = source(conversation("src-boundary", [
    line({ type: "message", id: "u2b", parentId: "a1", timestamp: ts(3), message: { role: "user", content: [{ type: "text", text: "abandoned" }], timestamp: 0 } }),
    line({ type: "message", id: "a2b", parentId: "u2b", timestamp: ts(4), message: { role: "assistant", content: [{ type: "text", text: "abandoned answer" }], stopReason: "stop", timestamp: 0 } }),
    ...later,
  ]));
  const abandoned = await post({ path, entryId: "a2b" });
  assert.equal(abandoned.status, 400);
  assert.match((await abandoned.json() as { error: string }).error, /current branch/);
  const user = await post({ path, entryId: "u1" });
  assert.equal(user.status, 400);
  assert.match((await user.json() as { error: string }).error, /assistant reply/);
  const midTurn = source([
    line({ type: "session", version: 3, id: "src-midturn", timestamp: ts(0), cwd: dir }),
    line({ type: "message", id: "u1", parentId: null, timestamp: ts(1), message: { role: "user", content: [{ type: "text", text: "go read" }], timestamp: 0 } }),
    line({ type: "message", id: "a1t", parentId: "u1", timestamp: ts(2), message: { role: "assistant", content: [{ type: "toolCall", id: "t1", name: "read", arguments: {} }], stopReason: "toolUse", timestamp: 0 } }),
  ]);
  const mid = await post({ path: midTurn, entryId: "a1t" });
  assert.equal(mid.status, 400);
  assert.match((await mid.json() as { error: string }).error, /tool result/);
});

test("fork route: an Antigravity chat is never forked, since a fork would need its conversation replayed", async () => {
  const path = source([
    line({ type: "session", version: 3, id: "src-agy", timestamp: ts(0), cwd: dir }),
    line({ type: "message", id: "u1", parentId: null, timestamp: ts(1), message: { role: "user", content: [{ type: "text", text: "hello" }], timestamp: 0 } }),
    line({ type: "message", id: "a1", parentId: "u1", timestamp: ts(2), message: { role: "assistant", content: [{ type: "text", text: "hi" }], provider: "antigravity-cli", model: "gemini-4-neon", api: "antigravity-cli", stopReason: "stop", timestamp: 0 } }),
  ]);
  const before = readFileSync(path, "utf8");
  const res = await post({ path, entryId: "a1" });
  assert.equal(res.status, 400);
  assert.match(((await res.json()) as { error: string }).error, /^Antigravity chats can't be forked/);
  assert.equal(readFileSync(path, "utf8"), before, "the source is untouched");
});

test("fork route: a torn tail line refuses instead of forking a partial file", async () => {
  const path = join(sessionsDir, `src-torn-${n++}.jsonl`);
  writeFileSync(path, `${conversation("src-torn").join("\n")}\n{"type":"mess`);
  const t = Date.now() / 1000 - 300;
  utimesSync(path, t, t);
  const res = await post({ path: canonicalPath(path), entryId: "a1" });
  assert.equal(res.status, 400);
  assert.match((await res.json() as { error: string }).error, /not a readable session/);
});

test("create route: a session made with a subagent profile opens at once, its pick not read as a foreign write", async () => {
  const { recentForeignWriteAgeSec } = await import("./write-guard");
  const res = await request("POST", "/api/sessions", { cwd: dir, subagent_profile: "claude" });
  assert.equal(res.status, 201);
  const { path } = (await res.json()) as { path: string };
  assert.match(readFileSync(path, "utf8"), /"profile":"claude"/, "the pick is on file");
  assert.equal(recentForeignWriteAgeSec(path), null);
});

describe("create route: an Overseer's start on this computer's default", () => {
  const state = join(dir, "sova");
  const reader = { id: "reader", label: "Reader", model: "openai/gpt-5.5", thinking: "high", mode: "delegate", minorModes: ["spec"], grant: ["sessions.read"], subagents: "theirs" };
  const defaultIs = (says: object) => writeFileSync(join(state, "session-profiles.json"), JSON.stringify({ version: 1, profiles: [{ ...reader, ...says }] }));
  let overseer: Record<string, string>;
  let PROFILE_ENTRY: string;
  let acquireChatHandle: typeof import("./chat-handle").acquireChatHandle;
  before(async () => {
    const sp = await import("../pi-config/extensions/subagents/subagent-profiles.ts");
    const { OVERSEER_SENDER_HEADER, senderSecret } = await import("./overseer-sender");
    ({ PROFILE_ENTRY } = await import("../shared/profiles"));
    ({ acquireChatHandle } = await import("./chat-handle"));
    (await import("./overseer-store")).writeOverseerState({ version: 1, current: "overseer-chat", history: [] }); // the sender mark counts only while an Overseer exists
    sp.writeSubagentProfiles(dir, { version: 1, profiles: [sp.legacyProfile(dir, "theirs", "Default's helpers"), sp.legacyProfile(dir, "named", "Named helpers")] });
    mkdirSync(state, { recursive: true });
    writeFileSync(join(state, "default-profile.json"), JSON.stringify({ version: 1, profile: "reader" }));
    writeFileSync(join(dir, "targets.json"), JSON.stringify({ version: 1, targets: [{ name: "box", kind: "docker", docker: { container: "box" } }] }));
    overseer = { [OVERSEER_SENDER_HEADER]: senderSecret() };
  });
  const create = (headers: Record<string, string>, body: object) =>
    app.request("/api/sessions", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const start = async (headers: Record<string, string>, body: object) => {
    const res = await create(headers, body);
    assert.equal(res.status, 201);
    const { path } = (await res.json()) as { path: string };
    const grants = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((e) => e.customType === PROFILE_ENTRY).map((e) => e.data.profile.grant);
    const { mirror } = await acquireChatHandle(path);
    return { grants, on: [mirror.model?.ref, mirror.thinking, mirror.mode.mode, mirror.mode.minorModes], pick: mirror.subagentPick };
  };
  const onDefault = ["openai/gpt-5.5", "high", "delegate", ["spec"]];
  const here = { cwd: dir };
  const onTarget = { target: "box", remoteCwd: "/work" };

  test("however it arrives: the whole default, its session powers included, whatever an older file says of it, and the named helpers kept", async () => {
    const starts: [string, () => Record<string, string>, object][] = [
      ["this host's Overseer", () => overseer, here],
      ["this host's Overseer, on a target", () => overseer, onTarget],
      ["another host's Overseer", () => ({}), { ...here, byOverseer: true }],
      ["another host's Overseer, on a target", () => ({}), { ...onTarget, byOverseer: true }],
    ];
    for (const [who, headers, where] of starts)
      for (const says of [{}, { overseerMayStart: false }])
        for (const [named, pick] of [[{ subagent_profile: "named" }, "named"], [{}, "theirs"]] as const) {
          defaultIs(says);
          const made = await start(headers(), { ...where, ...named });
          const label = `${who}, its file ${JSON.stringify(says)}, helpers ${JSON.stringify(named)}`;
          assert.deepEqual(made.on, onDefault, label);
          assert.deepEqual(made.grants, [["sessions.read"]], label);
          assert.equal(made.pick, pick, label);
        }
  });

  test("a person's start: the whole default; helpers named, off it", async () => {
    defaultIs({});
    assert.deepEqual((await start({}, here)).grants, [["sessions.read"]]);
    const named = await start({}, { ...here, subagent_profile: "named" });
    assert.deepEqual(named.grants, []);
    assert.notDeepEqual(named.on, onDefault);
    assert.equal(named.pick, "named");
    assert.equal((await create({}, { ...here, byOverseer: "yes" })).status, 400, "whose start it is must be readable");
  });

  test("a default that can't be fully applied says so on the 201", async () => {
    defaultIs({});
    const policy = join(dir, "model-policy.json");
    writeFileSync(policy, JSON.stringify({ version: 1, disabledProviders: ["openai"], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
    try {
      const res = await create(overseer, here);
      assert.equal(res.status, 201);
      assert.match(((await res.json()) as { defaultNotApplied?: string }).defaultNotApplied ?? "", /openai is turned off/);
    } finally {
      rmSync(policy, { force: true });
    }
  });

  test("a person's new chat that missed the default says why on its empty screen, until a pick takes", async () => {
    const { defaultNotAppliedOf } = await import("./default-start-notes");
    defaultIs({});
    const policy = join(dir, "model-policy.json");
    writeFileSync(policy, JSON.stringify({ version: 1, disabledProviders: ["openai"], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }));
    let path: string;
    try {
      const res = await create({}, here);
      assert.equal(res.status, 201);
      const body = (await res.json()) as { path: string; defaultNotApplied?: string };
      path = body.path;
      assert.match(body.defaultNotApplied ?? "", /openai is turned off/);
    } finally {
      rmSync(policy, { force: true });
    }
    // Kept on the server, which adds it to the chat's profile frames, so a reload or another tab shows it too.
    const note = defaultNotAppliedOf(path);
    assert.equal(note?.profile, "Reader");
    assert.match(note?.reason ?? "", /openai is turned off/);
    assert.doesNotMatch(note?.reason ?? "", /can't be picked here/, "the line names the profile once");
    // A pick on the empty screen that takes spends it.
    const picked = await request("POST", "/api/sessions/profile", { path, profile: "reader" });
    assert.ok(picked.status < 300, `the pick took (${picked.status}: ${await picked.text()})`);
    assert.equal(defaultNotAppliedOf(path), undefined);
  });
});

test("fork route: an extension's check chat is refused: its copy would be one too, in no list", async () => {
  const { checkSnapshot } = await import("./check-chats");
  const [head, ...rest] = conversation("src-check");
  const path = source([head!, line({ type: "custom", id: "p1", parentId: null, timestamp: ts(0), customType: "sova-profile", data: { v: 1, profile: checkSnapshot({ id: "boxes", title: "Boxes" }, { remove: [] }), by: "start" } }), ...rest]);
  const before = readdirSync(sessionsDir).length;
  const r = await post({ path, entryId: "a1" });
  assert.equal(r.status, 400);
  assert.equal(((await r.json()) as { error: string }).error, "That is an extension's check chat: nothing is sent to it.");
  assert.equal(readdirSync(sessionsDir).length, before);
});
