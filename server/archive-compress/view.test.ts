// A compressed archived chat reads as it did before it was compressed, through one mechanism
// (§app.session-list/archive-compression): every GET the pane sends about a chat answers the same for the chat
// archived and for the chat archived and compressed, read from one private checked copy
// (server/archive-compress/guard.ts, read.ts viewOf, view.ts), and every request that would act on it is refused as
// an archived chat's act is. Both kinds: an older chat (its files gzipped where they were) and a chat with a home
// (one tar.gz). The user's files, the compressed file and compressed-sessions.json stay byte for byte as
// compressing left them. Throwaway agent dir and homes root; ~/.pi untouched.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";

const scratch = realpathSync(mkdtempSync(join(tmpdir(), "sova-compressed-view-")));
const agentDir = join(scratch, "agent");
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.SOVA_CHAT_HOMES = join(scratch, "homes");
const sessionsDir = join(agentDir, "sessions", "--tmp-compressed-view--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
after(() => rmSync(scratch, { recursive: true, force: true }));

const { buildApp } = await import("../app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
// Archive compresses at the click (at-archive.test.ts); this file compresses each chat itself, so compressing is off (a test-only seam).
(await import("./auto")).compressAtArchiveForTests(false);
const { compressChat } = await import("./compress");
const { compressedChats, storeFile } = await import("./store");
const { ensureChatHome } = await import("../chat-homes/root");
const { canonicalPath } = await import("../paths");
const { addWebSession } = await import("../web-sessions");
const { listSessionsAfresh } = await import("../sessions-index");
const { setDraft } = await import("../drafts");
const { readsDir, sweepReads } = await import("./read");

const T = "2026-09-28T00:00:00.000Z";
function conversation(id: string): string {
  const lines: unknown[] = [{ type: "session", version: 3, id, timestamp: T, cwd: "/tmp" }];
  let parent: string | null = null;
  const push = (e: Record<string, unknown>) => {
    lines.push({ ...e, parentId: parent, timestamp: T });
    parent = e.id as string;
  };
  for (let i = 0; i < 6; i++) {
    push({ type: "message", id: `u${i}`, message: { role: "user", content: [{ type: "text", text: `ask ${i}` }], timestamp: 0 } });
    push({ type: "message", id: `c${i}`, message: { role: "assistant", content: [{ type: "toolCall", id: `t${i}`, name: "bash", arguments: { command: `ls ${i}` } }], stopReason: "toolUse", timestamp: 0 } });
    push({ type: "message", id: `r${i}`, message: { role: "toolResult", toolCallId: `t${i}`, toolName: "bash", content: [{ type: "text", text: `out ${i}` }], isError: false, timestamp: 0 } });
    push({ type: "message", id: `a${i}`, message: { role: "assistant", content: [{ type: "text", text: `answer ${i}` }], provider: "anthropic", model: "m", api: "anthropic-messages", stopReason: "stop", timestamp: 0 } });
  }
  return lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
}

async function call(method: string, url: string, body?: unknown): Promise<{ status: number; body: string }> {
  const res = await app.request(url, body === undefined ? { method } : { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.text() };
}

/** Every GET the pane sends about one chat (src/lib/api.ts and the components it serves), by its path or its id. */
const READS = (path: string, id: string): string[] => {
  const p = encodeURIComponent(path);
  return [
    `/api/sessions/draft?path=${p}`,
    `/api/mode?path=${p}`,
    `/api/worktrees/summary?path=${p}`,
    `/api/sessions/worker-checks?path=${p}`,
    `/api/sessions/tools?path=${p}`,
    `/api/sessions/jobs?path=${p}`,
    `/api/sessions/context-view?path=${p}`,
    `/api/sessions/context?path=${p}`,
    `/api/sessions/align-triage?path=${p}`,
    `/api/sessions/shell-output?path=${p}&entry=c1`,
    `/api/session-offers?path=${p}`,
    `/api/session-cards?path=${p}`,
    `/api/memory?path=${p}`,
    `/api/insights/session?path=${p}`,
    `/api/insights/session/workers?path=${p}`,
    `/api/playbook-runs?path=${p}`,
    `/api/claude/accounts?path=${p}`,
    `/api/baton?path=${p}`,
    `/api/sessions/profile-switch?path=${p}`,
    `/api/merge-queue/cards?session=${id}`,
    `/api/merge-queue/run-logs?session=${id}`,
    `/api/transport?session=${id}`,
  ];
};

/** What a request would act on: each refused for a compressed chat as for any archived chat's act. A draft's save
    isn't one: it writes Sova's draft store, never the chat (at-archive.test.ts). */
const ACTS = (path: string): [string, string, unknown][] => [
  ["POST", "/api/sessions/prompt", { path, text: "typed" }],
  ["POST", "/api/sessions/auto-title", { paths: [path], redo: true }],
  ["POST", `/api/mode?path=${encodeURIComponent(path)}`, { mode: "code" }],
  ["POST", "/api/session-shares", { path }],
  ["POST", "/api/sessions/title", { path, title: "x" }],
];

const sha = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex");
/** Every file and link under `dir`, with its content's hash and time. */
function tree(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (d: string) => {
    for (const n of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, n.name);
      const st = lstatSync(p);
      if (n.isDirectory()) visit(p);
      else out[p] = st.isSymbolicLink() ? `-> ${readlinkSync(p)}` : `${sha(p)}:${st.mtimeMs}`;
    }
  };
  if (existsSync(dir)) visit(dir);
  return out;
}
/** Everything Sova and the chats keep (the agent dir, the homes root, the state root), less the private copies. */
function everything(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const root of new Set([agentDir, join(scratch, "homes"), dirname(readsDir())])) Object.assign(out, tree(root));
  for (const p of Object.keys(out)) if (p.startsWith(readsDir())) delete out[p];
  return out;
}

/** An answer with what changes from one read to the next (times, a build's id) left out. */
const steady = (body: string) => body.replace(/"(set|at|checkedAt|readAt|now|generatedAt|updatedAt)":("[^"]*"|\d+)/g, '"$1":_');

const PNG = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000", "hex");

/** An archived chat with what the pane shows of it: for a chat with a home, a card and an attached image in it. */
async function archivedChat(kind: "files" | "home", id: string): Promise<{ path: string; image: string | null }> {
  let path: string;
  let image: string | null = null;
  if (kind === "files") path = canonicalPath(join(sessionsDir, `2026-09-28T00-00-00-000Z_${id}.jsonl`));
  else {
    const home = ensureChatHome(id);
    mkdirSync(join(home, "sessions"), { recursive: true });
    path = canonicalPath(join(home, "sessions", `2026-09-28T00-00-00-000Z_${id}.jsonl`));
    const helper = `019a0000-0000-7000-8000-${id.slice(-8)}0b01`;
    writeFileSync(join(home, "sessions", `2026-09-28T00-00-01-000Z_${helper}.jsonl`), conversation(helper));
    mkdirSync(join(home, "chat", "cards"), { recursive: true });
    const card = { id: "cd_1", type: "note", title: "A card kept from before", draws: "view", answerMode: "none", placement: "follow", at: T, state: "open", by: { kind: "agent" } };
    writeFileSync(join(home, "chat", "cards", `${id}.json`), JSON.stringify({ v: 1, sessionId: id, path, snapshot: { types: [], drawings: [] }, taken: true, takenAt: T, n: 1, cards: [card] }));
    mkdirSync(join(home, "chat", "attachments"), { recursive: true });
    image = join(home, "chat", "attachments", "shot.png");
    writeFileSync(image, PNG);
  }
  writeFileSync(path, conversation(id));
  addWebSession(id);
  setDraft(id, "a draft kept from before");
  assert.equal((await call("POST", "/api/sessions/archive", { path, archived: true })).status, 200);
  return { path, image };
}

const readsOf = (c: { path: string; image: string | null }, id: string) => [...READS(c.path, id), ...(c.image ? [`/api/attachment?path=${encodeURIComponent(c.image)}`] : [])];
const compress = async (path: string) => compressChat((await listSessionsAfresh()).find((r) => r.path === path)!, [], "user");

for (const kind of ["files", "home"] as const)
  describe(`a compressed archived chat, read (${kind === "files" ? "an older chat" : "a chat with a home"})`, () => {
    const id = kind === "files" ? "019a0000-0000-7000-8000-0000000f0001" : "019a0000-0000-7000-8000-0000000f0002";
    /** The same chat under another id, compressed before anything read it: no answer kept from before. */
    const cold = kind === "files" ? "019a0000-0000-7000-8000-0000000f1001" : "019a0000-0000-7000-8000-0000000f1002";
    let path = "";
    const before = new Map<string, { status: number; body: string }>();
    let files: Record<string, string> = {};

    test("every GET the pane sends answers as it did before compressing, read warm or cold", async () => {
      const chat = await archivedChat(kind, id);
      const other = await archivedChat(kind, cold);
      path = chat.path;
      for (const url of readsOf(chat, id)) before.set(url, await call("GET", url));
      await compress(chat.path);
      await compress(other.path);
      assert.equal(existsSync(path), false);
      files = everything();
      assert.ok(storeFile() in files && path.startsWith(agentDir) === (kind === "files"), "the snapshot holds the store and the chat's place");
      const differ: string[] = [];
      const coldUrls = readsOf(other, cold);
      for (const [i, url] of readsOf(chat, id).entries()) {
        const was = before.get(url)!;
        const warm = await call("GET", url);
        const fresh = await call("GET", coldUrls[i]!);
        fresh.body = fresh.body.split(cold).join(id);
        for (const [how, now] of [["warm", warm], ["cold", fresh]] as const)
          if (now.status !== was.status || steady(now.body) !== steady(was.body)) differ.push(`${how} ${url}\n  before ${was.status} ${was.body.slice(0, 300)}\n  after  ${now.status} ${now.body.slice(0, 300)}`);
      }
      assert.deepEqual(differ, [], differ.join("\n"));
      const answer = (route: string) => [...before].find(([u]) => u.startsWith(route))![1];
      assert.match(answer("/api/sessions/draft").body, /a draft kept from before/, "the draft read is a real answer");
      if (kind === "home") {
        assert.match(answer("/api/session-cards").body, /A card kept from before/, "the card is in the answer");
        assert.equal(answer("/api/attachment").status, 200, "the image is served");
      }
      for (const p of Object.keys(tree(readsDir()))) assert.ok(!p.includes(".tmp"), `no half-made copy: ${p}`);
    });

    test("every act on it is refused as an archived chat's", async () => {
      for (const [method, url, body] of ACTS(path)) {
        const r = await call(method, url, body);
        assert.equal(r.status, 409, `${method} ${url}: ${r.body}`);
        assert.equal(JSON.parse(r.body).error, "That session is archived; unarchive it first.", `${method} ${url}`);
      }
    });

    test("nothing of the chat was written or unpacked in place, and the copy goes when idle", async () => {
      assert.equal(existsSync(path), false);
      assert.ok(compressedChats()[id]);
      // Nothing at all outside the copies: no state written by a read, keyed by the copy or not.
      assert.deepEqual(everything(), files);
      for (const p of Object.keys(everything())) if (!lstatSync(p).isSymbolicLink()) assert.ok(!readFileSync(p).includes(readsDir()), `${p} names a copy`);
      // The copy is private: folders 0700, files 0600.
      const modes = (d: string): string[] =>
        readdirSync(d, { withFileTypes: true }).flatMap((n) => {
          const p = join(d, n.name);
          const m = (lstatSync(p).mode & 0o777).toString(8);
          return n.isDirectory() ? [`${m} dir`, ...modes(p)] : [`${m} file`];
        });
      const seen = modes(join(readsDir(), id));
      assert.ok(seen.length > 0);
      for (const m of seen) assert.ok(m === "700 dir" || m === "600 file", `${m} in the copy`);
      assert.ok(sweepReads(Date.now() + 60 * 60_000) > 0);
      assert.deepEqual(readdirSync(readsDir()), []);
    });
  });

describe("a share of a chat that is compressed later", () => {
  test("its public view reads as before, from the copy; the chat stays compressed", async () => {
    const { sessionShareView, sourceReadable, resetShareViewCache } = await import("../session-share-view");
    for (const [kind, id] of [["files", "019a0000-0000-7000-8000-0000000f2001"], ["home", "019a0000-0000-7000-8000-0000000f2002"]] as const) {
      const chat = await archivedChat(kind, id);
      const src = { sessionPath: chat.path, cutEntryId: "a3", from: null, title: "T", sharedAt: T, mode: "snapshot" as const };
      const was = await sessionShareView(src);
      assert.ok(was && was.items.length > 0, "a real view before");
      await compress(chat.path);
      resetShareViewCache(); // read cold: nothing parsed before compressing
      assert.deepEqual(await sessionShareView(src), was, kind);
      assert.equal(await sourceReadable(src), true);
      assert.equal(existsSync(chat.path), false);
      assert.ok(compressedChats()[id]);
    }
  });
});

describe("inside a read of a compressed chat", () => {
  test("no chat starts, whatever asks", async () => {
    const { acquireChatHandle } = await import("../chat-handle");
    const { withView } = await import("./view");
    const id = "019a0000-0000-7000-8000-0000000f3001";
    const chat = await archivedChat("files", id);
    await compress(chat.path);
    const { viewOf } = await import("./read");
    const held = await viewOf(compressedChats()[id]!);
    try {
      await assert.rejects(withView(held.view, () => acquireChatHandle(held.view.conversation)), /That session is archived; unarchive it first\./);
    } finally {
      held.release();
    }
  });
});

describe("a Transport of a compressed chat", () => {
  test("the dialog and the start both refuse it in their own words; nothing of it changes", async () => {
    for (const [kind, id] of [["files", "019a0000-0000-7000-8000-0000000f4001"], ["home", "019a0000-0000-7000-8000-0000000f4002"]] as const) {
      const chat = await archivedChat(kind, id);
      await compress(chat.path);
      const was = everything();
      const preview = await call("GET", `/api/transport/preview?path=${encodeURIComponent(chat.path)}`);
      assert.equal(preview.status, 200, preview.body);
      assert.equal(JSON.parse(preview.body).refusal, "A compressed chat can't be transported.", `${kind}: the dialog`);
      // The guard leaves the start to its route (it answers its own page-only refusal here, never the archived one)…
      const routed = await call("POST", "/api/transport", { path: chat.path, mode: "move", peer: "nobody" });
      assert.equal(routed.status, 403, routed.body);
      assert.match(JSON.parse(routed.body).error, /Only you start a transport/);
      // …and the start itself, as the page's click reaches it, refuses it in the dialog's words.
      const { startTransport } = await import("../transport/source");
      const start = await startTransport({ path: chat.path, mode: "move", peer: "nobody" } as Parameters<typeof startTransport>[0]);
      assert.deepEqual(start, { ok: false, status: 409, error: "A compressed chat can't be transported." }, `${kind}: the start`);
      assert.equal(existsSync(chat.path), false);
      assert.ok(compressedChats()[id]);
      assert.deepEqual(everything(), was, `${kind}: nothing written`);
    }
  });
});

describe("an act with a big body", () => {
  test("naming a compressed chat is refused (the guard scans a body it doesn't parse); naming another chat passes", async () => {
    const id = "019a0000-0000-7000-8000-0000000f5001";
    const packed = await archivedChat("home", id);
    await compress(packed.path);
    const other = await archivedChat("files", "019a0000-0000-7000-8000-0000000f5002");
    const big = "x".repeat(70 * 1024);
    // The path field after the text, so only a scan of the whole body finds it. A send (refused) and a draft's save
    // (which may name a compressed chat: at-archive.test.ts), each with the big text.
    const raw = (path: string) => `{"text":${JSON.stringify(big)},"path":${JSON.stringify(path)}}`;
    const send = (route: string, method: string, body: string) =>
      app.request(route, { method, headers: { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)) }, body });
    const put = (path: string) => send("/api/sessions/draft", "PUT", raw(path));
    const refused = await send("/api/sessions/prompt", "POST", raw(packed.path));
    assert.equal(refused.status, 409);
    assert.deepEqual(await refused.json(), { error: "That session is archived; unarchive it first.", code: "archived" });
    assert.ok(compressedChats()[id] && !existsSync(packed.path));
    // A key spelled with an escape, which only a parse reads as "path".
    const escaped = raw(packed.path).replace('"path":', '"\\u0070ath":');
    assert.ok(escaped.includes("\\u0070ath"));
    const sly = await send("/api/sessions/prompt", "POST", escaped);
    assert.equal(sly.status, 409, "an escaped key is read as the route reads it");
    assert.equal((await sly.json()).code, "archived");
    const passed = await put(other.path);
    assert.equal(passed.status, 200, await passed.text());
    assert.equal(JSON.parse((await call("GET", `/api/sessions/draft?path=${encodeURIComponent(other.path)}`)).body).text, big);
  });

  test("a body names a chat by any value, whatever its Content-Type says; a text that only mentions one passes", async () => {
    const { createGroup, assignSession, readAssignments } = await import("../session-groups");
    const id = "019a0000-0000-7000-8000-0000000f5003";
    const packed = await archivedChat("files", id);
    const g = createGroup("Kept");
    assert.ok(g.ok);
    assert.ok(assignSession(id, g.group.id).ok);
    await compress(packed.path);
    // By its id, in a field the guard never named before: the group's removal by id.
    const out = await call("POST", "/api/session-groups/assign", { id, groupId: null });
    assert.equal(out.status, 409, out.body);
    assert.equal(JSON.parse(out.body).code, "archived");
    assert.equal(readAssignments()[id], g.group.id, "the assignment unchanged");
    const disguised = await app.request("/api/session-groups/assign", { method: "POST", headers: { "Content-Type": "image/png" }, body: JSON.stringify({ id, groupId: null }) });
    assert.equal(disguised.status, 409, "a JSON body labelled as an image");
    assert.equal(readAssignments()[id], g.group.id, "the assignment still unchanged");
    // A JSON body sent as text/plain, and one sent as a form's type: read as the route reads it.
    // Any label: a JSON body called an image is still read by its route as JSON.
    for (const type of ["text/plain", "application/x-www-form-urlencoded", "image/png", "application/octet-stream", "application/pdf"]) {
      const res = await app.request("/api/sessions/prompt", { method: "POST", headers: { "Content-Type": type }, body: JSON.stringify({ path: packed.path, text: "typed" }) });
      assert.equal(res.status, 409, type);
      assert.equal((await res.json()).code, "archived", type);
    }
    // A message that mentions its path and id in longer words names no chat: it reaches its route.
    const other = await archivedChat("files", "019a0000-0000-7000-8000-0000000f5004");
    const said = await call("PUT", "/api/sessions/draft", { path: other.path, text: `see ${packed.path} and ${id}` });
    assert.equal(said.status, 200, said.body);
    assert.ok(compressedChats()[id] && !existsSync(packed.path));
  });
});

