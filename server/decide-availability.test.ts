// The decision providers' file watch (server/decide-availability.ts): a write tells of a change only when what the
// files say about the usable providers changed, or while a provider is held out by a failure.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { providerFingerprint, watchDecisionProviders } from "./decide-availability";

const root = mkdtempSync(join(tmpdir(), "sova-providers-test-"));
after(() => rmSync(root, { recursive: true, force: true }));
const agentDir = join(root, "agent");
const stateRoot = join(root, "state");
mkdirSync(agentDir, { recursive: true });
mkdirSync(stateRoot, { recursive: true });
const auth = join(agentDir, "auth.json");

/** As pi writes it: a temp file renamed over the record. */
function writeAuth(value: unknown): void {
  writeFileSync(`${auth}.tmp`, JSON.stringify(value));
  renameSync(`${auth}.tmp`, auth);
}
const signedIn = (token: string) => ({ zai: { type: "api_key", key: "k-1" }, codex: { type: "oauth", access: token, refresh: `r-${token}`, expires: token.length * 1000 + Date.now(), accountId: "a1" } });

const SETTLE = 20;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Long enough for the watch to report a write and its settle window to pass. */
const heard = () => sleep(SETTLE + 400);

test("a token refresh reads the same; a provider signed in or out, or a key cleared, does not; never the secret", () => {
  writeAuth(signedIn("t-one"));
  const a = providerFingerprint("auth.json", auth);
  writeAuth(signedIn("t-two-refreshed"));
  assert.equal(providerFingerprint("auth.json", auth), a, "a refreshed token");
  writeAuth({ ...signedIn("t-two"), deepseek: { type: "api_key", key: "k-2" } });
  assert.notEqual(providerFingerprint("auth.json", auth), a, "a provider signed in");
  writeAuth({ codex: signedIn("t").codex });
  assert.notEqual(providerFingerprint("auth.json", auth), a, "a provider signed out");
  writeAuth({ ...signedIn("t"), zai: { type: "api_key", key: "" } });
  assert.notEqual(providerFingerprint("auth.json", auth), a, "a key cleared");
  assert.ok(!providerFingerprint("auth.json", auth).includes("k-1"), "a digest, not the text");
  // The settings and the Jev key count by their whole text.
  const decisions = join(stateRoot, "decisions.json");
  writeFileSync(decisions, JSON.stringify({ fallback: "m-1" }));
  const d = providerFingerprint("decisions.json", decisions);
  writeFileSync(decisions, JSON.stringify({ fallback: "m-2" }));
  assert.notEqual(providerFingerprint("decisions.json", decisions), d, "the fallback model changed");
  assert.equal(providerFingerprint("auth.json", join(root, "missing.json")), "", "missing");
});

test("through the real watch: a refresh tells nothing unless a provider is held out; a sign-in tells once", async () => {
  writeAuth(signedIn("t-start"));
  let told = 0;
  let held = false;
  const stop = watchDecisionProviders({ agentDir, stateRoot }, () => told++, { settleMs: SETTLE, held: () => held });
  try {
    writeAuth(signedIn("t-refreshed-1"));
    await heard();
    writeAuth(signedIn("t-refreshed-22"));
    await heard();
    assert.equal(told, 0, "token refreshes restart nothing");
    writeAuth({ ...signedIn("t-refreshed-22"), deepseek: { type: "api_key", key: "k-3" } });
    await heard();
    assert.equal(told, 1, "a provider signed in is told");
    held = true;
    writeAuth({ ...signedIn("t-refreshed-333"), deepseek: { type: "api_key", key: "k-3" } });
    await heard();
    assert.equal(told, 2, "while a provider is held out, any write is told (a replaced key is worth trying)");
  } finally {
    stop();
  }
});

test("through the real watch: deleting and recreating secrets/ re-arms the watch on jev-key", async () => {
  const dir = mkdtempSync(join(root, "recreate-"));
  const aDir = join(dir, "agent");
  const sRoot = join(dir, "state");
  const secrets = join(sRoot, "secrets");
  mkdirSync(aDir, { recursive: true });
  mkdirSync(secrets, { recursive: true });
  let told = 0;
  const stop = watchDecisionProviders({ agentDir: aDir, stateRoot: sRoot }, () => told++, { settleMs: SETTLE });
  try {
    rmSync(secrets, { recursive: true, force: true });
    await heard();
    mkdirSync(secrets, { recursive: true });
    await heard();
    assert.equal(told, 0, "empty secrets/ deletion and recreation changes no provider fingerprint");
    writeFileSync(join(secrets, "jev-key"), "k-new");
    await heard();
    assert.equal(told, 1, "jev-key written into recreated secrets/ is told");
  } finally {
    stop();
  }
});

test("through the real watch: renaming secrets/ away and replacing it re-arms the watch on jev-key", async () => {
  const dir = mkdtempSync(join(root, "rename-"));
  const aDir = join(dir, "agent");
  const sRoot = join(dir, "state");
  const secrets = join(sRoot, "secrets");
  mkdirSync(aDir, { recursive: true });
  mkdirSync(secrets, { recursive: true });
  let told = 0;
  const stop = watchDecisionProviders({ agentDir: aDir, stateRoot: sRoot }, () => told++, { settleMs: SETTLE });
  try {
    renameSync(secrets, join(sRoot, "secrets.old"));
    mkdirSync(secrets, { recursive: true });
    await heard();
    assert.equal(told, 0, "replacing empty secrets/ changes no provider fingerprint");
    writeFileSync(join(secrets, "jev-key"), "k-replaced");
    await heard();
    assert.equal(told, 1, "jev-key written into replacement secrets/ is told");
  } finally {
    stop();
  }
});

test("through the real watch: a state folder missing at the start, or a watch lost, is watched again by itself", async () => {
  const { failFolderWatchesForTest, setFolderRearmForTest } = await import("./folder-follow");
  const dir = mkdtempSync(join(root, "rearm-"));
  const aDir = join(dir, "agent");
  const sRoot = join(dir, "state");
  mkdirSync(aDir, { recursive: true });
  let told = 0;
  setFolderRearmForTest(50);
  const stop = watchDecisionProviders({ agentDir: aDir, stateRoot: sRoot }, () => told++, { settleMs: SETTLE });
  try {
    mkdirSync(sRoot, { recursive: true });
    await sleep(100); // its watch tried again meanwhile
    writeFileSync(join(sRoot, "decisions.json"), JSON.stringify({ fallback: "m-1" }));
    await heard();
    assert.equal(told, 1, "a provider setting written into the folder that came later is told");
    failFolderWatchesForTest(sRoot);
    writeFileSync(join(sRoot, "decisions.json"), JSON.stringify({ fallback: "m-2" }));
    await heard();
    assert.equal(told, 2, "a change made while the watch was lost is told once it stands again");
    writeFileSync(join(sRoot, "decisions.json"), JSON.stringify({ fallback: "m-3" }));
    await heard();
    assert.equal(told, 3, "and every change after it");
    // secrets/ too: its watch lost while it stands, a key replaced by hand meanwhile and afterwards.
    const secrets = join(sRoot, "secrets");
    mkdirSync(secrets);
    await heard();
    failFolderWatchesForTest(secrets);
    writeFileSync(join(secrets, "jev-key"), "k-1");
    await heard();
    assert.equal(told, 4, "a key written while secrets/' watch was lost is told once it stands again");
    writeFileSync(join(secrets, "jev-key"), "k-2");
    await heard();
    assert.equal(told, 5, "and every change after it");
  } finally {
    stop();
    setFolderRearmForTest(null);
  }
});
