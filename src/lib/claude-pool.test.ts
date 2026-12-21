import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClaudePoolInfo, ClaudePoolLogin } from "../../shared/protocol";
import { accountUsage, deviceLoginChip, handOverReason, heldBy, holderBlock, heldLoginsWarning, holderChip, movingText, poolActions, removeLoginQuestion, usageText } from "./claude-pool";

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
  const none = { returnable: false, pinnable: true, signIn: false, openMesh: false };
  assert.deepEqual(poolActions(login()), { ...none, returnable: true });
  assert.deepEqual(poolActions(login({ holder: { device: "desk", label: "Desk", free: true, stuck: false, since: 1 } })), none);
  assert.deepEqual(poolActions(login({ holder: { device: "desk", label: "Desk", free: false, stuck: true, since: 1 } })), { ...none, signIn: true });
  assert.deepEqual(poolActions(login({ returnAsked: true })), none);
  assert.deepEqual(poolActions(login({ standing: { state: "auth" } })), { ...none, returnable: true, signIn: true });
  // A Mac's keychain login moves when asked like any other (§app.claude-logins/macos-keychain).
  assert.deepEqual(poolActions(login({ staysHere: true })), { ...none, returnable: true });
  // A dropped request (20 minutes) offers Return again.
  assert.deepEqual(poolActions(login({ returnExpired: true, returnAskedAt: 1 })), { ...none, returnable: true });
});

test("a holder apart by a grant: neither Return nor pin, Open Mesh and Sign In Again instead, either way round", () => {
  for (const access of ["not-shared", "denied"] as const) {
    const l = login({ holder: { device: "mac", label: "MacBook", free: false, stuck: false, since: 1, access } });
    // Open Mesh only where this device's switch is the cause; a refusal is the holder's switch.
    assert.deepEqual(poolActions(l), { returnable: false, pinnable: false, signIn: true, openMesh: access === "not-shared" });
    assert.deepEqual({ text: holderChip(l, "desk").text, tone: holderChip(l, "desk").tone }, { text: "MacBook · not shared", tone: "warn" });
    assert.equal(holderChip(l, "desk").title, movingText(l));
  }
  const words = (["not-shared", "denied"] as const).map((access) => movingText(login({ holder: { device: "mac", label: "MacBook", free: false, stuck: false, since: 1, access } })));
  assert.deepEqual(words, [
    "This device doesn't share logins with MacBook, so it can't ask for this login.",
    "MacBook doesn't share logins with this device, so it can't ask for this login.",
  ]);
});

