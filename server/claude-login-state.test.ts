// Run: npx tsx --test server/claude-login-state.test.ts
// A chat's Claude login (§app.claude-logins/active-login), against a throwaway agent dir and
// Claude directory with synthetic logins.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ClaudeLogins } from "../pi-config/extensions/claude-code/accounts.ts";
import type { ClaudePoolInfo, ClaudePoolLogin } from "../shared/protocol";
import { handOverReason } from "../src/lib/claude-pool";
import type { PullStatus } from "./claude-pool/agent";
import { chatClaudeLogin, chooseLogin, claudeLoginAfterHello, claudeLoginMessage, isClaudeLoginEntry, LoginPick, PULL_EXPIRY_MS, pullOutcome, pullRefusal, pullSource, pullStep, sharedLoginPool, type LoginPool } from "./claude-login-state";

const root = mkdtempSync(join(tmpdir(), "sova-chat-login-"));
after(() => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const claudeDir = join(root, "claude");
mkdirSync(agentDir, { recursive: true });
mkdirSync(claudeDir, { recursive: true });
writeFileSync(join(claudeDir, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "own@example.com", organizationType: "claude_pro" } }));
const A = "l-0000000a";
const logins = new ClaudeLogins({ agentDir, env: { PI_CODING_AGENT_DIR: agentDir, CLAUDE_CONFIG_DIR: claudeDir } });
const entry = (login: string, label?: string) => ({ type: "custom", customType: "claude-login", data: { v: 1, login, ...(label ? { label } : {}) } });

test("with only Claude Code's own login: default, named by its email, and nothing to choose between", () => {
  assert.deepEqual(chatClaudeLogin([], logins), { id: "default", name: "own@example.com", email: "own@example.com", planLabel: "Pro", recorded: false, several: false });
  assert.deepEqual(claudeLoginAfterHello([], logins), { type: "claude_login", login: null }, "after a hello it is always sent: null, nothing to choose between");
});

test("the newest claude-login entry wins; before one, the login this host would start on", () => {
  writeFileSync(
    join(agentDir, "claude-accounts.json"),
    JSON.stringify({ version: 1, logins: [{ id: A, addedAt: 1, enabled: true, device: "local", label: "Work", identity: { email: "work@example.com", rateLimitTier: "default_claude_max_5x" } }], devices: { local: { order: [A, "default"] } } }),
  );
  assert.deepEqual(chatClaudeLogin([], logins), { id: A, name: "Work", email: "work@example.com", planLabel: "Max 5x", recorded: false, several: true });
  assert.equal((claudeLoginAfterHello([], logins) as { login: { id: string } }).login.id, A, "several logins: sent after a hello");
  const branch = [entry(A), { type: "message" }, entry("default")];
  assert.equal(chatClaudeLogin(branch, logins)?.id, "default");
  assert.equal(chatClaudeLogin(branch, logins)?.recorded, true);
  // A recorded login this host no longer has keeps the name the entry gave it.
  assert.equal(chatClaudeLogin([entry("l-0000dead", "gone@example.com")], logins)?.name, "gone@example.com");
});

test("the message and the entry test", () => {
  assert.equal((claudeLoginMessage([entry(A)], logins) as { type: string }).type, "claude_login");
  assert.equal(isClaudeLoginEntry(entry(A)), true);
  assert.equal(isClaudeLoginEntry({ type: "custom", customType: "sandbox" }), false);
  assert.equal(isClaudeLoginEntry(null), false);
});

test("the wire: a waiting pick rides along, and a pool with other logins makes a one-login device worth a menu", () => {
  const pending = { id: "l-0000000b", name: "b@example.com" };
  assert.deepEqual(chatClaudeLogin([entry(A)], logins, { pending })?.pending, pending);
  assert.equal(chatClaudeLogin([entry(A)], logins, { pending: null })?.pending, undefined, "no pick, no field");
  const bare = mkdtempSync(join(tmpdir(), "sova-chat-login-bare-"));
  after(() => rmSync(bare, { recursive: true, force: true }));
  const own = new ClaudeLogins({ agentDir: bare, env: { PI_CODING_AGENT_DIR: bare, CLAUDE_CONFIG_DIR: claudeDir } });
  assert.equal(chatClaudeLogin([], own, { poolOthers: () => 0 })?.several, false, "only its own login, no pool");
  assert.equal(chatClaudeLogin([], own, { poolOthers: () => 2 })?.several, true, "the pool has logins to borrow");
});

