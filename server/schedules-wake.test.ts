// A parked schedule (approved, paused, its next fire past) comes back by an event, never a clock: what paused it
// changing ticks the keeper once, with no discovery pass and no store step of the user's. The files are real (a
// temp project with its playbook, project profile and automation file, the state root's profile approvals, own
// profiles and host id) and so are the readers (playbooks.ts, profile-sources.ts, profile-trust.ts,
// automation-files.ts, org-holder.ts); sessions and the clock are fakes.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, test } from "node:test";

const agentDir = mkdtempSync(join(tmpdir(), "sova-schedules-wake-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
const { ScheduleKeeper, followDue, standingFiles } = await import("./schedules");
const { readProjectPlaybook } = await import("./playbooks");
const { findProfile } = await import("./profile-sources");
const { approve, trustFile } = await import("./profile-trust");
const { readAutomations } = await import("./automation-files");
const { stateRoot } = await import("./state-root");
const { profilesFile } = await import("./profiles-store");
const { hostFile, hostIdentity } = await import("./org-holder");

after(() => rmSync(agentDir, { recursive: true, force: true }));
mkdirSync(stateRoot(), { recursive: true });

const PLAYBOOK = "---\ntitle: Merge round\nprofile: captain\nwhen: every 30m\ntz: UTC\n---\n\nDo the round.\n";
/** A project profile with powers to approve (it reads other sessions). */
const CAPTAIN = { id: "captain", label: "Merge captain", icon: "branch", remove: ["web"], grant: ["sessions.read"] };
let n = 0;
const stops: (() => void)[] = [];
afterEach(() => {
  for (const s of stops.splice(0)) s();
});

/** An automation file running the playbook, with its own permissions (no profile). */
const AUTOMATION = {
  id: "merge-round",
  label: "Merge round",
  when: "every 30m",
  tz: "UTC",
  playbook: "merge-round",
  session: "long-running",
  settings: { model: "zai/glm-5.3" },
  permissions: { remove: ["web"], grant: ["sessions.read"], oneAtATime: true, limits: { targetsPerRun: 10, perDay: 80 }, overseerMayStart: false },
};

/** A project with its scheduled playbook and its profile, approved in Settings, and its schedule approved at 08:50 (next
    fire 09:00); the keeper followed as the server follows it (followDue over the state root's standing files and its
    host id, server/schedule-routes.ts). `own`: the profile is one of your own (the state root's profiles file), not
    the project's. `automation`: the schedule is the project's automation file, the playbook has no `when:` line. */
async function world(opts: { own?: boolean; automation?: boolean } = {}) {
  const root = mkdtempSync(join(agentDir, `p${n++}-`));
  const pbDir = join(root, ".sova", "playbooks", "merge-round");
  mkdirSync(pbDir, { recursive: true });
  writeFileSync(join(pbDir, "PLAYBOOK.md"), opts.automation ? "---\ntitle: Merge round\n---\n\nDo the round.\n" : PLAYBOOK);
  if (opts.own) {
    writeFileSync(profilesFile(), JSON.stringify({ version: 1, profiles: [CAPTAIN] }));
    stops.push(() => rmSync(profilesFile(), { force: true }));
  } else {
    mkdirSync(join(root, ".sova", "profiles"), { recursive: true });
    writeFileSync(join(root, ".sova", "profiles", "captain.json"), JSON.stringify(CAPTAIN));
  }
  const automationFile = join(root, ".sova", "automations", "merge-round.json");
  if (opts.automation) {
    mkdirSync(join(root, ".sova", "automations"), { recursive: true });
    writeFileSync(automationFile, JSON.stringify(AUTOMATION));
  }
  const settingsApprove = async () => {
    const p = (await findProfile("captain", root))!;
    approve(p, { grant: [...p.grant], overseerMayStart: p.overseerMayStart });
  };
  if (!opts.automation) await settingsApprove();
  const now = { t: Date.parse("2026-10-05T08:50:00Z") };
  const created: string[] = [];
  const keeper = new ScheduleKeeper({
    file: join(root, "..", `schedules-${n}.json`),
    logFile: join(root, "..", `runs-${n}.jsonl`),
    now: () => now.t,
    realNow: () => now.t,
    lateAfterMs: 60_000,
    readPlaybook: readProjectPlaybook,
    findProfile: (id, r) => findProfile(id, r),
    automations: readAutomations,
    sessions: async () => [],
    busy: () => false,
    freeSlots: () => 5,
    started: () => {},
    wake: async () => ({ ok: true }),
    async create(_r, _p, _text, title) {
      created.push(title);
      return { ok: true, id: `s${created.length}`, path: `/sessions/s${created.length}.jsonl` };
    },
    async createForAutomation(_r, _a, _text, title) {
      created.push(title);
      return { ok: true, id: `s${created.length}`, path: `/sessions/s${created.length}.jsonl` };
    },
    hostId: () => hostIdentity().id,
    seenAt: () => 0,
    logins: () => [],
    lastTurn: async () => null,
  });
  if (opts.automation) {
    await keeper.discover([root], async () => []);
    const [s] = await keeper.list();
    const ok = await keeper.approve(root, { automation: "merge-round" }, s!.pin!);
    assert.ok(ok.ok, ok.ok ? "" : ok.error);
  } else {
    const pin = (await keeper.decorate({ playbooks: [{ id: "merge-round", title: "Merge round", description: "", source: "project", dir: pbDir, entry: "PLAYBOOK.md", body: "", schedule: { when: "every 30m", state: "needs-approval" } }], project: { state: "ok" } }, root)).playbooks[0]!.schedule!.pin!;
    const ok = await keeper.approve(root, "merge-round", pin);
    assert.ok(ok.ok, ok.ok ? "" : ok.error);
  }
  let ticks = 0;
  const tick = () => void (ticks++, keeper.tick());
  const w = {
    root,
    pbDir,
    automationFile,
    keeper,
    now,
    created,
    settingsApprove,
    ticks: () => ticks,
    follow: () => stops.push(followDue(keeper, tick, 30_000, 1, [...standingFiles(), hostFile()])),
    /** Wait (2 s at most) until `done()`, looked at after each of the keeper's store steps (a tick, an approval). */
    until: (done: () => boolean): Promise<void> =>
      done()
        ? Promise.resolve()
        : new Promise((resolve, reject) => {
            const late = setTimeout(() => (off(), reject(new Error("not within 2 s"))), 2000);
            const off = keeper.onStep(() => {
              if (!done()) return;
              clearTimeout(late);
              off();
              resolve();
            });
          }),
  };
  return w;
}

/** How long a change waits before its tick (schedules.ts FILE_SETTLE_MS), and a little more. */
const SETTLE_MS = 250;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Park it: what `pause` does pauses it, and a tick after its fire finds it paused. Then the keeper's own look at the
    folders it just started watching settles. */
async function parked(w: Awaited<ReturnType<typeof world>>, pause: () => void): Promise<void> {
  pause();
  w.follow();
  w.now.t = Date.parse("2026-10-05T09:01:00Z");
  const t0 = w.ticks();
  await w.keeper.tick();
  assert.equal(w.created.length, 0, "paused: nothing fired");
  assert.equal(w.keeper.nextDue(30_000), null, "parked: no due time");
  await w.until(() => w.ticks() > t0); // the look that follows watching its folders
  await w.keeper.tick(); // queued behind that look: it has ended
}

test("a paused schedule whose profile gets approved in Settings fires within one tick, with no discovery pass", async () => {
  const w = await world();
  // Its approval gone (the approvals file set aside): Its profile needs your approval first.
  await parked(w, () => rmSync(trustFile()));
  const before = w.ticks();
  await w.settingsApprove();
  await w.until(() => w.created.length === 1);
  await sleep(SETTLE_MS); // a second tick would come within one settle
  assert.equal(w.ticks() - before, 1, "one tick, set off by the approval");
  assert.equal(w.keeper.nextDue(30_000), Date.parse("2026-10-05T09:30:00Z"), "then its next fire");
});

test("a paused schedule whose playbook comes back fires within one tick, with no discovery pass", async () => {
  const w = await world();
  const away = `${w.pbDir}-away`;
  await parked(w, () => renameSync(w.pbDir, away));
  const before = w.ticks();
  renameSync(away, w.pbDir);
  await w.until(() => w.created.length === 1);
  await sleep(SETTLE_MS); // a second tick would come within one settle
  assert.equal(w.ticks() - before, 1, "one tick, set off by its folder coming back");
});

test("nothing changing: a parked schedule makes no tick", async () => {
  const w = await world();
  await parked(w, () => rmSync(trustFile()));
  const before = w.ticks();
  await sleep(SETTLE_MS); // a settle window with no change: proves only that none comes
  assert.equal(w.ticks(), before);
});

test("a schedule of another device that becomes this one's (its host id) fires within one tick, with no discovery pass", async () => {
  const w = await world();
  const mine = hostIdentity().id;
  const setHost = (id: string) => writeFileSync(hostFile(), JSON.stringify({ version: 1, id }));
  // This server reads as another device: the schedule, recorded for `mine`, runs on another device.
  await parked(w, () => setHost(mine === "h_00000000" ? "h_11111111" : "h_00000000"));
  const before = w.ticks();
  setHost(mine);
  await w.until(() => w.created.length === 1);
  await sleep(SETTLE_MS); // a second tick would come within one settle
  assert.equal(w.ticks() - before, 1, "one tick, set off by the host id");
});

test("a paused schedule whose profile (one of your own) comes back fires within one tick, with no discovery pass", async () => {
  const w = await world({ own: true });
  const away = `${profilesFile()}-away`;
  await parked(w, () => renameSync(profilesFile(), away));
  const before = w.ticks();
  renameSync(away, profilesFile());
  await w.until(() => w.created.length === 1);
  await sleep(SETTLE_MS); // a second tick would come within one settle
  assert.equal(w.ticks() - before, 1, "one tick, set off by your profiles file");
});

test("a paused automation whose file comes back fires within one tick, with no discovery pass", async () => {
  const w = await world({ automation: true });
  const away = join(w.root, "merge-round.json-away");
  await parked(w, () => renameSync(w.automationFile, away));
  const before = w.ticks();
  renameSync(away, w.automationFile);
  await w.until(() => w.created.length === 1);
  await sleep(SETTLE_MS); // a second tick would come within one settle
  assert.equal(w.ticks() - before, 1, "one tick, set off by its automation file coming back");
});
