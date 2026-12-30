import { randomBytes } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { UpdateCheck, UpdateJob, UpdateNotes, UpdateReleaseList, UpdatesRunning, UpdatesSettings, UpdatesState } from "../../shared/protocol";
import { branchMismatch, checkForUpdate, describeRunning, lsRemoteArgs, offersUpgrade, parseLsRemote, releaseNotesMarkdown, sourceRef } from "./check";
import { checkHeldRelease, DEVELOPER_BACK, fetchReleases, installerRefusal, listReleases, markRelease, upgradeFlags } from "./releases";
import { firstLine, type Git } from "./git";
import type { DiskAhead } from "./disk-ahead";
import type { UpdateSource } from "../../shared/protocol";
import type { InstallInfo, ServiceUnit } from "./install-kind";
import { binDirOf } from "./install-kind";
import type { UpgradePlan } from "./runner";
import { nextCheckDue, parseSource, readUpdatesFile, sameSource, sourceLabel, updatesInForce, writeUpdatesFile, type UpdatesFile } from "./state";
import { BRANCH_RULE } from "../../shared/branch-name";
import { problemOf } from "../../shared/form-rules";
import { countUncommitted } from "../../pi-config/extensions/spec/core/porcelain.mjs";

/**
 * Updates: what runs, the daily check, the settings, and starting an upgrade job.
 * Everything outside this process comes through `UpdatesDeps`, so unit tests drive the cadence, the
 * refusals and the automatic upgrade with fake git, clocks and launchers.
 */

export class UpdatesRefusal extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 409 | 500 = 409,
  ) {
    super(message);
  }
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface UpdatesDeps {
  /** `<stateRoot>/updates.json`. */
  file: string;
  /** `<stateRoot>/updates/jobs`. */
  jobsDir: string;
  repo: string;
  checksOff: boolean;
  /** The commit this server started on. */
  startedHead: string | null;
  /** What kind of copy this is (cached by the caller; read once per state). */
  install(): Promise<InstallInfo>;
  /** git in a checkout. */
  git(checkout: string): Git;
  now(): number;
  timers: Timers;
  /** Wait after start before an overdue check runs. */
  startDelayMs: number;
  /** Start the job: null once it runs, else why it couldn't start. */
  launch(plan: UpgradePlan): Promise<string | null>;
  /** The port this server listens on, its health URL, its pid, and the environment the job gets. */
  port(): number;
  healthUrl(): string;
  pid: number;
  uid: number;
  jobEnv(): Record<string, string>;
  /** Where the launcher's server writes when the job starts it (no service). */
  serverLog: string;
  log(line: string): void;
  /** When this server started (`GET /api/health`'s startedAt). */
  startedAt?: string;
  /** Schedule the service's restart a few seconds from now: null once scheduled, else why not (nothing was scheduled). */
  restart?(unit: ServiceUnit): Promise<string | null>;
  /** Seconds the scheduled restart waits (RESTART_DELAY_SEC). */
  restartDelaySec?: number;
  /** Code on disk newer than what runs, or null. */
  diskAhead?(): Promise<DiskAhead | null>;
  /** The state root whose top-level files going back copies first (default: the folder of `file`). */
  stateDir?: string;
}

/** Going back: the strong confirm's flag is missing. */
export const BACK_NEEDS_CONFIRM = "Going back needs its own confirm: { target, confirm: true, goingBack: true }.";

/** Restart Sova's refusals, word for word what the Settings block and the route say. */
export const RESTART_NO_SERVICE = "This copy isn't run by a service, so it can't restart itself. Restart it where you started it.";
export const RESTART_DURING_UPGRADE = "An upgrade is running; it restarts Sova itself.";
export const RESTART_PENDING = "Sova is already restarting.";
export const UPGRADE_DURING_RESTART = "Sova is restarting. Upgrade once it's back.";

