// With alignments off, an accepted difference from the user's answer to its end, through the draft tool itself: the command
// the answer gives is run as it is given.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { HEntry } from "../../shared/harness";
import type { Standing } from "../../shared/spec-ledger";
import { prepareMark, standing } from "./index";
import { review } from "./tool";
import { registerQueueReading } from "../nothing-left";
import { scratchRoot } from "../test-scratch";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const core = join(dirname(fileURLToPath(import.meta.url)), "../../pi-config/extensions/spec/core"), TOTAL = pid("total");
const s = new Shop(["total"], { draft: "whole-way", root: join(scratchRoot("accept-"), "Lee's $(shop)") });
after(() => { s.drop(); dropScratchAgentDir(); });

test("answered, released, its decision recorded by the tool, off the list, and settled; run twice nothing is doubled", async () => {
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd: s.root, stdio: "pipe" });
  git("init", "-q", "-b", "main"); git("add", "src", ".sova/spec/manifest.json", ".sova/spec/claims"); git("commit", "-qm", "one");
  const chat = new Hands(s.chat(), (c, call) => review(c, call, () => [{ kind: "user", id: "aaaa1111", blocks: [] } as unknown as HEntry])), reviewer = new Hands(s.seat("r"), review);
  const now = async () => (await standing({ root: s.root, draft: s.draft }, { needed: true })) as Standing;
  await chat.call({ op: "plan" });
  await reviewer.call({ op: "take" });
  const [a] = await reviewer.reviews(TOTAL, { result: "differs", found: [{ ...differs({ line: "A1" }), agreed: "It's \"numbers\" too, on\ntwo lines." }] });
  await reviewer.all();
  // While the user's approval stands nobody may write the lists: the mark doesn't send the chat to a call that is refused.
  const mark = () => prepareMark({ root: s.root, branch: "main", commit: "c", by: s.chat(), drafts: [s.draft] });
  const undo = registerQueueReading(s.root, { landings: () => ({ pins: [], landed: [] }), approvedAt: () => false, stands: () => true }), held = await mark();
  undo();
  assert.match("refused" in held ? held.refused : "", /isn't up to date, and it can't be while main is approved for landing: mark it done again once it has landed\.$/);
  assert.match(((await mark()) as { refused: string }).refused, /call write_open, then note it/);
  await chat.call({ op: "write_open" });
  await chat.call({ op: "shown", questions: [{ difference: a!, ask: "Is it enough that the shop's total is in words?" }] });
  const said = await chat.call({ op: "answer", answers: [{ difference: a!, choice: "accept", text: "That's fine as it is", released: true }] });
  const command = /^node .+$/m.exec(said)![0];
  assert.equal((await now()).findings[0]!.state, "accepted");
  for (let i = 0; i < 2; i++) {
    const out = JSON.parse(execFileSync("sh", ["-c", command], { cwd: s.root, env: { ...process.env, core }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as { exit: number; unchanged?: true };
    assert.deepEqual([out.exit, out.unchanged], [0, i ? true : undefined]);
  }
  assert.equal((await now()).findings[0]!.state, "settled-accepted");
  const [d] = (JSON.parse(readFileSync(join(s.dir, "spec/claims/shop/total.json"), "utf8")) as Record<string, { decisions: { statement: string; ask: string }[] }>)[TOTAL]!.decisions;
  assert.deepEqual([d!.statement, d!.ask], ["Keep what was built.", "Is it enough that the shop's total is in words?"]);
  assert.match(await chat.call({ op: "write_open" }), /1 taken off/);
  const s2 = await now();
  assert.deepEqual([s2.findings[0]!.listed, s2.missing, s2.counts.open], [false, [], 0], "neither the decision nor the list asks for another review");
  assert.ok("id" in await mark());
});
