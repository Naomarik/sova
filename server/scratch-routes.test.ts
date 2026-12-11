// Route pins for scratch sessions: POST /api/sessions { scratch: true } and POST /api/sessions/delete, against the real
// app in an isolated agent dir (chats open in this process; no prompt, no model call).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

const dir = mkdtempSync(join(tmpdir(), "sova-scratch-routes-"));
process.env.PI_CODING_AGENT_DIR = dir;
process.env.SOVA_CHAT_HOMES = join(dir, "chat-homes");
writeFileSync(join(dir, "settings.json"), JSON.stringify({ retry: { enabled: false } }));
writeFileSync(join(dir, "auth.json"), JSON.stringify({ anthropic: { type: "api_key", key: "test" }, local: { type: "api_key", key: "test" } }));
// A model whose api no provider streams: a first message is written, and its reply fails at once, with no fetch.
writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { local: { baseUrl: "http://127.0.0.1:9/v1", api: "sova-test-no-stream", apiKey: "test", models: [{ id: "nowhere", name: "Nowhere", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 8000, maxTokens: 1000 }] } } }));
// Your profiles: one that turns everything on, one on the model above, one that sets nothing.
mkdirSync(join(dir, "sova"), { recursive: true });
writeFileSync(join(dir, "sova", "session-profiles.json"), JSON.stringify({ version: 1, profiles: [
  { id: "aligned", label: "Aligned delegate", mode: "delegate", minorModes: ["vis", "align", "spec"] },
  { id: "aligned-local", label: "Aligned local", mode: "delegate", minorModes: ["vis", "align", "spec"], model: "local/nowhere" },
  { id: "plain", label: "Plain", description: "Changes nothing." },
] }));
const modeFile = join(dir, "mode.json");
const MODE_DEFAULT = JSON.stringify({ version: 1, mode: "normal", strict: false, minorModes: [] });
writeFileSync(modeFile, MODE_DEFAULT);
const defaultFile = join(dir, "sova", "default-profile.json");
await import("./testing/in-process-chats");
const { buildApp } = await import("./app");
const { app } = buildApp({ extensionEntriesOf: async () => [] });
const { disposeAllChats } = await import("./chat-manager");
const { SCRATCH_LOCAL_ONLY, SCRATCH_ONLY } = await import("../shared/scratch-sessions");
const { restoreActive, MODE_ENTRY_TYPE } = await import("../pi-config/extensions/mode/state.ts");
// A helpers library of one, so a start may name its helpers.
const sp = await import("../pi-config/extensions/subagents/subagent-profiles.ts");
sp.writeSubagentProfiles(dir, { version: 1, profiles: [sp.legacyProfile(dir, "house", "House")] });
const { acquireChat, disposeHeldChat } = await import("./chat-manager");
const { resolveDefaultProfile } = await import("./default-profile");

after(async () => {
  await disposeAllChats();
  rmSync(dir, { recursive: true, force: true });
});

const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const scratchRoot = join(dir, "sova", "scratch");
const folders = () => (existsSync(scratchRoot) ? readdirSync(scratchRoot) : []);

test("a scratch session runs in a fresh empty folder of its own, never the one sent; its mark lives in its home", async () => {
  const elsewhere = join(dir, "elsewhere");
  mkdirSync(elsewhere, { recursive: true });
  const a = await post("/api/sessions", { scratch: true, cwd: elsewhere });
  const sa = (await a.json()) as { path: string; id: string; cwd: string; scratch?: boolean };
  assert.equal(a.status, 201, JSON.stringify(sa));
  const b = (await (await post("/api/sessions", { scratch: true })).json()) as { cwd: string; scratch?: boolean };
  assert.equal(sa.scratch, true);
  assert.equal(b.scratch, true);
  assert.notEqual(sa.cwd, elsewhere);
  assert.equal(dirname(sa.cwd), scratchRoot);
  assert.equal(dirname(b.cwd), scratchRoot);
  assert.notEqual(sa.cwd, b.cwd, "one folder each");
  assert.deepEqual(readdirSync(sa.cwd), [], "empty");
  // Homed (the default for new chats): the mark is in <home>/chat/meta.json, so it survives a restart; the server-wide list doesn't hold it.
  const meta = JSON.parse(readFileSync(join(process.env.SOVA_CHAT_HOMES!, sa.id, "chat", "meta.json"), "utf8")) as Record<string, unknown>;
  assert.deepEqual(meta["scratch-sessions.json"], [sa.id]);
  const wide = join(dir, "sova", "scratch-sessions.json");
  assert.ok(!existsSync(wide) || !(JSON.parse(readFileSync(wide, "utf8")) as string[]).includes(sa.id));
  // An ordinary start is never scratch.
  const plain = (await (await post("/api/sessions", { cwd: elsewhere })).json()) as { scratch?: boolean; cwd: string };
  assert.equal(plain.scratch, undefined);
  assert.equal(plain.cwd, elsewhere);
});

