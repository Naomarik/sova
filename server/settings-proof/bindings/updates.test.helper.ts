/**
 * Settings → General's Updates form, proven (shared/settings/general.ts: Update from, Check for updates automatically,
 * Upgrade automatically): each saved as the form saves it (src/lib/updates-draft.ts: the draft as fromUpdatesDraft makes
 * it, PUT /api/updates/settings), on the server's own updates (server/updates/routes.ts updates(), the UpdatesManager
 * of server/updates/manager.ts) with only what lies outside this process stood in for: Sova's repository is a stand-in
 * one (server/updates/testing.ts releaseWorld, local git), this copy an installed one at v0.2.0 (InstallInfo pinned),
 * the clock and the daily check's timer the proof's, and the launcher records the upgrade it is given instead of
 * starting it.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { ActionBinding, ProofEnv, SettingBinding } from "../engine.test.helper";
import type { InstallInfo } from "../../updates/install-kind";
import type { UpdatesManager } from "../../updates/manager";
import type { UpgradePlan } from "../../updates/runner";
import type { UpdateSource, UpdatesSettings } from "../../../shared/protocol";
import { json } from "../harness.test.helper";
import { releaseWorld } from "../../updates/testing";

const DAY = 24 * 60 * 60 * 1000;

/** The stand-in repository: v0.1.0 … v0.6.0 with stable at v0.6.0, a newer master, and feat/x one commit past it. */
interface World {
  url: string;
  copy: string;
  sha: { stable: string; master: string; branch: string; held: string };
  root: string;
}
let world: World | null = null;
/** Made at first use (expectations are computed before any place is prepared); local git, run synchronously. */
function theWorld(): World {
  if (world) return world;
  const r = releaseWorld(6, "settings-proof-updates-");
  const master = r.commit(r.origin, "newer master");
  r.git(r.origin, "checkout", "--quiet", "-b", "feat/x");
  const branch = r.commit(r.origin, "feat x");
  r.git(r.origin, "checkout", "--quiet", "master");
  const copy = r.clone("installed", { ref: "v0.2.0" });
  world = { url: r.url, copy, root: r.root, sha: { stable: r.sha["v0.6.0"]!, master, branch, held: r.sha["v0.5.0"]! } };
  return world;
}

/** The release "A specific release" holds in the proof (a release that knows holding: v0.5.0 on). */
const HELD = "v0.5.0";

/** What runs: an installed copy (install.sh's, with its service), its checkout the clone at v0.2.0. */
const installed = (w: World): InstallInfo => ({
  kind: "installer",
  whyNot: null,
  checkout: w.copy,
  unit: { manager: "systemd", name: "sova.service" },
  launcher: join(w.root, "bin", "sova"),
  installPort: 4800,
  noExtensions: false,
  noAppEntry: false,
});

/** The server's updates as the proof runs them: its clock, its pending timers (the daily check), and what it launched. */
const T0 = Date.parse("2026-10-14T12:00:00Z");
let clock = T0;
const timers = new Map<number, () => void>();
let timerIds = 0;
const launched: UpgradePlan[] = [];
let jobsDir = "";

