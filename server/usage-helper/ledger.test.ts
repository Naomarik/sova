// The usage helper's rollup: exactly-once across restarts (review b3), rows never spanning a price
// change and the history repriced from the records (review b1), closing and compressing days.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { formatUsageRecord, type UsageRecord } from "../../pi-config/extensions/llm-inflight/usage-record";
import { mergeFetched, normalizeModelsDev, priceUsage, EMPTY_TABLE, type Aliases, type PriceTable } from "../../shared/model-prices/prices";
import { ALIASES_FILE } from "./price-book";
import { usageOf } from "./records";
import { createService, type Service } from "./service";

const aliases = JSON.parse(readFileSync(ALIASES_FILE, "utf8")) as Aliases;
const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const BOUNDARY = "2026-10-04T09:42:00.000Z";
const at = (hhmm: string, day = "2026-10-04") => Date.parse(`${day}T${hhmm}:00.000Z`);

/** Opus at $4/M input until the boundary, $3/M from it; a 272k context tier on gpt-6-astra. */
function table(boundary = BOUNDARY): PriceTable {
  const api = (opus: number) => ({
    anthropic: { models: { "claude-opus-5-5": { name: "Claude Opus 5.5", cost: { input: opus, output: 20, cache_read: 0.2, cache_write: 5 } } } },
    openai: {
      models: {
        "gpt-6-astra": { cost: { input: 10, output: 50, cache_read: 1, tiers: [{ input: 20, output: 75, cache_read: 2, tier: { type: "context", size: 272000 } }] } },
      },
    },
    zai: { models: { "glm-5.3": { cost: { input: 1, output: 4 } } } },
    deepseek: { models: {} },
    "ollama-cloud": { models: {} },
  });
  const t0 = mergeFetched(EMPTY_TABLE, normalizeModelsDev(api(4), aliases), "2026-09-01T00:00:00.000Z").table;
  return mergeFetched(t0, normalizeModelsDev(api(3), aliases), boundary).table;
}

interface World {
  root: string;
  usageRoot: string;
  stateDir: string;
  pricesPath: string;
  clock: { now: number };
  start(): Service;
  write(rec: Partial<UsageRecord> & { key: string; ts: number }, producer?: string, raw?: string): void;
}

function world(): World {
  const root = mkdtempSync(join(tmpdir(), "usage-ledger-"));
  dirs.push(root);
  const usageRoot = join(root, "agent", "usage", "v1");
  const stateDir = join(root, "agent", "sova", "usage-ledger");
  const pricesPath = join(root, "agent", "sova", "model-prices.json");
  mkdirSync(join(root, "agent", "sova"), { recursive: true });
  writeFileSync(pricesPath, JSON.stringify(table()));
  const clock = { now: at("12:00") };
  return {
    root,
    usageRoot,
    stateDir,
    pricesPath,
    clock,
    start: () => {
      const s = createService({ usageRoot, stateDir, pricesPath, now: () => clock.now, log: () => {}, prices: { enabled: false } });
      s.ledger.scanAll();
      s.ledger.indexAll();
      return s;
    },
    write(rec, producer = "p1", raw) {
      const full: UsageRecord = {
        v: 1,
        device: null,
        producer,
        src: "pi",
        provider: "anthropic",
        model: "claude-opus-5-5",
        input: 1_000_000,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0,
        owner: "s1",
        parent: null,
        kind: "main",
        ...rec,
      };
      const day = new Date(full.ts).toISOString().slice(0, 10);
      mkdirSync(join(usageRoot, day), { recursive: true });
      appendFileSync(join(usageRoot, day, `${producer}.jsonl`), raw ?? formatUsageRecord(full)!);
    },
  };
}

