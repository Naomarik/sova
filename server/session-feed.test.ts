// Run: npx tsx --test server/session-feed.test.ts
// Pure: an injected list, no sockets, no files.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { SessionFeedMessage, SessionSignals, SessionSummary } from "../shared/protocol";
import { sessionsChanged } from "./list-generation";
import { diffMarks, listChanged, marksOf, rowSignature, SessionFeed, type SessionFeedOptions } from "./session-feed";

const row = (id: string, over: Partial<SessionSummary> = {}): SessionSummary => ({
  id, path: `/s/${id}.jsonl`, cwd: "/w", title: id, createdAt: "", lastActiveAt: "", model: null, live: null, busy: false, origin: "web", archived: false, ...over,
});
const signals = (at: number): SessionSignals => ({ at, turnId: `t${at}`, provider: "jev", stuck: { score: 2, confidence: 0.9 }, kinds: ["looping"] });

describe("diffMarks", () => {
  test("new fields are sent, unchanged ones are not, cleared ones are null, a gone session clears what it had", () => {
    const first = diffMarks(new Map(), [row("a", { signals: signals(1) }), row("b", { tags: { topic: "docs" } }), row("c")]);
    assert.deepEqual(first.changes, [
      { id: "a", path: "/s/a.jsonl", signals: signals(1) },
      { id: "b", path: "/s/b.jsonl", tags: { topic: "docs" } },
    ]);
    const second = diffMarks(first.next, [row("a", { signals: signals(1), workerSignals: { stuck: 1 } }), row("b", { tags: { topic: "docs", throwaway: true } })]);
    assert.deepEqual(second.changes, [
      { id: "a", path: "/s/a.jsonl", workerSignals: { stuck: 1 } },
      { id: "b", path: "/s/b.jsonl", tags: { topic: "docs", throwaway: true } },
    ]);
    const third = diffMarks(second.next, [row("a", { workerSignals: { stuck: 1 } })]);
    assert.deepEqual(third.changes, [
      { id: "a", path: "/s/a.jsonl", signals: null },
      { id: "b", path: "/s/b.jsonl", tags: null },
    ]);
    assert.deepEqual(diffMarks(third.next, [row("a", { workerSignals: { stuck: 1 } })]).changes, []);
  });

  test("the turn-error mark is pushed like the decision marks: it appears, and clears with null", () => {
    const shown = diffMarks(new Map(), [row("a", { turnError: { message: "overloaded" } })]);
    assert.deepEqual(shown.changes, [{ id: "a", path: "/s/a.jsonl", turnError: { message: "overloaded" } }]);
    // Seen: the list stops carrying it, and the feed says so at once.
    assert.deepEqual(diffMarks(shown.next, [row("a")]).changes, [{ id: "a", path: "/s/a.jsonl", turnError: null }]);
  });

  test("a row without overlays has no marks", () => {
    assert.equal(marksOf(row("x")), null);
  });
});

