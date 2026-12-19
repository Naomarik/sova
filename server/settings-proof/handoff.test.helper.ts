/**
 * R5 layer 1, the hand-off record's generated test (shared/settings-kit/read-point.ts `HandOff`): what Sova gives a
 * separate process at its start, built by the one product function of its kind, compared as each declared setting
 * changes in turn. Pure test machinery, unit tier: no process, no socket (the settings proof's in-process app saves).
 *
 * Per kind:
 *  - stable: two builds over an unchanged world are equal byte for byte (a time, a pid, a path outside the world or a
 *    random id would make every comparison below lie);
 *  - each setting a follower obliges (its context in `contexts`, its `by` naming a module of `carries` or none) is
 *    saved through its screen's own save (the proof binding's `save`) at each value its proof tries, and the record is
 *    built after each: if every value leaves the record as it was, the follower is DEAD;
 *  - every other setting followed in its contexts (by a module the record doesn't carry) is saved the same way: if any
 *    value changes the record, it is an UNDECLARED consumer.
 * Each setting starts from the world as `prepare` and `base` left it, and its store's file is put back after it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { test } from "node:test";
import assert from "node:assert/strict";
import { SETTINGS, type SettingId } from "../../shared/settings";
import { isSetting, type Context, type Setting } from "../../shared/settings/declare";
import type { HandOff, HandOffWorld, Json } from "../../shared/settings-kit/read-point";
import { SERVER_BINDINGS } from "./bindings.test.helper";
import { edgesOf, isActionBinding, isPending, valuesOf, type ProofEnv, type SettingBinding } from "./engine.test.helper";
import { restoreFile, snapshotFile, writeKey } from "./store-io.test.helper";
import { handOffProblems } from "../../src/lib/settings-kit/handoff-rules.test.helper";

/** A setting's relation to one kind of hand-off. */
export interface Case {
  id: SettingId;
  /** The contexts of `contexts` whose follower obliges this record to change; empty: it must not change it. */
  obliged: Context[];
  /** Every follower of the kind's contexts, for the finding's words. */
  followers: { context: Context; by: readonly string[] }[];
}

const declFor = (id: string): Setting<any> => (SETTINGS as unknown as Record<string, Setting<any>>)[id]!;
const decls = (): Setting<any>[] => Object.values(SETTINGS as Record<string, unknown>).filter((d): d is Setting<any> => isSetting(d as never));

/**
 * The settings a kind's record test varies: those with a follower in its contexts, obliged when that follower's `by`
 * names a module the record carries (or none). Secrets are never written.
 */