const perCall = (t: PriceTable, recs: { ts: number; input: number; output?: number; model?: string; provider?: string }[]) =>
  recs.reduce((sum, r) => {
    const p = priceUsage(t, aliases, { provider: r.provider ?? "anthropic", model: r.model ?? "claude-opus-5-5" }, { input: r.input, output: r.output ?? 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }, r.ts);
    return sum + (p.status === "priced" ? p.usd.total : 0);
  }, 0);

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("b1: calls at 09:41 and 09:43 around a 09:42 price change: the rollup equals the per-call prices, also after the boundary moves", async () => {
  const w = world();
  const calls = [
    { key: "pi:s1:a", ts: at("09:41"), input: 1_000_000 },
    { key: "pi:s1:b", ts: at("09:43"), input: 1_000_000 },
  ];
  for (const c of calls) w.write(c);
  const s = w.start();
  // One 15-minute bucket, two rows: one per period.
  const rows = [...s.ledger.rowsOf("2026-10-04").rows];
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((r) => r.pf).sort(), [BOUNDARY, null].sort());
  const sess = s.queries.session({ sid: "s1" });
  close(sess.total.usd, perCall(table(), calls));
  close(sess.total.usd, 7);
  const costs = s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" });
  close(costs.total.usd, 7);
  // A hand edit moves the boundary to 09:44: both calls are now in the first period.
  const moved = table("2026-10-04T09:44:00.000Z");
  writeFileSync(w.pricesPath, JSON.stringify(moved));
  assert.equal(s.prices.reload(), true);
  close(s.queries.session({ sid: "s1" }).total.usd, perCall(moved, calls));
  close(s.queries.session({ sid: "s1" }).total.usd, 8);
  assert.equal([...s.ledger.rowsOf("2026-10-04").rows].length, 1);
  close(s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" }).total.usd, 8);
  // And back to 09:40: both in the second.
  const back = table("2026-10-04T09:40:00.000Z");
  writeFileSync(w.pricesPath, JSON.stringify(back));
  s.prices.reload();
  close(s.queries.session({ sid: "s1" }).total.usd, perCall(back, calls));
  close(s.queries.session({ sid: "s1" }).total.usd, 6);
  // The refolded day survives a restart as it is.
  s.ledger.flush();
  close(w.start().queries.session({ sid: "s1" }).total.usd, 6);
});

test("tiers: a row keeps its calls' band (a sum of small calls never reads as one long request)", () => {
  const w = world();
  const calls = [
    { key: "k1", ts: at("10:01"), input: 200_000, provider: "openai", model: "gpt-6-astra" },
    { key: "k2", ts: at("10:02"), input: 200_000, provider: "openai", model: "gpt-6-astra" },
    { key: "k3", ts: at("10:03"), input: 300_000, provider: "openai", model: "gpt-6-astra" },
  ];
  for (const c of calls) w.write(c);
  const s = w.start();
  close(s.queries.session({ sid: "s1" }).total.usd, perCall(table(), calls));
  close(s.queries.session({ sid: "s1" }).total.usd, 0.2 * 10 + 0.2 * 10 + 0.3 * 20);
});

test("b3: stop the helper, create yesterday's unknown producer file, restart today: counted exactly once", () => {
  const w = world();
  w.clock.now = at("12:00", "2026-10-05");
  w.write({ key: "today-1", ts: at("11:00", "2026-10-05") });
  const s1 = w.start();
  s1.ledger.flush();
  assert.equal(s1.queries.session({ sid: "s1" }).total.calls, 1);
  // Helper stopped. A producer we never saw wrote yesterday's file.
  w.write({ key: "yday-1", ts: at("23:59", "2026-10-04"), input: 2_000_000 }, "late-producer");
  const s2 = w.start();
  const t = s2.queries.session({ sid: "s1" }).total;
  assert.equal(t.calls, 2);
  assert.equal(t.tokens.input, 3_000_000);
  s2.ledger.scanAll();
  s2.ledger.flush();
  assert.equal(s2.queries.session({ sid: "s1" }).total.calls, 2, "a second sweep adds nothing");
  const s3 = w.start();
  assert.equal(s3.queries.session({ sid: "s1" }).total.calls, 2, "nor does a restart");
});

