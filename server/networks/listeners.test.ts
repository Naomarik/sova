// The trusted listeners' network poll (server/networks/listeners.ts): it runs only while something is trusted or
// listening. In process: stand-in networks, no socket (the one trusted range here resolves to no network).
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const { setProbeForTest } = await import("./probe");
const { addTrusted, removeTrusted } = await import("./store");
const { refreshTrustedListeners, startTrustedListeners, stopTrustedListeners, trustedPollArmed } = await import("./listeners");
after(() => {
  stopTrustedListeners();
  setProbeForTest(null);
  dropScratchAgentDir();
});

setProbeForTest({ system: () => ({ platform: "linux", interfaces: {}, facts: {}, routes: {}, tailscale: null }), route: () => null });
const deps = { fetch: () => new Response(null), upgrade: () => {}, port: () => 4800, host: () => "127.0.0.1" };

test("nothing trusted: no poll; a range trusted arms it (a network that comes later is followed); untrusted, it stops", async () => {
  startTrustedListeners(deps);
  await refreshTrustedListeners();
  assert.equal(trustedPollArmed(), false, "nothing trusted: nothing to follow");
  addTrusted({ range: "10.99.0.0/24" });
  await refreshTrustedListeners();
  assert.equal(trustedPollArmed(), true, "a trusted range with no network yet is followed");
  removeTrusted("10.99.0.0/24");
  await refreshTrustedListeners();
  assert.equal(trustedPollArmed(), false, "untrusted again: the poll stops");
  stopTrustedListeners();
  assert.equal(trustedPollArmed(), false);
});