/** A scheduled restart that hasn't stopped this process after this long didn't happen: the buttons come back. */
export const RESTART_PENDING_MS = 2 * 60 * 1000;

/** Who asked for a restart, for the server log. */
export type RestartOrigin = "browser" | `command ${string}` | `script ${string}`;

/** A running job older than this with no word is taken as dead. */
const STALE_JOB_MS = 2 * 60 * 60 * 1000;

export class UpdatesManager {
  private checking: Promise<UpdateCheck> | null = null;
  private timer: unknown = null;
  private autoRefusal: string | null = null;
  private launching = false;
  /** When a restart was scheduled (or is being scheduled), until the process stops or RESTART_PENDING_MS passes. */
  private restartAt: number | null = null;

  constructor(private readonly deps: UpdatesDeps) {}

  /** The whole file, its three settings overlaid from the store's read point (rule R3: the one place their values come from). */
  private read(): UpdatesFile {
    const f = readUpdatesFile(this.deps.file);
    const s = updatesInForce(this.deps.file);
    return { ...f, source: s["general.update-source"].value as UpdateSource, autoCheck: s["general.auto-check"].value, autoUpgrade: s["general.auto-upgrade"].value };
  }

  private write(f: UpdatesFile): void {
    writeUpdatesFile(this.deps.file, f);
  }

  settings(): UpdatesSettings {
    const s = updatesInForce(this.deps.file);
    return { source: s["general.update-source"].value as UpdateSource, autoCheck: s["general.auto-check"].value, autoUpgrade: s["general.auto-upgrade"].value };
  }

  async running(info?: InstallInfo): Promise<UpdatesRunning> {
    const i = info ?? (await this.deps.install());
    const restartWhyNot = this.restartRefusal(i);
    const base: UpdatesRunning = {
      head: null,
      startedHead: this.deps.startedHead,
      version: null,
      baseVersion: null,
      pastBase: null,
      branch: null,
      kind: i.kind,
      canUpgrade: i.kind !== "check-only",
      whyNot: i.whyNot,
      ...(this.deps.startedAt ? { startedAt: this.deps.startedAt } : {}),
      canRestart: restartWhyNot === null,
      restartWhyNot,
      restartUnit: i.unit ? { manager: i.unit.manager, name: i.unit.name } : null,
      diskAhead: this.deps.diskAhead ? await this.deps.diskAhead().catch(() => null) : null,
    };
    if (!i.checkout) return base;
    const r = await describeRunning(this.deps.git(i.checkout));
    return { ...base, ...r };
  }

  /** The latest job, its finished outcome recorded in updates.json once. */
  job(): UpdateJob | null {
    let ids: string[] = [];
    try {
      ids = readdirSync(this.deps.jobsDir).filter((n) => /^[0-9a-z-]+$/.test(n));
    } catch {
      return null;
    }
    const id = ids.sort().pop();
    if (!id) return null;
    const file = join(this.deps.jobsDir, id, "state.json");
    let job: UpdateJob;
    try {
      job = JSON.parse(readFileSync(file, "utf8")) as UpdateJob;
    } catch {
      return null;
    }
    if (job.state === "running") {
      let at = Date.parse(job.startedAt);
      try {
        at = statSync(file).mtimeMs;
      } catch {
        // keep startedAt
      }
      if (this.deps.now() - at > STALE_JOB_MS) job = { ...job, state: "failed", step: "done", detail: "The upgrade stopped without finishing. See the log.", endedAt: new Date(at).toISOString() };
    }
    if (job.state !== "running") {
      const f = this.read();
      let changed = false;
      if (f.lastUpgrade?.id !== job.id) {
        f.lastUpgrade = { id: job.id, from: job.from.sha, to: job.to.sha, at: job.endedAt ?? new Date(this.deps.now()).toISOString(), outcome: job.state, logPath: job.logPath };
        changed = true;
      }
      // A move off a withdrawn held release takes the hold with it only once it succeeded, and only when the hold is
      // still that release (a choice made meanwhile stands); put back or failed, the hold stays where it was.
      const after = f.holdAfter?.job === job.id ? f.holdAfter : null;
      if (after) {
        if (job.state === "succeeded" && f.source.kind === "release" && f.source.tag === after.from) f.source = { kind: "release", tag: after.to };
        f.holdAfter = null;
        changed = true;
      }
      if (changed) this.write(f);
    }
    return job;
  }