test("exactly once: appends after the last save are read on restart; a duplicate key from another producer adds nothing; a partial line waits", () => {
  const w = world();
  w.write({ key: "a", ts: at("10:00") });
  const s1 = w.start();
  s1.ledger.flush();
  w.write({ key: "b", ts: at("10:05") });
  // Not saved: s1 read b but crashed before its next save.
  s1.ledger.scanAll();
  w.write({ key: "b", ts: at("10:05") }, "p2");
  w.write({ key: "c", ts: at("10:06") }, "p1", `${formatUsageRecord({ v: 1, key: "c", ts: at("10:06"), device: null, producer: "p1", src: "pi", provider: "anthropic", model: "claude-opus-5-5", input: 5, output: 0, cacheRead: 0, cacheWrite: 0, owner: "s1", parent: null, kind: "main" })!.slice(0, 20)}`);
  const s2 = w.start();
  assert.equal(s2.queries.session({ sid: "s1" }).total.calls, 2);
  assert.equal(s2.ledger.stats.duplicates, 1);
  // The rest of c's line arrives.
  const line = formatUsageRecord({ v: 1, key: "c", ts: at("10:06"), device: null, producer: "p1", src: "pi", provider: "anthropic", model: "claude-opus-5-5", input: 5, output: 0, cacheRead: 0, cacheWrite: 0, owner: "s1", parent: null, kind: "main" })!;
  appendFileSync(join(w.usageRoot, "2026-10-04", "p1.jsonl"), line.slice(20));
  s2.ledger.scanAll();
  assert.equal(s2.queries.session({ sid: "s1" }).total.calls, 3);
});

test("close: a day ended 2h ago is gzipped and keeps its rows; a file turning up later reopens it, counted once", () => {
  const w = world();
  w.write({ key: "a", ts: at("10:00") });
  w.write({ key: "b", ts: at("11:00") }, "p2");
  w.clock.now = at("01:00", "2026-10-05");
  const s = w.start();
  assert.deepEqual(s.ledger.closeDays(), []);
  w.clock.now = at("02:01", "2026-10-05");
  assert.deepEqual(s.ledger.closeDays(), ["2026-10-04"]);
  assert.deepEqual(readdirSync(join(w.usageRoot, "2026-10-04")).sort(), ["p1.jsonl.gz", "p2.jsonl.gz"]);
  assert.equal(s.queries.session({ sid: "s1" }).total.calls, 2);
  // A late producer (and a late line from p1, whose file is gone now) after the close.
  w.write({ key: "c", ts: at("12:00") }, "p3");
  w.write({ key: "a", ts: at("10:00") }, "p1");
  s.ledger.scanAll();
  assert.equal(s.queries.session({ sid: "s1" }).total.calls, 3);
  s.ledger.closeDays();
  assert.deepEqual(readdirSync(join(w.usageRoot, "2026-10-04")).sort(), ["p1.jsonl.gz", "p2.jsonl.gz", "p3.jsonl.gz"]);
  s.ledger.flush();
  const again = w.start();
  assert.equal(again.queries.session({ sid: "s1" }).total.calls, 3);
  // A price change folds a closed day again from its gzipped records.
  writeFileSync(w.pricesPath, JSON.stringify(table("2026-10-04T10:30:00.000Z")));
  again.prices.reload();
  assert.equal(again.queries.session({ sid: "s1" }).total.calls, 3);
  assert.ok(!existsSync(join(w.usageRoot, "2026-10-04", "p1.jsonl")));
});

test("a closed day whose snapshot is gone is folded again from its sealed records, never lost", () => {
  const w = world();
  w.write({ key: "a", ts: at("10:00") });
  w.write({ key: "b", ts: at("11:00") }, "p2");
  w.clock.now = at("02:01", "2026-10-05");
  const s = w.start(); // the catch-up closes the ended day at once
  s.ledger.closeDays();
  s.ledger.flush();
  assert.deepEqual(readdirSync(join(w.usageRoot, "2026-10-04")).sort(), ["p1.jsonl.gz", "p2.jsonl.gz"]);
  // The snapshots removed (a migration that rewrote the records does this, so no saved offset outlives them).
  for (const f of readdirSync(join(w.stateDir, "days"))) rmSync(join(w.stateDir, "days", f));
  const again = w.start();
  assert.equal(again.queries.session({ sid: "s1" }).total.calls, 2);
  close(again.queries.costs({ range: "all", providers: [], models: [], tz: "UTC" }).total.usd, perCall(table(), [{ ts: at("10:00"), input: 1_000_000 }, { ts: at("11:00"), input: 1_000_000 }]));
  again.ledger.flush();
  assert.equal(w.start().queries.session({ sid: "s1" }).total.calls, 2, "and counted once after the next start");
});