test("moving and usage words", () => {
  assert.equal(movingText(login()), undefined);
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
  for (const w of [one.ask, one.switch]) assert.match(w, /^Mac holds 1 Claude login\. .* it can't come back to this device\.$/);
  for (const w of [two.ask, two.switch]) assert.match(w, /^Mac holds 2 Claude logins\. .* they can't come back to this device\.$/);
  assert.equal(two.row, "Sync logins is off for Mac, so the 2 Claude logins it holds can't come back to this device.");
});

test("a Return's state on the row: asked, the holder's reason it can't, a new try, dropped after 20 minutes", () => {
  const mac = { device: "mac", label: "MacBook", free: false, stuck: false, since: 1 };
  const locked = { reason: "keychain-locked" as const, at: 100 };
  assert.equal(movingText(login({ holder: mac, returnAsked: true, returnAskedAt: 50 })), "Returning after the current turn");
  // Its report after the ask answers it; a Return asked after the report is a new try.
  assert.equal(movingText(login({ holder: mac, returnAsked: true, returnAskedAt: 50, cantHandOver: locked })), "MacBook couldn't return it: its keychain is locked");
  assert.equal(movingText(login({ holder: mac, cantHandOver: locked })), "MacBook couldn't return it: its keychain is locked");
  // Free at a keeper Mac, kept for a pin or a pull: handed over, not returned.
  assert.equal(movingText(login({ holder: { ...mac, free: true }, cantHandOver: locked })), "MacBook couldn't hand it over: its keychain is locked");
  assert.equal(movingText(login({ holder: mac, returnAsked: true, returnAskedAt: 150, cantHandOver: locked })), "Returning after the current turn");
  assert.equal(movingText(login({ holder: mac, returnExpired: true, returnAskedAt: 50 })), "MacBook didn't return it");
  assert.equal(movingText(login({ holder: mac })), undefined);
});

test("handOverReason: every code the holder publishes reads as its own phrase, an unknown one still as a sentence end", () => {
  const codes = ["keychain-locked", "keychain-timeout", "keychain-unreadable", "something-new"];
  const phrases = codes.map(handOverReason);
  assert.equal(new Set(phrases).size, codes.length);
  for (const p of phrases) assert.match(p, /^[a-z].*[^.]$/);
});

test("holderBlock: offline, then not shared, then the holder's can't-hand-over; null for free, held here, or pullable", () => {
  const pool = (up: boolean): ClaudePoolInfo => ({
    self: "desk",
    keeper: { id: "desk", label: "Desk", up: true },
    devices: [
      { id: "desk", label: "Desk", self: true, up: true, logins: [] },
      { id: "mac", label: "MacBook", self: false, up, logins: [] },
    ],
    logins: [],
  });
  const mac = (over: Partial<ClaudePoolLogin["holder"]> = {}) => ({ device: "mac", label: "MacBook", free: false, stuck: false, since: 1, ...over });
  const locked = { reason: "keychain-locked" as const, at: 100 };
  const all = login({ holder: mac({ access: "not-shared" }), cantHandOver: locked });
  assert.equal(holderBlock(all, pool(false))?.short, "MacBook is offline");
  assert.equal(holderBlock(login({ holder: mac({ stuck: true }) }), pool(true))?.short, "MacBook is offline");
  assert.deepEqual(holderBlock(all, pool(true)), { code: "not-shared", short: "Not shared with MacBook", long: "This device doesn't share logins with MacBook, so it can't ask for this login." });
  assert.deepEqual(holderBlock(login({ holder: mac(), cantHandOver: locked }), pool(true)), { code: "stays", short: "Stays on MacBook", long: "MacBook couldn't return it: its keychain is locked" });
  // A new ask after the report, or a dropped one, can be tried again.
  assert.equal(holderBlock(login({ holder: mac(), cantHandOver: locked, returnAsked: true, returnAskedAt: 150 }), pool(true)), null);
  assert.equal(holderBlock(login({ holder: mac(), returnExpired: true }), pool(true)), null);
  assert.equal(holderBlock(login({ holder: mac() }), pool(true)), null);
  assert.equal(holderBlock(login({ holder: mac({ free: true, access: "not-shared" }) }), pool(true)), null);
  // Free at a keeper Mac that can't hand it over (kept for a pin or a pull): a pick would be a refused borrow.
  assert.deepEqual(holderBlock(login({ holder: mac({ free: true }), cantHandOver: locked }), pool(true)), { code: "stays", short: "Stays on MacBook", long: "MacBook couldn't hand it over: its keychain is locked" });
  // …but not while the keeper is offline (the picker's own "Keeper offline"). A newer pin clears the report on the server.
  assert.equal(holderBlock(login({ holder: mac({ free: true }), cantHandOver: locked }), pool(false)), null);
  assert.equal(holderBlock(login({ holder: { device: "desk", label: "Desk", free: false, stuck: false, since: 1 } }), pool(true)), null);
});

test("Remove Login asks what goes away and what stays, after who goes back to No preference", () => {
  assert.equal(removeLoginQuestion("Login 2", false), "Sova signs Login 2 out of Claude Code and deletes its directory. Its sessions' transcripts stay; work on it moves to the next login.");
  assert.equal(
    removeLoginQuestion("Work", true, ["Proof Org"]),
    "Used by Proof Org: they go back to No preference. Work leaves the pool on every device: the device that has it stops its Claude processes on it and deletes its copy. Transcripts stay.",
  );
  assert.equal(removeLoginQuestion("Work", false, []), removeLoginQuestion("Work", false), "no one using it says nothing of it");
});