test("refused starts leave no folder: with a target, or a scratch that isn't a boolean", async () => {
  const before = folders().length;
  const t = await post("/api/sessions", { scratch: true, target: "box", remoteCwd: "/srv" });
  assert.equal(t.status, 400);
  assert.deepEqual(await t.json(), { error: SCRATCH_LOCAL_ONLY });
  assert.equal((await post("/api/sessions", { scratch: "yes" })).status, 400);
  assert.equal(folders().length, before);
});

test("POST /api/sessions/delete: 400 outside the sessions dir, 404 missing, 409 with the sentence, then { deletedId }", async () => {
  assert.equal((await post("/api/sessions/delete", { path: "/etc/passwd.jsonl" })).status, 400);
  assert.equal((await post("/api/sessions/delete", {})).status, 400);
  assert.equal((await post("/api/sessions/delete", { path: join(dir, "sessions", "--x--", "missing.jsonl") })).status, 404);
  const elsewhere = join(dir, "elsewhere");
  const plain = (await (await post("/api/sessions", { cwd: elsewhere })).json()) as { path: string };
  const refused = await post("/api/sessions/delete", { path: plain.path });
  assert.equal(refused.status, 409);
  assert.deepEqual(await refused.json(), { error: SCRATCH_ONLY });
  assert.equal(existsSync(plain.path), true);
  const s = (await (await post("/api/sessions", { scratch: true })).json()) as { path: string; id: string; cwd: string };
  const ok = await post("/api/sessions/delete", { path: s.path });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { deletedId: s.id });
  assert.equal(existsSync(s.path), false);
  assert.equal(existsSync(s.cwd), false);
  assert.equal(existsSync(join(process.env.SOVA_CHAT_HOMES!, s.id)), false, "its home goes too");
});

test("a start in a scratch session's folder (Run Again, a playbook in a new chat) is a new scratch session in a fresh folder", async () => {
  const s = (await (await post("/api/sessions", { scratch: true })).json()) as { cwd: string };
  for (const cwd of [s.cwd, `${s.cwd}/`]) {
    const r = await post("/api/sessions", { cwd });
    const out = (await r.json()) as { cwd: string; scratch?: boolean };
    assert.equal(r.status, 201, JSON.stringify(out));
    assert.equal(out.scratch, true, "never an ordinary chat");
    assert.notEqual(out.cwd, s.cwd, "its own folder");
    assert.equal(dirname(out.cwd), scratchRoot);
  }
  assert.deepEqual(readdirSync(s.cwd), [], "nothing started in the first one's folder");
});

// ── Modes (§app.session-list/scratch): a new scratch session starts in normal, align and spec off, pinned ─────────

type Entry = { type: string; customType?: string; message?: { role?: string } };
const entries = (path: string): Entry[] => readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Entry);
/** The mode and minor modes the branch's newest mode entry pins, or null when none does. */
const pinned = (path: string) => {
  const a = restoreActive(entries(path) as never);
  return a ? { mode: a.mode, minorModes: [...a.minorModes] } : null;
};
/** The mode a chat opened fresh on the session holds. */
const reopened = async (path: string) => {
  await disposeHeldChat(path, "test");
  const s = (await acquireChat(path)).modeState;
  return { mode: s.mode, minorModes: [...s.minorModes] };
};
/** Runs `fn` with `profile` as this computer's default and mode.json as `mode`, then puts both back. */
async function withDefault<T>(profile: string | null, mode: object | null, fn: () => Promise<T>): Promise<T> {
  if (profile) writeFileSync(defaultFile, JSON.stringify({ version: 1, profile }));
  if (mode) writeFileSync(modeFile, JSON.stringify({ version: 1, strict: false, ...mode }));
  try {
    return await fn();
  } finally {
    rmSync(defaultFile, { force: true });
    writeFileSync(modeFile, MODE_DEFAULT);
  }
}
const ALL_ON = { mode: "delegate", minorModes: ["align", "spec", "vis"] };
const SCRATCH = { mode: "normal", minorModes: ["vis"] };