  async state(): Promise<UpdatesState> {
    const info = await this.deps.install();
    const f = this.read();
    const running = await this.running(info);
    const job = this.job();
    const due = nextCheckDue(f, this.deps.checksOff, this.deps.now());
    const current = f.lastCheck && f.lastCheck.ok && sameSource(f.lastCheck.source, f.source) && f.lastCheck.head === running.head ? f.lastCheck : null;
    const notesAvailable = !!info.checkout && !!running.head && (await this.deps.git(info.checkout)(["cat-file", "-e", `${running.head}:CHANGELOG.md`])).code === 0;
    // Holding a release, the dot shows only when the held release was withdrawn: newer releases are never news then.
    const offered = f.source.kind === "release" ? current?.result?.state === "hold-withdrawn" : offersUpgrade(current?.result, info.kind);
    const releases = f.releases ? { ...f.releases, releases: f.releases.releases.map((r) => markRelease(r, running.head, running.baseVersion)) } : null;
    return {
      settings: this.settings(),
      running,
      lastCheck: f.lastCheck,
      checking: this.checking !== null,
      checksOff: this.deps.checksOff,
      nextCheckAt: due === null ? null : new Date(due).toISOString(),
      job,
      available: running.canUpgrade && offered && job?.state !== "running",
      autoRefusal: this.autoRefusal,
      notesAvailable,
      releases,
    };
  }

  /**
   * The Release Notes window: the running copy's CHANGELOG.md at its commit and, when the last check
   * of what runs now offers a newer numbered release, that release's CHANGELOG.md at its commit (the
   * check fetched it). Null when this copy has no checkout or no changelog to read.
   */
  async notes(): Promise<UpdateNotes | null> {
    const info = await this.deps.install();
    if (!info.checkout) return null;
    const git = this.deps.git(info.checkout);
    const running = await describeRunning(git);
    if (!running.head) return null;
    const mine = await git(["show", `${running.head}:CHANGELOG.md`]);
    if (mine.code !== 0) return null;
    const f = this.read();
    const c = f.lastCheck;
    const result = c?.ok && sameSource(c.source, f.source) && c.head === running.head ? c.result : undefined;
    // Only what the section offers: never a diverged copy that isn't offered it, never a withdrawn release's Go Back.
    const target = offersUpgrade(result, info.kind) && result.state !== "withdrawn" && result.state !== "back" ? result.target : null;
    // Going back to a held release: the notes of every release it leaves come first.
    const back = result?.state === "back" && info.kind === "installer" ? { to: result.target.label, leaving: result.leaving } : null;
    let offer: { version: string; changelog: string; url: string | null } | null = null;
    if (target?.version) {
      const theirs = await git(["show", `${target.sha}:CHANGELOG.md`]);
      if (theirs.code === 0) offer = { version: target.version, changelog: theirs.stdout, url: target.notesUrl };
    }
    const markdown = releaseNotesMarkdown({ running: mine.stdout, baseVersion: running.baseVersion, pastBase: running.pastBase, offer, back });
    if (!markdown) return null;
    return { title: "Release Notes", subtitle: "From CHANGELOG.md, newest first.", markdown, url: offer?.url ?? null };
  }

  /** Check now (Check Now, or the daily check with `auto`): one at a time, a second caller shares it. */
  check(opts: { auto?: boolean } = {}): Promise<UpdateCheck> {
    if (this.deps.checksOff) return Promise.reject(new UpdatesRefusal("Checks are off on this server (SOVA_UPDATES_CHECK=off)."));
    if (this.checking) return this.checking;
    const run = this.runCheck(!!opts.auto).finally(() => {
      this.checking = null;
      this.schedule();
    });
    this.checking = run;
    return run;
  }