/** The server's UpdatesManager, made fresh as a server's start makes it (routes.ts updates()), on the stand-ins. */
async function serverUpdates(): Promise<void> {
  const w = theWorld();
  const { UpdatesManager } = await import("../../updates/manager");
  const { gitIn } = await import("../../updates/git");
  const { stateRoot } = await import("../../state-root");
  const routes = await import("../../updates/routes");
  current?.stop();
  timers.clear();
  launched.length = 0;
  clock = T0;
  jobsDir = join(stateRoot(), "updates", "jobs");
  rmSync(join(stateRoot(), "updates.json"), { force: true });
  rmSync(jobsDir, { recursive: true, force: true });
  const info = installed(w);
  current = new UpdatesManager({
      file: join(stateRoot(), "updates.json"),
      jobsDir,
      repo: w.url,
      checksOff: false,
      startedHead: null,
      install: async () => info,
      git: (dir) => gitIn(dir),
      now: () => clock,
      timers: { set: (fn, _ms) => (timers.set(++timerIds, fn), timerIds), clear: (h) => void timers.delete(h as number) },
      startDelayMs: 60_000,
      launch: async (plan) => (launched.push(plan), null),
      port: () => 4800,
      healthUrl: () => "http://127.0.0.1:4800/api/health",
      pid: 4321,
      uid: 1000,
      jobEnv: () => ({}),
      serverLog: join(stateRoot(), "app-server.log"),
      log: () => {},
  });
  routes.setUpdatesForTest(current);
  routes.updates().start();
}
/** The manager the proof installed last (never the server's real one, which would probe this computer). */
let current: UpdatesManager | null = null;
const manager = async (): Promise<UpdatesManager> => (await import("../../updates/routes")).updates();
const updatesFile = async () => join((await import("../../state-root")).stateRoot(), "updates.json");

/** An upgrade launched is gone again (the job's folder), so the next one may start. */
const forgetJobs = () => rmSync(jobsDir, { recursive: true, force: true });

/**
 * The daily check as the server runs it with no browser open: a day and more later, each pending timer fires; a check it
 * starts is waited for. Whether one ran (its time is now), and what the launcher was given meanwhile.
 */
async function aDayLater(): Promise<{ ran: boolean; started: UpgradePlan[] }> {
  clock += 2 * DAY;
  const from = launched.length;
  const due = [...timers.entries()];
  for (const [id, fn] of due) {
    timers.delete(id);
    fn();
  }
  const m = await manager();
  const running = (m as unknown as { checking: Promise<unknown> | null }).checking;
  if (running) await running.catch(() => {});
  const last = (await import("../../updates/state")).readUpdatesFile(await updatesFile()).lastCheck;
  const started = launched.slice(from);
  forgetJobs();
  return { ran: !!last && last.at === new Date(clock).toISOString(), started };
}

/**
 * Save the form as its Save Changes does: the saved settings as a draft (toUpdatesDraft), the field changed, the draft
 * sent as fromUpdatesDraft makes it (holding a release saves Upgrade automatically off).
 */
async function saveForm(env: ProofEnv, change: (s: UpdatesSettings) => UpdatesSettings): Promise<Response> {
  const { toUpdatesDraft, fromUpdatesDraft } = await import("../../../src/lib/updates-draft");
  const now = (await manager()).settings();
  const next = change(now);
  const draft = { ...toUpdatesDraft(next) };
  return env.request("/api/updates/settings", json("PUT", fromUpdatesDraft(draft)));
}
const sendRaw = (body: unknown, env: ProofEnv) => env.request("/api/updates/settings", json("PUT", body));

/** What the next check found, and what Upgrade Now then gives the installer: the commit and the ref it installs. */
async function checkThenUpgrade(env: ProofEnv): Promise<string> {
  const checked = await env.request("/api/updates/check", { method: "POST" });
  if (!checked.ok) return `the check refused: ${checked.status} ${await checked.text()}`;
  const s = (await checked.json()) as { lastCheck: { ok: boolean; error?: string; result?: { state: string; target?: { sha: string; label: string } } } };
  const c = s.lastCheck;
  if (!c.ok || !c.result?.target) return `the check: ${c.ok ? c.result?.state : c.error}`;
  return `${c.result.state}: ${c.result.target.label} at ${c.result.target.sha.slice(0, 7)}; ${await upgradeTo(env, c.result.target.sha)}`;
}
async function upgradeTo(env: ProofEnv, sha: string): Promise<string> {
  const from = launched.length;
  const r = await env.request("/api/updates/apply", json("POST", { target: sha, confirm: true }));
  const plan = launched[from];
  forgetJobs();
  if (!r.ok || !plan) return `Upgrade Now refused: ${r.status} ${await r.text()}`;
  return `Upgrade Now installs ${plan.installRef} at ${plan.to.sha.slice(0, 7)}`;
}
const offered = (state: string, label: string, sha: string, ref: string) => `${state}: ${label} at ${sha.slice(0, 7)}; Upgrade Now installs ${ref} at ${sha.slice(0, 7)}`;
/** The source's offer to the copy at v0.2.0. */
function offerOf(v: UpdateSource): string {
  const w = theWorld();
  if (v.kind === "stable") return offered("available", "v0.6.0", w.sha.stable, "v0.6.0");
  if (v.kind === "master") return offered("available", "master", w.sha.master, "master");
  if (v.kind === "branch") return offered("available", v.branch, w.sha.branch, v.branch);
  return offered("available", v.tag, w.sha.held, v.tag);
}

