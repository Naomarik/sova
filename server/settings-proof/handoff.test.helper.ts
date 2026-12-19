/**
 * R5 layer 1, the hand-off record's generated test (shared/settings-kit/read-point.ts `HandOff`): what Sova gives a
 * separate process at its start, built by the one product function of its kind, compared as each declared setting
 * changes in turn. Pure test machinery, unit tier: no process, no socket (the settings proof's in-process app saves).
 *
 * Per kind:
 *  - stable: two builds over an unchanged world are equal byte for byte, and the record names no path outside the
 *    world's roots, no process id and no time near now (a second build in the same process would share those);
 *  - each setting a follower obliges (its context in `contexts`, its `by` naming a module of `carries` or none, and its
 *    declared moment one at which this record is handed over, the kind's `moments`) is saved through its screen's own
 *    save (the proof binding's `save`) at each value its proof tries, and the record is built after each: if every
 *    value leaves the record as it was, the follower is DEAD;
 *  - a follower in a carried module at another moment (a turn's gate, a loop's check) is declared and not obliged: its
 *    setting may change the record or not;
 *  - every other non-secret setting, followed in these contexts or not, is saved the same way: if any value changes
 *    the record, it is an UNDECLARED consumer, and if no value could be written at all the test fails (a setting
 *    nothing wrote is no evidence). The only exception is a setting the kind names as written elsewhere, with the
 *    test file that proves it, which must exist and name it.
 * Each setting starts from the world as `prepare` and `base` left it, and its store's file is put back after it.
 */
import { existsSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS, type SettingId } from "../../shared/settings";
import { isSetting, type Context, type Moment, type Setting } from "../../shared/settings/declare";
import type { HandOff, HandOffWorld, Json } from "../../shared/settings-kit/read-point";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { edgesOf, isActionBinding, isPending, valuesOf, type ProofEnv, type SettingBinding } from "./engine.test.helper";
import { readRegistry } from "./registry.test.helper";
import { restoreFile, snapshotFile, writeKey } from "./store-io.test.helper";
import { handOffProblems } from "../../src/lib/settings-kit/handoff-rules.test.helper";

/** A setting's relation to one kind of hand-off. */
export interface Case {
  id: SettingId;
  /** The contexts of `contexts` whose follower obliges this record to change; empty: it must not change it. */
  obliged: Context[];
  /** Every follower of the kind's contexts, for the finding's words. */
  followers: { context: Context; when: Moment; by: readonly string[] }[];
}

const declFor = (id: string): Setting<any> => (SETTINGS as unknown as Record<string, Setting<any>>)[id]!;
const decls = (): Setting<any>[] => Object.values(SETTINGS as Record<string, unknown>).filter((d): d is Setting<any> => isSetting(d as never));

/**
 * How each non-secret setting stands to a kind's record. `obliged`: a follower in its contexts whose `by` names a module
 * the record carries (or none) and whose moment is one of `moments`. `later`: such a follower only at other moments
 * (declared, so free to change the record or not; never varied). `others`: every other non-secret setting, those with
 * no follower in these contexts included. Secrets are never written.
 */
export function casesOf(h: Pick<HandOff, "contexts" | "carries">, moments: readonly Moment[]): { obliged: Case[]; later: Case[]; others: Case[] } {
  const obliged: Case[] = [];
  const later: Case[] = [];
  const others: Case[] = [];
  for (const d of decls()) {
    if (d.secret) continue;
    const followers = d.followers.filter((f) => h.contexts.includes(f.context)).map((f) => ({ context: f.context, when: f.when, by: f.by }));
    const carried = followers.filter((f) => f.by.length === 0 || f.by.some((m) => h.carries.includes(m)));
    const ob = [...new Set(carried.filter((f) => moments.includes(f.when)).map((f) => f.context))];
    const c = { id: d.id as SettingId, obliged: ob, followers };
    if (ob.length) obliged.push(c);
    else if (carried.length) later.push(c);
    else others.push(c);
  }
  return { obliged, later, others };
}

