// What Settings → Accounts → Antigravity shows (§app/antigravity-provider): whether agy is installed, new enough and
// signed in, as agy itself answers (a throwaway initialize + session/new, never a prompt), and the plan's usage
// limits from agy's own `/usage` command. Pi-free. Sova never reads agy's sign-in and never calls Google: both
// answers come only from the unmodified agy program.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  ANTIGRAVITY_USAGE_EVERY_MS,
  parseAgyUsage,
  type AntigravityInfo,
  type AntigravityStatus,
  type AntigravityUsage,
} from "../../shared/antigravity";
import { webInForce } from "../web-settings";
import { antigravityRoot, launchAgy } from "./launch";

/** How long one `agy -p /usage` may take before it is stopped. */
const USAGE_TIMEOUT_MS = 60_000;
/** After a failed usage read, the next try. */
const USAGE_RETRY_MS = 5 * 60_000;

export interface AntigravityStatusDeps {
  /** Ask agy (link's probe.ts): initialize + session/new, no prompt; refreshes the model catalog. */
  probe(): Promise<{ status: AntigravityStatus }>;
  /** Register or drop Antigravity's models on the shared model runtime to match the switch and the catalog. */
  reapplyModels(): Promise<void> | void;
  /** Run `agy -p /usage --output-format json` and give its stdout. */
  runUsage(): Promise<string>;
  /** The Experimental switch, as saved now. */
  enabled(): boolean;
  now(): number;
  /** Where the last answers are kept across restarts. */
  file: string;
}

const defaultDeps = (): AntigravityStatusDeps => ({
  probe: async () => (await import("./probe")).probeAntigravity(),
  reapplyModels: async () => (await import("../harness/pi/antigravity")).reapplyAntigravityModels(),
  runUsage: runAgyUsage,
  enabled: () => webInForce()["experimental.antigravity"].value,
  now: Date.now,
  file: join(antigravityRoot(), "status.json"),
});

let deps: AntigravityStatusDeps | null = null;
const d = (): AntigravityStatusDeps => (deps ??= defaultDeps());
/** Tests: stand-ins for agy and the switch (null restores the real ones and forgets the cache). */
export function setAntigravityStatusDepsForTest(next: Partial<AntigravityStatusDeps> | null): void {
  deps = next ? { ...defaultDeps(), ...next } : null;
  cache = null;
  checking = null;
  usageRun = null;
}

interface Stored {
  status: AntigravityStatus | null;
  usage: AntigravityUsage | null;
}
let cache: Stored | null = null;
let checking: Promise<AntigravityInfo> | null = null;
let usageRun: Promise<AntigravityUsage | null> | null = null;

function stored(): Stored {
  if (cache) return cache;
  try {
    const raw = JSON.parse(readFileSync(d().file, "utf8")) as Partial<Stored>;
    cache = { status: raw.status ?? null, usage: raw.usage ?? null };
  } catch {
    cache = { status: null, usage: null };
  }
  return cache;
}