test("a pick while a reply runs waits; a later one replaces it; the chat's own login or a cancel drops it; it goes at the reply's end", () => {
  const b = { id: "l-0000000b", name: "b@example.com" };
  const c = { id: "l-0000000c", name: "c@example.com" };
  const pick = new LoginPick();
  assert.equal(pick.choose(b, A, true), "queued");
  assert.equal(pick.choose(c, A, true), "queued");
  assert.deepEqual(pick.pending, c, "picking again replaces the waiting pick");
  assert.equal(pick.choose({ id: A, name: "a" }, A, true), "cancelled", "the chat's own login cancels it");
  assert.equal(pick.pending, null);
  assert.equal(pick.choose(null, A, true), "unchanged", "nothing to cancel");
  assert.equal(pick.choose(b, A, true), "queued");
  assert.equal(pick.choose(null, A, true), "cancelled", "Cancel switch");
  // Queued, then the reply ends: the pick lands, and nothing else can be picked or cancelled meanwhile.
  assert.equal(pick.choose(c, A, true), "queued");
  const landing = pick.start();
  assert.deepEqual(landing, c, "applied at the reply's end");
  assert.equal(pick.start(), null, "once");
  assert.equal(pick.choose(b, A, false), "landing");
  assert.equal(pick.choose(null, A, false), "unchanged");
  pick.done(landing!);
  assert.deepEqual([pick.pending, pick.applying], [null, false]);
  // Idle: a pick goes now.
  assert.equal(pick.choose(b, A, false), "apply");
  assert.deepEqual(pick.start(), b);
});

// ---- A pick of another device's login (§app.claude-logins/switch-login, /switch-queue) ------------

test("a pull holds nothing: a pick or Cancel replaces it at once; on arrival it is the waiting pick; a failure drops it", () => {
  const b = { id: "l-0000000b", name: "b@example.com" };
  const c = { id: "l-0000000c", name: "c@example.com" };
  const mac = { device: "mac", from: "MacBook", at: 1 };
  const pick = new LoginPick();
  for (const busy of [false, true]) assert.equal(new LoginPick().choose(b, A, busy, mac), "pulling", "asked whether a reply runs or not");
  assert.equal(pick.choose(b, A, true, mac), "pulling");
  assert.deepEqual([pick.pulling, pick.pending, pick.applying], [{ ...b, ...mac }, null, false], "never pending, never landing");
  assert.equal(pick.start(), null, "a reply's end applies nothing while it is only asked");
  assert.equal(pick.choose(b, A, true, mac), "unchanged", "picking it again asks nothing more");
  assert.equal(pick.choose(null, A, true), "cancelled", "Cancel Pull");
  assert.equal(pick.pulling, null);
  // Another pick replaces it: a login here waits for the reply, another device's is asked instead.
  pick.choose(b, A, true, mac);
  assert.equal(pick.choose(c, A, true), "queued");
  assert.deepEqual([pick.pulling, pick.pending], [null, c]);
  assert.equal(pick.choose(b, A, true, mac), "pulling", "and back: the waiting pick goes");
  assert.equal(pick.pending, null);
  assert.equal(pick.choose({ id: A, name: "a" }, A, false), "cancelled", "the chat's own login cancels it");
  // Arrival: it becomes the waiting pick, applied as any pick is.
  pick.choose(b, A, true, mac);
  assert.deepEqual(pick.arrived(), b);
  assert.deepEqual([pick.pulling, pick.pending], [null, b]);
  assert.equal(pick.arrived(), null, "once");
  assert.deepEqual(pick.start(), b);
  pick.done(b);
  // A failure: nothing waits.
  pick.choose(c, A, false, mac);
  assert.deepEqual(pick.failed(), { ...c, ...mac });
  assert.deepEqual([pick.pulling, pick.pending, pick.failed()], [null, null, null]);
  // While a borrow lands, nothing can be pulled, as nothing can be picked.
  pick.choose(c, A, false);
  pick.start();
  assert.equal(pick.choose(b, A, false, mac), "landing");
  assert.equal(pick.pulling, null);
});

test("the wire: a pull rides along as `pulling`, never as `pending`", () => {
  const pulling = { id: "l-0000000b", name: "b@example.com", from: "MacBook" };
  const msg = chatClaudeLogin([entry(A)], logins, { pulling: { ...pulling, device: "mac", at: 5 } as typeof pulling });
  assert.deepEqual([msg?.pulling, msg?.pending], [pulling, undefined], "only its id, name and holder");
  assert.equal(chatClaudeLogin([entry(A)], logins, { pulling: null })?.pulling, undefined);
});

const B = "l-0000000b";
const poolHeld = (holder: Partial<ClaudePoolLogin["holder"]>, over: Partial<ClaudePoolLogin> = {}): ClaudePoolInfo => ({
  self: "desk",
  keeper: { id: "desk", label: "Desk", up: true },
  devices: [
    { id: "desk", label: "Desk", self: true, up: true, logins: [] },
    { id: "mac", label: "MacBook", self: false, up: true, logins: [B] },
  ],
  logins: [{ id: B, identity: { email: "b@example.com" }, addedAt: 1, enabled: true, pin: null, standing: { state: "ready" }, holder: { device: "mac", label: "MacBook", free: false, stuck: false, since: 1, ...holder }, ...over }],
});