/** The first path at which two JSON values differ ("" for the whole). */
export function firstDiff(a: unknown, b: unknown, at = ""): string | null {
  if (isDeepStrictEqual(a, b)) return null;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
    for (const k of keys) {
      const d = firstDiff((a as any)[k], (b as any)[k], at ? `${at}.${k}` : k);
      if (d !== null) return d;
    }
  }
  return at || "(whole record)";
}

/** Every leaf path at which two JSON values differ ("(whole record)" when they differ at the top and aren't both objects). */
export function diffPaths(a: unknown, b: unknown, at = ""): string[] {
  if (isDeepStrictEqual(a, b)) return [];
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b))
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => diffPaths((a as any)[k], (b as any)[k], at ? `${at}.${k}` : k));
  return [at || "(whole record)"];
}

/** Is `path` at or under one of `prefixes` (dotted record paths)? */
export const under = (path: string, prefixes: readonly string[]): boolean => prefixes.some((p) => path === p || path.startsWith(`${p}.`));

const REPO = join(import.meta.dirname, "..", "..");
/** The places whose proof is still to be bound (settings-proof/pending/<screen>.json, reviewed; only ever shrinks). */
const PENDING: readonly string[] = readRegistry("pending", "pending");
/** Plain JSON with the world's paths named, so a record never holds where this run's scratch dir happens to be. */
export function normalized(v: unknown, world: HandOffWorld): Json {
  // The world's own roots, then this checkout (the code's own files a record names) and the run's home folder.
  const roots = [world.project && ["<PROJECT>", world.project], [`<STATE>`, world.stateDir], ["<AGENT>", world.agentDir], ["<REPO>", REPO], ["<HOME>", homedir()]].filter(Boolean) as [string, string][];
  const text = JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x)) ?? "null";
  let out = text;
  for (const [name, root] of roots) out = out.split(root).join(name);
  return JSON.parse(out) as Json;
}

const DAY = 86_400_000;
/**
 * A path only this run or machine has: under this process's temp or home folder, this checkout, the folder it runs
 * in, or any user's home or temp folder. A system path the code names (/proc, /dev/fd) is the same everywhere.
 */
const runPath = (p: string): boolean =>
  [tmpdir(), homedir(), REPO, process.cwd()].some((r) => r.length > 1 && (p === r || p.startsWith(`${r}/`))) || /^\/(home|Users|root|tmp|private|var\/folders|run\/user)(\/|$)/.test(p);
/**
 * What in a normalized record could only be this run's: an absolute path whose first folder exists on this machine (the
 * world's own are named by now), this process's id, or a time within a month of now (ms or s since the epoch, or an
 * ISO date and time). Two builds in one process share all three, so the stability check can't see them otherwise.
 */
export function leaksIn(record: unknown, pid = process.pid, now = Date.now()): string[] {
  const out: string[] = [];
  const near = (n: number) => Math.abs(n - now) < 31 * DAY || Math.abs(n * 1000 - now) < 31 * DAY;
  const pidRe = new RegExp(`(?<![\\w.])${pid}(?![\\w])`);
  const text = (v: string, at: string) => {
    for (const m of v.matchAll(/(?<![\w.~<>:/-])\/[\w.@+%-]+(?:\/[\w.@+%-]*)*/g)) if (runPath(m[0])) out.push(`${at}: the path ${m[0]}, outside the world`);
    if (pidRe.test(v)) out.push(`${at}: this process's id ${pid}`);
    for (const m of v.matchAll(/\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/g)) if (near(Date.parse(`${m[0]}Z`))) out.push(`${at}: the time ${m[0]}`);
  };
  const walk = (v: unknown, at: string): void => {
    if (typeof v === "string") text(v, at || "(record)");
    else if (typeof v === "number") {
      if (v === pid) out.push(`${at}: this process's id ${pid}`);
      else if (Number.isInteger(v) && v > 1e9 && near(v)) out.push(`${at}: the time ${v}`);
    } else if (v && typeof v === "object")
      for (const [k, x] of Object.entries(v)) {
        const here = at ? `${at}.${k}` : k;
        text(k, `${here} (key)`);
        walk(x, here);
      }
  };
  walk(record, "");
  return out;
}

