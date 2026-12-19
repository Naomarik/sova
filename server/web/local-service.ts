import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readStore, storeBlocked, writeJsonStore, type StoreParse } from "../state-file";
import { stateRoot } from "../state-root";
import type { LocalSearchPhase, LocalSearchState, SearchSettings } from "../../shared/protocol";
import { SEARCH } from "../../shared/settings/search";
import { inForce } from "../../shared/settings/in-force";
import type { InForceOf } from "../../shared/settings-kit/read-point";
import { configuredEngines, detectEngine, lastLine, lookEngines, noEngineReason, runEngine, type EngineCandidate, type EngineProbe, type EngineRunner } from "./local-engine";

/**
 * The local search service (Settings → Search's switch): sharp-search (services/sharp-search, the
 * reviewed upstream commit below) in one container Sova builds and runs itself.
 *
 * - Off until the user turns it on (`<state root>/search-settings.json`, `localService`).
 * - Turning it on builds the image when it is missing (the engine's own build of the vendored
 *   source; never the author's published image, never a pull of the image itself). The container
 *   starts at the first search or read that needs it, and keeps running: a server restart adopts it
 *   (same name, same build label). Turning it off removes the container.
 * - Docker when its daemon answers this process, else rootless podman (local-engine.ts).
 * - The container: `--http`, published on 127.0.0.1 only (the engine picks the port), `--read-only
 *   --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges --memory 512m`, `--pull=never`.
 * - It can't start: the state says why (`cant-start`), and calls fail at once with that reason for a
 *   minute before the next try; Settings' Start tries again at once.
 *
 * The client (`search`, `fetchPage`) waits for the start within the caller's signal: the caller's
 * deadline covers it. A start or build goes on after a caller gives up, so the next call finds it
 * further along.
 */

export const SHARP_SEARCH_COMMIT = "61e50a982c8de2dcf2bd2a63996715f2042afb15";
export const CONTAINER_NAME = "sova-sharp-search";
const IMAGE_NAME = "sova-sharp-search";
const BUILD_LABEL = "sova.search.build";
const CONTAINER_PORT = "8080/tcp";

/** The vendored files the image is built from (services/sharp-search/SOVA.md). */
export const SOURCE_FILES = [
  "Dockerfile",
  "LICENSE",
  "challenge/challenge.mjs",
  "challenge/deno.lock",
  "challenge/package.json",
  "searxng/settings.yml",
  "src/fetch.py",
  "src/server.py",
] as const;

export const DEFAULT_SOURCE_DIR = fileURLToPath(new URL("../../services/sharp-search/", import.meta.url));

/** A hash of every vendored file: the image tag carries it, so a changed file is a new build. */
export function sourceHash(dir: string): string {
  const h = createHash("sha256");
  for (const f of SOURCE_FILES) {
    h.update(`${f}\0`);
    h.update(readFileSync(join(dir, f)));
    h.update("\0");
  }
  return h.digest("hex");
}

// ── Settings ─────────────────────────────────────────────────────────────────

export const searchSettingsFile = () => join(stateRoot(), "search-settings.json");

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export const searchSettingsDefaults = (): SearchSettings => ({ version: 1, localService: false });

function parseStored(raw: unknown): StoreParse<SearchSettings> {
  if (!isRecord(raw)) return { ok: false, why: "not an object" };
  if (typeof raw.version === "number" && raw.version > 1) return { ok: false, why: `version ${raw.version}`, newer: true };
  if (raw.version !== 1) return { ok: false, why: "no version 1" };
  return { ok: true, value: { version: 1, localService: raw.localService === true } };
}

/** The switch this file keeps: its value in force, what is stored and why (the kit's read point shape). */
export type SearchInForce = InForceOf<"search.local-service">;

