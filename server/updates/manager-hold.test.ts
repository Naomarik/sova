import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { gitIn } from "./git";
import type { InstallInfo } from "./install-kind";
import { BACK_NEEDS_CONFIRM, UpdatesManager, UpdatesRefusal, type UpdatesDeps } from "./manager";
import { DEVELOPER_BACK } from "./releases";
import type { UpdateJob } from "../../shared/protocol";
import type { UpgradePlan } from "./runner";
import { readUpdatesFile, writeUpdatesFile } from "./state";
import { releaseWorld, withdraw, type Repos } from "./testing";

/**
 * Holding a release through the Updates manager: what may be held, that nothing moves on its own while held, going
 * back (an installed copy only, on its own confirm, a settings copy first, Upgrade automatically off before the job),
 * and the move away from a held release that was withdrawn. A stand-in repository of releases v0.1.0 … v0.6.0
 * (testing.ts releaseWorld) and a launcher that records the plan instead of starting it.
 */

interface Rig {
  r: Repos & { sha: Record<string, string> };
  m: UpdatesManager;
  file: string;
  state: string;
  launched: UpgradePlan[];
  /** updates.json and the copy's folder as they were when the job was launched. */
  atLaunch: { autoUpgrade: boolean; copied: string[] }[];
}

function rig(opts: { kind?: "installer" | "developer"; at?: string; n?: number; noAppEntry?: boolean } = {}): Rig {
  const r = releaseWorld(opts.n ?? 6, "updates-hold-");
  const kind = opts.kind ?? "installer";
  const at = opts.at ?? "v0.6.0";
  let copy: string;
  if (kind === "installer") copy = r.clone("copy", { ref: at, depth: 1 });
  else {
    copy = r.clone("copy");
    r.git(copy, "checkout", "--quiet", "--detach", at);
  }
  const state = join(r.root, "state");
  mkdirSync(join(state, "chats"), { recursive: true });
  writeFileSync(join(state, "defaults.json"), "{}\n");
  writeFileSync(join(state, "app-server.log"), "a log\n");
  writeFileSync(join(state, "chats", "a-chat.jsonl"), "{}\n");
  const info: InstallInfo = {
    kind,
    whyNot: null,
    checkout: copy,
    unit: { manager: "systemd", name: kind === "installer" ? "sova.service" : "sova-runtime.service" },
    launcher: kind === "installer" ? "/home/u/.local/bin/sova" : null,
    installPort: kind === "installer" ? 4800 : null,
    noExtensions: false,
    noAppEntry: !!opts.noAppEntry,
  };
  const file = join(state, "updates.json");
  const launched: UpgradePlan[] = [];
  const atLaunch: Rig["atLaunch"] = [];
  const deps: UpdatesDeps = {
    file,
    jobsDir: join(state, "updates", "jobs"),
    repo: r.url,
    checksOff: false,
    startedHead: null,
    install: async () => info,
    git: (dir) => gitIn(dir),
    now: () => Date.parse("2026-10-14T12:00:00Z"),
    timers: { set: () => 0, clear: () => {} },
    startDelayMs: 60_000,
    launch: async (plan) => {
      launched.push(plan);
      atLaunch.push({ autoUpgrade: readUpdatesFile(file).autoUpgrade, copied: plan.settingsCopy && existsSync(plan.settingsCopy) ? readdirSync(plan.settingsCopy).sort() : [] });
      return null;
    },
    port: () => 4800,
    healthUrl: () => "http://127.0.0.1:4800/api/health",
    pid: 1234,
    uid: 1000,
    jobEnv: () => ({ PATH: "/usr/bin" }),
    serverLog: join(state, "app-server.log"),
    log: () => {},
  };
  return { r, m: new UpdatesManager(deps), file, state, launched, atLaunch };
}

/** Upgrade automatically on in the file, as an older Sova (or a hand edit) could leave it under a hold. */
const autoOnByHand = (x: Rig) => writeUpdatesFile(x.file, { ...readUpdatesFile(x.file), autoUpgrade: true });

const refusal = (status: number, re: RegExp) => (e: unknown) => e instanceof UpdatesRefusal && e.status === status && re.test(e.message);