/** Runs `f` with `Date` (its no-argument form and `Date.now`) `ms` ahead, and puts the real one back. */
export const withClockMovedOn =
  (ms: number) =>
  async <T>(f: () => Promise<T>): Promise<T> => {
    const Real = Date;
    class Moved extends Real {
      constructor(...args: unknown[]) {
        if (args.length) super(...(args as [number]));
        else super(Real.now() + ms);
      }
      static override now = () => Real.now() + ms;
    }
    globalThis.Date = Moved as DateConstructor;
    try {
      assert.ok(new Date().getTime() - Real.now() >= ms - 60_000 && Date.now() - Real.now() >= ms - 60_000, "the clock didn't move");
      return await f();
    } finally {
      globalThis.Date = Real;
    }
  };
/** Runs `f` with `process.pid` reading `pid`, and puts the real one back. */
export const withPid =
  (pid: number) =>
  async <T>(f: () => Promise<T>): Promise<T> => {
    const own = Object.getOwnPropertyDescriptor(process, "pid");
    Object.defineProperty(process, "pid", { value: pid, configurable: true, writable: true, enumerable: true });
    try {
      assert.equal(process.pid, pid, "process.pid can't be stood in for");
      return await f();
    } finally {
      if (own) Object.defineProperty(process, "pid", own);
      else delete (process as { pid?: number }).pid;
    }
  };

const bindingOf = (id: SettingId): SettingBinding | null => {
  const b = (SERVER_BINDINGS as Record<string, unknown>)[id] as SettingBinding | undefined;
  return b && !isPending(b as never) && !isActionBinding(b as never) && typeof b.save === "function" ? b : null;
};

/**
 * Settings whose rows this unit tier keeps elsewhere: an MCP server's own switches, kept per server row, in the MCP
 * servers proof's world. A kind spreads these into its `elsewhere`.
 */
export const MCP_ELSEWHERE = {
  "mcp-servers.new-chats": { provenIn: "server/settings-proof/mcp-servers.test.ts", why: "kept per server row, in that file's world" },
  "mcp-servers.tools": { provenIn: "server/settings-proof/mcp-servers.test.ts", why: "kept per server row, in that file's world" },
} as const satisfies Partial<Record<SettingId, { provenIn: string; why: string }>>;
/**
 * Settings no hand-off world of this tier can write, for every kind: each kind's sweep leaves them to their screen's
 * proof, which writes them in a world of its own: the merge queue's project settings (kept per project, in a project
 * with a repository). Each asserts it still can't be written here (the elsewhere test tries every value).
 */
const UNWRITABLE_HERE: Partial<Record<SettingId, Elsewhere>> = Object.fromEntries([
  ...(
    ["merge-queue.on", "merge-queue.land", "merge-queue.land-here", "merge-queue.squash", "merge-queue.push", "merge-queue.delete-branches", "merge-queue.scan", "merge-queue.scan-here", "merge-queue.reuse", "merge-queue.review", "merge-queue.review-model", "merge-queue.thread-model"] as const
  ).map((id) => [id, { provenIn: "server/settings-proof/merge-queue.test.ts", why: "kept per project, in a project with a repository that file's world makes" }]),
  // Its workers place (a worktree's setup rule) has no engine proof yet: its binding waits whole in pending/merge-queue.json, and the
  // setup rule's receiver contract is receiver-worktrees-setup-rule.test.ts.
  [
    "merge-queue.checks",
    {
      provenIn: "server/settings-proof/merge-queue.test.ts",
      why: "kept per project, in a project with a repository that file's world makes; its workers place waits (receiver contract: receiver-worktrees-setup-rule.test.ts)",
      pending: "merge-queue.checks",
    },
  ],
]);

/**
 * Where a setting no world of this tier can write is proven. `pending`: the line of settings-proof/pending/<screen>.json that
 * says its proof at the kind's contexts the file can't prove is still to be bound (the setting alone, or "<id> × <context>…");
 * the line must be there, and must go once the file proves them.
 */
export interface Elsewhere {
  provenIn: string;
  why: string;
  pending?: string;
}

/** A kind's own world for one setting, after its binding's `prepare` and before the first record (test-side). */
/** Readies the world for one setting's check; what it answers, if anything, undoes it once the check is done. */
export type Arrange = (env: ProofEnv, binding: SettingBinding | null) => Promise<void | (() => Promise<void>)>;