test("what a pick is: a pull of another device's login, refused with the panel's reason, or an ordinary pick", () => {
  assert.deepEqual(pullSource(poolHeld({}), B), { pull: { device: "mac", from: "MacBook" } });
  assert.deepEqual(pullSource(poolHeld({}, { pin: "mac" }), B), { refused: "Pinned to MacBook" });
  assert.deepEqual(pullSource(poolHeld({ stuck: true }), B), { refused: "MacBook is offline" });
  assert.equal(pullSource(poolHeld({ free: true, device: "desk", label: "Desk" }), B), null, "free at the keeper: a borrow");
  assert.deepEqual(pullSource(poolHeld({ free: true, device: "mac", label: "MacBook" }, { cantHandOver: { reason: "keychain-locked", at: 1 } }), B), { refused: "Stays on MacBook" }, "free at a keeper that can't hand it over: refused, not a 30 s borrow");
  assert.equal(pullSource(poolHeld({ device: "desk", label: "Desk" }), B), null, "held here");
  assert.equal(pullSource(poolHeld({}), "l-0000dead"), null, "not in the pool");
  assert.equal(pullSource(null, B), null, "mesh off");
});

test("where a pull stands: arrived, still asked, or failed with the banner's reason", () => {
  const pull = { id: B, name: "b@example.com", device: "mac", from: "MacBook", at: 0 };
  const held = poolHeld({});
  const fail = (s: Parameters<typeof pullOutcome>[0], pool = held, now = 1) => {
    const o = pullOutcome(s, pool, pull, now);
    return o && typeof o === "object" ? o.failed : o;
  };
  assert.equal(fail({ state: "here" }), "arrived");
  assert.equal(fail({ state: "asked", at: 0 }), null);
  assert.equal(fail({ state: "reserved" }), null, "free at the keeper, kept for this device: its agent takes it");
  assert.equal(fail({ state: "none" }), null, "no pull of ours left and still on MacBook: the chat's clock decides");
  assert.equal(fail({ state: "none" }, poolHeld({ free: true, device: "desk", label: "Desk" })), "arrived", "it came back free: borrowed as any pick");
  assert.equal(fail({ state: "failed", why: "offline" }), "MacBook went offline");
  assert.equal(fail({ state: "failed", why: "not-shared" }), "This device no longer shares logins with MacBook");
  assert.equal(fail({ state: "failed", why: "denied" }), "MacBook doesn't share logins with this device");
  assert.equal(fail({ state: "failed", why: "cant-hand-over", detail: "keychain-locked" }), `MacBook couldn't hand it over: ${handOverReason("keychain-locked")}`);
  assert.equal(fail({ state: "failed", why: "taken" }, poolHeld({ device: "vps", label: "VPS" })), "VPS has b@example.com now");
  assert.equal(fail({ state: "failed", why: "expired" }), "MacBook didn't hand it over in 20 minutes");
  assert.equal(fail({ state: "asked", at: 0 }, held, PULL_EXPIRY_MS - 1), null);
  assert.equal(fail({ state: "asked", at: 0 }, held, PULL_EXPIRY_MS), "MacBook didn't hand it over in 20 minutes", "the chat's own clock is the backstop");
  assert.equal(fail({ state: "here" }, { ...held, logins: [] }), "b@example.com was removed");
  assert.equal(fail(null, held), "The mesh is off, so MacBook can't hand over b@example.com");
});

test("an ask the pool refuses says why in the banner's words", () => {
  assert.equal(pullRefusal("offline", "MacBook"), "MacBook is offline");
  assert.equal(pullRefusal("not-shared", "MacBook"), "Not shared with MacBook");
  assert.equal(pullRefusal("cant-hand-over", "MacBook"), "Stays on MacBook");
  assert.equal(pullRefusal("mesh-off", "MacBook"), "The mesh is off");
  assert.equal(pullRefusal("something new", "MacBook"), "That Claude login isn't in the pool", "an unknown code still says something");
});

/** A pool that records what the chat asked of it. */
function fakePool(view: ClaudePoolInfo | null, over: Partial<LoginPool> = {}) {
  const calls: string[] = [];
  let status: PullStatus = { state: "asked", at: 0 };
  const pool: LoginPool = {
    view: () => view,
    ask: (id) => (calls.push(`ask ${id}`), { ok: true }),
    cancel: (id) => void calls.push(`cancel ${id}`),
    done: (id) => void calls.push(`done ${id}`),
    status: () => status,
    ...over,
  };
  return { pool, calls, set: (s: PullStatus) => (status = s) };
}