test("saving a release: only a listed one that isn't withdrawn; holding switches Upgrade automatically off and installs nothing", async () => {
  const x = rig({ at: "v0.4.0" });
  await assert.rejects(x.m.saveSettings({ source: { kind: "release", tag: "v0.9.0" } }), refusal(400, /^Updates: v0\.9\.0 isn't a release this copy can install\. Choose one from the list\.$/));
  await assert.rejects(x.m.saveSettings({ source: { kind: "release", tag: "stable" } }), refusal(400, /a branch or a release/));
  withdraw(x.r, "v0.5.0", "it lost settings");
  await assert.rejects(x.m.saveSettings({ source: { kind: "release", tag: "v0.5.0" } }), refusal(400, /^Updates: v0\.5\.0 was withdrawn: it lost settings\. Choose another release\.$/));

  await x.m.saveSettings({ source: { kind: "stable" }, autoUpgrade: true });
  const saved = await x.m.saveSettings({ source: { kind: "release", tag: "v0.6.0" }, autoUpgrade: true });
  assert.deepEqual(saved, { source: { kind: "release", tag: "v0.6.0" }, autoCheck: true, autoUpgrade: false });
  assert.equal(x.launched.length, 0, "choosing installs nothing");
  const s = await x.m.state();
  assert.deepEqual(s.releases?.releases.map((r) => `${r.tag}${r.running ? " runs" : ""}${r.withdrawn ? " withdrawn" : ""}`), ["v0.6.0", "v0.5.0 withdrawn", "v0.4.0 runs", "v0.3.0", "v0.2.0", "v0.1.0"]);
});

test("holding a release: a daily check moves nothing, even with Upgrade automatically on by hand, and a newer release shows no dot", async () => {
  const x = rig({ at: "v0.4.0" });
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.4.0" } });
  autoOnByHand(x);
  const on = await x.m.check({ auto: true });
  assert.deepEqual(on.result, { state: "up-to-date", newest: "v0.6.0" });
  assert.equal((await x.m.state()).available, false, "no dot for v0.6.0 while holding");

  await x.m.saveSettings({ source: { kind: "release", tag: "v0.5.0" } });
  autoOnByHand(x);
  const ahead = await x.m.check({ auto: true });
  assert.equal(ahead.result?.state, "available");
  assert.equal(x.launched.length, 0, "the hold is moved to only by the button");
  assert.equal((await x.m.state()).available, false);
  await x.m.apply({ target: x.r.sha["v0.5.0"]! });
  assert.equal(x.launched[0]!.installRef, "v0.5.0");
  assert.equal(x.launched[0]!.back, undefined);
});

test("going back: on its own confirm only, Upgrade automatically off and the settings files copied before the job starts", async () => {
  const x = rig({ at: "v0.6.0" });
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.5.0" } });
  autoOnByHand(x);
  const c = await x.m.check();
  assert.equal(c.result?.state, "back");
  assert.equal((await x.m.state()).available, false, "going back is no dot");
  const target = x.r.sha["v0.5.0"]!;
  await assert.rejects(x.m.apply({ target }), refusal(400, new RegExp(`^${BACK_NEEDS_CONFIRM.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)));
  assert.equal(x.launched.length, 0);
  assert.equal(readUpdatesFile(x.file).autoUpgrade, true, "a refusal changes nothing");

  // The Release Notes window leads with every release it leaves.
  const notes = await x.m.notes();
  assert.match(notes?.markdown ?? "", /^# Going back to v0\.5\.0 leaves v0\.6\.0\n\n---\n\n## v0\.6\.0 — 2026-09-06\n\nRelease 6\.\n\n# v0\.5\.0, where you go back to/);

  const job = await x.m.apply({ target, goingBack: true });
  const plan = x.launched[0]!;
  assert.equal(plan.back, true);
  assert.equal(plan.installRef, "v0.5.0");
  assert.equal(plan.settingsCopy, join(x.state, "updates", `before-${plan.id}`));
  assert.deepEqual(x.atLaunch[0], { autoUpgrade: false, copied: ["defaults.json", "updates.json"] }, "off and copied before the launch; no log, no chat");
  assert.equal(job.back, true);
  assert.equal(job.settingsCopy, plan.settingsCopy);
  assert.equal((await x.m.state()).job?.settingsCopy, plan.settingsCopy);
});

test("going back is never offered to a developer copy: it goes back with git", async () => {
  const x = rig({ kind: "developer", at: "v0.6.0" });
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.5.0" } });
  const c = await x.m.check();
  assert.equal(c.result?.state, "back");
  await assert.rejects(x.m.apply({ target: x.r.sha["v0.5.0"]!, goingBack: true }), refusal(409, new RegExp(`^${DEVELOPER_BACK}$`)));
  assert.equal(x.launched.length, 0);
  assert.equal(existsSync(join(x.state, "updates")), false, "no settings copy");
});

test("a release whose own installer would stop at this copy's flags is refused before anything starts", async () => {
  // Stable is v0.3.0, whose installer doesn't take --no-app-entry, which this copy passes.
  const x = rig({ at: "v0.1.0", n: 3, noAppEntry: true });
  const c = await x.m.check();
  assert.equal(c.result?.state, "available");
  await assert.rejects(x.m.apply({ target: x.r.sha["v0.3.0"]! }), refusal(409, /^v0\.3\.0's installer doesn't take --no-app-entry, which this copy's upgrade passes, so we won't start it\.$/));
  assert.equal(x.launched.length, 0);
  // Nor can it be held.
  await assert.rejects(x.m.saveSettings({ source: { kind: "release", tag: "v0.3.0" } }), refusal(400, /isn't a release this copy can install/));
});

test("a held release that is withdrawn: the dot shows, nothing moves on its own, and the move is offered by the button", async () => {
  const x = rig({ at: "v0.4.0" });
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.4.0" } });
  withdraw(x.r, "v0.4.0", "it lost settings");
  autoOnByHand(x);
  const c = await x.m.check({ auto: true });
  assert.equal(c.result?.state, "hold-withdrawn");
  assert.equal(x.launched.length, 0, "never automatic");
  assert.equal((await x.m.state()).available, true, "the Settings dot");
  await x.m.apply({ target: x.r.sha["v0.6.0"]! });
  assert.equal(x.launched[0]!.installRef, "v0.6.0");
});

test("a held release withdrawn while it runs, the newest one left older: the dot shows, but no move is offered or applied", async () => {
  const x = rig({ at: "v0.6.0" });
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.6.0" } });
  withdraw(x.r, "v0.6.0", "it lost settings");
  const c = await x.m.check();
  assert.equal(c.result?.state, "hold-withdrawn");
  assert.equal(c.result?.state === "hold-withdrawn" && c.result.target, null);
  assert.equal((await x.m.state()).available, true, "the Settings dot");
  await assert.rejects(x.m.apply({ target: x.r.sha["v0.5.0"]! }), refusal(409, /no update on offer/));
  await assert.rejects(x.m.apply({ target: x.r.sha["v0.5.0"]!, goingBack: true }), refusal(409, /no update on offer/));
  assert.equal(x.launched.length, 0);
  // Choosing v0.5.0 under Update from is going back, with its own confirm.
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.5.0" } });
  assert.equal((await x.m.check()).result?.state, "back");
});

/** End the launched job as its runner would: its state.json with `outcome`. */
const endJob = (plan: UpgradePlan, outcome: UpdateJob["state"]) => {
  const job: UpdateJob = { id: plan.id, kind: plan.kind, from: plan.from, to: plan.to, auto: plan.auto, startedAt: plan.startedAt, step: "done", state: outcome, detail: null, logPath: join(plan.jobDir, "log.txt"), endedAt: "2026-10-14T12:05:00.000Z" };
  writeFileSync(join(plan.jobDir, "state.json"), `${JSON.stringify(job)}\n`);
};

for (const outcome of ["rolled-back", "failed"] as const) {
  test(`the move off a withdrawn held release that ends ${outcome} keeps the hold where it was, so the next check still says it was withdrawn`, async () => {
    const x = rig({ at: "v0.4.0" });
    await x.m.saveSettings({ source: { kind: "release", tag: "v0.4.0" } });
    withdraw(x.r, "v0.4.0", "it lost settings");
    await x.m.check();
    await x.m.apply({ target: x.r.sha["v0.6.0"]! });
    assert.deepEqual(readUpdatesFile(x.file).source, { kind: "release", tag: "v0.4.0" }, "not moved while the job runs");
    endJob(x.launched[0]!, outcome);
    const s = await x.m.state();
    assert.equal(s.job?.state, outcome);
    assert.deepEqual(readUpdatesFile(x.file).source, { kind: "release", tag: "v0.4.0" });
    assert.equal((await x.m.check()).result?.state, "hold-withdrawn");
    assert.equal((await x.m.state()).available, true, "the dot stays");
  });
}

test("the move off a withdrawn held release moves the hold once the job succeeds, and a later choice isn't overwritten", async () => {
  const x = rig({ at: "v0.4.0" });
  await x.m.saveSettings({ source: { kind: "release", tag: "v0.4.0" } });
  withdraw(x.r, "v0.4.0", "it lost settings");
  await x.m.check();
  await x.m.apply({ target: x.r.sha["v0.6.0"]! });
  endJob(x.launched[0]!, "succeeded");
  await x.m.state();
  assert.deepEqual(readUpdatesFile(x.file).source, { kind: "release", tag: "v0.6.0" });

  // Chosen anew while the move ran: the user's choice stands.
  const y = rig({ at: "v0.4.0" });
  await y.m.saveSettings({ source: { kind: "release", tag: "v0.4.0" } });
  withdraw(y.r, "v0.4.0", "it lost settings");
  await y.m.check();
  await y.m.apply({ target: y.r.sha["v0.6.0"]! });
  writeUpdatesFile(y.file, { ...readUpdatesFile(y.file), source: { kind: "stable" } });
  endJob(y.launched[0]!, "succeeded");
  await y.m.state();
  assert.deepEqual(readUpdatesFile(y.file).source, { kind: "stable" });
});