/** What one setting did to the record: the records at each value tried, and the values the save refused. */
export interface Varied {
  id: SettingId;
  changed: boolean;
  /** The first differing path, and the two values it differed between. */
  where?: { path: string; from: unknown; to: unknown };
  tried: unknown[];
  /** Every leaf path at which some value's record differed from the unchanged world's. */
  paths: string[];
  refused: string[];
  /** How it was written: its screen's save, or straight into its store (its binding pends). */
  how: "save" | "raw" | "none";
}

/**
 * Saves each value the setting's proof tries (its screen's own save; straight into its store at its edges while its
 * binding pends), building the record after each, and puts its store's file back. Changed: some two records differ.
 */
export async function vary(h: HandOff, id: SettingId, env: ProofEnv, world: HandOffWorld, arrange?: Arrange, prepared = false, one?: { base: Json }): Promise<Varied> {
  const decl = declFor(id);
  const binding = bindingOf(id);
  const out: Varied = { id, changed: false, tried: [], paths: [], refused: [], how: binding ? "save" : "raw" };
  // The binding's `prepare` readies its place proofs (open chats, sessions), which this record needs none of; a kind
  // names the settings whose values need it (a profile to pick must exist). A store kept per project or per row needs
  // it too: it names the project or row its file is.
  let kept: string | null;
  try {
    if (prepared) await binding?.prepare?.(env);
    try {
      kept = snapshotFile(env.files, decl.store);
    } catch {
      if (!prepared) await binding?.prepare?.(env);
      kept = snapshotFile(env.files, decl.store);
    }
  } catch (e) {
    out.how = "none";
    out.refused.push(`its store: ${(e as Error).message.slice(0, 160)}`);
    return out;
  }
  // One start: the shared record of the unchanged world stands for this setting's own, unless something here changes
  // the world first (its arrange, or its prepare made after nothing could be written).
  let base: Json | null = arrange ? null : (one?.base ?? null);
  let undo: void | (() => Promise<void>) = undefined;
  try {
    undo = await arrange?.(env, binding);
    const values = binding ? valuesOf(decl, binding) : edgesOf(decl);
    if (!values.length) out.how = "none";
    await tryValues(values);
    // Nothing taken: its binding's `prepare` makes what its values name (a profile to pick, this device's logins).
    if (!out.tried.length && !prepared && binding?.prepare) {
      await binding.prepare(env);
      base = null;
      out.refused = [];
      await tryValues(values);
    }
  } finally {
    restoreFile(env.files, decl.store, kept);
    await undo?.();
  }
  return out;

  async function tryValues(all: readonly unknown[]): Promise<void> {
    const r0 = base ?? (await h.build(world));
    // One start per setting: its first value the save takes, a value other than its default first.
    const values = one ? [...all.filter((v) => !isDeepStrictEqual(v, decl.default)), ...all.filter((v) => isDeepStrictEqual(v, decl.default))] : all;
    for (const v of values) {
      if (one && out.tried.length) break;
      if (binding) {
        const res = await binding.save(v, env).catch((e: Error) => new Response(e.message, { status: 599 }));
        if (!res.ok) {
          out.refused.push(`${JSON.stringify(v)}: ${res.status} ${(await res.text()).slice(0, 160)}`);
          continue;
        }
      } else
        try {
          writeKey(env.files, decl.store, decl.key, v);
        } catch (e) {
          out.refused.push(`${JSON.stringify(v)}: ${(e as Error).message.slice(0, 160)}`);
          continue;
        }
      out.tried.push(v);
      const r = await h.build(world);
      for (const p of diffPaths(r0, r)) if (!out.paths.includes(p)) out.paths.push(p);
      const path = firstDiff(r0, r);
      if (path !== null && !out.changed) {
        out.changed = true;
        out.where = { path, from: pick(r0, path), to: pick(r, path) };
      }
    }
  }
}

const pick = (v: unknown, path: string): unknown => {
  if (path === "(whole record)") return v;
  let x: any = v;
  for (const k of path.split(".")) x = x?.[k];
  return x;
};
const show = (v: unknown): string => {
  const s = JSON.stringify(v);
  return s === undefined ? String(v) : s.length > 120 ? `${s.slice(0, 117)}...` : s;
};