test("a pick against the pool: another device's login is asked of it, a replaced or cancelled pull is withdrawn, a refusal changes nothing", () => {
  const C = "l-0000000c";
  const view = poolHeld({});
  view.logins.push({ ...view.logins[0]!, id: C, holder: { ...view.logins[0]!.holder }, pin: "mac" });
  const { pool, calls } = fakePool(view);
  const pick = new LoginPick();
  const b = { id: B, name: "b@example.com" };
  assert.equal(chooseLogin(pick, pool, b, A, false, 7), "pulling", "idle or not, the chat goes on");
  assert.deepEqual(pick.pulling, { ...b, device: "mac", from: "MacBook", at: 7 });
  assert.deepEqual(calls.splice(0), [`ask ${B}`]);
  assert.equal(chooseLogin(pick, pool, b, A, false), "unchanged", "picking it again asks nothing more");
  assert.deepEqual(calls.splice(0), []);
  // One that can't be pulled: the panel's reason, and the pull under way stays.
  assert.throws(() => chooseLogin(pick, pool, { id: C, name: "c" }, A, false), /^Error: Pinned to MacBook$/);
  assert.deepEqual([pick.pulling?.id, calls.splice(0)], [B, []]);
  // A login here replaces it: the holder is told it may keep it.
  assert.equal(chooseLogin(pick, pool, { id: "default", name: "own" }, A, true), "queued");
  assert.deepEqual([pick.pulling, calls.splice(0)], [null, [`cancel ${B}`]]);
  chooseLogin(pick, pool, b, A, true);
  assert.equal(chooseLogin(pick, pool, null, A, true), "cancelled", "Cancel Pull");
  assert.deepEqual(calls.splice(0), [`ask ${B}`, `cancel ${B}`]);
  // The pool refuses the ask: no pull is left, and the banner says why.
  const refusing = fakePool(view, { ask: () => ({ refused: "cant-hand-over" }) });
  assert.throws(() => chooseLogin(pick, refusing.pool, b, A, false), /^Error: Stays on MacBook$/);
  assert.deepEqual([pick.pulling, pick.pending], [null, null]);
});

test("each look at a pull: still asked, arrived as the waiting pick, or failed and withdrawn", () => {
  const { pool, calls, set } = fakePool(poolHeld({}));
  const pick = new LoginPick();
  assert.equal(pullStep(pick, pool), null, "no pull: nothing to look at");
  chooseLogin(pick, pool, { id: B, name: "b@example.com" }, A, false, 0);
  calls.splice(0);
  assert.equal(pullStep(pick, pool, 1), null);
  set({ state: "here" });
  assert.equal(pullStep(pick, pool, 2), "arrived");
  assert.deepEqual([pick.pulling, pick.pending, calls.splice(0)], [null, { id: B, name: "b@example.com" }, [`done ${B}`]], "nothing withdrawn: it is here");
  const again = new LoginPick();
  set({ state: "asked", at: 0 });
  chooseLogin(again, pool, { id: B, name: "b@example.com" }, A, false, 0);
  calls.splice(0);
  assert.deepEqual(pullStep(again, pool, PULL_EXPIRY_MS), { failed: "MacBook didn't hand it over in 20 minutes" });
  assert.deepEqual([again.pulling, again.pending, calls], [null, null, [`cancel ${B}`]], "the stale request is dropped, nothing fires later");
});

test("two chats pulling one login share the device's one request: it is withdrawn only when the last lets go", () => {
  const agent = fakePool(poolHeld({}));
  const pool = sharedLoginPool(agent.pool);
  const [a, b, c] = [new LoginPick(), new LoginPick(), new LoginPick()];
  const x = { id: B, name: "b@example.com" };
  chooseLogin(a, pool, x, A, false);
  chooseLogin(b, pool, x, A, true);
  assert.deepEqual(agent.calls.splice(0), [`ask ${B}`, `ask ${B}`]);
  chooseLogin(a, pool, null, A, false);
  assert.deepEqual(agent.calls.splice(0), [], "the other chat still pulls it: still asked");
  assert.equal(pullStep(b, pool, 1), null, "and it still waits for it");
  chooseLogin(c, pool, x, A, false);
  agent.set({ state: "here" });
  assert.equal(pullStep(c, pool, 2), "arrived");
  chooseLogin(b, pool, null, A, true);
  assert.deepEqual(agent.calls.splice(0), [`ask ${B}`, `cancel ${B}`], "the last chat's Cancel withdraws it; an arrival never does");
  // A refused ask holds nothing.
  const refusing = sharedLoginPool(fakePool(poolHeld({}), { ask: () => ({ refused: "offline" }) }).pool);
  assert.throws(() => chooseLogin(new LoginPick(), refusing, x, A, false), /MacBook is offline/);
});