describe("a group holding a compressed chat", () => {
  test("is reordered and relabelled whole; a prompt to it refuses the compressed member as archived and sends nothing", async () => {
    const { createGroup, assignSession, readGroup } = await import("../session-groups");
    const packedId = "019a0000-0000-7000-8000-0000000f6001";
    const plainId = "019a0000-0000-7000-8000-0000000f6002";
    // An older chat: its group assignment is Sova's (a homed chat keeps its own inside its home, compressed with it).
    const packed = await archivedChat("files", packedId);
    await archivedChat("files", plainId);
    const g = createGroup("Mixed");
    assert.ok(g.ok);
    assert.ok(assignSession(packedId, g.group.id).ok && assignSession(plainId, g.group.id).ok);
    await compress(packed.path);
    const was = everything();
    const order = await call("PATCH", `/api/session-groups/${g.group.id}`, { order: [plainId, packedId] });
    assert.equal(order.status, 200, order.body);
    const labels = await call("PATCH", `/api/session-groups/${g.group.id}`, { labels: [{ id: packedId, label: "old" }] });
    assert.equal(labels.status, 200, labels.body);
    assert.deepEqual(readGroup(g.group.id)?.members?.map((m) => [m.id, m.label ?? null]), [[plainId, null], [packedId, "old"]], "reordered, and its label in the group");
    const prompt = await call("POST", `/api/session-groups/${g.group.id}/prompt`, { text: "hello", members: [packedId] });
    assert.equal(prompt.status, 409, prompt.body);
    assert.deepEqual(JSON.parse(prompt.body).refused.map((r: { id: string; code: string }) => [r.id, r.code]), [[packedId, "archived"]]);
    assert.ok(compressedChats()[packedId] && !existsSync(packed.path), "still compressed");
    // Only the group's own record changed.
    const now = everything();
    const changed = Object.keys(now).filter((p) => now[p] !== was[p]).concat(Object.keys(was).filter((p) => !(p in now)));
    for (const p of changed) assert.match(p, /group/i, `${p} changed`);
  });
});