/**
 * Registers a kind's record tests: stable first, then "<id> × <context> changes the record" per obliged follower,
 * then one test over every other setting, "no undeclared setting changes the record". `setup` makes the world once.
 * `known` lists findings already reported and routed (each by its test's words, with where it was routed): such a test
 * asserts the finding still holds, so a fix turns it red until the entry goes.
 */
export interface HandOffTestOptions {
  /**
   * The declared moments at which this record is handed over: a follower in a carried module obliges the record only at
   * one of these (a worker's start: "next-worker"; a Claude process: "next-process"; a run's start: "next-turn").
   */
  moments: readonly [Moment, ...Moment[]];
  /**
   * Findings already reported and routed, by test words ("<id> × <context> changes the record", "<id> undeclared"): each
   * is asserted to still hold (a declared follower still leaves the record unchanged, an undeclared one still changes
   * it), so a fix turns it red until its entry goes.
   */
  known?: Readonly<Record<string, string>>;
  /** Per setting, the world it needs to reach the record (the default profile set to the profile it edits). */
  arrange?: Partial<Record<SettingId, Arrange>>;
  /** Settings whose binding's `prepare` makes what their values name (the profiles a default picks). */
  prepared?: readonly SettingId[];
  /**
   * Settings this unit-tier test can't write (their save needs a process, say), each with why and the test file that
   * proves them in these contexts instead. Each is a test of its own that the file proves it at each of the kind's
   * contexts it has a follower at (provesThere); the setting is then neither varied nor counted as unwritten. Anything
   * else nothing could write fails.
   */
  elsewhere?: Partial<Record<SettingId, Elsewhere>>;
  /**
   * Obliged followers this record shows only part of (a team's start, where the rest acts after it), by test words: the
   * record must still change, and the place's proof is the named file, which must prove it there (provesThere).
   */
  partOnly?: Readonly<Record<string, { provenIn: string; why: string }>>;
  /** The sweep's own world, made after the prepared settings' bindings (a default profile chosen, say). */
  sweepWorld?: (env: ProofEnv) => Promise<void>;
  /**
   * The sweep makes one start per setting (a kind whose record is a real start, which is costly): one record of the
   * unchanged world shared by all, and per setting one record after its first value the save takes (a value other than
   * its default first). Other values aren't tried: a setting that changes the record only at another value is missed.
   */
  oneStartPerSetting?: boolean;
  /**
   * Followers that act after the start, outside the record (a turn's gate, a loop's check, a tool's read), by test words
   * ("<id> × <context> changes the record"): the test file that proves each where it acts, and why it is not the
   * record's. Such a test asserts the record stays unchanged and that the file proves it there (provesThere), so a
   * follower that moves into the record, or a proof that goes, turns it red.
   */
  outside?: Readonly<Record<string, { provenIn: string; why: string }>>;
  /**
   * Where in the record each carried module's part sits (dotted record paths, "on.profile"), for a kind that carries more
   * than one: then an obliged follower is alive only when the record changes under the part of EACH carried module its
   * own `by` names (a follower naming none: anywhere). So one module's change can't stand in for another's dead
   * hand-off (a default the start no longer applies, seen only because the chat's own model check follows the same
   * setting). Parts may overlap where two modules hand on the same thing. Every carried module must have a part.
   */
  sections?: Readonly<Record<string, readonly string[]>>;
  /**
   * Settings of the common list no world of this tier writes (UNWRITABLE_HERE) that this kind's world does write (it
   * names a project folder, whose file holds them): swept like any other. The sweep's WRITABLE check says which.
   */
  sweptHere?: readonly SettingId[];
}

/** Each carried module an obliged follower names, with the record paths it must change; empty when any change counts. */
export function partsOf(f: { by: readonly string[] }, h: Pick<HandOff, "carries">, sections?: Readonly<Record<string, readonly string[]>>): { module: string; parts: readonly string[] }[] {
  if (!sections) return [];
  return f.by.filter((m) => h.carries.includes(m)).map((module) => ({ module, parts: sections[module] ?? [] }));
}

