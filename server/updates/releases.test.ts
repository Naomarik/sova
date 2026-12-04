import assert from "node:assert/strict";
import { test } from "node:test";
import { describeRunning } from "./check";
import { gitIn } from "./git";
import type { InstallInfo } from "./install-kind";
import { checkHeldRelease, DEVELOPER_BACK, fetchReleases, installerRefusal, LIST_SIZE, listReleases, takesFlag, upgradeFlags } from "./releases";
import { ALL_FLAGS, installerScript, releaseWorld as world, withdraw, type Repos } from "./testing";

/**
 * "A specific release" against a stand-in repository (real local git, no network): twelve releases v0.1.0 … v0.12.0,
 * each with its CHANGELOG.md heading's date; the installers of v0.1.0 … v0.3.0 don't take --no-app-entry; from v0.5.0 on
 * the release knows the release source (HOLD_MARKER).
 */
const installed = (noAppEntry: boolean): Pick<InstallInfo, "kind" | "unit" | "installPort" | "noExtensions" | "noAppEntry"> => ({
  kind: "installer",
  unit: { manager: "systemd", name: "sova.service" },
  installPort: 4800,
  noExtensions: false,
  noAppEntry,
});

const held = async (r: Repos, dir: string, tag: string, kind: "installer" | "developer" = "installer", flags: string[] | null = null) => {
  const git = gitIn(dir);
  const now = await describeRunning(git);
  return (await checkHeldRelease({ git, repo: r.url, source: { kind: "release", tag }, kind, head: now.head!, branch: now.branch, flags })).result;
};

test("the installer rule: SOVA_KEEP_PREVIOUS and a case for every flag this copy's upgrade passes", () => {
  assert.deepEqual(upgradeFlags(installed(true)), ["--dir", "--bin", "--port", "--service", "--no-app-entry"]);
  assert.deepEqual(upgradeFlags({ ...installed(false), unit: null, installPort: null, noExtensions: true }), ["--dir", "--bin", "--no-service", "--no-extensions"]);
  assert.equal(upgradeFlags({ ...installed(false), kind: "developer" }), null, "no installer runs on a developer copy");
  assert.ok(takesFlag("\t\t--port|-p) port=$2 ;;", "--port"));
  assert.ok(!takesFlag("\t\t--portal) x ;;", "--port"));
  assert.ok(!takesFlag("# pass --no-app-entry) to skip", "--no-service"));
  assert.equal(installerRefusal(installerScript(), ALL_FLAGS, "v0.4.0"), null);
  assert.equal(installerRefusal(installerScript(ALL_FLAGS.filter((f) => f !== "--no-app-entry")), ["--dir", "--no-app-entry"], "v0.3.0"), "v0.3.0's installer doesn't take --no-app-entry, which this copy's upgrade passes, so we won't start it.");
  assert.equal(installerRefusal("#!/bin/sh\n--dir) ;;\n", ["--dir"], "v0.0.9"), "v0.0.9's installer can't keep the version that runs, so we won't start it.");
});

test("the release list: the newest 10 this copy can install, newest first, dated, marked newest/running/older/withdrawn, the held one kept", async () => {
  const r = world();
  withdraw(r, "v0.11.0", "it broke chats");
  const copy = r.clone("installed", { ref: "v0.8.0", depth: 1 });
  const git = gitIn(copy);
  const refs = await fetchReleases(git, r.url);
  const running = await describeRunning(git, refs);
  const list = await listReleases({ git, repo: r.url, refs, flags: upgradeFlags(installed(false)), head: running.head, baseVersion: running.baseVersion, held: null });
  assert.equal(list.length, LIST_SIZE);
  assert.deepEqual(list.map((x) => x.tag), ["v0.12.0", "v0.11.0", "v0.10.0", "v0.9.0", "v0.8.0", "v0.7.0", "v0.6.0", "v0.5.0", "v0.4.0", "v0.3.0"]);
  assert.equal(list[0]!.date, "2026-09-12", "the CHANGELOG heading's date");
  assert.deepEqual(list.filter((x) => x.newest).map((x) => x.tag), ["v0.12.0"]);
  assert.deepEqual(list.filter((x) => x.running).map((x) => x.tag), ["v0.8.0"]);
  assert.deepEqual(list.filter((x) => x.older).map((x) => x.tag), ["v0.7.0", "v0.6.0", "v0.5.0", "v0.4.0", "v0.3.0"]);
  assert.deepEqual(list[1]!.withdrawn?.why, "it broke chats");
  assert.equal(list[0]!.sha, r.sha["v0.12.0"]);

  // An installed copy that passes --no-app-entry: v0.1.0 … v0.3.0's installers would stop at it, so they aren't listed.
  const strict = await listReleases({ git, repo: r.url, refs, flags: upgradeFlags(installed(true)), head: running.head, baseVersion: running.baseVersion, held: "v0.2.0" });
  assert.deepEqual(strict.map((x) => x.tag).slice(-2), ["v0.4.0", "v0.2.0"], "nine installable, then the held one that fell out");
  assert.equal(strict.length, 10);
});

