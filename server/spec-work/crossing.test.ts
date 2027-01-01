// Calls that cross each other: a chat, builders and reviewers at work at once on one record, by dice. Whatever they did,
// no work is with two reviewers, a mark is never given over a fix nobody looked at, and the review can still be finished.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import type { LedgerCaller, LedgerLine, ReviewCall, Standing } from "../../shared/spec-ledger";
import { fold, roundOf } from "./fold";
import { setSessions, standing } from "./index";
import { openSubjects } from "./standing";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const RUNS = 4, STEPS = 70;
/** Refused is an answer like any other; anything else is a fault. */
const tried = (p: Promise<string>) => p.catch((e: Error) => { assert.match(e.message, /Nothing was saved\.$/, e.message); return ""; });
function dice(seed: number) { let x = seed * 2654435761 + 1; return (n: number) => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) % n; }; }

for (let seed = 1; seed <= RUNS; seed++) test(`crossing calls, throw ${seed}`, async () => {
  const roll = dice(seed), names = ["total", "tax", "fee"], s = new Shop(names, { draft: `cross-${seed}` }), id = `c${seed}`, running = new Set<string>();
  shops.push(s);
  setSessions({ working: (x) => running.has(x), ended: () => false, gone: () => false, workerOf: (_, who) => ({ session: `${id}-${who}`, worker: "ag_01", name: who }) });
  const tool = (c: LedgerCaller, call: ReviewCall) => review(c, call, () => [{ kind: "user", id: "aaaa1111", blocks: [] } as unknown as HEntry]);
  const chat = new Hands(s.chat(id), tool), crew = ["ann", "eve", "ida"].map((n) => new Hands({ ...s.seat(`${id}-${n}`), name: n, chat: id }, tool)), ben = new Hands({ ...s.worker(`${id}-ben`), name: "ben", chat: id }, tool);
  const lines = (): readonly LedgerLine[] => { const got = store.read(s.work); return got && "lines" in got ? got.lines : assert.fail(JSON.stringify(got)); };
  const now = async () => (await standing({ root: s.root, draft: s.draft, work: s.work }, { needed: true })) as Standing;
  const finds = () => [...fold(lines()).findings.keys()], one = <T,>(l: readonly T[]) => l[roll(l.length)]!;
  const subjects = () => ["journey", ...names.map(pid), "A1", "A2", "A3"];
  const versions: { by: Hands; v: string; shown: string[]; subject: string }[] = [];
  const begins = async (by: Hands, subject: string) => { const said = await tried(by.call({ op: "begin", id: subject })), v = /report with version ([\w-]+)/.exec(said)?.[1]; if (v) versions.push({ by, v, subject, shown: [...new Set(said.match(/^find_[\w-]+/gm) ?? [])] }); return said; };
  const reports = async ({ by, v, shown }: (typeof versions)[number], k = roll(4)) => {
    const parts = { still: [] as string[], settled: [] as string[], mistaken: [] as { difference: string; why: string }[] };
    for (const f of shown) if (!roll(6)) parts.mistaken.push({ difference: f, why: "It is there." }); else parts[k === 3 || roll(2) ? "settled" : "still"].push(f);
    // One that begin didn't show, named all the same: taken where it is an open one from an agreed line, refused otherwise.
    const other = finds().filter((f) => !shown.includes(f));
    if (other.length && !roll(3)) parts.still.push(one(other));
    return tried(by.report(v, k === 0 ? { result: "differs", found: [differs()], ...parts } : { result: parts.still.length ? "differs" : "matches", ...parts }));
  };
  await chat.call({ op: "plan" });
  for (let i = 0; i < STEPS; i++) {
    const at = Array.from({ length: 1 + roll(3) }, () => {
      const f = finds(), by = one(crew);
      switch (roll(15)) {
        case 0: case 1: if (roll(3)) running.add(by.who.session); else running.delete(by.who.session); return tried(by.call({ op: "take" }));
        case 2: case 3: case 4: return begins(by, one(subjects()));
        case 5: case 6: case 7: return versions.length ? reports(roll(3) ? versions.at(-1)! : one(versions)) : null;
        case 8: return tried(chat.call({ op: "release", reviewer: by.who.name }));
        case 9: return tried(chat.call({ op: "again" }));
        case 10: return f.length ? tried(chat.call({ op: "sent", differences: [one(f)], to: roll(2) ? "me" : "ben" })) : null;
        case 11: {
          const mending = f.filter((x) => { const r = roundOf(fold(lines()).findings.get(x)!); return r.sent && !r.fixed && !r.ended; }), x = mending.length ? one(mending) : undefined;
          return x ? tried((roundOf(fold(lines()).findings.get(x)!).sent!.to === id ? chat : ben).call({ op: "result", results: [{ id: pid(one(names)), result: "met", fixes: x }] })) : null;
        }
        case 12: return f.length ? tried(chat.call({ op: roll(2) ? "shown" : "second_look", ...(({ differences: [one(f)], difference: one(f) }) as object) } as ReviewCall)) : null;
        case 13: return f.length ? tried(chat.call({ op: "answer", answers: [{ difference: one(f), choice: roll(3) ? "change" : "accept", text: `say ${roll(9)}`, released: !!roll(2) }] })) : null;
        default: { if (roll(3)) return null; const n = one(names); if (roll(2)) s.code(n, roll(99)); else s.says(n, `The ${n} is said in way ${roll(99)}.`); return null; }
      }
    });
    await Promise.all(at);
    const f = fold(lines()), given = [...f.assigns.values()].filter((a) => a.line.job.why !== "look").flatMap((a) => openSubjects(f, a));
    assert.equal(new Set(given).size, given.length, `given twice: ${given.join()}`);
    const st = await now();
    assert.ok(st.counts.done <= st.counts.of && st.counts.done + st.counts.again <= st.counts.of, JSON.stringify(st.counts));
    if (!st.missing.length) for (const x of f.findings.values()) { const r = roundOf(x); assert.ok(!r.fixed || r.ended || (r.answer?.seq ?? 0) > r.fixed.seq || f.reviews.some((v) => v.assigned && v.begin.saw.some((y) => y.find === x.finding.id && y.fix === r.fixed!.seq)), `${x.finding.id} was mended and nobody looked`); }
  }
  // From wherever they left it: everything is looked at once more. `finds`: one of these looks finds a difference.
  running.clear();
  const finish = async (finds = false) => {
    const found: string[] = [];
    for (let turn = 0; turn < 8 && (turn === 0 || (await now()).missing.length); turn++) {
      await tried(chat.call({ op: "plan" }));
      await tried(chat.call({ op: "again" }));
      for (const by of crew) for (;;) {
        const said = await tried(by.call({ op: "take" })), mine = [...said.split("\n\n")[0]!.matchAll(/^- (§\S+|A\d+|the journey as a whole)(.*)$/gm)].filter((m) => !m[2]!.includes("has its result")).map((m) => (m[1]!.startsWith("the") ? "journey" : m[1]!));
        if (!mine.length) break;
        for (const x of mine) {
          const said = await begins(by, x), { v, shown } = versions.at(-1)!;
          assert.match(said, /report with version/, `${x} can't be begun`);
          if (finds && !found.length && !roll(2)) { found.push(...(await by.report(v, { result: "differs", found: [differs()], still: shown })).match(/find_[\w-]+/g) ?? []); continue; }
          // What was mended is settled now, and what wasn't is still there.
          const mended = new Set(shown.filter((f) => roundOf(fold(lines()).findings.get(f)!).fixed)), still = shown.filter((f) => !mended.has(f));
          await by.report(v, { result: still.length ? "differs" : "matches", still, settled: [...mended] });
        }
      }
    }
    const end = await now();
    assert.deepEqual(end.missing, [], "the review can't be finished");
    assert.deepEqual(end.findings.filter((x) => x.state === "changed").map((x) => x.id), [], "mended, and nobody could end it");
    return found[0];
  };
  await finish();
  // Then in peace, where nothing else would bring a reviewer back: one difference, mended, once or asked and mended again.
  for (let i = 0; i < 4; i++) {
    const n = one(names);
    s.says(n, `The ${n} is said in calm way ${i}.`);
    const find = await finish(true);
    if (!find) continue;
    for (let round = 0; round < 1 + roll(2); round++) {
      if (round) {
        await chat.call({ op: "shown", questions: [{ difference: find }] });
        await chat.call({ op: "answer", answers: [{ difference: find, choice: "change", text: "Not yet", released: true }] });
      }
      await chat.call({ op: "sent", differences: [find], to: "ben" });
      // The change may be taken back, before the fix is recorded or after.
      const x = (await now()).findings.find((f) => f.id === find)!, back = roll(4), take = () => s.says(n, s.words.get(n)!.was);
      if (!back) take();
      await ben.call({ op: "result", results: [{ id: x.home ?? x.subject, result: "met", fixes: find }] });
      if (back === 1) take();
      assert.ok((await now()).missing.length, `${find} was mended, and the mark doesn't wait for a look at it`);
      await finish();
      assert.match((await now()).findings.find((x) => x.id === find)!.state, /^settled/);
    }
  }
});
