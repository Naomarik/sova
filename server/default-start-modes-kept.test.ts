// Run: pnpm test server/default-start-modes-kept.test.ts. A throwaway agent dir holding this tree's claude-code
// extension and a throwaway Claude Code directory signed in; ~/.pi and ~/.claude are never read or written.
//
// The modes Update Claude saved hold in a new chat whatever else the chat couldn't take
// (§chat.profiles/default, /applying): its model refused, a Custom board edit and its undo, a pick of no profile.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, test } from "node:test";
import { Hono } from "hono";

const REPO = resolve(import.meta.dirname, "..");
const root = realpathSync(mkdtempSync(join(tmpdir(), "sova-default-modes-kept-")));
process.on("exit", () => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
mkdirSync(join(agentDir, "extensions"), { recursive: true });
mkdirSync(claudeDir, { recursive: true });
process.env.PI_CODING_AGENT_DIR = agentDir;
process.env.CLAUDE_CONFIG_DIR = claudeDir;
symlinkSync(join(REPO, "pi-config", "extensions", "claude-code"), join(agentDir, "extensions", "claude-code"));
writeFileSync(join(claudeDir, ".credentials.json"), JSON.stringify({ claudeAiOauth: { accessToken: "t" } }));
const sessionsDir = join(agentDir, "sessions", "--tmp-builtin-update--");
mkdirSync(sessionsDir, { recursive: true });
mkdirSync(join(agentDir, "sessions", "live"), { recursive: true });
const cwd = join(root, "cwd");
mkdirSync(cwd, { recursive: true });

await import("./testing/in-process-chats");
const { disposeAllChats, getModelRuntime, warmClaudeCodeProvider } = await import("./chat-manager");
const { acquireChatHandle } = await import("./chat-handle");
const { canonicalPath } = await import("./paths");
const { startOnDefault } = await import("./default-start");
const { addWebSession } = await import("./web-sessions");
const { markOwned } = await import("./write-guard");
const { applyProfile, registerProfileRoutes } = await import("./session-profile-routes");
const { registerProfileEditorRoutes } = await import("./profile-editor-routes");
type ProfilesListing = import("../shared/profiles").ProfilesListing;
await warmClaudeCodeProvider(await getModelRuntime(), agentDir);

const sources = {
  piModels: async () => { throw new Error("offline"); },
  policy: () => ({ version: 1 as const, disabledProviders: [], disabledModels: [], subagentDisabledProviders: [], subagentDisabledModels: [] }),
};
const app = new Hono();
registerProfileRoutes(app);
registerProfileEditorRoutes(app, sources);
const call = async (method: string, path: string, body?: unknown) => {
  const r = await app.request(path, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: (await r.json()) as ProfilesListing & { error?: string } };
};

let n = 0;
async function newChat(): Promise<string> {
  const nn = String(++n).padStart(2, "0");
  const id = `0199eeee-0000-7000-8000-0000000000${nn}`;
  const path = canonicalPath(join(sessionsDir, `2026-11-25T00-00-${nn}-000Z_${id}.jsonl`));
  writeFileSync(path, `${JSON.stringify({ type: "session", version: 3, id, timestamp: `2026-11-25T00:00:${nn}.000Z`, cwd })}\n`);
  markOwned(path);
  addWebSession(id);
  return path;
}

after(async () => {
  await disposeAllChats();
});

const modesOf = async (path: string) => { const m = (await acquireChatHandle(path)).mirror.mode; return [m.mode, ...m.minorModes]; };
const SAVED = ["delegate", "align", "spec"];

let saved = false;
/** A new chat on the default, after Update Claude saved the modes into it. */
async function chatOnSaved(): Promise<string> {
  if (!saved) {
    const first = await newChat();
    assert.ok((await startOnDefault(first, cwd, false)).ok);
    await (await acquireChatHandle(first)).switchMode({ mode: "delegate", minorModes: ["align", "spec"] });
    assert.equal((await call("POST", "/api/profiles/update-from-chat", { path: first, cwd })).status, 200);
    saved = true;
  }
  return newChat();
}

const keyOn = async (path: string) => (await (await acquireChatHandle(path)).chatProfileState()).current.key;
/** A board edit as the page sends it, with the card it started from, or without (an older page). */
const board = (remove: string[], from = true) => ({ remove, grant: [], ...(from ? { from: { source: "user" as const, id: "claude" } } : {}) });

test("a Custom board edit, and its undo, keep the modes the chat starts with", async () => {
  // The modes it started in, then ones picked by hand on the empty screen: an edit moves tools only.
  for (const [hand, want] of [[null, SAVED], [{ mode: "normal" as const, minorModes: ["vis" as const] }, ["normal", "vis"]]] as const)
    for (const from of [true, false]) {
      const path = await chatOnSaved();
      assert.ok((await startOnDefault(path, cwd, false)).ok);
      if (hand) await (await acquireChatHandle(path)).switchMode({ ...hand, minorModes: [...hand.minorModes] });
      assert.deepEqual(await modesOf(path), want);
      for (const remove of [["web"], ["web", "mcp"], []]) {
        const r = await applyProfile(path, board(remove, from));
        assert.ok(r.ok, JSON.stringify(r));
        assert.deepEqual(await modesOf(path), want, `tools off: ${remove.join() || "none"}, by hand: ${!!hand}, from: ${from}`);
      }
      assert.equal(await keyOn(path), "user:claude", "undone: on the default's card again, though nobody chose it");
    }
});

test("a pick of no profile gives a default nobody chose whole, its modes too", async () => {
  const path = await chatOnSaved();
  assert.ok((await startOnDefault(path, cwd, false)).ok);
  for (const none of [null, "off", "default"]) {
    const r = await applyProfile(path, none);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual([await keyOn(path), ...(await modesOf(path))], ["user:claude", ...SAVED], String(none));
  }
});

test("a card that sets no modes, picked after a board edit, starts in the saved default modes", async () => {
  const file = join(agentDir, "sova", "session-profiles.json");
  const path = await chatOnSaved();
  const was = JSON.parse(readFileSync(file, "utf8")) as { version: 1; profiles: unknown[] };
  writeFileSync(file, JSON.stringify({ ...was, profiles: [...was.profiles, { id: "plain", label: "Plain" }] }));
  assert.ok((await startOnDefault(path, cwd, false)).ok);
  for (const pick of [board(["web"]), { source: "user" as const, id: "plain" }]) assert.ok((await applyProfile(path, pick)).ok);
  assert.deepEqual(await modesOf(path), ["normal"], "the edited profile's modes don't stick to the next card");
});

test("a default whose model can't be used still gives a new chat its modes", async () => {
  const path = await chatOnSaved();
  writeFileSync(join(agentDir, "model-policy.json"), JSON.stringify({ version: 1, disabledProviders: [], disabledModels: ["claude-code-cli/claude-opus-5-5"], subagentDisabledProviders: [], subagentDisabledModels: [] }));
  const r = await startOnDefault(path, cwd, false);
  assert.equal(r.ok, false, "the empty screen still says the profile wasn't applied");
  assert.deepEqual(await modesOf(path), SAVED);
  // A board edit there and its undo: the profile still can't be picked whole, so its helpers alone, the modes kept.
  for (const remove of [["web"], []]) {
    const edit = await applyProfile(path, board(remove));
    assert.ok(edit.ok, JSON.stringify(edit));
    assert.deepEqual(await modesOf(path), SAVED, `tools off: ${remove.join() || "none"}`);
  }
});

test("a pick after a default refused whole puts back the modes the default gave, as after a profile", async () => {
  // Still refused, from the test above. "plain" sets no modes; a helper profile picked alone sets none either.
  const lib = join(agentDir, "subagent-profiles.json");
  const was = JSON.parse(readFileSync(lib, "utf8")) as { version: 1; profiles: { id: string; name: string }[] };
  writeFileSync(lib, JSON.stringify({ ...was, profiles: [...was.profiles, { ...was.profiles.find((p) => p.id === "claude")!, id: "solo", name: "Solo" }] }));
  for (const pick of [{ source: "user" as const, id: "plain" }, "library:solo"]) {
    const path = await chatOnSaved();
    assert.equal((await startOnDefault(path, cwd, false)).ok, false);
    assert.deepEqual(await modesOf(path), SAVED);
    const r = await applyProfile(path, pick);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(await modesOf(path), ["normal"], JSON.stringify(pick));
  }
  const path = await chatOnSaved();
  assert.equal((await startOnDefault(path, cwd, false)).ok, false);
  for (const pick of [board(["web"]), { source: "user" as const, id: "plain" }]) assert.ok((await applyProfile(path, pick)).ok);
  assert.deepEqual(await modesOf(path), ["normal"], "with a board edit in between too");
});

test("a start whose profile comes next leaves nothing of a refused default on the session", async () => {
  const path = await chatOnSaved();
  assert.equal((await startOnDefault(path, cwd, false, undefined, true)).ok, false);
  assert.deepEqual(await modesOf(path), ["normal"]);
  assert.doesNotMatch(readFileSync(path, "utf8"), /"customType":"mode"/, "not pinned either");
});