describe("SessionFeed", () => {
  test("full snapshot on connect, deltas on nudge, nothing listed with no client", async () => {
    let list: SessionSummary[] = [row("a", { signals: signals(1) })];
    let listed = 0;
    const feed = new SessionFeed({ list: async () => (listed++, list), intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    feed.nudge();
    await feed.idle();
    assert.equal(listed, 0);

    const got: SessionFeedMessage[] = [];
    const remove = feed.add((m) => got.push(m));
    await feed.idle();
    assert.deepEqual(got, [{ type: "marks", full: true, sessions: [{ id: "a", path: "/s/a.jsonl", signals: signals(1) }] }]);

    list = [row("a")];
    feed.nudge(0);
    await new Promise((r) => setTimeout(r, 5));
    await feed.idle();
    assert.deepEqual(got[1], { type: "marks", sessions: [{ id: "a", path: "/s/a.jsonl", signals: null }] });

    // A second client: the first gets nothing new (no change), the second a full snapshot.
    const got2: SessionFeedMessage[] = [];
    const remove2 = feed.add((m) => got2.push(m));
    await feed.idle();
    assert.equal(got.length, 2);
    assert.deepEqual(got2, [{ type: "marks", full: true, sessions: [] }]);

    feed.publish({ type: "tags_backfill", progress: { running: true, done: 1, total: 3, failed: 0 } });
    assert.equal(got.length, 3);
    assert.equal(got2.length, 2);
    remove();
    remove2();
    assert.equal(feed.size, 0);
  });
});

/** A promise the test settles by hand: a turn that stays busy until we let it. */
function held() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}
/** Enough turns for the chain to start the next one (no clock is measured). */
const settle = () => new Promise((r) => setTimeout(r, 20));

/** A feed whose first (join) diff is held on a gate, so every read asked now waits behind one turn. */
function heldFeed() {
  const gate = held();
  const reads: string[] = [];
  const feed = new SessionFeed({
    list: async () => {
      await gate.promise;
      return [row("a")];
    },
    intervalMs: 60_000,
    debounceMs: 0,
    minGapMs: 0,
  });
  const off = feed.add(() => {});
  const read = (name: string) => async (): Promise<string> => (reads.push(name), name);
  return { gate, reads, feed, off, read };
}

describe("snapshot: reads waiting together are one read (GET /api/sessions behind a slow turn)", () => {
  test("N reads waiting when a turn starts share one read and one version; a request already given up is never read for", async () => {
    const gate = held();
    const reads: string[] = [];
    const feed = new SessionFeed({ list: async () => (await gate.promise, [row("a")]), intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    const off = feed.add(() => {});
    await settle();
    // A window's first reads and a page's resend, all behind the join's held diff; the last one the page has
    // aborted (no byte for 20 s) but the server has not reached yet.
    const gone = new AbortController();
    const asks = ["one", "two", "dropped"].map((name) => {
      const ask = (): Promise<string> => (reads.push(name), Promise.resolve(name));
      return name === "dropped" ? feed.snapshot(ask, { key: "fresh", signal: gone.signal }) : feed.snapshot(ask, { key: "fresh" });
    });
    gone.abort();
    asks.push(feed.snapshot((): Promise<string> => (reads.push("three"), Promise.resolve("three")), { key: "fresh" }));
    gate.resolve();
    const [one, two, dropped, three] = await Promise.all(asks);
    assert.deepEqual(reads, ["three"], "one read: the latest ask's, whose build started after every ask waiting arrived");
    assert.equal(one!.body, three!.body);
    assert.equal(two!.body, three!.body);
    assert.deepEqual([one!.epoch, one!.version], [three!.epoch, three!.version]);
    assert.equal(dropped, null, "the ask the page gave up on is answered with nothing");
    assert.deepEqual([two!.epoch, two!.version], [one!.epoch, one!.version]);
    off();
    feed.stop();
  });

  test("an ask arriving while the turn's read runs is the next turn's: never a body from a read that began before it", async () => {
    const gate = held();
    const reads: string[] = [];
    const feed = new SessionFeed({ list: async () => [row("a")], intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    const read = (name: string) => async (): Promise<string> => (reads.push(name), await gate.promise, name);
    const first = feed.snapshot(read("first"));
    await settle();
    assert.deepEqual(reads, ["first"], "the first turn's read is running and has not answered");
    const late = feed.snapshot(read("late"));
    gate.resolve();
    assert.deepEqual([(await first).body, (await late).body], ["first", "late"]);
    assert.deepEqual(reads, ["first", "late"]);
    feed.stop();
  });

  test("a first read and a repeat read waiting together never share one read: a repeat read is no rebuild of every row", async () => {
    const reads: string[] = [];
    const feed = new SessionFeed({ list: async () => [row("a")], intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    const ask = (name: string) => async (): Promise<string> => (reads.push(name), name);
    const fresh = feed.snapshot(ask("fresh"), { key: "fresh" });
    const again = feed.snapshot(ask("again"), { key: "again" });
    const [f, a] = await Promise.all([fresh, again]);
    assert.deepEqual(reads.sort(), ["again", "fresh"], "each kind reads for itself");
    assert.deepEqual([f!.body, a!.body], ["fresh", "again"]);
    feed.stop();
  });

  test("a turn whose every ask was given up drops them all and reads nothing", async () => {
    const h = heldFeed();
    const [a, b] = [new AbortController(), new AbortController()];
    const asks = [h.feed.snapshot(h.read("a"), { key: "fresh", signal: a.signal }), h.feed.snapshot(h.read("b"), { key: "fresh", signal: b.signal })];
    a.abort();
    b.abort();
    h.gate.resolve();
    assert.deepEqual(await Promise.all(asks), [null, null]);
    assert.deepEqual(h.reads, [], "no read for a turn nobody waits for");
    h.off();
    h.feed.stop();
  });

  test("an ask given up while waiting never runs its read: the live earlier ask's does", async () => {
    const h = heldFeed();
    const gone = new AbortController();
    const one = h.feed.snapshot(h.read("one"), { key: "fresh" });
    const two = h.feed.snapshot(h.read("two"), { key: "fresh", signal: gone.signal });
    gone.abort();
    h.gate.resolve();
    const [first, second] = await Promise.all([one, two]);
    assert.deepEqual(h.reads, ["one"], "the ask whose page is gone is never read for");
    assert.equal(first!.body, "one");
    assert.equal(second, null);
    h.off();
    h.feed.stop();
  });

  test("the shared read is the latest ARRIVAL's, not the latest pushed (a saved read asks its turn later)", async () => {
    const reads: string[] = [];
    const feed = new SessionFeed({ list: async () => [row("a")], intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    const read = (name: string) => async (at: number): Promise<number> => (reads.push(`${name}@${at}`), at);
    // Pushed last, but its request arrived before the other's: the older ask must not decide the one read.
    const newer = feed.snapshot(read("newer"), { key: "fresh", arrived: 2_000 });
    const older = feed.snapshot(read("older"), { key: "fresh", arrived: 1_000 });
    const [n, o] = await Promise.all([newer, older]);
    assert.deepEqual(reads, ["newer@2000"], "the read was made for the latest arrival, with its basis");
    assert.deepEqual([n!.body, o!.body], [2_000, 2_000], "one answer for both, no older than the latest ask");
    feed.stop();
  });
});

/** A feed with one window open whose turns are written to `log` as they start: C a comparison's build (each moves the
    version), a read by its name, with the arrival it was made for in `arrivals`. `during` runs inside each build and may hold it, fail it or change `opts`. */
async function stage() {
  const log: string[] = [];
  let builds = 0;
  const s = {
    log,
    arrivals: [] as number[],
    during: (): unknown => undefined,
    opts: {
      list: async () => {
        log.push("C");
        const title = `build ${++builds}`;
        await s.during();
        return [row("a", { title })];
      },
      intervalMs: 60_000,
      debounceMs: 0,
      minGapMs: 0,
    } as SessionFeedOptions,
    read: (name: string, until?: Promise<unknown>, arrived?: number) =>
      s.feed.snapshot(async (at) => (log.push(name), s.arrivals.push(at), await until, name), { arrived }).then((r) => r!), // never given up: always answered
    feed: null as unknown as SessionFeed,
    off: () => {},
  };
  s.feed = new SessionFeed(s.opts);
  s.off = s.feed.add(() => {});
  await s.feed.idle();
  log.length = 0;
  return s;
}
const until = async (ok: () => boolean) => {
  for (const end = Date.now() + 10_000; !ok(); await new Promise((r) => setTimeout(r, 2))) assert.ok(Date.now() < end, "timed out");
};

// #39. Seen failing in a scratch copy: the first on the code before (R1, R2, C); the alternation with the owed mark
// left out (two comparisons in a row), and the join that outlasts a gap too; the read asked during the comparison with the
// batch, its basis or its version taken before it; the race with compare()'s token check left out (a second build at once).
describe("a change-driven comparison that is due goes before the list reads still waiting", () => {
  test("a read running, reads waiting, a comparison due: the read ends, the comparison runs, then the reads, at its version", async () => {
    const s = await stage();
    const gate = held();
    const r1 = s.read("R1", gate.promise);
    await until(() => s.log.length === 1);
    const r2 = s.read("R2");
    s.feed.nudge();
    await settle(); // due, and its timer fired behind R2
    assert.deepEqual(s.log, ["R1"], "never interrupts the read running");
    gate.resolve();
    const [one, two] = await Promise.all([r1, r2]);
    await s.feed.idle();
    assert.deepEqual(s.log, ["R1", "C", "R2"]);
    assert.equal(two.version, one.version + 1, "the version the comparison set");
    assert.equal(two.version, s.feed.listVersion.version);
    s.off();
  });

  test("a read asked while the comparison ahead of the waiting reads runs joins them: one read, made for the latest arrival, at the comparison's version", async () => {
    const s = await stage();
    const gate = held();
    const building = held();
    const r1 = s.read("R1", gate.promise, 1_000);
    await until(() => s.log.length === 1);
    const r2 = s.read("R2", undefined, 2_000);
    s.feed.nudge();
    await settle();
    s.during = () => building.promise;
    gate.resolve();
    await until(() => s.log.length === 2);
    const r3 = s.read("R3", undefined, 3_000);
    building.resolve();
    const [one, two, three] = await Promise.all([r1, r2, r3]);
    await s.feed.idle();
    assert.deepEqual(s.log, ["R1", "C", "R3"]);
    assert.deepEqual(s.arrivals, [1_000, 3_000]);
    assert.deepEqual([two.body, three.body], ["R3", "R3"]);
    assert.deepEqual([two.version, three.version], [one.version + 1, one.version + 1]);
    s.off();
  });

  test("under constant changes with no gap, reads and comparisons alternate to the last one, wherever the next read is asked", async () => {
    for (const asks of ["as a read starts", "as a read ends", "inside a comparison"]) {
      const s = await stage();
      let left = 8;
      const ask = (): void => {
        if (left-- <= 0) return;
        void s.feed.snapshot(async () => {
          s.log.push("R");
          s.feed.nudge();
          if (asks === "as a read starts") ask();
          await new Promise((r) => setTimeout(r, 3)); // a due comparison's timer fires meanwhile
          if (asks === "as a read ends") ask();
        });
      };
      s.during = async () => {
        if (left <= 0) return;
        s.feed.nudge(); // heard while it ran: its follow-up is due at once
        if (asks === "inside a comparison") ask();
        await new Promise((r) => setTimeout(r, 3));
      };
      ask();
      // The last read's change is compared too, then nothing: judged with the window still open.
      await until(() => s.log.filter((x) => x === "R").length === 8 && s.feed.cleanRows() !== null);
      await settle();
      await s.feed.idle();
      assert.equal(s.log.join(""), "RC".repeat(8), asks);
      s.off();
    }
  });

  // With a gap, a second comparison is due for the same reads only when something between them outlasts it: a window's
  // join, whose build doesn't hold a change heard while it ran.
  test("reads one comparison went ahead of go before the next, though it fell due while a window's join ran ahead of them", async () => {
    const GAP = 20;
    const s = await stage();
    const gate = held();
    const r1 = s.read("R1", gate.promise);
    await until(() => s.log.length === 1);
    s.feed.nudge();
    await settle(); // its timer fired: it waits behind R1
    s.opts.minGapMs = GAP;
    const off2 = s.feed.add(() => {});
    const r2 = s.read("R2");
    s.during = () => {
      s.feed.nudge(); // the follow-up, due a gap after this comparison ends
      s.during = async () => {
        s.during = () => undefined;
        s.feed.nudge();
        const due = Date.now() + GAP; // that comparison ended before now
        await until(() => Date.now() > due);
      };
    };
    gate.resolve();
    await Promise.all([r1, r2]);
    await until(() => s.feed.cleanRows() !== null);
    await settle();
    await s.feed.idle();
    assert.deepEqual(s.log, ["R1", "C", "C", "R2", "C"], "the comparison, the join's build, the reads, then the follow-up");
    s.off();
    off2();
  });

  test("a read never waits for a comparison that isn't due: its gap or its debounce still runs", async () => {
    for (const wait of ["gap", "debounce"]) {
      const s = await stage();
      if (wait === "gap") s.opts.minGapMs = 60_000;
      s.feed.nudge(wait === "gap" ? 0 : 60_000);
      assert.equal((await s.read("R")).body, "R");
      assert.deepEqual(s.log, ["R"], wait);
      assert.equal(s.feed.cleanRows(), null, "the comparison still waits");
      s.off();
    }
  });

  test("a comparison that fails ahead of waiting reads fails none of them, and a change heard while it ran gets its one follow-up", async () => {
    const s = await stage();
    const gate = held();
    const r1 = s.read("R1", gate.promise);
    await until(() => s.log.length === 1);
    const r2 = s.read("R2");
    s.feed.nudge();
    s.during = () => {
      s.during = () => undefined;
      s.feed.nudge();
      throw new Error("a build that failed (test)");
    };
    gate.resolve();
    const [one, two] = await Promise.all([r1, r2]);
    assert.deepEqual([two.body, two.version], ["R2", one.version]);
    await until(() => s.feed.cleanRows() !== null);
    await settle();
    await s.feed.idle();
    assert.deepEqual(s.log, ["R1", "C", "R2", "C"]);
    s.off();
  });

  test("the last window closes with reads waiting: they are still answered, no comparison of the old run starts, and the next window compares", async () => {
    for (const at of ["comparison due", "comparison running"]) {
      const s = await stage();
      const gate = held();
      const building = held();
      const r1 = s.read("R1", gate.promise);
      await until(() => s.log.length === 1);
      const r2 = s.read("R2");
      s.feed.nudge();
      await settle();
      if (at === "comparison due") s.off();
      s.during = () => building.promise;
      gate.resolve();
      if (at === "comparison running") {
        await until(() => s.log.length === 2);
        s.feed.nudge(); // a follow-up it would owe, were the window still open
        s.off();
      }
      building.resolve();
      assert.deepEqual([(await r1).body, (await r2).body], ["R1", "R2"]);
      await settle();
      await s.feed.idle();
      assert.deepEqual(s.log, at === "comparison due" ? ["R1", "R2"] : ["R1", "C", "R2"], at);

      s.log.length = 0;
      const off = s.feed.add(() => {});
      await s.feed.idle();
      s.feed.nudge();
      await until(() => s.log.length === 2 && s.feed.cleanRows() !== null);
      assert.deepEqual(s.log, ["C", "C"], "the join's build, then the change's");
      off();
    }
  });

  test("a window's join ahead of the reads already compared the change: the due comparison builds only when the list generation moved since", async () => {
    for (const moves of [false, true]) {
      const s = await stage();
      const gate = held();
      const r1 = s.read("R1", gate.promise);
      await until(() => s.log.length === 1);
      s.feed.nudge();
      const off2 = s.feed.add(() => {});
      const r2 = s.read("R2");
      s.during = () => {
        s.during = () => undefined;
        if (moves) sessionsChanged();
      };
      gate.resolve();
      await Promise.all([r1, r2]);
      await settle();
      await s.feed.idle();
      assert.deepEqual(s.log, moves ? ["R1", "C", "C", "R2"] : ["R1", "C", "R2"]);
      s.off();
      off2();
    }
  });

  test("its timer and the waiting reads reach one comparison: it runs once, and the follow-up after it keeps its gap", async () => {
    for (const timer of ["fired, its turn queued behind the reads", "due by the clock, not fired yet"]) {
      const s = await stage();
      const gate = held();
      s.during = () => {
        s.opts.minGapMs = 60_000;
        s.feed.nudge(); // the follow-up waits a minute: a second build now is the first one's leftover turn
      };
      let reads: Promise<unknown>;
      if (timer.startsWith("fired")) {
        const r1 = s.read("R1", gate.promise);
        await until(() => s.log.length === 1);
        reads = Promise.all([r1, s.read("R2")]);
        s.feed.nudge();
        await settle();
        gate.resolve();
      } else {
        s.feed.nudge(2);
        for (const end = Date.now() + 5; Date.now() < end; ); // the thread is busy: no timer can fire
        reads = s.read("R2");
      }
      await reads;
      await settle();
      await s.feed.idle();
      assert.deepEqual(s.log.slice(-2), ["C", "R2"], timer);
      assert.equal(s.log.filter((x) => x === "C").length, 1, timer);
      s.off();
    }
  });
});

describe("D3: list_changed, for what the marks can't carry", () => {
  test("rowSignature/listChanged: a new or removed path, a live, running or activity change; not a marks-only change", () => {
    const base = [row("a"), row("b")];
    const map = (l: SessionSummary[]) => new Map(l.map((s) => [s.path, rowSignature(s)]));
    assert.equal(listChanged(map(base), map(base)), false);
    assert.equal(listChanged(map(base), map([...base, row("c")])), true);
    assert.equal(listChanged(map(base), map([row("a")])), true);
    assert.equal(listChanged(map(base), map([row("a", { live: { pid: 7, status: "idle" } }), row("b")])), true);
    assert.equal(listChanged(map(base), map([row("a", { busy: true }), row("b")])), true);
    assert.equal(listChanged(map(base), map([row("a", { activity: { state: "working" } }), row("b")])), true);
    assert.equal(listChanged(map(base), map([row("a", { lastActiveAt: "later" }), row("b")])), true);
    // A stored title changes in Sova's title store, not the file: the automatic namer's, the Overseer's.
    assert.equal(listChanged(map(base), map([row("a", { title: "Named by Sova", titleBy: "auto" }), row("b")])), true);
    // A baton row changes in the org's registry/roster, not its file: an approved referral, a new holder.
    const held = { holder: "Tony", state: "open" as const };
    const waiting = { ...held, proposals: [{ personId: "p_b", name: "Bob", role: "IT", by: "Tony", since: 1 }] };
    assert.equal(listChanged(map([row("a", { baton: waiting }), row("b")]), map([row("a", { baton: held }), row("b")])), true);
    assert.equal(listChanged(map([row("a", { baton: held }), row("b")]), map([row("a", { baton: { ...held } }), row("b")])), false);
    assert.equal(listChanged(map(base), map([row("a", { signals: signals(1), tags: { topic: "docs" } }), row("b")])), false);
    // An org session's project archived (projects.json, not its file): it leaves the Organizations region.
    const org = { orgId: "o1", orgName: "Acme", projectId: "p1", projectName: "Ledger", kind: "gathering" as const };
    assert.equal(listChanged(map([row("a", { org }), row("b")]), map([row("a", { org: { ...org, projectArchived: true } }), row("b")])), true);
    // A session put into a group, moved, or taken out (another server writing the same group store).
    assert.equal(listChanged(map(base), map([row("a", { groupId: "g1" }), row("b")])), true);
    assert.equal(listChanged(map([row("a", { groupId: "g1" }), row("b")]), map([row("a", { groupId: "g2" }), row("b")])), true);
    assert.equal(listChanged(map([row("a", { groupId: "g1" }), row("b")]), map([row("a", { groupId: "g1" }), row("b")])), false);
  });

  test("a session that appears after connect is announced once; nothing on the connect itself", async () => {
    let list: SessionSummary[] = [row("a")];
    const feed = new SessionFeed({ list: async () => list, intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    const got: SessionFeedMessage[] = [];
    const remove = feed.add((m) => got.push(m));
    await feed.idle();
    assert.deepEqual(got.map((m) => m.type), ["marks"]);
    list = [row("a"), row("tui-new")];
    feed.nudge(0);
    await new Promise((r) => setTimeout(r, 5));
    await feed.idle();
    assert.deepEqual(got.slice(1), [{ type: "list_changed" }]);
    feed.nudge(0);
    await new Promise((r) => setTimeout(r, 5));
    await feed.idle();
    assert.equal(got.length, 2); // unchanged: no second nudge
    remove();
  });

  test("a list change also drops the attention digest's memo, so Needs you re-reads it fresh (a Get Link, a share-page reply)", async () => {
    const { onAttentionChanged } = await import("./attention-memo");
    let drops = 0;
    onAttentionChanged(() => drops++);
    let list: SessionSummary[] = [row("a")];
    const feed = new SessionFeed({ list: async () => list, intervalMs: 60_000, debounceMs: 0, minGapMs: 0 });
    const remove = feed.add(() => {});
    await feed.idle();
    assert.equal(drops, 0, "the baseline changes nothing");
    list = [{ ...row("a"), baton: { holder: "p_1", state: "open" } as never }];
    feed.nudge(0);
    await new Promise((r) => setTimeout(r, 5));
    await feed.idle();
    assert.equal(drops, 1);
    feed.nudge(0);
    await new Promise((r) => setTimeout(r, 5));
    await feed.idle();
    assert.equal(drops, 1, "unchanged: the memo stays");
    remove();
  });
});

describe("change-driven comparisons (§app.decisions/push)", () => {
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

  test("an idle feed lists nothing between safety nets: only the connect's own read", async () => {
    let listed = 0;
    let stopped = false;
    // The default safety net (a minute): nothing is told of a change, so nothing is read again.
    const feed = new SessionFeed({ list: async () => (listed++, [row("a")]), watch: () => () => void (stopped = true) });
    const off = feed.add(() => {});
    await feed.idle();
    assert.equal(listed, 1);
    await sleep(1500);
    await feed.idle();
    assert.equal(listed, 1, "no list build while nothing changes");
    assert.equal(feed.diffs, 1);
    off();
    assert.equal(stopped, true, "the watch stops with the last listener");
  });

  test("a feed told to watch always arms its watch with no listener, keeps it past the last one, and lists nothing for a change heard with none", async () => {
    let listed = 0;
    let watches = 0;
    let stops = 0;
    let changed: () => void = () => {};
    const feed = new SessionFeed({ list: async () => (listed++, [row("a")]), debounceMs: 0, minGapMs: 0, watch: (fn) => ((changed = fn), watches++, () => void stops++) });
    feed.watchAlways();
    assert.equal(watches, 1, "armed with no listener");
    changed();
    await feed.idle();
    assert.equal(listed, 0, "heard with no listener: nothing compared");
    const off = feed.add(() => {});
    await feed.idle();
    assert.equal(watches, 1, "a listener reuses the armed watch");
    off();
    assert.equal(stops, 0, "kept past the last listener");
    feed.dispose();
    assert.equal(stops, 1, "disposed: stopped");
  });

  test("a watched change compares; a burst is one comparison, at most one per min gap", async () => {
    let listed = 0;
    let changed: () => void = () => {};
    const feed = new SessionFeed({
      list: async () => (listed++, [row("a")]),
      debounceMs: 10,
      minGapMs: 300,
      watch: (fn) => ((changed = fn), () => {}),
    });
    const off = feed.add(() => {});
    await feed.idle();
    await sleep(320); // past the connect read's min gap
    for (let i = 0; i < 20; i++) changed();
    await sleep(50);
    await feed.idle();
    assert.equal(listed, 2, "a burst is one comparison");
    changed(); // within the min gap of the last start: deferred, not dropped
    await sleep(100);
    assert.equal(listed, 2);
    await sleep(300);
    await feed.idle();
    assert.equal(listed, 3);
    off();
  });

  // #39: a build slower than the gap stacked one queued build per debounce behind it, each a full rebuild, a list read
  // waited behind all of them, and they ran on long after the changes stopped. Seen failing on the code before the fix
  // (gap counted from a build's start, no one-waiting rule, no skip): the read waited behind 27 builds, 1 allowed.
  test("under a stream of changes slower builds never queue: one waits at most, a read waits behind one build, and the last change still arrives", async () => {
    const BUILD = 50;
    const GAP = 30;
    let nudges = 0;
    let builds = 0;
    let building = false;
    const feed = new SessionFeed({
      list: async () => {
        builds++;
        const at = nudges;
        building = true;
        await sleep(BUILD);
        building = false;
        // Each build shows the change it started after: a mark that moves with every nudge.
        return [row("a", { signals: signals(at) })];
      },
      intervalMs: 60_000,
      debounceMs: 5,
      minGapMs: GAP,
    });
    const got: SessionFeedMessage[] = [];
    const off = feed.add((m) => got.push(m));
    await feed.idle();
    const before = builds;
    const started = Date.now();
    const stream = setInterval(() => (nudges++, feed.nudge()), 3);
    await sleep(5 * (BUILD + GAP));
    // A list read asked mid-stream: it waits behind the build running now, never behind a queue of them.
    for (let i = 0; i < 2_000 && !building; i++) await sleep(1);
    assert.ok(building, "a build runs mid-stream");
    const asked = builds;
    const read = await feed.snapshot(async () => "read");
    assert.equal(read.body, "read");
    assert.ok(builds - asked <= 1, `the read waited behind ${builds - asked} builds started after it was asked`);
    await sleep(2 * (BUILD + GAP));
    clearInterval(stream);
    const stopped = builds;
    const elapsed = Date.now() - started;
    // Each build takes BUILD and the next starts GAP after it ended: no more fit, however the timers run.
    assert.ok(builds - before <= elapsed / (BUILD + GAP) + 1, `${builds - before} builds in ${elapsed} ms`);
    // The follow-up for what the running build missed, then nothing: no build once nothing new is heard.
    // Clean: no comparison scheduled, and the last one started after every change heard.
    for (let i = 0; i < 2_000 && !feed.cleanRows(); i++) await sleep(1);
    assert.ok(feed.cleanRows(), "clean once the follow-up compared every change heard");
    await feed.idle();
    const settled = builds;
    await sleep(3 * (BUILD + GAP)); // past a gap and a debounce after the follow-up ended: nothing more may start
    assert.equal(builds, settled, "no build after the changes stopped and the last one was compared");
    assert.ok(settled - stopped <= 1, `${settled - stopped} builds after the stream stopped`);
    const lastMark = got.filter((m) => m.type === "marks").flatMap((m) => (m as { sessions: { signals?: { at: number } | null }[] }).sessions).at(-1);
    assert.equal(lastMark?.signals?.at, nudges, "the last change reached the listener");
    off();
  });

  test("a change-driven comparison is skipped only when nothing was heard and the list generation stayed put since the last one started", async () => {
    // [the list generation moves while a join's build runs, comparisons wanted]: the join's build started before that
    // move, so only a comparison of its own holds it. Seen failing with the generation left out of the skip.
    for (const [moves, want] of [
      [false, 2],
      [true, 3],
    ] as const) {
      let listed = 0;
      let joining = false;
      const feed = new SessionFeed({
        list: async () => {
          listed++;
          if (joining && moves) sessionsChanged();
          return [row("a")];
        },
        intervalMs: 60_000,
        debounceMs: 30,
        minGapMs: 0,
      });
      const off = feed.add(() => {});
      await feed.idle();
      feed.nudge();
      // A second window joins before the nudge's comparison runs: its own build already holds the nudge's change.
      joining = true;
      const off2 = feed.add(() => {});
      await feed.idle();
      joining = false;
      assert.equal(listed, 2);
      await sleep(60); // past the nudge's debounce
      await feed.idle();
      assert.equal(listed, want, moves ? "the generation moved during the join's build: compared" : "nothing new since the join's build: no build of its own");
      off();
      off2();
    }
  });

  test("a feed stopped with a comparison waiting (its last window closed) compares again on the next window's first change", async () => {
    let listed = 0;
    const feed = new SessionFeed({ list: async () => (listed++, [row("a")]), intervalMs: 60_000, debounceMs: 20, minGapMs: 0 });
    const off = feed.add(() => {});
    await feed.idle();
    feed.nudge();
    off(); // before the nudge's debounce: its comparison never runs
    await sleep(40);
    const off2 = feed.add(() => {});
    await feed.idle();
    assert.equal(listed, 2, "the join's build");
    feed.nudge();
    await sleep(40); // past the debounce
    await feed.idle();
    assert.equal(listed, 3, "the change compares: the stopped run's waiting comparison holds no turn");
    off2();
  });

  test("a comparison whose list build fails still schedules the follow-up for a change heard while it ran", async () => {
    let listed = 0;
    let fail = false;
    const feed = new SessionFeed({
      list: async () => {
        listed++;
        if (!fail) return [row("a")];
        fail = false;
        feed.nudge(); // heard while this build runs
        throw new Error("a build that failed (test)");
      },
      intervalMs: 60_000,
      debounceMs: 10,
      minGapMs: 0,
    });
    const off = feed.add(() => {});
    await feed.idle();
    fail = true;
    feed.nudge();
    for (let i = 0; i < 500 && listed < 3; i++) await sleep(2);
    await feed.idle();
    assert.equal(listed, 3, "the failed build, then the follow-up");
    off();
  });

  test("after-frames: the first of each type is the baseline, then each is sent only when it changed", async () => {
    let digest = 1;
    let changed: () => void = () => {};
    const feed = new SessionFeed({
      list: async () => [row("a")],
      debounceMs: 0,
      minGapMs: 0,
      watch: (fn) => ((changed = fn), () => {}),
      after: async () => [
        { type: "attention", digest: { at: 0, items: [], counts: { act: digest, decide: 0, fyi: 0 } } as any },
        { type: "overseer", info: { path: "/o", id: "o", history: [], badge: 0, unread: 0, proactivity: "brief", busy: false } as any },
      ],
    });
    const got: SessionFeedMessage[] = [];
    const off = feed.add((m) => got.push(m));
    await feed.idle();
    assert.deepEqual(got.map((m) => m.type), ["marks"], "nothing pushed on connect");
    changed();
    await sleep(10);
    await feed.idle();
    assert.deepEqual(got.map((m) => m.type), ["marks"], "unchanged values are not sent");
    digest = 2;
    changed();
    await sleep(10);
    await feed.idle();
    assert.deepEqual(got.map((m) => m.type), ["marks", "attention"]);
    assert.equal((got[1] as any).digest.counts.act, 2);
    off();
  });

  test("the feed's own announcement (attentionChanged inside a comparison) is no new change", async () => {
    let list = [row("a")];
    let listed = 0;
    let changed: () => void = () => {};
    const feed = new SessionFeed({ list: async () => (listed++, list), debounceMs: 0, minGapMs: 0, watch: (fn) => ((changed = fn), () => {}) });
    const { onAttentionNotified } = await import("./attention-memo");
    const offNotified = onAttentionNotified(() => changed());
    const off = feed.add(() => {});
    await feed.idle();
    list = [row("a"), row("b")];
    changed();
    await sleep(10);
    await feed.idle();
    await sleep(10);
    await feed.idle();
    assert.equal(listed, 2, "no comparison loop");
    off();
    offNotified();
  });
});

test("frameKey: what is compared; a frame differing only in its build time is not sent again", async () => {
  let at = 1;
  let changed: () => void = () => {};
  const feed = new SessionFeed({
    list: async () => [row("a")],
    debounceMs: 0,
    minGapMs: 0,
    watch: (fn) => ((changed = fn), () => {}),
    after: async () => [{ type: "attention", digest: { generatedAt: at++, counts: { act: 0, decide: 0, fyi: 0 }, items: [] } }],
    frameKey: (f) => (f.type === "attention" ? JSON.stringify({ ...f.digest, generatedAt: 0 }) : JSON.stringify(f)),
  });
  const got: SessionFeedMessage[] = [];
  const off = feed.add((m) => got.push(m));
  await feed.idle();
  for (let i = 0; i < 3; i++) {
    changed();
    await new Promise((r) => setTimeout(r, 10));
    await feed.idle();
  }
  assert.ok(at >= 4, "the digest was rebuilt");
  assert.deepEqual(got.map((m) => m.type), ["marks"]);
  off();
});

test("cleanList: the last list while nothing changed since; null once a change is heard, or with no listener", async () => {
  let listed = 0;
  let changed: () => void = () => {};
  const feed = new SessionFeed({ list: async () => (listed++, [row(`r${listed}`)]), debounceMs: 0, minGapMs: 0, watch: (fn) => ((changed = fn), () => {}) });
  assert.equal(feed.cleanList(), null, "no listener");
  const off = feed.add(() => {});
  await feed.idle();
  assert.deepEqual((await feed.cleanList())!.map((r) => r.id), ["r1"]);
  assert.equal(listed, 1, "served without a build");
  changed();
  assert.equal(feed.cleanList(), null, "a change is pending");
  await new Promise((r) => setTimeout(r, 10));
  await feed.idle();
  assert.deepEqual((await feed.cleanList())!.map((r) => r.id), ["r2"]);
  assert.equal(feed.cleanList(Date.now() + 121_000), null, "older than two safety nets");
  // A change this server made (a write request, a store write) bumps the generation: never served across it, even
  // before the watch tells the feed.
  sessionsChanged();
  assert.equal(feed.cleanList(), null, "the list generation moved");
  off();
  assert.equal(feed.cleanList(), null);
});

test("cleanRows: the same array while clean, so the digest's memo can match it", async () => {
  const feed = new SessionFeed({ list: async () => [row("a")], debounceMs: 0, minGapMs: 0, watch: () => () => {} });
  const off = feed.add(() => {});
  await feed.idle();
  const a = feed.cleanRows();
  assert.ok(a);
  assert.equal(feed.cleanRows(), a);
  off();
});

test("with no stamps to tell an early list by, a comparison never asks for a shared one", async () => {
  const asked: boolean[] = [];
  const feed = new SessionFeed({ list: async ({ join }) => (asked.push(join), []), debounceMs: 0, minGapMs: 0, intervalMs: 1_000_000 });
  let snapshot = false;
  const off = feed.add((m) => (snapshot ||= m.type === "marks"));
  for (const end = Date.now() + 10_000; !snapshot; await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() < end, "timed out");
  feed.nudge(0);
  for (const end = Date.now() + 10_000; asked.length < 2; await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() < end, "timed out");
  assert.deepEqual(asked, [false, false]);
  off();
});

test("a list that started before the last signal is compared again, and is never clean", async () => {
  let started = 5;
  let listed = 6;
  const asked: boolean[] = [];
  let cleanBefore: unknown = "unread";
  const feed = new SessionFeed({
    list: async ({ join }) => {
      asked.push(join);
      // The follow-up the feed owes, with no second signal, reads a build after the signal.
      if (asked.length === 3) {
        cleanBefore = feed.cleanRows();
        listed = 7;
      }
      return [row(`r${asked.length}`)];
    },
    stamps: { now: () => started, listed: () => listed },
    debounceMs: 0,
    minGapMs: 0,
    intervalMs: 1_000_000,
  });
  const until = async (ok: () => boolean) => {
    for (const end = Date.now() + 10_000; !ok(); await new Promise((r) => setTimeout(r, 5))) assert.ok(Date.now() < end, "timed out");
  };
  let snapshot = false;
  const off = feed.add((m) => (snapshot ||= m.type === "marks"));
  await until(() => snapshot);
  assert.deepEqual(asked, [false], "a listener's snapshot joins nothing");
  assert.notEqual(feed.cleanRows(), null);

  // A signal with no build started since it: the list the re-diff reads started before it.
  started = 6;
  feed.nudge(0);
  await until(() => asked.length === 3);
  await feed.idle();
  assert.equal(cleanBefore, null, "that list doesn't hold the signal");
  assert.deepEqual(asked, [false, true, true]);
  assert.notEqual(feed.cleanRows(), null, "a list after the signal is clean");
  off();
});