function store(next: Stored): void {
  cache = next;
  try {
    const file = d().file;
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(next, null, "\t")}\n`);
    renameSync(tmp, file);
  } catch (error) {
    console.warn("[antigravity] couldn't keep the status:", error instanceof Error ? error.message : error);
  }
}

/** GET /api/antigravity: the last answers. Off, the status reads `off` and nothing is asked. */
export function antigravityInfo(): AntigravityInfo {
  const enabled = d().enabled();
  const s = stored();
  return { enabled, status: enabled ? s.status : { state: "off" }, usage: enabled ? s.usage : null, checking: checking !== null };
}

/**
 * Check Again (and the switch turning on): ask agy now, bring the model list in line, then read usage. One check at
 * a time: a second ask joins the running one. Off, nothing is asked.
 */
export function checkAntigravity(): Promise<AntigravityInfo> {
  if (!d().enabled()) return Promise.resolve(antigravityInfo());
  checking ??= (async () => {
    let status: AntigravityStatus;
    try {
      status = (await d().probe()).status;
    } catch (error) {
      status = { state: "error", reason: error instanceof Error ? error.message : String(error) };
    }
    status = { ...status, checkedAt: status.checkedAt ?? d().now() };
    store({ ...stored(), status });
    try {
      await d().reapplyModels();
    } catch (error) {
      console.warn("[antigravity] couldn't update the model list:", error instanceof Error ? error.message : error);
    }
    if (status.state === "signed-in") await refreshAntigravityUsage();
  })()
    // The check is over before its answer is read, so the answer says so (Check Again keeps it).
    .finally(() => {
      checking = null;
    })
    .then(() => antigravityInfo());
  return checking;
}

/** GET /api/antigravity: the last answers, after a first check when the switch is on and agy was never asked. */
export async function antigravityInfoChecked(): Promise<AntigravityInfo> {
  if (d().enabled() && !stored().status) return checkAntigravity();
  return antigravityInfo();
}

/** The switch was saved: on asks agy at once; off drops the models from every list. */
export async function antigravitySwitched(on: boolean): Promise<void> {
  if (on) {
    void checkAntigravity();
    return;
  }
  try {
    await d().reapplyModels();
  } catch (error) {
    console.warn("[antigravity] couldn't update the model list:", error instanceof Error ? error.message : error);
  }
}

/**
 * Ask agy for the plan's usage limits now. A failed read keeps the last good reading and says why. One read at a
 * time; nothing while the switch is off.
 */
export function refreshAntigravityUsage(): Promise<AntigravityUsage | null> {
  if (!d().enabled()) return Promise.resolve(null);
  usageRun ??= (async () => {
    const before = stored().usage;
    const now = d().now();
    let next: AntigravityUsage;
    try {
      const out = await d().runUsage();
      let groups: ReturnType<typeof parseAgyUsage> = null;
      try {
        groups = parseAgyUsage(JSON.parse(out));
      } catch {
        groups = null;
      }
      if (!groups) throw new Error("agy's usage answer had no limits in it");
      next = { fetchedAt: now, nextFetchAt: now + ANTIGRAVITY_USAGE_EVERY_MS, groups };
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      next = { ...(before ?? { groups: [] }), error: reason, nextFetchAt: now + USAGE_RETRY_MS };
    }
    store({ ...stored(), usage: next });
    return next;
  })().finally(() => {
    usageRun = null;
  });
  return usageRun;
}

/** `agy -p /usage --output-format json`, in an empty folder of Sova's, with agy's stripped environment. */
async function runAgyUsage(): Promise<string> {
  const cwd = join(antigravityRoot(), "usage");
  mkdirSync(cwd, { recursive: true, mode: 0o700 });
  const agy = launchAgy({ args: ["-p", "/usage", "--output-format", "json"], cwd, graceMs: 1_000 });
  agy.child.stdin?.end();
  let out = "";
  agy.child.stdout?.setEncoding("utf8");
  agy.child.stdout?.on("data", (chunk: string) => {
    if (out.length < 1_000_000) out += chunk;
  });
  const timer = setTimeout(() => void agy.stop(), USAGE_TIMEOUT_MS);
  timer.unref?.();
  const exit = await agy.exited;
  clearTimeout(timer);
  if (exit.error) throw (exit.error as NodeJS.ErrnoException).code === "ENOENT" ? new Error("agy isn't installed") : exit.error;
  if (exit.code !== 0) throw new Error(exit.signal ? "agy's usage command didn't answer in time" : `agy's usage command ended with code ${exit.code}`);
  return out;
}

/**
 * The server's slow usage poller: while the switch is on, agy is asked about every 20 minutes (sooner after a
 * failure, never more often), and never while it is off. `SOVA_USAGE_POLL=off` switches it off, as it does
 * the other usage poller. Never keeps the process alive.
 */
export function startAntigravityUsagePoller(): () => void {
  if (process.env.SOVA_USAGE_POLL === "off") return () => {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  const tick = async () => {
    if (stopped) return;
    let waitMs = 5 * 60_000; // off, or nothing due: look again later (reading the settings file is cheap)
    try {
      if (d().enabled() && stored().status?.state === "signed-in") {
        const due = stored().usage?.nextFetchAt ?? 0;
        if (d().now() >= due) await refreshAntigravityUsage();
        const next = stored().usage?.nextFetchAt ?? d().now() + ANTIGRAVITY_USAGE_EVERY_MS;
        waitMs = Math.min(waitMs, Math.max(60_000, next - d().now()));
      }
    } catch (error) {
      console.warn("[antigravity] usage poll failed:", error instanceof Error ? error.message : error);
    }
    if (stopped) return;
    timer = setTimeout(() => void tick(), waitMs + Math.floor(Math.random() * 5_000));
    timer.unref?.();
  };
  timer = setTimeout(() => void tick(), 10_000);
  timer.unref?.();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