/**
 * The file's one read point (rule R3): the Local search service switch's value in force, what is stored and why, by the
 * shared in-force rule over its declaration, read afresh at every call. The file is read through the state store
 * (state-file.ts readStore), which refuses writes over a newer or unreadable one; a file it can't use holds nothing, so
 * the switch is off, with `from` saying it can't be read. The read point never moves a damaged file (`quarantine:false`);
 * only the service's first read may set one aside (LocalService.on asks `quarantine: true` once). The server's service
 * (LocalService.on) and the GET answer through it.
 */
export function searchInForce(file = searchSettingsFile(), opts: { quarantine?: boolean } = {}): SearchInForce {
  const read = readStore(file, (raw): StoreParse<unknown> => {
    const judged = parseStored(raw);
    return judged.ok ? { ok: true, value: raw } : judged;
  }, { label: "search settings", quarantine: opts.quarantine === true });
  const answer = inForce(SEARCH["search.local-service"], { doc: read.state === "ok" ? read.value : undefined });
  const why =
    read.state === "newer"
      ? `saved by a newer Sova (${read.why})`
      : read.state === "damaged" || read.state === "unreadable"
        ? `unreadable (${read.why})`
        : undefined;
  return { "search.local-service": why ? { ...answer, from: why } : answer };
}

/** The stored settings in their shape, through the read point; missing or unusable reads as the defaults (off). */
export function readSearchSettings(file = searchSettingsFile()): SearchSettings {
  return { version: 1, localService: searchInForce(file)["search.local-service"].value };
}

/** Strict: a PUT body `{ localService: boolean }` (a `version: 1` may ride along). */
export function parseSearchSettingsBody(body: unknown): { localService: boolean } | { error: string } {
  if (!isRecord(body)) return { error: "Expected { localService: true | false }" };
  const extra = Object.keys(body).filter((k) => k !== "localService" && k !== "version");
  if (extra.length) return { error: `Unknown field ${extra.map((k) => JSON.stringify(k)).join(", ")}` };
  if (body.version !== undefined && body.version !== 1) return { error: "version must be 1" };
  if (typeof body.localService !== "boolean") return { error: "localService must be true or false" };
  return { localService: body.localService };
}

// ── The service ──────────────────────────────────────────────────────────────

export interface LocalServiceOptions {
  engines?: readonly EngineCandidate[];
  sourceDir?: string;
  settingsFile?: () => string;
  /** How long a failed start is kept before a call tries again (default 60 s). */
  retryAfterMs?: number;
  /** How long the health check waits for the container to answer (default 20 s). */
  healthWaitMs?: number;
  /** How long an engine probe result is kept (default 60 s). */
  probeTtlMs?: number;
  now?: () => number;
  /** Runs an engine command (default: the real program, runEngine). */
  runner?: EngineRunner;
  /** Sends one JSON-RPC request to the container and returns its `result` (default: an HTTP POST). */
  rpc?: Rpc;
}