test("queries: kinds, workers at any depth, side calls, projects, local days, filters", () => {
  const w = world();
  w.clock.now = at("12:00", "2026-10-05");
  w.write({ key: "m1", ts: at("23:30", "2026-10-04"), owner: "s1", cwd: "/w/a" });
  w.write({ key: "o1", ts: at("09:00", "2026-10-05"), owner: "s1", kind: "oneshot", purpose: "title", provider: "zai", model: "glm-5.3", cwd: "/w/a" });
  w.write({ key: "w1", ts: at("09:10", "2026-10-05"), owner: "w1", parent: "s1", worker: "ag_01", kind: "worker", cwd: "/w/a" });
  w.write({ key: "w2", ts: at("09:20", "2026-10-05"), owner: "w2", parent: "w1", worker: "ag_01", kind: "worker", project: "prj_x" });
  w.write({ key: "d1", ts: at("09:30", "2026-10-05"), owner: null, kind: "oneshot", purpose: "decide", provider: "jev", model: "jev-1" });
  const s = w.start();
  const sess = s.queries.session({ sid: "s1" });
  assert.equal(sess.own.calls, 1);
  assert.equal(sess.oneshots.calls, 1);
  assert.equal(sess.workers.calls, 2);
  assert.equal(sess.total.calls, 4);
  assert.deepEqual(sess.workerList.map((r) => r.sid).sort(), ["w1", "w2"]);
  assert.equal(s.queries.session({ sid: "w1" }).total.calls, 2);
  const c = s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" });
  assert.equal(c.total.calls, 5);
  assert.equal(c.main.calls, 1);
  assert.equal(c.workers.calls, 2);
  assert.equal(c.oneshots.calls, 2);
  assert.equal(c.daily.length, 7);
  assert.equal(c.daily.at(-1)!.day, "2026-10-05");
  assert.ok(c.byModel.find((m) => m.provider === "jev")?.status === "unpriced");
  // A recorded project id is its row; a folder that doesn't exist and a call with none are Other folders.
  assert.deepEqual(c.byProject.map((p) => p.kind), ["project", "other"]);
  assert.equal(c.byProject[0]!.project, "prj_x");
  assert.equal(c.byProject.reduce((a, p) => a + p.calls, 0), c.total.calls);
  assert.deepEqual(c.topSessions[0]!.sid.length > 0, true);
  // 23:30Z on the 4th is the 5th in Kolkata (+5:30).
  const k = s.queries.costs({ range: "7d", providers: [], models: [], tz: "Asia/Kolkata" });
  assert.equal(k.daily.find((d) => d.day === "2026-10-04")?.tokens ?? 0, 0);
  assert.equal(s.queries.today({ tz: "Asia/Kolkata" }).calls, 5);
  assert.equal(s.queries.today({ tz: "UTC" }).calls, 4);
  const f = s.queries.costs({ range: "7d", providers: ["zai"], models: [], tz: "UTC" });
  assert.equal(f.total.calls, 1);
  assert.deepEqual(f.facets.providers, ["anthropic", "jev", "zai"]);
  const fm = s.queries.costs({ range: "all", providers: [], models: ["anthropic/claude-opus-5-5"], tz: "UTC" });
  assert.equal(fm.total.calls, 3);
  const many = s.queries.sessions({ sids: ["s1", "w1", "nobody"] });
  assert.equal(many.sessions.s1!.total.calls, 4);
  assert.equal(many.sessions.s1!.workers.calls, 2);
  assert.equal(many.sessions.nobody, undefined);
  void usageOf;
});

