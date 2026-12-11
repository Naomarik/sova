// The trusted listeners' network poll (server/networks/listeners.ts): it runs only while something is trusted or
// listening. In process: stand-in networks, no socket (the one trusted range here resolves to no network).
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";

const { setProbeForTest } = await import("./probe");
const { addTrusted, removeTrusted, trustedFile } = await import("./store");
const { refreshTrustedListeners, startTrustedListeners, stopTrustedListeners, trustedNetworks, trustedPollArmed } = await import("./listeners");
const { mkdirSync, renameSync, writeFileSync } = await import("node:fs");
const { dirname } = await import("node:path");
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

test("a hand edit of the store is followed at once, with no poll: a range trusted, then untrusted", async () => {
  const until = async (ok: () => boolean, what: string) => {
    for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(ok(), what);
  };
  /** As an editor or another process saves it: a temp file renamed over it. */
  const handWrite = (networks: { range: string }[]) => {
    mkdirSync(dirname(trustedFile()), { recursive: true });
    writeFileSync(`${trustedFile()}.edit`, JSON.stringify({ networks }));
    renameSync(`${trustedFile()}.edit`, trustedFile());
  };
  handWrite([]);
  startTrustedListeners(deps);
  try {
    await refreshTrustedListeners();
    assert.equal(trustedPollArmed(), false);
    handWrite([{ range: "10.98.0.0/24" }]);
    await until(() => trustedNetworks().some((n) => n.range === "10.98.0.0/24"), "a range trusted by hand is followed");
    assert.equal(trustedPollArmed(), true);
    handWrite([]);
    await until(() => trustedNetworks().length === 0, "an untrust by hand is followed at once");
    assert.equal(trustedPollArmed(), false);
  } finally {
    stopTrustedListeners();
  }
});

/** Until `ok()`, 3 s at most. */
const until = async (ok: () => boolean, what: string) => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok(), what);
};
const handWrite = (networks: { range: string }[]) => {
  mkdirSync(dirname(trustedFile()), { recursive: true });
  writeFileSync(`${trustedFile()}.edit`, JSON.stringify({ networks }));
  renameSync(`${trustedFile()}.edit`, trustedFile());
};

test("a lost watch of the store comes back by itself: a hand edit made while it was lost is followed then", async () => {
  const { failFolderWatchesForTest, setFolderRearmForTest } = await import("../folder-follow");
  handWrite([]);
  setFolderRearmForTest(50);
  startTrustedListeners(deps);
  try {
    await refreshTrustedListeners();
    failFolderWatchesForTest(dirname(trustedFile()));
    handWrite([{ range: "10.97.0.0/24" }]);
    await until(() => trustedNetworks().some((n) => n.range === "10.97.0.0/24"), "followed once the watch stands again");
    handWrite([]);
    await until(() => trustedNetworks().length === 0, "and every hand edit after it, at once");
  } finally {
    stopTrustedListeners();
    setFolderRearmForTest(null);
  }
});

test("with no state folder at the start, a hand edit of the store is still followed at once", async () => {
  const { rmSync } = await import("node:fs");
  rmSync(dirname(trustedFile()), { recursive: true, force: true });
  startTrustedListeners(deps);
  try {
    await refreshTrustedListeners();
    handWrite([{ range: "10.96.0.0/24" }]);
    await until(() => trustedNetworks().some((n) => n.range === "10.96.0.0/24"), "a range trusted by hand is followed");
  } finally {
    stopTrustedListeners();
  }
});