export type Rpc = (endpoint: string, method: string, params: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface FetchedPage {
  markdown: string;
  title?: string;
  url: string;
  truncated?: true;
}

/** What server/web/tools.ts uses. */
export interface LocalWebService {
  /** Turned on in Settings → Search (cheap: a cached settings read). */
  on(): boolean;
  /**
   * On, and worth a call now: not building its image and not in Can't start. A call that finds it unusable goes
   * the way it goes with the switch off (Exa, the plain reader). Cheap; once a failed start's minute has passed
   * it starts another try in the background, and answers false for this call.
   */
  usable(): boolean;
  /** One search; starts or adopts the container on first use, all within `signal`. Throws an Error with a plain one-line reason. */
  search(query: string, limit: number, signal: AbortSignal): Promise<SearchHit[]>;
  /** One page as Markdown, whole (up to FETCH_MAX characters), same rules. */
  fetchPage(url: string, signal: AbortSignal): Promise<FetchedPage>;
}

/** The most of one page fetchPage joins; past it the page is cut and `truncated` set. */
export const FETCH_MAX = 1_000_000;
/** One request to the container: never longer than this, whatever the caller's signal. */
const CALL_CAP_MS = 90_000;
const BUILD_TIMEOUT_MS = 30 * 60_000;
const ENGINE_CMD_MS = 30_000;

class Stopped extends Error {}

export class LocalService implements LocalWebService {
  private readonly engines: readonly EngineCandidate[];
  private readonly sourceDir: string;
  private readonly settingsFile: () => string;
  private readonly retryAfterMs: number;
  private readonly healthWaitMs: number;
  private readonly probeTtlMs: number;
  private readonly now: () => number;
  private readonly runner: EngineRunner;
  private readonly rpc: Rpc;

  /** The switch as this service last saw it (null: not yet read), so a change it didn't make itself is acted on. */
  private seen: boolean | null = null;
  private phase: LocalSearchPhase = "off";
  private why: string | undefined;
  private since = 0;
  private probe: { at: number; engine: (EngineCandidate & { version: string }) | null; probes: EngineProbe[] } | null = null;
  private probing: Promise<NonNullable<LocalService["probe"]>> | null = null;
  private endpoint: string | null = null;
  private job: Promise<void> | null = null;
  private jobAbort: AbortController | null = null;
  /** Bumped by each switch change: a job of an older generation stops at its next step. */
  private gen = 0;
  private tag: string | null = null;

  constructor(opts: LocalServiceOptions = {}) {
    this.engines = opts.engines ?? configuredEngines();
    this.sourceDir = opts.sourceDir ?? DEFAULT_SOURCE_DIR;
    this.settingsFile = opts.settingsFile ?? searchSettingsFile;
    this.retryAfterMs = opts.retryAfterMs ?? 60_000;
    this.healthWaitMs = opts.healthWaitMs ?? 20_000;
    this.probeTtlMs = opts.probeTtlMs ?? 60_000;
    this.now = opts.now ?? Date.now;
    this.runner = opts.runner ?? runEngine;
    this.rpc = opts.rpc ?? httpRpc;
  }

  // ── Settings and state ──

  /**
   * The switch now, read afresh from the file at every call (searchInForce). The first read sets the standing; a
   * change seen after it that this service didn't save (the file edited by hand, or by another server) acts as the
   * switch does: off stops every use and removes Sova's container, on is ready to start at the next call.
   */
  on(): boolean {
    const file = this.settingsFile();
    if (this.seen === null) {
      // The first read sets the standing with no effects (a damaged file is set aside, as the store does; only this
      // read may set one aside — later reads and the GET never move it).
      const on = searchInForce(file, { quarantine: true })["search.local-service"].value;
      this.seen = on;
      this.setPhase(on ? "ready" : "off");
      return on;
    }
    // After the first read, only a file that says on or off, or one that is gone (off), moves the switch. A file the
    // store can't use (not JSON or half-saved during a hand edit, unreadable, or saved by a newer Sova) changes
    // nothing: the service keeps its standing and the file is left where it is, never set aside. A newer file is
    // still refused for writes until it can be read.
    const read = readStore(
      file,
      (raw): StoreParse<unknown> => {
        const judged = parseStored(raw);
        return judged.ok ? { ok: true, value: raw } : judged;
      },
      { label: "search settings", quarantine: false },
    );
    if (read.state !== "ok" && read.state !== "missing") return this.seen;
    const judged = read.state === "ok" ? parseStored(read.value) : null;
    const on = judged?.ok ? judged.value.localService : false;
    if (on !== this.seen) {
      this.seen = on;
      void this.switched(on, !on).catch(() => {});
    }
    return on;
  }

  usable(): boolean {
    if (!this.on()) return false;
    if (this.phase === "building") return false;
    if (this.phase !== "cant-start") return true;
    if (!this.job && this.now() - this.since >= this.retryAfterMs) {
      this.setPhase("ready");
      void this.kick("running");
    }
    return false;
  }

  private setPhase(phase: LocalSearchPhase, why?: string): void {
    if (phase !== this.phase || why !== this.why) this.since = this.now();
    this.phase = phase;
    this.why = why;
  }

  /**
   * What Settings → Search shows. On: the engines are asked when no answer is fresh (kept a minute). Off: no
   * engine runs; each is only looked up (an executable on PATH), unless an answer from when it was on is kept.
   */
  async state(): Promise<LocalSearchState> {
    const on = this.on();
    if (!on && !this.probe) return this.snapshot(on, { at: this.now(), engine: null, probes: lookEngines(this.engines) });
    const probe = on ? await this.engineProbe() : this.probe;
    return this.snapshot(on, probe);
  }

  /** The state without probing: what is known now. */
  stateNow(): LocalSearchState {
    return this.snapshot(this.on(), this.probe);
  }

  private snapshot(on: boolean, probe: LocalService["probe"]): LocalSearchState {
    return {
      on,
      phase: this.phase,
      ...(this.why ? { why: this.why } : {}),
      engine: probe?.engine ? { kind: probe.engine.kind, version: probe.engine.version } : null,
      engines: probe ? probe.probes.map((p) => ({ kind: p.kind, state: p.state, ...(p.version ? { version: p.version } : {}), ...(p.why ? { why: p.why } : {}) })) : null,
      container: CONTAINER_NAME,
      busy: this.job !== null,
      since: this.since,
    };
  }

  private async engineProbe(fresh = false): Promise<NonNullable<LocalService["probe"]>> {
    if (!fresh && this.probe && this.now() - this.probe.at < this.probeTtlMs) return this.probe;
    if (!this.probing) {
      this.probing = detectEngine(this.engines, undefined, this.runner)
        .then((r) => (this.probe = { at: this.now(), ...r }))
        .finally(() => (this.probing = null));
    }
    return this.probing;
  }

  /**
   * The switch. On: saved, then the image is built when missing (in the background). Off: saved,
   * any build or start stops, and the container is removed. Answers once saved; a StoreBlockedError
   * from the write reaches the caller and nothing changes.
   */
  async setOn(on: boolean): Promise<void> {
    const was = this.on();
    const file = this.settingsFile();
    // A Settings save is the user's own instruction: a damaged file (not JSON, half-saved, empty, wrong shape or no
    // version 1) is set aside here and the new one written. Reads never move it (q16); a newer or unreadable file is
    // still left as it is and refused for writes.
    if (storeBlocked(file)?.state === "damaged") {
      readStore(
        file,
        (raw): StoreParse<unknown> => {
          const judged = parseStored(raw);
          return judged.ok ? { ok: true, value: raw } : judged;
        },
        { label: "search settings" },
      );
    }
    const next: SearchSettings = { version: 1, localService: on };
    writeJsonStore(file, next, { pretty: true });
    this.seen = on;
    await this.switched(on, was);
  }

  /** What turning the switch does, saved by this service or seen in the file: `was`, the switch before. */
  private async switched(on: boolean, was: boolean): Promise<void> {
    this.gen++;
    this.jobAbort?.abort();
    const pending = this.job;
    this.endpoint = null;
    if (on) {
      this.setPhase("ready");
      if (pending) void pending.catch(() => {}).then(() => this.kick("image"));
      else void this.kick("image");
    } else {
      this.setPhase("off");
      await pending?.catch(() => {});
      // Already off: nothing of Sova's runs, and no engine is asked.
      if (!was) return;
      const probe = this.probe ?? (await this.engineProbe().catch(() => null));
      if (probe?.engine && !this.on()) await this.runner(probe.engine.bin, ["rm", "-f", CONTAINER_NAME], { timeoutMs: ENGINE_CMD_MS });
    }
  }

  /** Settings' Start: try now, whatever a failed start's wait says. Resolves when the try ends. */
  async startNow(): Promise<void> {
    if (!this.on()) return;
    if (this.job) await this.job.catch(() => {});
    if (this.phase === "running" || !this.on()) return;
    if (this.phase === "cant-start") this.setPhase("ready");
    await this.kick("running", true);
  }

  /** Start one job of the current generation, or join the one running. */
  private kick(goal: "image" | "running", freshProbe = false): Promise<void> {
    if (this.job) return this.job;
    if (!this.on()) return Promise.resolve();
    const gen = this.gen;
    const abort = new AbortController();
    this.jobAbort = abort;
    this.job = this.work(goal, gen, abort.signal, freshProbe)
      .catch((err) => {
        if (err instanceof Stopped || gen !== this.gen) return;
        this.endpoint = null;
        this.setPhase("cant-start", oneLine(err));
      })
      .finally(() => {
        if (this.jobAbort === abort) this.jobAbort = null;
        this.job = null;
      });
    return this.job;
  }

  private check(gen: number): void {
    if (gen !== this.gen || !this.on()) throw new Stopped();
  }

  private imageTag(): string {
    if (!this.tag) this.tag = `${IMAGE_NAME}:${SHARP_SEARCH_COMMIT.slice(0, 7)}-${sourceHash(this.sourceDir).slice(0, 12)}`;
    return this.tag;
  }

  private async work(goal: "image" | "running", gen: number, signal: AbortSignal, freshProbe: boolean): Promise<void> {
    const probe = await this.engineProbe(freshProbe || this.phase === "cant-start");
    this.check(gen);
    if (!probe.engine) throw new Error(noEngineReason(probe.probes));
    const { bin } = probe.engine;
    const tag = this.imageTag();
    const run = (args: string[], timeoutMs = ENGINE_CMD_MS) => this.runner(bin, args, { timeoutMs, signal });

    if (goal === "running") {
      // Adopt a running container of this build; remove any other by that name.
      const seen = await run(["container", "inspect", "--format", `{{.State.Running}}|{{index .Config.Labels "${BUILD_LABEL}"}}`, CONTAINER_NAME]);
      this.check(gen);
      if (seen.code === 0) {
        const [running, label] = seen.stdout.trim().split("|");
        if (running === "true" && label === tag) {
          const endpoint = await this.portOf(bin, signal);
          this.check(gen);
          if (endpoint && (await this.healthy(endpoint, signal, 3000))) {
            this.check(gen);
            this.endpoint = endpoint;
            this.setPhase("running");
            return;
          }
        }
        await run(["rm", "-f", CONTAINER_NAME]);
        this.check(gen);
      }
    }

    const image = await run(["image", "inspect", "--format", "{{.Id}}", tag]);
    this.check(gen);
    if (image.code !== 0) {
      this.setPhase("building");
      const built = await run(["build", "--label", `${BUILD_LABEL}=${tag}`, "-t", tag, this.sourceDir], BUILD_TIMEOUT_MS);
      this.check(gen);
      if (built.code !== 0) {
        throw new Error(built.stopped === "timeout" ? "building the image took too long" : `building the image failed: ${lastLine(built.stderr) || lastLine(built.stdout) || `exit ${built.code}`}`);
      }
    }
    if (goal === "image") {
      this.setPhase("ready");
      return;
    }

    this.setPhase("starting");
    const started = await run([
      "run", "-d", "--name", CONTAINER_NAME, "--label", `${BUILD_LABEL}=${tag}`, "--pull=never",
      "--read-only", "--tmpfs", "/tmp", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "512m",
      "-p", `127.0.0.1::${CONTAINER_PORT.split("/")[0]}`,
      tag, "--http",
    ]);
    this.check(gen);
    if (started.code !== 0) throw new Error(`starting the container failed: ${lastLine(started.stderr) || `exit ${started.code}`}`);
    const endpoint = await this.portOf(bin, signal);
    this.check(gen);
    if (!endpoint) throw new Error("the container started without a port on 127.0.0.1");
    if (!(await this.healthy(endpoint, signal, this.healthWaitMs))) {
      this.check(gen);
      const logs = await run(["logs", "--tail", "20", CONTAINER_NAME]);
      throw new Error(`the container didn't answer${lastLine(logs.stderr) ? `: ${lastLine(logs.stderr)}` : ""}`);
    }
    this.check(gen);
    this.endpoint = endpoint;
    this.setPhase("running");
  }

  /** The container's address, only when every binding of its port is on 127.0.0.1. */
  private async portOf(bin: string, signal: AbortSignal): Promise<string | null> {
    const r = await this.runner(bin, ["port", CONTAINER_NAME, CONTAINER_PORT], { timeoutMs: ENGINE_CMD_MS, signal });
    if (r.code !== 0) return null;
    const lines = r.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length || !lines.every((l) => /^127\.0\.0\.1:\d+$/.test(l))) return null;
    return `http://${lines[0]}/mcp`;
  }

  /** `ping` until it answers, for up to `waitMs`. */
  private async healthy(endpoint: string, signal: AbortSignal, waitMs: number): Promise<boolean> {
    const until = this.now() + waitMs;
    for (;;) {
      if (signal.aborted) return false;
      try {
        const r = await this.rpc(endpoint, "ping", {}, AbortSignal.any([signal, AbortSignal.timeout(3000)]));
        if (r) return true;
      } catch {
        /* not up yet */
      }
      if (this.now() >= until) return false;
      await sleep(300, signal);
    }
  }

  /** The endpoint of a running container, starting it when needed, within `signal`. */
  private async ready(signal: AbortSignal): Promise<string> {
    if (!this.on()) throw new Error("the local search service is off (Settings → Search)");
    for (let round = 0; round < 3; round++) {
      if (this.endpoint && this.phase === "running") return this.endpoint;
      if (this.phase === "cant-start" && this.now() - this.since < this.retryAfterMs && !this.job) {
        throw new Error(`the local search service can't start: ${this.why ?? "unknown reason"}`);
      }
      if (this.phase === "cant-start" && !this.job) this.setPhase("ready");
      await abortable(this.job ?? this.kick("running"), signal);
      if (!this.on()) throw new Error("the local search service was turned off");
      if (this.phase === "cant-start") throw new Error(`the local search service can't start: ${this.why ?? "unknown reason"}`);
      if (this.phase === "ready") continue; // an image-only job ended: now the container
    }
    if (this.endpoint) return this.endpoint;
    throw new Error("the local search service didn't start");
  }

  /** One tool call, restarting the container once when it went away. */
  private async call(tool: "search" | "fetch", args: Record<string, unknown>, signal: AbortSignal): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const endpoint = await this.ready(signal);
      let result: unknown;
      try {
        result = await this.rpc(endpoint, "tools/call", { name: tool, arguments: args }, AbortSignal.any([signal, AbortSignal.timeout(CALL_CAP_MS)]));
      } catch (err) {
        if (signal.aborted) throw signal.reason ?? err;
        if (attempt === 0 && unreachable(err) && this.endpoint === endpoint) {
          // The container went away (stopped by hand, the machine slept): start it again, once.
          this.endpoint = null;
          this.setPhase("ready");
          continue;
        }
        throw new Error(`the local search service failed: ${oneLine(err)}`);
      }
      const r = isRecord(result) ? result : {};
      const content = Array.isArray(r.content) ? r.content : [];
      const text = content.map((c) => (isRecord(c) && typeof c.text === "string" ? c.text : "")).join("");
      if (r.isError === true) throw new Error(text.trim() || "the local search service refused it");
      return text;
    }
  }

  async search(query: string, limit: number, signal: AbortSignal): Promise<SearchHit[]> {
    const text = await this.call("search", { query, limit }, signal);
    return parseSearchText(text);
  }

  async fetchPage(url: string, signal: AbortSignal): Promise<FetchedPage> {
    let offset = 0;
    let out: FetchedPage | null = null;
    for (;;) {
      const text = await this.call("fetch", { url, offset }, signal);
      const part = parseFetchPart(text, offset);
      if (!out) out = { markdown: part.text, url: part.url ?? url, ...(part.title ? { title: part.title } : {}) };
      else out.markdown += part.text;
      if (part.next === null) return out;
      if (out.markdown.length >= FETCH_MAX) {
        out.markdown = out.markdown.slice(0, FETCH_MAX);
        out.truncated = true;
        return out;
      }
      offset = part.next;
    }
  }
}