test("one row per real Claude model (§app.insights/usage-model-rows): grouped by the answer, an old id read through the legacy table, a mismatch apart", () => {
  const w = world();
  const cc = (key: string, model: string, responseModel: string | undefined, input: number, extra: Partial<UsageRecord> = {}) =>
    w.write({ key, ts: at("10:00"), src: "claude", provider: "claude-code-cli", model, ...(responseModel ? { responseModel } : {}), input, ...extra });
  cc("cc:1", "opus[1m]", "claude-opus-5-5", 100);
  cc("cc:2", "claude-opus-5-5[1m]", "claude-opus-5-5", 200);
  cc("cc:3", "opus", "claude-opus-5-5", 300);
  // A plain residual (today's key shape) whose record still names the [1m] id: grouped with the rest.
  cc("ccr:x:1:claude-opus-5-5", "claude-opus-5-5[1m]", undefined, 400, { src: "claude-residual" });
  cc("cc:5", "claude-opus-5-5", undefined, 500);
  cc("cc:6", "claude-haiku-4-5", "claude-haiku-4-5-20251001", 10);
  cc("cc:7", "opus[1m]", "claude-opus-4-8", 7);
  cc("cc:8", "claude-opus-6", undefined, 8);
  w.write({ key: "pi:z", ts: at("10:00"), provider: "zai", model: "glm-5.3", input: 1 });
  const s = w.start();
  const c = s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" });
  const rows = Object.fromEntries(c.byModel.map((r) => [`${r.provider}/${r.model}${r.asked ? ` asked ${r.asked}` : ""}`, r]));
  assert.deepEqual(Object.keys(rows).sort(), [
    "claude-code-cli/claude-haiku-4-5",
    "claude-code-cli/claude-opus-4-8 asked claude-opus-5-5",
    "claude-code-cli/claude-opus-5-5",
    "claude-code-cli/claude-opus-6",
    "zai/glm-5.3",
  ]);
  const opus = rows["claude-code-cli/claude-opus-5-5"]!;
  assert.equal(opus.tokens.input, 100 + 200 + 300 + 400 + 500, "every Opus 5.5 call in one row");
  assert.deepEqual(opus.requested, ["claude-opus-5-5", "claude-opus-5-5[1m]", "opus", "opus[1m]"], "the ids asked for, for the title");
  assert.equal(rows["claude-code-cli/claude-haiku-4-5"]!.tokens.input, 10, "a Haiku call keeps its own row");
  assert.equal(rows["claude-code-cli/claude-opus-4-8 asked claude-opus-5-5"]!.tokens.input, 7, "another model answered: never merged");
  assert.equal(c.total.tokens.input, 100 + 200 + 300 + 400 + 500 + 10 + 7 + 8 + 1, "only the grouping moves");
  // The session pane's rows group the same way.
  const sess = s.queries.session({ sid: "s1" });
  assert.equal(sess.models.find((m) => m.model === "claude-opus-5-5")!.tokens.input, 1500);
  // An old filter key selects the row its calls now belong to.
  const filtered = s.queries.costs({ range: "7d", providers: [], models: ["claude-code-cli/opus[1m]"], tz: "UTC" });
  assert.equal(filtered.total.tokens.input, 1500, "the Opus 5.5 row");
  assert.ok(c.facets.models.some((m) => m.model === "claude-opus-5-5") && !c.facets.models.some((m) => m.model === "opus[1m]"));
});

test("Fireworks rows are the version asked for, in the Costs tab and the session's Usage: US and standard apart, each at its own price", () => {
  const w = world();
  const base = "accounts/fireworks/models/glm-5p3-flash";
  const us = "accounts/fireworks/routers/glm-5p3-flash-us";
  const t = table();
  for (const [id, input, name] of [[base, 1, "models.dev's own name"], [us, 2, "models.dev's name without its region"]] as const) t.models[`fireworks-ai/${id}`] = { name, periods: [{ from: null, until: null, rates: { input, output: 10 } }] };
  writeFileSync(w.pricesPath, JSON.stringify(t));
  const call = (key: string, model: string, extra: Partial<UsageRecord> = {}) => w.write({ key, ts: at("10:00"), provider: "fireworks", model, responseModel: base, ...extra });
  call("std", base);
  // Fireworks names the base model as the one that answered a US version, in a chat and in a worker alike.
  call("us", us);
  call("us-worker", us, { owner: "w1", parent: "s1", worker: "ag_01", kind: "worker" });
  const s = w.start();
  const read = (rows: { model: string; name?: string; usd: number; asked?: string; calls: number }[]) =>
    Object.fromEntries(rows.map((r) => [r.model, { name: r.name, usd: r.usd, asked: r.asked }]));
  assert.deepEqual(read(s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" }).byModel), {
    [base]: { name: "GLM 5.3 Flash", usd: 1, asked: undefined },
    [us]: { name: "GLM 5.3 Flash (US)", usd: 4, asked: undefined },
  });
  const session = s.queries.session({ sid: "s1" });
  assert.deepEqual(session.models.map((m) => [m.origin, m.model, m.usd, m.asked]).sort(), [["main", base, 1, undefined], ["main", us, 2, undefined], ["worker", us, 2, undefined]]);
  assert.equal(session.total.usd, 5);
});