export function casesOf(h: Pick<HandOff, "contexts" | "carries">): { obliged: Case[]; others: Case[] } {
  const obliged: Case[] = [];
  const others: Case[] = [];
  for (const d of decls()) {
    if (d.secret) continue;
    const followers = d.followers.filter((f) => h.contexts.includes(f.context)).map((f) => ({ context: f.context, by: f.by }));
    const ob = [...new Set(followers.filter((f) => f.by.length === 0 || f.by.some((m) => h.carries.includes(m))).map((f) => f.context))];
    if (ob.length) obliged.push({ id: d.id as SettingId, obliged: ob, followers });
    else if (followers.length) others.push({ id: d.id as SettingId, obliged: ob, followers });
  }
  return { obliged, others };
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

/** Plain JSON with the world's paths named, so a record never holds where this run's scratch dir happens to be. */
export function normalized(v: unknown, world: HandOffWorld): Json {
  const roots = [world.project && ["<PROJECT>", world.project], [`<STATE>`, world.stateDir], ["<AGENT>", world.agentDir]].filter(Boolean) as [string, string][];
  const text = JSON.stringify(v, (_k, x) => (typeof x === "function" ? undefined : x)) ?? "null";
  let out = text;
  for (const [name, root] of roots) out = out.split(root).join(name);
  return JSON.parse(out) as Json;
}

const bindingOf = (id: SettingId): SettingBinding | null => {
  const b = (SERVER_BINDINGS as Record<string, unknown>)[id] as SettingBinding | undefined;
  return b && !isPending(b as never) && !isActionBinding(b as never) && typeof b.save === "function" ? b : null;
};

/** A kind's own world for one setting, after its binding's `prepare` and before the first record (test-side). */
export type Arrange = (env: ProofEnv, binding: SettingBinding | null) => Promise<void>;

/** What one setting did to the record: the records at each value tried, and the values the save refused. */
export interface Varied {
  id: SettingId;
  changed: boolean;
  /** The first differing path, and the two values it differed between. */
  where?: { path: string; from: unknown; to: unknown };
  tried: unknown[];
  refused: string[];
  /** How it was written: its screen's save, or straight into its store (its binding pends). */
  how: "save" | "raw" | "none";
}

/**
 * Saves each value the setting's proof tries (its screen's own save; straight into its store at its edges while its
 * binding pends), building the record after each, and puts its store's file back. Changed: some two records differ.
 */
export async function vary(h: HandOff, id: SettingId, env: ProofEnv, world: HandOffWorld, arrange?: Arrange, prepared = false): Promise<Varied> {
  const decl = declFor(id);
  const binding = bindingOf(id);
  const kept = snapshotFile(env.files, decl.store);
  const out: Varied = { id, changed: false, tried: [], refused: [], how: binding ? "save" : "raw" };
  try {
    // The binding's `prepare` readies its place proofs (open chats, sessions), which this record needs none of; a
    // kind names the settings whose values need it (a profile to pick must exist).
    if (prepared) await binding?.prepare?.(env);
    await arrange?.(env, binding);
    const r0 = await h.build(world);
    const values = binding ? valuesOf(decl, binding) : edgesOf(decl);
    if (!values.length) out.how = "none";
    for (const v of values) {
      if (binding) {
        const res = await binding.save(v, env).catch((e: Error) => new Response(e.message, { status: 599 }));
        if (!res.ok) {
          out.refused.push(`${JSON.stringify(v)}: ${res.status} ${(await res.text()).slice(0, 160)}`);
          continue;
        }
      } else writeKey(env.files, decl.store, decl.key, v);
      out.tried.push(v);
      const r = await h.build(world);
      const path = firstDiff(r0, r);
      if (path !== null && !out.changed) {
        out.changed = true;
        out.where = { path, from: pick(r0, path), to: pick(r, path) };
      }
    }
  } finally {
    restoreFile(env.files, decl.store, kept);
  }
  return out;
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
  /** Findings already reported and routed, by test words ("<id> × <context> changes the record", "<id> undeclared"). */
  known?: Readonly<Record<string, string>>;
  /** Per setting, the world it needs to reach the record (the default profile set to the profile it edits). */
  arrange?: Partial<Record<SettingId, Arrange>>;
  /** Settings whose binding's `prepare` makes what their values name (the profiles a default picks). */
  prepared?: readonly SettingId[];
  /** Settings this unit-tier test can't write, each with why and where it is proven instead: listed as skipped. */
  skip?: Partial<Record<SettingId, string>>;
  /**
   * Followers that act after the start, outside the record (a turn's gate, a loop's check, a tool's read), by test words
   * ("<id> × <context> changes the record"): the test file that proves each where it acts, and why it is not the
   * record's. Such a test asserts the record stays unchanged and that the file exists and names the setting, so a
   * follower that moves into the record, or a proof that goes, turns it red.
   */
  outside?: Readonly<Record<string, { provenIn: string; why: string }>>;
}

const ROOT = join(import.meta.dirname, "..", "..");
/**
 * Does `file` prove `id` at `context`: it exists, and either names the setting (a proof of its own) or is the setting's
 * screen's proof (server/settings-proof/<screen>.test.ts) and the setting's binding drives a seam at that context.
 */
function provesThere(id: SettingId, context: string, file: string): boolean {
  if (!existsSync(join(ROOT, file))) return false;
  if (readFileSync(join(ROOT, file), "utf8").includes(id)) return true;
  const place = (bindingOf(id)?.places as Record<string, unknown> | undefined)?.[context];
  const entries = Array.isArray(place) ? place : place === undefined ? [] : [place];
  return file === `server/settings-proof/${id.split(".")[0]}.test.ts` && entries.some((e) => !!e && typeof e === "object" && "seam" in e);
}

export function handOffTests(h: HandOff, setup: () => Promise<{ env: ProofEnv; world: HandOffWorld }>, opts: HandOffTestOptions = {}): void {
  const known = opts.known ?? {};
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
  const { obliged, others } = casesOf(h);

  test(`${h.kind}: its names pass the kit's rule (each carried module and by's file exist, by's export is a function)`, async () => {
    assert.deepEqual(await handOffProblems(h), []);
  });

  test(`${h.kind}: two builds over an unchanged world are the same record`, async () => {
    const { world } = await once();
    const a = await h.build(world);
    const b = await h.build(world);
    const path = firstDiff(a, b);
    if (path !== null) assert.fail(`${h.kind} (${h.by}): the record differs between two builds at ${path}: ${show(pick(a, path))} then ${show(pick(b, path))}`);
  });

  const skip = opts.skip ?? {};
  for (const c of obliged)
    for (const context of c.obliged) {
      const name = `${c.id} × ${context} changes the record`;
      if (skip[c.id]) {
        test(name, { skip: skip[c.id] }, () => {});
        continue;
      }
      const why = known[name];
      const out = opts.outside?.[name];
      test(why ? `${name} (known: ${why})` : out ? `${name} (outside the record: proven in ${out.provenIn})` : name, async () => {
        if (out) assert.ok(provesThere(c.id, context, out.provenIn), `${name}: ${out.provenIn} doesn't prove it (gone, or neither names ${c.id} nor is its screen's proof of a ${context} seam)`);
        const { env, world } = await once();
        const r = await vary(h, c.id, env, world, opts.arrange?.[c.id], opts.prepared?.includes(c.id));
        const by = c.followers.filter((f) => f.context === context).flatMap((f) => f.by).join(", ") || "(no module)";
        if (why) return assert.ok(!r.changed, `${name}: listed as a known finding (${why}) and it changes the record now: take it out of the list`);
        if (out) return assert.ok(!r.changed, `${name}: listed as outside the record (${out.why}) and it changes the record now: take it out of the list`);
        assert.ok(r.tried.length >= 1, `${c.id} × ${context} (${by}): no value could be written (${r.how}; refused: ${r.refused.join("; ") || "none"})`);
        assert.ok(r.changed, `DEAD: ${c.id} × ${context} (by ${by}) via ${h.by}: every value tried (${r.tried.map(show).join(", ")}, written by its ${r.how}) left the record unchanged`);
      });
    }

  test(`${h.kind}: no undeclared setting changes the record`, async () => {
    const { env, world } = await once();
    const found: string[] = [];
    for (const c of others) {
      if (skip[c.id]) continue;
      const r = await vary(h, c.id, env, world, opts.arrange?.[c.id], opts.prepared?.includes(c.id));
      if (!r.changed) continue;
      if (known[`${c.id} undeclared`]) continue;
      const ctx = c.followers.length ? c.followers.map((f) => `${f.context} by ${f.by.join(",") || "-"}`).join("; ") : `no follower in ${h.contexts.join(", ")}`;
      found.push(`UNDECLARED: ${c.id} (${ctx}) changes ${h.kind}'s record (${h.by}) at ${r.where!.path}: ${show(r.where!.from)} → ${show(r.where!.to)}`);
    }
    assert.deepEqual(found, []);
  });
  for (const c of others) if (skip[c.id]) test(`${c.id} leaves the record unchanged`, { skip: skip[c.id] }, () => {});
}