// ── The wire ────────────────────────────────────────────────────────────────

let rpcId = 0;

export async function httpRpc(endpoint: string, method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as unknown;
  if (!isRecord(body)) throw new Error("an answer that isn't JSON-RPC");
  if (isRecord(body.error)) throw new Error(typeof body.error.message === "string" ? body.error.message : "an error answer");
  if (!("result" in body)) throw new Error("an answer without a result");
  return body.result;
}

function unreachable(err: unknown): boolean {
  const text = `${(err as { code?: string })?.code ?? ""} ${oneLine(err)}`;
  return /ECONNREFUSED|ECONNRESET|ConnectionRefused|ConnectionClosed|Unable to connect|socket connection was closed|fetch failed/i.test(text);
}

const oneLine = (err: unknown) => String((err as Error)?.message ?? err).split("\n")[0]!.slice(0, 300);

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener("abort", done);
      resolve();
    }
    signal.addEventListener("abort", done, { once: true });
  });
}

/** Wait for `p`, or reject with the signal's reason the moment it aborts (`p` goes on). */
function abortable<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

// ── sharp-search's text ─────────────────────────────────────────────────────

/** sharp-search's result list (`N. title\n   url\n   snippet` blocks; answers and infoboxes before them are skipped). */
export function parseSearchText(text: string): SearchHit[] {
  const hits: SearchHit[] = [];
  for (const block of text.split("\n\n")) {
    const m = /^\d+\. (.*)\n {3}(https?:\/\/\S+)(?:\n {3}(.*))?$/s.exec(block);
    if (!m) continue;
    hits.push({ title: m[1]!.trim(), url: m[2]!, snippet: (m[3] ?? "").replace(/\s+/g, " ").trim() });
  }
  return hits;
}