test("re-sends (§app.insights/usage-resend): a conversation's folded and joined launches at their input and cache-write spend, by reason; resumes counted; workers and older records apart", () => {
  const w = world();
  w.clock.now = at("12:00", "2026-10-05");
  const claude = { src: "claude" as const, provider: "claude-code-cli", model: "claude-opus-5-5", output: 500 };
  w.write({ key: "c1", ts: at("10:00"), ...claude, input: 1000, launch: { how: "fresh", why: "new" } });
  w.write({ key: "c2", ts: at("10:01"), ...claude, input: 5, cacheRead: 50_000 });
  w.write({ key: "c3", ts: at("10:02"), ...claude, input: 10, cacheWrite: 200_000, launch: { how: "folded", why: "reaped" } });
  w.write({ key: "c4", ts: at("10:03"), ...claude, input: 0, cacheWrite: 100_000, launch: { how: "joined", why: "process-start", fallback: "login-moved" } });
  w.write({ key: "c5", ts: at("10:04"), ...claude, input: 3, cacheRead: 300_000, launch: { how: "resumed", why: "reaped" } });
  w.write({ key: "w1", ts: at("10:05"), ...claude, owner: "w1", parent: "s1", worker: "ag_01", kind: "worker", input: 0, cacheWrite: 400_000, launch: { how: "folded", why: "ended" } });
  w.write({ key: "s2", ts: at("10:06"), ...claude, owner: "s2", input: 0, cacheWrite: 900_000 });
  const s = w.start();
  const r = s.queries.session({ sid: "s1" }).resend!;
  // $3/M input and $5/M 5-minute writes from the boundary: the output ($20/M) is not a re-send.
  close(r.usd, 10 * 3e-6 + 200_000 * 5e-6 + 100_000 * 5e-6);
  assert.deepEqual({ ...r, usd: 0, reasons: r.reasons.map((x) => ({ ...x, usd: 0 })) }, {
    usd: 0, tokens: 300_010, launches: 2, resumed: 1, recorded: 4,
    reasons: [
      { why: "reaped", fallback: null, launches: 1, usd: 0, tokens: 200_010 },
      { why: "process-start", fallback: "login-moved", launches: 1, usd: 0, tokens: 100_000 },
    ],
  });
  close(r.reasons[0]!.usd, 10 * 3e-6 + 200_000 * 5e-6);
  const top = s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" }).topSessions;
  close(top.find((t) => t.sid === "s1")!.resend!.usd, r.usd);
  assert.equal(top.find((t) => t.sid === "w1")!.resend!.launches, 1, "a worker's own row has its own");
  assert.equal(top.find((t) => t.sid === "s2")!.resend, undefined, "no launch recorded: no figure, never a guess");
  assert.equal(s.queries.session({ sid: "s2" }).resend, undefined);
});

test("a residual keyed by a [1m] model is a double count and adds nothing; a plain residual still counts", () => {
  const w = world();
  const rec = (key: string, src: "claude" | "claude-residual", input: number, output: number) =>
    w.write({ key, ts: at("10:00"), src, provider: "claude-code-cli", model: "claude-opus-5-5", input, output });
  rec("cc:m1", "claude", 10, 100);
  rec("cc:m2", "claude", 20, 200);
  // The 4–7 Oct shape: the whole turn again, keyed by modelUsage's `[1m]` id.
  rec("ccr:s:330:claude-opus-5-5[1m]", "claude-residual", 30, 300);
  // Today's shape: what modelUsage shows beyond the streamed messages.
  rec("ccr:s:340:claude-opus-5-5", "claude-residual", 1, 9);
  const s = w.start();
  const c = s.queries.costs({ range: "7d", providers: [], models: [], tz: "UTC" });
  assert.equal(c.total.calls, 3);
  assert.equal(c.total.tokens.input, 10 + 20 + 1);
  assert.equal(c.total.tokens.output, 100 + 200 + 9);
  assert.equal(s.ledger.stats.doubled, 1);
});