test("holding a release: on it, behind it, and the newest named but never offered", async () => {
  const r = world(6);
  const on = r.clone("on", { ref: "v0.4.0", depth: 1 });
  assert.deepEqual(await held(r, on, "v0.4.0"), { state: "up-to-date", newest: "v0.6.0" });
  const newest = r.clone("newest", { ref: "v0.6.0", depth: 1 });
  assert.deepEqual(await held(r, newest, "v0.6.0"), { state: "up-to-date" });

  const behind = r.clone("behind", { ref: "v0.2.0", depth: 1 });
  const result = await held(r, behind, "v0.4.0");
  assert.equal(result.state, "available");
  if (result.state !== "available") return;
  assert.equal(result.target.sha, r.sha["v0.4.0"]);
  assert.equal(result.target.label, "v0.4.0");
  assert.equal(result.target.version, "v0.4.0");
  assert.equal(result.target.count, 2);
  assert.match(result.target.notes ?? "", /Release 4\./);
  assert.equal(r.git(behind, "rev-parse", "HEAD"), r.sha["v0.2.0"], "nothing moved");
});

test("holding an older release: going back, naming every release it leaves, and whether the target knows the hold", async () => {
  const r = world(6);
  const copy = r.clone("ahead", { ref: "v0.6.0", depth: 1 });
  const back = await held(r, copy, "v0.5.0");
  assert.equal(back.state, "back");
  if (back.state !== "back") return;
  assert.equal(back.target.sha, r.sha["v0.5.0"]);
  assert.deepEqual(back.leaving, ["v0.6.0"]);
  assert.equal(back.predates, false);
  assert.equal(back.message, "You're on v0.6.0, newer than v0.5.0, the release you chose.");

  const far = await held(r, copy, "v0.3.0");
  assert.equal(far.state, "back");
  if (far.state !== "back") return;
  assert.deepEqual(far.leaving, ["v0.6.0", "v0.5.0", "v0.4.0"]);
  assert.equal(far.predates, true, "v0.3.0 predates the release source: once there, Update from shows Stable again");

  const dev = r.clone("dev");
  r.git(dev, "checkout", "--quiet", "--detach", "v0.6.0");
  const d = await held(r, dev, "v0.5.0", "developer");
  assert.equal(d.state, "back");
  if (d.state === "back") assert.equal(d.message, DEVELOPER_BACK);
});

test("a held release that was withdrawn: said with its reason, and the newest release this copy can install offered, never one it can't", async () => {
  const r = world(6);
  withdraw(r, "v0.4.0", "it lost settings");
  const copy = r.clone("held", { ref: "v0.4.0", depth: 1 });
  const w = await held(r, copy, "v0.4.0", "installer", upgradeFlags(installed(false)));
  assert.equal(w.state, "hold-withdrawn");
  if (w.state !== "hold-withdrawn") return;
  assert.equal(w.why, "it lost settings");
  assert.equal(w.target?.label, "v0.6.0");
  assert.equal(w.message, "v0.4.0 was withdrawn: it lost settings. v0.6.0 is the newest release you can move to.");

  // The newest two are withdrawn too, or can't be installed: the next one that can.
  withdraw(r, "v0.6.0", "no");
  const w2 = await held(r, copy, "v0.4.0", "installer", upgradeFlags(installed(false)));
  assert.equal(w2.state === "hold-withdrawn" && w2.target?.label, "v0.5.0");

  // Running the replacement already: no move, the line says to hold it.
  const on5 = r.clone("on5", { ref: "v0.5.0", depth: 1 });
  const w3 = await held(r, on5, "v0.4.0");
  assert.equal(w3.state, "hold-withdrawn");
  if (w3.state !== "hold-withdrawn") return;
  assert.equal(w3.target, null);
  assert.equal(w3.message, "v0.4.0 was withdrawn: it lost settings. You run v0.5.0, the newest release; choose it under Update from to hold it.");
});

test("a held release withdrawn while it runs: the newest one left is older, so it isn't offered as a move; the newest mark skips withdrawn releases", async () => {
  const r = world(6);
  withdraw(r, "v0.6.0", "it lost settings");
  const copy = r.clone("on6", { ref: "v0.6.0", depth: 1 });
  const w = await held(r, copy, "v0.6.0", "installer", upgradeFlags(installed(false)));
  assert.equal(w.state, "hold-withdrawn");
  if (w.state !== "hold-withdrawn") return;
  assert.equal(w.target, null, "going back is chosen under Update from, behind its own confirm");
  assert.equal(w.message, "v0.6.0 was withdrawn: it lost settings. v0.5.0 is the newest release that isn't; choose it under Update from to go back to it.");

  const git = gitIn(copy);
  const refs = await fetchReleases(git, r.url);
  const list = await listReleases({ git, repo: r.url, refs, flags: null, head: r.sha["v0.6.0"]!, baseVersion: "v0.6.0", held: null });
  assert.deepEqual(list.filter((x) => x.newest).map((x) => x.tag), ["v0.5.0"]);
  assert.equal(list[0]!.date, "2026-09-06", "dated from the newest release's changelog, withdrawn or not");
});

test("holding a release the repository doesn't have fails the check, saying so", async () => {
  const r = world(2);
  const copy = r.clone("c", { ref: "v0.2.0", depth: 1 });
  await assert.rejects(held(r, copy, "v0.9.0"), /Sova's repository has no release v0\.9\.0\./);
});