const FOOTER = /\n\n\[Characters (\d+)-(\d+) of (\d+)\. Use offset=(\d+) to continue\]$/;

/** One part of a fetch: its text, the next offset (null at the end), and at offset 0 the title and final URL header. */
export function parseFetchPart(text: string, offset: number): { text: string; next: number | null; title?: string; url?: string } {
  let body = text;
  let next: number | null = null;
  const f = FOOTER.exec(body);
  if (f) {
    const [start, end, , cont] = [Number(f[1]), Number(f[2]), Number(f[3]), Number(f[4])];
    if (start === offset && cont === end && end > start) {
      next = end;
      body = body.slice(0, f.index);
    }
  }
  if (offset > 0) return { text: body, next };
  let title: string | undefined;
  let url: string | undefined;
  const lines = body.split("\n");
  let i = 0;
  if (lines[0]?.startsWith("# ") && /^https?:\/\//.test(lines[1] ?? "")) {
    title = lines[0].slice(2).trim();
    i = 1;
  }
  if (/^https?:\/\/\S+$/.test(lines[i] ?? "") && lines[i + 1] === "") {
    url = lines[i];
    body = lines.slice(i + 2).join("\n");
  }
  if (body === "(the page has no text)") body = "";
  return { text: body, next, ...(title ? { title } : {}), ...(url ? { url } : {}) };
}

// ── The one the server uses ──────────────────────────────────────────────────

let shared: LocalService | null = null;

/** The server's local search service (one per process). */
export function localWebService(): LocalService {
  shared ??= new LocalService();
  return shared;
}

/** Tests: make `s` the server's one service (built with a stand-in engine and transport); null: the real one again. */
export function setLocalWebServiceForTests(s: LocalService | null): void {
  shared = s;
}

/** Settings' view of it. */
export const localServiceState = (): Promise<LocalSearchState> => localWebService().state();
