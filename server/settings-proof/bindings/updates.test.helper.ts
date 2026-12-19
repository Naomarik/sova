/**
 * Settings → General's Updates form, proven (shared/settings/general.ts: Update from, Check for updates automatically,
 * Upgrade automatically): each saved as the form saves it (src/lib/settings-forms/general.ts updatesBodyOf: holding a
 * release saves Upgrade automatically off, PUT /api/updates/settings), on the server's own updates (server/updates/routes.ts updates(), the UpdatesManager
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
  sha: { stable: string; master: string; branch: string; held: string; older: string };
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
  world = { url: r.url, copy, root: r.root, sha: { stable: r.sha["v0.6.0"]!, master, branch, held: r.sha["v0.5.0"]!, older: r.sha["v0.1.0"]! } };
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

/**
 * Saves seen so far for the memo below (Memory's technique): one observation per place and save cycle. A good save
 * (saveForm) starts a new cycle; a refused malformed body (sendRaw) does not, so the check that says "still the last
 * good value" after a refusal shares the last good save's observation instead of running the check again. The store
 * and the manager are not changed by a refusal, so the shared answer is the one a fresh read would give.
 */
let generation = 0;
const observed = new Map<string, Promise<unknown>>();
function once<T>(kind: string, run: () => Promise<T>): Promise<T> {
  const k = `${kind}|${generation}`;
  const had = observed.get(k);
  if (had) return had as Promise<T>;
  const p = run().catch((err) => {
    observed.delete(k);
    throw err;
  });
  observed.set(k, p);
  return p;
}

/** The server's updates as the proof runs them: its clock, its pending timers (the daily check), and what it launched. */
const T0 = Date.parse("2026-10-14T12:00:00Z");
let clock = T0;
const timers = new Map<number, () => void>();
let timerIds = 0;
const launched: UpgradePlan[] = [];
let jobsDir = "";

/** Restarts the server's service was asked for (deps.restart): the unit's name. */
const restarts: string[] = [];

/** The server's UpdatesManager, made fresh as a server's start makes it (routes.ts updates()), on the stand-ins. */
async function serverUpdates(): Promise<void> {
  const { stateRoot } = await import("../../state-root");
  generation++;
  current?.stop();
  timers.clear();
  launched.length = 0;
  restarts.length = 0;
  clock = T0;
  jobsDir = join(stateRoot(), "updates", "jobs");
  rmSync(join(stateRoot(), "updates.json"), { force: true });
  rmSync(jobsDir, { recursive: true, force: true });
  current = await managerOn(false);
  const routes = await import("../../updates/routes");
  routes.setUpdatesForTest(current);
  routes.updates().start();
}
/** A manager on the stand-ins and the state root's updates.json; `checksOff` as SOVA_UPDATES_CHECK=off makes it. */
async function managerOn(checksOff: boolean): Promise<UpdatesManager> {
  const { UpdatesManager } = await import("../../updates/manager");
  const { gitIn } = await import("../../updates/git");
  const { stateRoot } = await import("../../state-root");
  const w = theWorld();
  const info = installed(w);
  return new UpdatesManager({
      file: join(stateRoot(), "updates.json"),
      jobsDir,
      repo: w.url,
      checksOff,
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
      restart: async (unit) => (restarts.push(unit.name), null),
  });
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
  // The manager's own running check (a timer starts it with `void`): its field, read loudly, never silently no wait.
  if (!("checking" in m)) throw new Error("UpdatesManager no longer keeps its running check as checking");
  const running = (m as unknown as { checking: Promise<unknown> | null }).checking;
  if (running) await running.catch(() => {});
  const last = (await import("../../updates/state")).readUpdatesFile(await updatesFile()).lastCheck;
  const started = launched.slice(from);
  forgetJobs();
  return { ran: !!last && last.at === new Date(clock).toISOString(), started };
}

/**
 * Save the form as its Save Changes does: the field changed, the body the screen's Updates form sends
 * (src/lib/settings-forms/general.ts updatesBodyOf: holding a release saves Upgrade automatically off).
 */
async function saveForm(env: ProofEnv, change: (s: UpdatesSettings) => UpdatesSettings): Promise<Response> {
  generation++;
  const { updatesBodyOf } = await import("../../../src/lib/settings-forms/general");
  const now = (await manager()).settings();
  const next = change(now);
  const body = updatesBodyOf({ "general.update-source": next.source, "general.auto-check": next.autoCheck, "general.auto-upgrade": next.autoUpgrade });
  return env.request("/api/updates/settings", json("PUT", body));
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
        observe: (env) => once("updates-offer", () => checkThenUpgrade(env)),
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
        observe: async () => ((await once("daily-check", () => aDayLater())).ran ? "the daily check ran" : "no daily check"),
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
          const day = await once("daily-upgrade", () => aDayLater());
          if (!day.ran) return "no daily check";
          const p = day.started[0];
          return p ? `the daily check started the upgrade to ${p.to.label}${p.auto ? ", automatic" : ""}` : "the daily check left the update on offer";
        },
        expect: (v: boolean) => (v ? "the daily check started the upgrade to v0.6.0, automatic" : "the daily check left the update on offer"),
        opened: { none: "the daily check reads updates.json as it runs, on the server's one manager, made before every save; this place fires its timer" },
      },
    },
  },
} satisfies Record<string, SettingBinding>;