/**
 * Does `file` prove `id` at `context`: it exists, and either runs the engine's one-place proof for exactly that setting
 * and context (`proveOnePlace(SETTINGS["<id>"], "<context>", …)`, or a button's proveOneEffect, as bindings.test.ts
 * requires of a place "proven in" a file of its own), or it is the setting's screen's proof
 * (server/settings-proof/<screen>.test.ts) and the setting's binding drives a seam at that context. A file that only
 * names the setting (a comment, a test's title) proves nothing.
 */
export function provesThere(id: SettingId, context: string, file: string): boolean {
  if (!existsSync(join(REPO, file))) return false;
  const text = readFileSync(join(REPO, file), "utf8");
  if ([`proveOnePlace(SETTINGS["${id}"], "${context}",`, `proveOneEffect(SETTINGS["${id}"], "${context}",`].some((call) => text.includes(call))) return true;
  const place = (bindingOf(id)?.places as Record<string, unknown> | undefined)?.[context];
  const entries = Array.isArray(place) ? place : place === undefined ? [] : [place];
  return file === `server/settings-proof/${id.split(".")[0]}.test.ts` && entries.some((e) => !!e && typeof e === "object" && "seam" in e);
}

/**
 * `part`: "start" registers the kit's rule, the stability check, the written-elsewhere checks and each obliged
 * follower's test (handoff-<kind>.test.ts, unit tier); "sweep" registers the undeclared check over every other
 * setting, a record per value of each (handoff-<kind>.integration.test.ts: no process either, but many records).
 */