  private async runCheck(auto: boolean): Promise<UpdateCheck> {
    const info = await this.deps.install();
    const f = this.read();
    const at = new Date(this.deps.now()).toISOString();
    this.autoRefusal = null;
    let check: UpdateCheck;
    if (!info.checkout) {
      check = { at, ok: false, source: f.source, head: null, error: info.whyNot ?? "This server doesn't run from a git checkout." };
    } else {
      const git = this.deps.git(info.checkout);
      const running = await describeRunning(git);
      try {
        if (!running.head) throw new Error("git couldn't read this copy's commit.");
        const input = { git, repo: this.deps.repo, source: f.source, kind: info.kind, head: running.head, branch: running.branch };
        const { result } = f.source.kind === "release" ? await checkHeldRelease({ ...input, flags: upgradeFlags(info) }) : await checkForUpdate(input);
        check = { at, ok: true, source: f.source, head: running.head, result };
      } catch (err) {
        check = { at, ok: false, source: f.source, head: running.head, error: err instanceof Error ? err.message : String(err) };
      }
    }
    // The releases this copy may hold, listed again with each check that reached the repository.
    const releases = check.ok && info.checkout ? await this.listNow(info, this.deps.git(info.checkout), f.source) : null;
    const fresh = this.read();
    fresh.lastCheck = check;
    if (releases) fresh.releases = releases;
    this.write(fresh);
    this.deps.log(`[updates] ${auto ? "daily " : ""}check of ${sourceLabel(f.source)}: ${check.ok ? check.result?.state : `failed: ${check.error}`}`);
    // Upgrade automatically: the same path as the button, the same refusals.
    // Going back from a withdrawn release is never automatic: Sova never moves to older code on its own; and while a
    // release is held nothing moves on its own (the hold is the point).
    if (auto && fresh.autoUpgrade && fresh.source.kind !== "release" && check.ok && check.result?.state !== "withdrawn" && offersUpgrade(check.result, info.kind) && info.kind !== "check-only") {
      const target = check.result.target;
      // A version that was put back because it didn't start isn't installed again unattended: each
      // try costs a minute of Sova not answering. The button still offers it.
      this.job(); // records a finished job's outcome in updates.json
      const last = this.read().lastUpgrade;
      if (last && last.to === target.sha && last.outcome === "rolled-back") {
        this.autoRefusal = `${target.label} was put back last time, so it isn't installed again automatically. Upgrade by hand to try it again.`;
        this.deps.log(`[updates] automatic upgrade didn't start: ${this.autoRefusal}`);
      } else {
        try {
          await this.apply({ target: target.sha, auto: true });
        } catch (err) {
          this.autoRefusal = err instanceof Error ? err.message : String(err);
          this.deps.log(`[updates] automatic upgrade didn't start: ${this.autoRefusal}`);
        }
      }
    }
    return check;
  }

