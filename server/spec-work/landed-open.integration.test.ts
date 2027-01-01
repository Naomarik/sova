// What landed open and is on no promise any more, because later work took the promise out and nobody moved it: the next
// draft's lists put it on its area's heading. In a real repository, since only a landing that is part of this checkout counts.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { after, test } from "node:test";
import type { HEntry } from "../../shared/harness";
import { recordLanded } from "./index";
import { review } from "./tool";
import { store } from "./works";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
let n = 0;
/** One work found a difference on `gone` and landed; the next draft of the same checkout begins from a spec without it. */
async function landed(gone: string, stays: string, o: { commit?: string; tells?: boolean; settles?: boolean } = {}) {
  const first = new Shop([gone, stays], { draft: `first-${++n}` }), id = `c${n}`, reviewer = new Hands({ ...first.seat(`${id}-r`), chat: id }, review);
  shops.push(first);
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd: first.root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-q", "-b", "main"); git("commit", "-q", "--allow-empty", "-m", `project ${n}`);
  await new Hands(first.chat(id), review).call({ op: "plan" });
  await reviewer.call({ op: "take" });
  const [find] = await reviewer.reviews(pid(gone), { result: "differs", found: [differs()] });
  if (o.settles) await store.locked([first.work], () => {
    store.append(first.work, { kind: "answer", items: ["asked", "given", "released"].map((step) => ({ find: find!, round: 1, step: step as "asked", source: { from: "reply", session: id }, ...(step === "asked" ? {} : { choice: "accept", decision: "dec_1" }) })) }, { role: "chat", session: id, chat: id }, { draft: "" });
    store.append(first.work, { kind: "snapshot", root: first.root, rows: [{ id: pid(gone), title: "", change: "rewritten", rev: "", words: "", pin: "p1", decisions: ["dec_1"] }] }, { role: "server" }, { draft: "" });
  });
  if (o.tells ?? true) await recordLanded(first.work, { root: first.root, run: "r", target: "main", commit: o.commit ?? git("rev-parse", "HEAD"), pins: o.settles ? { [pid(gone)]: "p1" } : {}, open: { [pid(gone)]: [find!] } });
  first.removes();
  const next = new Shop([stays], { draft: `next-${n}`, root: first.root, work: `wk_${"abcdefgh"[n]}0000000` });
  return { find, next, id, write: () => new Hands(next.chat(`${id}-b`), review).call({ op: "write_open", draft: next.draft }), list: (file: string, id: string) => (JSON.parse(readFileSync(join(next.dir, `spec/claims/shop/${file}.json`), "utf8")) as Record<string, { openFindings?: string[] }>)[id]?.openFindings };
}

test("it goes on the area's heading, and stays there when the lists are written again", async () => {
  const w = await landed("box.total", "box.tax");
  assert.match(await w.write(), /\u00a7shop\/box \(1 added\)/);
  assert.match(await w.write(), /Nothing changed/);
  assert.deepEqual([w.list("box", "\u00a7shop/box"), w.list("box", pid("box.tax"))], [[w.find], undefined]);
});

test("accepted while it is on no list: it waits, and once the lists have it on the heading the same answer settles it", async () => {
  const w = await landed("box.total", "box.tax"), typed = [{ kind: "user", id: "aaaa1111", blocks: [] }] as unknown as HEntry[];
  const say = () => new Hands(w.next.chat(w.id), (who, call) => review(who, call, () => typed)).call({ op: "answer", draft: w.next.draft, answers: [{ difference: w.find!, choice: "accept", text: "Fine", released: true }] });
  assert.match(await say(), /it waits: .*call write_open first\./);
  assert.match(await w.write(), /\u00a7shop\/box \(1 added\)/);
  assert.match(await say(), /no decision is recorded/);
  assert.match(await w.write(), /\u00a7shop\/box \(1 taken off\)/);
});

test("never one that didn't land, one that landed elsewhere, or one that is settled", async () => {
  for (const o of [{ tells: false }, { commit: "a".repeat(40) }, { settles: true }]) {
    const w = await landed("box.total", "box.tax", o);
    assert.match(await w.write(), /Nothing changed\.$/, JSON.stringify(o));
  }
});

test("with no heading for it the answer says so, and this draft's lists are written all the same", async () => {
  const w = await landed("total", "tax");
  assert.match(await w.write(), /Nothing changed\. A difference that landed open with earlier work is on no promise any more, and the spec has no \u00a7shop\/shop to put it on\./);
});