test("on a default with Delegate, align, spec and vis: a scratch session starts in normal with vis only, pinned; an ordinary chat keeps them", async () => {
  await withDefault("aligned", null, async () => {
    assert.equal((await resolveDefaultProfile()).row.key, "user:aligned", "the default is the profile");
    const plain = (await (await post("/api/sessions", { cwd: join(dir, "elsewhere") })).json()) as { path: string };
    assert.deepEqual(pinned(plain.path), ALL_ON, "an ordinary chat on the default has them all");
    const r = await post("/api/sessions", { scratch: true });
    const s = (await r.json()) as { path: string; scratch?: boolean; defaultNotApplied?: unknown };
    assert.equal(r.status, 201, JSON.stringify(s));
    assert.equal(s.scratch, true);
    assert.equal(s.defaultNotApplied, undefined, "the default applied as ever");
    assert.deepEqual(pinned(s.path), SCRATCH);
    // A later change of the default never moves it.
    writeFileSync(modeFile, JSON.stringify({ version: 1, mode: "delegate", strict: false, minorModes: ["align"] }));
    assert.deepEqual(await reopened(s.path), SCRATCH);
  });
});

test("a scratch session started on a named profile with Delegate (Run Again from its chip): still normal, align and spec off", async () => {
  const named = await post("/api/sessions", { scratch: true, profile: { source: "user", id: "aligned" } });
  const a = (await named.json()) as { path: string; cwd: string; profile?: { id?: string } };
  assert.equal(named.status, 201, JSON.stringify(a));
  assert.deepEqual(pinned(a.path), SCRATCH);
  assert.deepEqual(await reopened(a.path), SCRATCH);
  // Run Again from a scratch session's chip: a start in its folder with its profile.
  const again = await post("/api/sessions", { cwd: a.cwd, profile: { source: "user", id: "aligned" } });
  const b = (await again.json()) as { path: string; scratch?: boolean };
  assert.equal(again.status, 201, JSON.stringify(b));
  assert.equal(b.scratch, true);
  assert.deepEqual(pinned(b.path), SCRATCH);
});

test("a scratch session started with helpers named (no default applied) is pinned off too", async () => {
  await withDefault(null, ALL_ON, async () => {
    const r = await post("/api/sessions", { scratch: true, subagent_profile: "house" });
    const s = (await r.json()) as { path: string };
    assert.equal(r.status, 201, JSON.stringify(s));
    assert.deepEqual(pinned(s.path), SCRATCH);
  });
});

test("on a default that is normal already, a scratch session is still pinned, so a later default never moves it", async () => {
  await withDefault("plain", { mode: "normal", minorModes: [] }, async () => {
    const s = (await (await post("/api/sessions", { scratch: true })).json()) as { path: string };
    assert.deepEqual(pinned(s.path), { mode: "normal", minorModes: [] }, "pinned though nothing changed");
    writeFileSync(modeFile, JSON.stringify({ version: 1, mode: "delegate", strict: false, minorModes: ["spec"] }));
    assert.deepEqual(await reopened(s.path), { mode: "normal", minorModes: [] });
  });
});

test("a scratch session's first message goes after the switch: its mode entry comes before the message", async () => {
  const r = await post("/api/sessions", { scratch: true, profile: { source: "user", id: "aligned-local" }, prompt: "hello" });
  const s = (await r.json()) as { path: string; error?: string };
  assert.equal(r.status, 201, JSON.stringify(s));
  const isFirst = (e: Entry) => e.type === "message" && e.message?.role === "user";
  for (const end = Date.now() + 10_000; !entries(s.path).some(isFirst) && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
  const all = entries(s.path);
  const firstMessage = all.findIndex(isFirst);
  assert.ok(firstMessage > 0, "the first message is written");
  const modes = all.map((e, i) => (e.customType === MODE_ENTRY_TYPE ? i : -1)).filter((i) => i >= 0);
  assert.ok(modes.length > 0 && modes.every((i) => i < firstMessage), "every mode entry before the first message");
  assert.deepEqual(pinned(s.path), SCRATCH);
});