export const UPDATES_BINDINGS = {
  "general.update-source": {
    prepare: serverUpdates,
    values: [{ kind: "master" }, { kind: "branch", branch: "feat/x" }, { kind: "release", tag: HELD }],
    save: (v: UpdateSource, env) => saveForm(env, (s) => ({ ...s, source: v })),
    malformed: [
      { body: { source: { kind: "branch", branch: "feat/none" } }, error: "Updates: Sova's repository has no branch feat/none.", send: sendRaw },
      { body: { source: { kind: "branch", branch: "two words" } }, error: "Updates: two words isn't a branch name git takes.", send: sendRaw },
      { body: { source: { kind: "release", tag: "v9.9.9" } }, error: "Updates: v9.9.9 isn't a release this copy can install. Choose one from the list.", send: sendRaw },
      { body: { source: { kind: "nightly" } }, error: "Updates: Choose Stable releases, Latest changes, a branch or a release.", send: sendRaw },
    ],
    places: {
      updates: {
        seam: "server/updates/manager.ts check (Check Now, POST /api/updates/check: server/updates/check.ts checkForUpdate, or releases.ts checkHeldRelease) and apply (Upgrade Now, POST /api/updates/apply): what the check finds on offer, and the ref and commit the upgrade it starts installs",
        observe: checkThenUpgrade,
        expect: offerOf,
        opened: { none: "each check reads updates.json as it starts, on the server's one manager, made before every save; a check is the user's act or the daily one, nothing keeps the source between them" },
      },
    },
  },
  "general.auto-check": {
    prepare: serverUpdates,
    save: (v: boolean, env) => saveForm(env, (s) => ({ ...s, autoCheck: v })),
    malformed: [{ body: { autoCheck: "yes" }, error: "Updates: autoCheck is true or false.", send: sendRaw }],
    places: {
      updates: {
        seam: "server/updates/manager.ts schedule (the daily check's timer, set again by each save): whether a check runs a day later with no browser open",
        observe: async () => ((await aDayLater()).ran ? "the daily check ran" : "no daily check"),
        expect: (v: boolean) => (v ? "the daily check ran" : "no daily check"),
        opened: { none: "the daily check is the one timer the server's manager keeps, made before every save and set again by each; this place fires it" },
      },
    },
  },
  "general.auto-upgrade": {
    prepare: serverUpdates,
    save: (v: boolean, env) => saveForm(env, (s) => ({ ...s, autoUpgrade: v })),
    malformed: [{ body: { autoUpgrade: 1 }, error: "Updates: autoUpgrade is true or false.", send: sendRaw }],
    places: {
      updates: {
        seam: "server/updates/manager.ts runCheck (the daily check, with stable's v0.6.0 on offer to the copy at v0.2.0): whether it starts the upgrade itself",
        observe: async () => {
          const day = await aDayLater();
          if (!day.ran) return "no daily check";
          const p = day.started[0];
          return p ? `the daily check started the upgrade to ${p.to.label}${p.auto ? ", automatic" : ""}` : "the daily check left the update on offer";
        },
        expect: (v: boolean) => (v ? "the daily check started the upgrade to v0.6.0, automatic" : "the daily check left the update on offer"),
        opened: { none: "the daily check reads updates.json as it runs, on the server's one manager, made before every save; this place fires its timer" },
      },
    },
  },
} satisfies Record<string, SettingBinding | ActionBinding>;