  /** Save the Updates form: a branch must exist in Sova's repository. Changing the source installs nothing. */
  async saveSettings(input: unknown): Promise<UpdatesSettings> {
    const body = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
    const f = this.read();
    let source = f.source;
    if (body.source !== undefined) {
      const raw = body.source as Record<string, unknown> | null;
      if (raw && raw.kind === "branch") {
        const why = problemOf(BRANCH_RULE, typeof raw.branch === "string" ? raw.branch : "");
        if (why) throw new UpdatesRefusal(`Updates: ${why}`, 400);
      }
      const parsed = parseSource(raw);
      if (!parsed) throw new UpdatesRefusal("Updates: Choose Stable releases, Latest changes, a branch or a release.", 400);
      if (parsed.kind === "release" && !(f.source.kind === "release" && f.source.tag === parsed.tag)) await this.holdable(parsed.tag);
      if (parsed.kind === "branch" && !(f.source.kind === "branch" && f.source.branch === parsed.branch)) {
        const info = await this.deps.install();
        const git = this.deps.git(info.checkout ?? process.cwd());
        const ls = await git(lsRemoteArgs(this.deps.repo, parsed).slice(0, 3), { timeoutMs: 60_000 });
        if (ls.code !== 0) throw new UpdatesRefusal(`Updates: Couldn't reach Sova's repository to look for ${parsed.branch}: ${firstLine(ls)}.`, 409);
        if (!parseLsRemote(ls.stdout).has(sourceRef(parsed))) throw new UpdatesRefusal(`Updates: Sova's repository has no branch ${parsed.branch}.`, 400);
      }
      source = parsed;
    }
    const bool = (k: "autoCheck" | "autoUpgrade") => {
      if (body[k] === undefined) return f[k];
      if (typeof body[k] !== "boolean") throw new UpdatesRefusal(`Updates: ${k} is true or false.`, 400);
      return body[k] as boolean;
    };
    // Holding a release, Upgrade automatically is off: nothing moves on its own.
    const next: UpdatesFile = { ...this.read(), source, autoCheck: bool("autoCheck"), autoUpgrade: source.kind === "release" ? false : bool("autoUpgrade") };
    this.write(next);
    this.schedule();
    return { source: next.source, autoCheck: next.autoCheck, autoUpgrade: next.autoUpgrade };
  }