export function handOffTests(h: HandOff, setup: () => Promise<{ env: ProofEnv; world: HandOffWorld }>, opts: HandOffTestOptions, part: "start" | "sweep"): void {
  const known = opts.known ?? {};
  const common = Object.fromEntries(Object.entries(UNWRITABLE_HERE).filter(([id]) => !opts.sweptHere?.includes(id as SettingId)));
  const elsewhere: Partial<Record<SettingId, Elsewhere>> = { ...common, ...opts.elsewhere };
  assert.deepEqual(opts.sweptHere?.filter((id) => !UNWRITABLE_HERE[id]) ?? [], [], `${h.kind}: sweptHere names settings the common list doesn't hold`);
  let ready: Promise<{ env: ProofEnv; world: HandOffWorld }> | null = null;
  const once = () => (ready ??= (async () => {
    const s = await setup();
    await h.prepare?.(s.world);
    for (const [id, v] of Object.entries(h.base ?? {})) {
      const b = bindingOf(id as SettingId);
      const decl = declFor(id);
      if (b) assert.ok((await b.save(v, s.env)).ok, `${h.kind}: base ${id} = ${show(v)} refused`);
      else writeKey(s.env.files, decl.store, decl.key, v);
    }
    return s;
  })());
  const { obliged, others } = casesOf(h, opts.moments);

  if (part === "sweep") return sweep();

  test(`${h.kind}: its names pass the kit's rule (each carried module and by's file exist, by's export is a function)`, async () => {
    assert.deepEqual(await handOffProblems(h), []);
  });

  test(`${h.kind}: two builds over an unchanged world are the same record`, async () => {
    const { world } = await once();
    const a = await h.build(world);
    const b = await h.build(world);
    const path = firstDiff(a, b);
    if (path !== null) assert.fail(`${h.kind} (${h.by}): the record differs between two builds at ${path}: ${show(pick(a, path))} then ${show(pick(b, path))}`);
    assert.deepEqual(leaksIn(a), [], `${h.kind} (${h.by}): the record holds what only this run has`);
    // What no format can hide: the same world built under a clock moved on 400 days, and under another process id, is the
    // same record (leaksIn reads only the forms it knows; a date in prose, a time in a name, a pid after a dot pass it).
    for (const [how, run] of [["a clock moved on 400 days", withClockMovedOn(400 * DAY)], ["another process id", withPid(process.pid + 7919)]] as const) {
      const c = await run(() => h.build(world));
      const at = firstDiff(a, c);
      if (at !== null) assert.fail(`${h.kind} (${h.by}): the record differs under ${how} at ${at}: ${show(pick(a, at))} then ${show(pick(c, at))}`);
    }
  });

  if (opts.sections)
    test(`${h.kind}: each carried module has its part of the record`, () => {
      assert.deepEqual(h.carries.filter((m) => !opts.sections![m]?.length), [], `${h.kind}: carried modules with no part in \`sections\``);
      assert.deepEqual(Object.keys(opts.sections!).filter((m) => !h.carries.includes(m)), [], `${h.kind}: parts for modules the record doesn't carry`);
    });

  test(`${h.kind}: each known, outside and part-only entry names a check this record still has`, () => {
    const names = new Set([...obliged.flatMap((c) => c.obliged.map((ctx) => `${c.id} × ${ctx} changes the record`)), ...others.map((c) => `${c.id} undeclared`)]);
    const stale = [...Object.keys(known), ...Object.keys(opts.outside ?? {}), ...Object.keys(opts.partOnly ?? {})].filter((k) => !names.has(k));
    assert.deepEqual(stale, [], `${h.kind}: entries naming no check (a declaration changed: an undeclared one now declared, or a follower gone): take them out`);
  });

  for (const [id, e] of Object.entries(elsewhere))
    test(`${id} is written elsewhere: proven in ${e!.provenIn}${e!.pending ? `, its place here pending ("${e!.pending}")` : ""} (${e!.why})`, () => {
      // Where its save is made: its screen's own proof, or a file of its own. Each of this kind's contexts it declares a
      // follower at is proven there by the same rule as an `outside` entry's (provesThere); one it declares none at
      // has no place to prove, and its screen's proof (or that file) existing is all this kind can ask.
      const decl = declFor(id);
      const here = h.contexts.filter((ctx) => decl.followers.some((f) => f.context === ctx));
      const screen = e!.provenIn === `server/settings-proof/${id.split(".")[0]}.test.ts`;
      if (!here.length) return assert.ok(existsSync(join(REPO, e!.provenIn)) && (screen || /proveOne(Place|Effect)\(SETTINGS\["/.test(readFileSync(join(REPO, e!.provenIn), "utf8"))), `${id}: ${e!.provenIn} is gone, or is neither its screen's proof nor a file of one-place proofs`);
      const unproven = here.filter((ctx) => !provesThere(id as SettingId, ctx, e!.provenIn));
      if (e!.pending) {
        assert.ok(PENDING.includes(e!.pending), `${id}: "${e!.pending}" isn't in settings-proof/pending/<screen>.json: its place is bound now, so ${e!.provenIn} must prove it (take \`pending\` out)`);
        assert.ok(unproven.length > 0, `${id}: ${e!.provenIn} proves it at every context now: take \`pending\` out`);
        const covers = (ctx: string) => e!.pending === id || e!.pending === `${id} × ${ctx}` || e!.pending!.startsWith(`${id} × ${ctx} × `);
        assert.deepEqual(unproven.filter((ctx) => !covers(ctx)), [], `${id}: "${e!.pending}" doesn't cover these contexts`);
        return;
      }
      assert.deepEqual(unproven, [], `${id}: ${e!.provenIn} doesn't prove it at ${unproven.join(", ")} (no proveOnePlace call for that setting and context, and no seam of its screen's binding there)`);
    });
  for (const c of obliged)
    for (const context of c.obliged) {
      const name = `${c.id} × ${context} changes the record`;
      if (elsewhere[c.id]) continue;
      const why = known[name];
      const out = opts.outside?.[name];
      const part = opts.partOnly?.[name];
      test(why ? `${name} (known: ${why})` : out ? `${name} (outside the record: proven in ${out.provenIn})` : part ? `${name} (its part at the start only: the place is proven in ${part.provenIn})` : name, async () => {
        if (out) assert.ok(provesThere(c.id, context, out.provenIn), `${name}: ${out.provenIn} doesn't prove it (gone, or holds no proveOnePlace call for ${c.id} at ${context} and isn't its screen's proof of a ${context} seam)`);
        if (part) assert.ok(provesThere(c.id, context, part.provenIn), `${name}: ${part.provenIn} doesn't prove the place (gone, or holds no proveOnePlace call for ${c.id} at ${context} and isn't its screen's proof of a ${context} seam)`);
        const { env, world } = await once();
        const r = await vary(h, c.id, env, world, opts.arrange?.[c.id], opts.prepared?.includes(c.id));
        const by = c.followers.filter((f) => f.context === context).flatMap((f) => f.by).join(", ") || "(no module)";
        if (why) return assert.ok(!r.changed, `${name}: listed as a known finding (${why}) and it changes the record now: take it out of the list`);
        if (out) return assert.ok(!r.changed, `${name}: listed as outside the record (${out.why}) and it changes the record now: take it out of the list`);
        assert.ok(r.tried.length >= 1, `${c.id} × ${context} (${by}): no value could be written (${r.how}; refused: ${r.refused.join("; ") || "none"})`);
        assert.ok(r.changed, `DEAD: ${c.id} × ${context} (by ${by}) via ${h.by}: every value tried (${r.tried.map(show).join(", ")}, written by its ${r.how}) left the record unchanged`);
        // Each follower at a moment this record is handed over: each carried module it names, in that module's own part.
        const dead = c.followers
          .filter((f) => f.context === context && opts.moments.includes(f.when))
          .flatMap((f) => partsOf(f, h, opts.sections).filter(({ parts }) => !r.paths.some((p) => under(p, parts))))
          .map(({ module, parts }) => `DEAD: ${c.id} × ${context} by ${module}: its part of the record (${parts.join(", ")}) is unchanged; it changed only at ${r.paths.join(", ")}`);
        assert.deepEqual([...new Set(dead)], []);
      });
    }

  function sweep(): void {
  test(`${h.kind}: no undeclared setting changes the record (every non-secret setting not obliged or declared later, ${others.length})`, async () => {
    const { env, world } = await once();
    // The world the start checks run in: what each prepared setting's binding makes (the profiles a default picks,
    // this device's logins), so a setting that acts only once those exist is seen acting.
    for (const id of opts.prepared ?? []) await bindingOf(id)?.prepare?.(env);
    await opts.sweepWorld?.(env);
    const one = opts.oneStartPerSetting ? { base: await h.build(world) } : undefined;
    const found: string[] = [];
    // Each setting left to another proof really can't be written here: every value its proof tries, by the sweep's own
    // means (its screen's save, or straight into its store while its binding pends; its prepare where nothing is
    // taken), is refused. (Here, not in the start file: a prepare may start a process, which the unit tier forbids.)
    for (const id of Object.keys(elsewhere) as SettingId[]) {
      // A save or prepare that throws wrote nothing (the merge queue's prepare needs its own file's repository).
      const r = await vary({ ...h, build: async () => null }, id, env, world, opts.arrange?.[id], opts.prepared?.includes(id)).catch(() => null);
      if (r?.tried.length) found.push(`WRITABLE: ${id} is listed as written elsewhere (${elsewhere[id]!.why}) and it can be written here now (by its ${r.how}: ${r.tried.map(show).join(", ")}): take it out of the list`);
    }
    for (const c of others) {
      if (elsewhere[c.id]) continue;
      const r = await vary(h, c.id, env, world, opts.arrange?.[c.id], opts.prepared?.includes(c.id), one);
      if (!r.tried.length) {
        found.push(`NOT WRITTEN: ${c.id}: no value could be written (${r.how}; refused: ${r.refused.join("; ") || "none"})`);
        continue;
      }
      const listed = known[`${c.id} undeclared`];
      if (listed) {
        if (!r.changed) found.push(`${c.id}: listed as a known undeclared consumer (${listed}) and it leaves the record unchanged now: take it out of the list`);
        continue;
      }
      if (!r.changed) continue;
      const ctx = c.followers.length ? c.followers.map((f) => `${f.context} by ${f.by.join(",") || "-"}`).join("; ") : `no follower in ${h.contexts.join(", ")}`;
      found.push(`UNDECLARED: ${c.id} (${ctx}) changes ${h.kind}'s record (${h.by}) at ${r.where!.path}: ${show(r.where!.from)} → ${show(r.where!.to)}`);
    }
    assert.deepEqual(found, []);
  });
  }
}
