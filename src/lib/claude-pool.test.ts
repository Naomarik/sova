import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClaudePoolInfo, ClaudePoolLogin } from "../../shared/protocol";
import { accountUsage, deviceLoginChip, heldBy, heldLoginsWarning, holderChip, movingText, poolActions, usageText } from "./claude-pool";

const login = (over: Partial<ClaudePoolLogin> = {}): ClaudePoolLogin => ({
  id: "l-000000a1",
  identity: { email: "one@example.com", accountUuid: "acct-one" },
  addedAt: 1,
  enabled: true,
  holder: { device: "desk", label: "Desk", free: false, stuck: false, since: 1 },
  pin: null,
  standing: { state: "ready" },
  ...over,
});

test("the holder chip: this device, another device, free, stuck — each a different word", () => {
  const words = [
    holderChip(login(), "desk").text,
    holderChip(login(), "phone").text,
    holderChip(login({ holder: { device: "desk", label: "Desk", free: true, stuck: false, since: 1 } }), "phone").text,
    holderChip(login({ holder: { device: "desk", label: "Desk", free: false, stuck: true, since: 1 } }), "phone").text,
  ];
  assert.deepEqual(words, ["This device", "Desk", "Free", "Stuck on Desk"]);
  assert.equal(new Set(words).size, 4);
});

test("actions: Return only for a held login not already leaving; Sign In Again for stuck or signed-out", () => {
  assert.deepEqual(poolActions(login()), { returnable: true, pinnable: true, signIn: false });
  assert.deepEqual(poolActions(login({ holder: { device: "desk", label: "Desk", free: true, stuck: false, since: 1 } })), { returnable: false, pinnable: true, signIn: false });
  assert.deepEqual(poolActions(login({ holder: { device: "desk", label: "Desk", free: false, stuck: true, since: 1 } })), { returnable: false, pinnable: true, signIn: true });
  assert.deepEqual(poolActions(login({ returnAsked: true })), { returnable: false, pinnable: true, signIn: false });
  assert.deepEqual(poolActions(login({ standing: { state: "auth" } })), { returnable: true, pinnable: true, signIn: true });
  // A Mac's keychain-only login never leaves it: no Return, no pin (§app.claude-logins/macos-keychain).
  assert.deepEqual(poolActions(login({ staysHere: true })), { returnable: false, pinnable: false, signIn: false });
});

test("moving and usage words", () => {
  assert.equal(movingText(login()), undefined);
  assert.equal(movingText(login({ staysHere: true, moving: { op: "leave", state: "draining", reason: "idle" } })), "Stays on this Mac: its sign-in is in the macOS keychain, which the pool can't move.");
  assert.equal(movingText(login({ returnAsked: true })), "Returning after the current turn");
  assert.match(movingText(login({ moving: { op: "leave", state: "draining", reason: "limit" } }))!, /hit its limit/);
  assert.match(movingText(login({ moving: { op: "leave", state: "sending", reason: "idle" } }))!, /keeper/);
  assert.equal(usageText(login({ usage: { fiveHour: 41.6, sevenDay: 18, at: 1 } }), 2), "5h 42% · weekly 18%");
  assert.equal(usageText(login(), 2), undefined);
});

test("usage: a window's figure shows only until that window resets", () => {
  const H = 3600_000;
  const D = 24 * H;
  const at = 1_000 * D;
  const u = (over: Partial<NonNullable<ClaudePoolLogin["usage"]>> = {}) => login({ usage: { fiveHour: 50, sevenDay: 100, at, ...over } });
  // With resets published: each figure goes exactly at its own reset.
  const r = { fiveHourResetsAt: at + 2 * H, sevenDayResetsAt: at + 2 * D };
  assert.equal(usageText(u(r), at + 2 * H - 1), "5h 50% · weekly 100%");
  assert.equal(usageText(u(r), at + 2 * H), "weekly 100%");
  assert.equal(usageText(u(r), at + 2 * D), undefined);
  // With none published: a figure older than its window has reset for sure.
  assert.equal(usageText(u(), at + 5 * H - 1), "5h 50% · weekly 100%");
  assert.equal(usageText(u(), at + 5 * H), "weekly 100%");
  assert.equal(usageText(u(), at + 7 * D), undefined);
  // The account head: the newest reading, less what has reset; an older reading never stands in.
  const old = login({ id: "l-old", usage: { fiveHour: 10, sevenDay: 20, at: at - D, fiveHourResetsAt: at + 9 * D, sevenDayResetsAt: at + 9 * D } });
  const fresh = login({ id: "l-new", usage: { sevenDay: 100, at, sevenDayResetsAt: at + D } });
  assert.equal(accountUsage([old, fresh], at + 1), "weekly 100%");
  assert.equal(accountUsage([old, fresh], at + D), undefined);
  assert.equal(accountUsage([login()], at), undefined);
});

test("the Mesh page chip names what a device holds, or says it holds none", () => {
  const pool: ClaudePoolInfo = {
    self: "desk",
    keeper: { id: "desk", label: "Desk", up: true },
    devices: [
      { id: "desk", label: "Desk", self: true, up: true, logins: ["l-000000a1"] },
      { id: "phone", label: "Phone", self: false, up: true, logins: [] },
    ],
    logins: [login()],
  };
  assert.equal(deviceLoginChip(pool, "desk").text, "Claude: one@example.com");
  assert.equal(deviceLoginChip(pool, "phone").text, "No Claude login");
});

test("the Mesh page's Sync logins warning counts what a device holds, used or kept free", () => {
  const at = (device: string, free = false) => ({ device, label: device, free, stuck: false, since: 1 });
  const pool: ClaudePoolInfo = {
    self: "desk",
    keeper: { id: "mac", label: "Mac", up: true },
    devices: [],
    logins: [login({ id: "a", holder: at("mac") }), login({ id: "b", holder: at("mac", true) }), login({ id: "c", holder: at("desk") })],
  };
  assert.equal(heldBy(pool, "mac"), 2);
  assert.equal(heldBy(pool, "phone"), 0);
  assert.equal(heldLoginsWarning(0, "Mac"), undefined);
  const one = heldLoginsWarning(1, "Mac")!;
  const two = heldLoginsWarning(2, "Mac")!;
  assert.match(one.switch, /^Mac holds 1 Claude login\. .*ask for it back\.$/);
  assert.match(two.switch, /^Mac holds 2 Claude logins\. .*ask for them back\.$/);
  assert.match(two.row, /Sync logins is off for Mac.*the 2 Claude logins it holds/);
});