/** General's Updates buttons and Restart Sova, pressed as their sections press them, on the same server updates. */
export const UPDATES_ACTIONS = {
  "general.check-now": {
    press: (env) => env.request("/api/updates/check", { method: "POST" }),
    places: {
      updates: {
        seam: "POST /api/updates/check → server/updates/manager.ts check (server/updates/check.ts checkForUpdate, Update from at Stable): the last check Settings → General's Updates shows (GET /api/updates)",
        arrange: serverUpdates,
        observe: async (_h, env) => lastCheckSaid(env),
        before: "no check yet",
        get after() {
          return `available: v0.6.0 at ${theWorld().sha.stable.slice(0, 7)}`;
        },
      },
    },
    refusals: [
      {
        what: "checking on a server whose checks are off (SOVA_UPDATES_CHECK=off)",
        send: async (env) => withChecksOff(() => env.request("/api/updates/check", { method: "POST" })),
        error: "Checks are off on this server (SOVA_UPDATES_CHECK=off).",
      },
    ],
  },
  "general.upgrade": {
    press: (env) => env.request("/api/updates/apply", json("POST", { target: theWorld().sha.stable, confirm: true })),
    places: {
      updates: {
        seam: "POST /api/updates/apply → server/updates/manager.ts apply (the offer of the last check: Stable's v0.6.0 to the copy at v0.2.0): the upgrade started, as Settings → General's Updates shows it (GET /api/updates job), and the installer the launcher was given",
        arrange: async (env) => {
          await serverUpdates();
          const c = await env.request("/api/updates/check", { method: "POST" });
          if (!c.ok) throw new Error(`the check before the press answered ${c.status}: ${await c.text()}`);
        },
        observe: async (_h, env) => {
          const s = (await (await env.request("/api/updates")).json()) as { job: { state: string; to: { label: string } } | null };
          const job = s.job ? `an upgrade to ${s.job.to.label}, ${s.job.state}` : "no upgrade";
          return `${job}; launched: ${launched.map((p) => `${p.installRef} with ${p.installer ? "its own install.sh" : "no installer"}`).join(", ") || "nothing"}`;
        },
        before: "no upgrade; launched: nothing",
        after: "an upgrade to v0.6.0, running; launched: v0.6.0 with its own install.sh",
      },
    },
    refusals: [
      {
        what: "an upgrade to a commit the last check didn't offer",
        send: (env) => env.request("/api/updates/apply", json("POST", { target: theWorld().sha.master, confirm: true })),
        error: "The update on offer changed since this page loaded. Check again.",
      },
      {
        what: "an upgrade not confirmed",
        send: (env) => env.request("/api/updates/apply", json("POST", { target: theWorld().sha.stable })),
        error: "Confirm the upgrade: { target, confirm: true }.",
      },
      {
        what: "an upgrade while Sova is restarting",
        send: async (env) => {
          const r = await env.request("/api/updates/restart", { method: "POST" });
          if (r.status !== 202) throw new Error(`the restart before it answered ${r.status}: ${await r.text()}`);
          return env.request("/api/updates/apply", json("POST", { target: theWorld().sha.stable, confirm: true }));
        },
        error: "Sova is restarting. Upgrade once it's back.",
      },
    ],
    // The screen's step: the offer's button (Upgrade to …) shows src/lib/restart.ts's question for the target the last
    // check offers (GET /api/updates, its lastCheck), above Upgrade Now and Cancel; only Upgrade Now sends the press.
    confirm: {
      seam: "src/lib/restart.ts upgradeConfirmText (src/components/UpdatesSettings.tsx, \"Confirm the upgrade\", shows it) → POST /api/updates/apply on Upgrade Now",
      step: async (answer, env) => {
        const { upgradeConfirmText } = await import("../../../src/lib/restart");
        const st = (await (await env.request("/api/updates")).json()) as { lastCheck?: { ok: boolean; result?: { state: string; target?: { label: string } } } };
        const target = st.lastCheck?.ok && st.lastCheck.result?.state === "available" ? st.lastCheck.result.target : undefined;
        if (!target) throw new Error(`the last check offers no upgrade: ${JSON.stringify(st.lastCheck)}`);
        const built = upgradeConfirmText(target.label).join("\n");
        if (answer) {
          const res = await env.request("/api/updates/apply", json("POST", { target: theWorld().sha.stable, confirm: true }));
          if (!res.ok) throw new Error(`Upgrade Now: ${res.status} ${await res.text()}`);
        }
        return { asked: built, sent: answer, built };
      },
    },
    parts: {
      now: { by: "press", route: "POST /api/updates/apply", note: "Upgrade Now, in the inline confirm, sends the press's own route" },
      "back-now": {
        by: "effect",
        context: "updates",
        note: "Go Back Now, holding a release older than what runs (an installed copy only), starts going back behind its own confirm",
        press: (env) => env.request("/api/updates/apply", json("POST", { target: theWorld().sha.older, confirm: true, goingBack: true })),
        proof: {
          seam: "POST /api/updates/apply with goingBack → server/updates/manager.ts apply (A specific release v0.1.0 held, the copy at v0.2.0, the check's offer: back): the job started, what the launcher was given, and Upgrade automatically after",
          arrange: async (env) => {
            await serverUpdates();
            const held = await env.request("/api/updates/settings", json("PUT", { source: { kind: "release", tag: "v0.1.0" }, autoCheck: true, autoUpgrade: false }));
            if (!held.ok) throw new Error(`holding v0.1.0 answered ${held.status}: ${await held.text()}`);
            const c = await env.request("/api/updates/check", { method: "POST" });
            if (!c.ok) throw new Error(`the check before the press answered ${c.status}: ${await c.text()}`);
          },
          observe: async (_h, env) => {
            const s = (await (await env.request("/api/updates")).json()) as { job: { state: string; back?: boolean; to: { label: string } } | null };
            const job = s.job ? `${s.job.back ? "going back" : "an upgrade"} to ${s.job.to.label}, ${s.job.state}` : "no upgrade";
            return `${job}; launched: ${launched.map((p) => `${p.installRef}${p.back ? ", back, settings copied first" : ""}`).join(", ") || "nothing"}`;
          },
          before: "no upgrade; launched: nothing",
          after: "going back to v0.1.0, running; launched: v0.1.0, back, settings copied first",
        },
      },
    },
  },
  "general.restart": {
    press: (env) => env.request("/api/updates/restart", { method: "POST" }),
    places: {
      server: {
        seam: "POST /api/updates/restart, server/updates/routes.ts → server/updates/manager.ts restart: the restart of the service that runs this copy, scheduled with systemd, and what Settings → General's Server block then offers (GET /api/updates running)",
        arrange: serverUpdates,
        observe: async (_h, env) => {
          const s = (await (await env.request("/api/updates")).json()) as { running: { canRestart: boolean; restartWhyNot: string | null } };
          return `${restarts.length ? `${restarts.join(", ")} restarting` : "no restart"}; ${s.running.canRestart ? "Restart Sova offered" : `not offered: ${s.running.restartWhyNot}`}`;
        },
        before: "no restart; Restart Sova offered",
        after: "sova.service restarting; not offered: Sova is already restarting.",
      },
    },
    refusals: [
      {
        what: "a restart while an upgrade runs",
        send: async (env) => {
          const r = await env.request("/api/updates/check", { method: "POST" });
          if (!r.ok) throw new Error(`the check before it answered ${r.status}`);
          const a = await env.request("/api/updates/apply", json("POST", { target: theWorld().sha.stable, confirm: true }));
          if (!a.ok) throw new Error(`the upgrade before it answered ${a.status}: ${await a.text()}`);
          // The upgrade is this refusal's own setting up: gone again once the restart was refused.
          return env.request("/api/updates/restart", { method: "POST" }).finally(forgetJobs);
        },
        error: "An upgrade is running; it restarts Sova itself.",
      },
    ],
    // The screen's step: Restart Sova shows src/lib/restart.ts's lines for what runs (GET /api/updates, its running),
    // above Restart Now and Cancel; only Restart Now sends the press.
    confirm: {
      seam: "src/lib/restart.ts restartConfirmText (src/components/ServerSettings.tsx, \"Confirm the restart\", shows it) → POST /api/updates/restart on Restart Now",
      step: async (answer, env) => {
        const { restartConfirmText } = await import("../../../src/lib/restart");
        const st = (await (await env.request("/api/updates")).json()) as { running: Parameters<typeof restartConfirmText>[0] };
        const built = restartConfirmText(st.running).join("\n");
        if (answer) {
          const res = await env.request("/api/updates/restart", { method: "POST" });
          if (!res.ok) throw new Error(`Restart Now: ${res.status} ${await res.text()}`);
        }
        return { asked: built, sent: answer, built };
      },
    },
    parts: { now: { by: "press", route: "POST /api/updates/restart", note: "Restart Now, in the inline confirm, sends the press's own route" } },
  },
} satisfies Record<string, ActionBinding>;

/** The last check as Settings → General's Updates shows it. */
async function lastCheckSaid(env: ProofEnv): Promise<string> {
  const s = (await (await env.request("/api/updates")).json()) as { lastCheck: { ok: boolean; error?: string; result?: { state: string; target?: { sha: string; label: string } } } | null };
  const c = s.lastCheck;
  if (!c) return "no check yet";
  if (!c.ok) return `failed: ${c.error}`;
  return c.result?.target ? `${c.result.state}: ${c.result.target.label} at ${c.result.target.sha.slice(0, 7)}` : `${c.result?.state}`;
}
/** Press on a server whose checks are off (its manager made so, on the same file), then the proof's own again. */
async function withChecksOff(press: () => Promise<Response>): Promise<Response> {
  const routes = await import("../../updates/routes");
  routes.setUpdatesForTest(await managerOn(true));
  try {
    return await press();
  } finally {
    routes.setUpdatesForTest(current);
  }
}
