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