  /** The releases listed now, for the file; on a failure the last list with the error, never an empty one in its place. */
  private async listNow(info: InstallInfo, git: Git, source: UpdatesFile["source"]): Promise<UpdateReleaseList> {
    const at = new Date(this.deps.now()).toISOString();
    try {
      const refs = await fetchReleases(git, this.deps.repo);
      const running = await describeRunning(git, refs);
      const releases = await listReleases({ git, repo: this.deps.repo, refs, flags: upgradeFlags(info), head: running.head, baseVersion: running.baseVersion, held: source.kind === "release" ? source.tag : null });
      return { at, releases };
    } catch (err) {
      return { at, releases: this.read().releases?.releases ?? [], error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** List the releases this copy may hold now (`POST /api/updates/releases`). */
  async refreshReleases(): Promise<UpdateReleaseList> {
    const info = await this.deps.install();
    if (!info.checkout) throw new UpdatesRefusal(info.whyNot ?? "This server doesn't run from a git checkout.");
    const list = await this.listNow(info, this.deps.git(info.checkout), this.read().source);
    const f = this.read();
    f.releases = list;
    this.write(f);
    return list;
  }

  /** Refuse holding `tag` unless it is a release this copy can install that isn't withdrawn, as Sova's repository lists them now. */
  private async holdable(tag: string): Promise<void> {
    const l = await this.refreshReleases();
    if (l.error) throw new UpdatesRefusal(`Updates: Couldn't list Sova's releases to look for ${tag}: ${l.error}`, 409);
    const r = l.releases.find((x) => x.tag === tag);
    if (!r) throw new UpdatesRefusal(`Updates: ${tag} isn't a release this copy can install. Choose one from the list.`, 400);
    if (r.withdrawn) throw new UpdatesRefusal(`Updates: ${tag} was withdrawn: ${r.withdrawn.why}. Choose another release.`, 400);
  }

  /**
   * Start the upgrade the last check offered: refused, changing nothing, when
   * this copy can't upgrade, another job runs, the offer changed, or (a developer copy) the tree has
   * uncommitted changes or the move isn't a fast-forward.
   */
  async apply(req: { target: string; auto?: boolean; goingBack?: boolean }): Promise<UpdateJob> {
    if (this.launching || this.job()?.state === "running") throw new UpdatesRefusal("An upgrade is already running.");
    if (this.restartPending()) throw new UpdatesRefusal(UPGRADE_DURING_RESTART);
    this.launching = true;
    try {
      return await this.startJob(req);
    } finally {
      this.launching = false;
    }
  }

  private async startJob(req: { target: string; auto?: boolean; goingBack?: boolean }): Promise<UpdateJob> {
    const info = await this.deps.install();
    if (info.kind === "check-only" || !info.checkout) throw new UpdatesRefusal(info.whyNot ?? "This copy can't upgrade itself.");
    const f = this.read();
    const check = f.lastCheck;
    const git = this.deps.git(info.checkout);
    const running = await describeRunning(git);
    const current = check?.ok && sameSource(check.source, f.source) && check.head === running.head ? check.result : undefined;
    if (current?.state === "back" && info.kind !== "installer") throw new UpdatesRefusal(DEVELOPER_BACK);
    if (!check?.ok || !current || !offersUpgrade(check.result, info.kind)) {
      throw new UpdatesRefusal("There's no update on offer for what runs now. Check again.");
    }
    const target = check.result.target;
    if (target.sha !== req.target) throw new UpdatesRefusal("The update on offer changed since this page loaded. Check again.");
    // Going back: an installed copy only, on its own confirm, never automatic.
    const back = check.result.state === "back";
    if (back && (req.auto || !req.goingBack)) throw new UpdatesRefusal(BACK_NEEDS_CONFIRM, 400);
    const from = { sha: running.head!, label: running.version ?? (running.branch ? `${running.branch} at ${running.head!.slice(0, 7)}` : running.head!.slice(0, 7)) };

    if (info.kind === "developer") {
      const wrong = branchMismatch(f.source, running.branch);
      if (wrong) throw new UpdatesRefusal(wrong);
      const dirty = await git(["status", "--porcelain", "--untracked-files=no"]);
      const n = countUncommitted(dirty.stdout, { cwd: info.checkout });
      if (dirty.code !== 0) throw new UpdatesRefusal(`git couldn't read your copy: ${firstLine(dirty)}.`);
      if (n > 0) throw new UpdatesRefusal(`Your copy has uncommitted changes in ${n} ${n === 1 ? "file" : "files"}. Commit or stash them, then upgrade.`);
      if ((await git(["merge-base", "--is-ancestor", running.head!, target.sha])).code !== 0) {
        throw new UpdatesRefusal(`Moving to ${target.label} isn't a fast-forward from your copy, so we won't move it.`);
      }
    }

    const id = `${this.deps.now().toString(36).padStart(9, "0")}-${randomBytes(3).toString("hex")}`;
    const jobDir = join(this.deps.jobsDir, id);
    mkdirSync(jobDir, { recursive: true });
    const plan: UpgradePlan = {
      id,
      kind: info.kind,
      jobDir,
      checkout: info.checkout,
      repo: this.deps.repo,
      installRef: f.source.kind === "stable" || f.source.kind === "release" ? (target.version ?? (f.source.kind === "release" ? f.source.tag : "stable")) : f.source.kind === "master" ? "master" : f.source.branch,
      from,
      to: { sha: target.sha, label: target.label },
      auto: !!req.auto,
      startedAt: new Date(this.deps.now()).toISOString(),
      healthUrl: this.deps.healthUrl(),
      port: this.deps.port(),
      waitMs: 60_000,
      serverPid: this.deps.pid,
      unit: info.unit,
      uid: this.deps.uid,
      env: this.deps.jobEnv(),
      branch: running.branch,
      source: f.source,
    };
    if (info.kind === "installer") {
      // The target's own installer, taken from the target commit (the check fetched it).
      const script = await git(["show", `${target.sha}:scripts/install.sh`]);
      if (script.code !== 0) throw new UpdatesRefusal(`${target.label} has no installer we could read: ${firstLine(script)}.`);
      // It must keep the version that runs and take every flag this copy's upgrade passes: refused here, never started to fail.
      const why = installerRefusal(script.stdout, upgradeFlags(info) ?? [], target.label);
      if (why) throw new UpdatesRefusal(why);
      const path = join(jobDir, "install.sh");
      writeFileSync(path, script.stdout, { mode: 0o755 });
      plan.installer = { script: path, launcher: info.launcher!, binDir: binDirOf(info.launcher!), installPort: info.installPort, noExtensions: info.noExtensions, noAppEntry: info.noAppEntry, serverLog: this.deps.serverLog };
    }
    if (back) {
      // A copy of the settings files first (a newer release's settings an older one may not read), then Upgrade
      // automatically off, so the next check doesn't bring the newer release back.
      plan.back = true;
      try {
        plan.settingsCopy = copySettings(this.deps.stateDir ?? dirname(this.deps.file), join(dirname(this.deps.jobsDir), `before-${id}`));
      } catch (err) {
        throw new UpdatesRefusal(`Couldn't copy your settings before going back, so we didn't start: ${err instanceof Error ? err.message : String(err)}.`, 500);
      }
      const off = this.read();
      off.autoUpgrade = false;
      this.write(off);
    }
    const job: UpdateJob = {
      id,
      kind: info.kind,
      from,
      to: plan.to,
      auto: plan.auto,
      startedAt: plan.startedAt,
      step: "starting",
      state: "running",
      detail: null,
      logPath: join(jobDir, "log.txt"),
      endedAt: null,
      ...(back ? { back: true, settingsCopy: plan.settingsCopy ?? null } : {}),
    };
    writeWhole(join(jobDir, "plan.json"), `${JSON.stringify(plan, null, 2)}\n`);
    writeWhole(join(jobDir, "state.json"), `${JSON.stringify(job, null, 2)}\n`);
    const why = await this.deps.launch(plan);
    if (why) {
      const failed: UpdateJob = { ...job, state: "failed", step: "done", detail: `The upgrade couldn't start: ${why}. Nothing changed.`, endedAt: new Date(this.deps.now()).toISOString() };
      writeWhole(join(jobDir, "state.json"), `${JSON.stringify(failed, null, 2)}\n`);
      throw new UpdatesRefusal(failed.detail!);
    }
    // Moving away from a withdrawn held release: the hold moves with it once the job succeeds (job()), so the next check
    // doesn't offer going back; put back or failed, it stays, and the next check still says it was withdrawn.
    if (check.result.state === "hold-withdrawn" && target.version && f.source.kind === "release") {
      const pending = this.read();
      pending.holdAfter = { job: id, from: f.source.tag, to: target.version };
      this.write(pending);
    }
    this.deps.log(`[updates] ${plan.auto ? "automatic " : ""}${back ? "going back" : "upgrade"} ${id} started: ${from.label} → ${target.label}${plan.settingsCopy ? `; settings copied to ${plan.settingsCopy}` : ""}`);
    return job;
  }

  private restartPending(): boolean {
    if (this.restartAt !== null && this.deps.now() - this.restartAt > RESTART_PENDING_MS) this.restartAt = null;
    return this.restartAt !== null;
  }

  /**
   * Why Restart Sova can't restart this server now, or null. Only a service whose main process this
   * server is may restart it (InstallInfo.unit: never a worktree, never a unit some other program
   * started); never while an upgrade runs (it restarts Sova itself) or a restart is already on its way.
   */
  restartRefusal(info: InstallInfo): string | null {
    if (!info.unit || !this.deps.restart) return RESTART_NO_SERVICE;
    if (this.launching || this.job()?.state === "running") return RESTART_DURING_UPGRADE;
    if (this.restartPending()) return RESTART_PENDING;
    return null;
  }

  /**
   * Restart Sova: schedule the service's restart a few seconds from now, so the answer gets out
   * first. Refused, scheduling nothing, when no service runs this copy, an upgrade runs, or a restart
   * is already on its way; an upgrade asked for meanwhile is refused until this process stops.
   */
  async restart(origin: RestartOrigin): Promise<{ startedAt: string | null; inSeconds: number; unit: ServiceUnit }> {
    // Claimed before the first await, as apply claims `launching`: an upgrade can't start in between.
    if (this.launching || this.job()?.state === "running") throw new UpdatesRefusal(RESTART_DURING_UPGRADE);
    if (this.restartPending()) throw new UpdatesRefusal(RESTART_PENDING);
    this.restartAt = this.deps.now();
    try {
      const info = await this.deps.install();
      if (!info.unit || !this.deps.restart) throw new UpdatesRefusal(RESTART_NO_SERVICE);
      const why = await this.deps.restart(info.unit);
      if (why) throw new UpdatesRefusal(why, 500);
      const inSeconds = this.deps.restartDelaySec ?? 3;
      this.deps.log(`[updates] restart asked for by ${origin}: ${info.unit.name} restarts in ${inSeconds} s`);
      return { startedAt: this.deps.startedAt ?? null, inSeconds, unit: info.unit };
    } catch (err) {
      this.restartAt = null;
      this.deps.log(`[updates] restart asked for by ${origin} was refused: ${err instanceof Error ? err.message : String(err)}`);
      throw err;
    }
  }

  /** Schedule the next daily check; re-reads the file each time. */
  schedule(): void {
    if (this.timer !== null) this.deps.timers.clear(this.timer);
    this.timer = null;
    const due = nextCheckDue(this.read(), this.deps.checksOff, this.deps.now());
    if (due === null) return;
    // Never more than an hour asleep (a suspended machine, a moved clock), never sooner than the start delay at boot.
    const wait = Math.min(Math.max(due - this.deps.now(), 0), 60 * 60 * 1000);
    this.timer = this.deps.timers.set(() => {
      this.timer = null;
      const d = nextCheckDue(this.read(), this.deps.checksOff, this.deps.now());
      if (d !== null && d <= this.deps.now()) void this.check({ auto: true }).catch(() => this.schedule());
      else this.schedule();
    }, wait);
  }

  /** At server start: a check that is overdue waits the start delay; one due later waits for its day. */
  start(): void {
    const due = nextCheckDue(this.read(), this.deps.checksOff, this.deps.now());
    if (due === null) return;
    if (due <= this.deps.now()) {
      this.timer = this.deps.timers.set(() => {
        this.timer = null;
        void this.check({ auto: true }).catch(() => this.schedule());
      }, this.deps.startDelayMs);
      return;
    }
    this.schedule();
  }

  stop(): void {
    if (this.timer !== null) this.deps.timers.clear(this.timer);
    this.timer = null;
  }
}

/** Top-level files of the state root that aren't settings: logs, temp files, files kept aside. */
const NOT_SETTINGS = /\.(log|tmp)$|\.damaged-\d+$|\.log\.\d+$/;

/**
 * Copy the state root's top-level files (the settings files: no folder, so no chat) into `to`, private, before going
 * back: the path. Restoring is by hand.
 */
export function copySettings(from: string, to: string): string {
  mkdirSync(to, { recursive: true, mode: 0o700 });
  for (const name of readdirSync(from)) {
    if (NOT_SETTINGS.test(name)) continue;
    const src = join(from, name);
    let st;
    try {
      st = lstatSync(src);
    } catch {
      continue; // gone meanwhile
    }
    if (!st.isFile()) continue;
    copyFileSync(src, join(to, name));
  }
  return to;
}

/** Write `text` to `file` whole or not at all: a temp file beside it, then a rename over it. */
function writeWhole(file: string, text: string, mode?: number): void {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  try {
    writeFileSync(tmp, text, mode === undefined ? {} : { mode });
    renameSync(tmp, file);
  } catch (err) {
    try { rmSync(tmp, { force: true }); } catch { /* gone */ }
    throw err;
  }
}
