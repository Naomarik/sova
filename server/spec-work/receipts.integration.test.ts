// Work that a chat makes official itself, with no merge queue: the draft tool's own receipt counts as its landing, once
// what it wrote is on the default branch. In real repositories, through the draft tool and the worktree tool's own merge.
import { dropScratchAgentDir } from "../testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { landDocs } from "../../pi-config/extensions/worktrees/spec.ts";
import type { HEntry } from "../../shared/harness";
import type { KeptDraft, LandedLine, Standing } from "../../shared/spec-ledger";
import { fold } from "./fold";
import { refreshedAway } from "./receipts";
import type { Ledger } from "./store";
import { store } from "./works";
import { scratchRoot } from "../test-scratch";
import { execGit } from "../worktrees";
import { beforeRemoval, draftLanded, keptDraft, saveSnapshot, standing } from "./index";
import { holds } from "./held";
import { review } from "./tool";
import { differs, Hands, pid, Shop } from "./work.test.helper";

const core = join(dirname(fileURLToPath(import.meta.url)), "../../pi-config/extensions/spec/core"), TOTAL = pid("total");
const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const gitAt = (cwd: string) => (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let n = 0;
/** Reviewed work with its note, all its code committed: on main, or in a worktree of its own. */
async function work(tree = false) {
  const main = scratchRoot("land-receipt-"), root = tree ? join(main, "trees/one") : main, id = `c${++n}`;
  const made = new Shop(["total", "tax"], { draft: "mine", root: main }), git = gitAt(main), at = gitAt(root);
  git("init", "-q", "-b", "main"); made.put(".gitignore", "/trees/\n.sova/spec/drafts/\n"); git("add", "src", ".gitignore", ".sova/spec/manifest.json", ".sova/spec/claims"); git("commit", "-qm", "one");
  if (tree) { made.removes(); git("worktree", "add", "-q", root, "-b", "feat/one"); }
  const s = tree ? new Shop(["total", "tax"], { draft: "mine", root, work: `wk_${n}0000000` }) : made;
  shops.push(made);
  s.code("total", 2); at("add", "src"); at("commit", "-qm", "code");
  const chat = s.chat(id), hands = new Hands(chat, review), reviewer = new Hands({ ...s.seat(`${id}-r`), chat: id }, review);
  await hands.call({ op: "plan" });
  await reviewer.all();
  const tool = (...a: string[]) => JSON.parse(execFileSync("node", [join(core, "sova-spec-draft.mjs"), ...a, "--root", root, "--json", "--write"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as { exit: number };
  for (const p of [TOTAL, pid("tax")]) assert.equal(tool("evidence", "mine", "--id", p, "--by", "chat", "--verification", "looked", "--note").exit, 0);
  const now = async () => (await standing({ root, draft: "mine", work: s.work }, { needed: true })) as Standing;
  return { s, root, main, git, at, tool, chat, now, land: () => tool("land", "--commit", "HEAD", "--by", "chat", "--verification", "looked"), turn: () => saveSnapshot(chat, "turn-end"), landed: async (): Promise<LandedLine[]> => (await now()).landed };
}
const SPEC = [".sova/spec/claims", ".sova/spec/manifest.json"];

test("made official on the default branch: landed at the turn's end once the spec is committed, once, with the version and the commit it has there", async () => {
  const w = await work(), pins = Object.fromEntries(holds(w.root, "mine")!.promises.map((p) => [p.id, p.pin!]));
  w.land();
  await w.turn();
  assert.deepEqual(await w.landed(), [], "the spec isn't committed");
  w.git("add", ...SPEC); w.git("commit", "-qm", "spec");
  await w.turn();
  await w.turn();
  const [l, more] = await w.landed();
  assert.deepEqual([l!.pins, l!.commit, l!.target, l!.open[TOTAL], more], [pins, w.git("rev-parse", "HEAD"), "main", [], undefined]);
  // Later work in the same folder takes nothing of that back.
  w.s.code("total", 3); w.git("commit", "-qam", "later");
  await w.turn();
  assert.equal((await w.landed()).length, 1);
});

test("its spec committed in two steps: the landing is the commit that has all of it, and its time", async () => {
  const w = await work();
  w.land();
  w.git("add", ".sova/spec/claims/shop/tax.md"); execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", "commit", "-qm", "half"], { cwd: w.root, env: { ...process.env, GIT_COMMITTER_DATE: "2027-01-01T01:00:00Z" } });
  w.git("add", ...SPEC); w.git("commit", "-qm", "the rest");
  const [commit, at] = w.git("log", "-1", "--format=%H %cI").split(" ");
  w.s.code("total", 3); w.git("commit", "-qam", "later");
  await w.turn();
  assert.deepEqual((await w.landed()).map((l) => [l.commit, l.landedAt]), [[commit, at]]);
});

test("the draft changed after it, or the spec on the branch says something else: nothing landed", async () => {
  const a = await work();
  a.land(); a.git("add", ...SPEC); a.git("commit", "-qm", "spec");
  const file = join(a.s.dir, "spec/claims/shop/total.md");
  writeFileSync(file, `${readFileSync(file, "utf8")}\nOne more line.\n`);
  await a.turn();
  assert.deepEqual(await a.landed(), []);
  const b = await work(), claim = join(b.root, ".sova/spec/claims/shop/total.md");
  b.land();
  writeFileSync(claim, `${readFileSync(claim, "utf8")}\nBy hand.\n`);
  b.git("add", ...SPEC); b.git("commit", "-qm", "spec");
  await b.turn();
  assert.deepEqual(await b.landed(), []);
});

test("only a promise's record changed after it landed: nothing more landed, until it lands again", async () => {
  for (const more of [{ code: ["src/total.ts", "src/extra.ts"] }, { requires: [pid("tax")] }]) {
    const w = await work(), file = join(w.s.dir, "spec/claims/shop/total.json"), pin = () => holds(w.root, "mine")!.promises.find((p) => p.id === TOTAL)!.pin!;
    w.s.put("src/extra.ts", "export const extra = 1;\n"); w.git("add", "src"); w.git("commit", "-qm", "extra");
    const first = pin();
    w.land(); w.git("add", ...SPEC); w.git("commit", "-qm", "spec");
    await w.turn();
    const json = JSON.parse(readFileSync(file, "utf8")) as Record<string, object>;
    writeFileSync(file, `${JSON.stringify({ ...json, [TOTAL]: { ...json[TOTAL], ...more } }, null, 2)}\n`);
    await w.turn();
    await w.turn();
    assert.deepEqual((await w.landed()).map((l) => l.pins[TOTAL]), [first], `${Object.keys(more)}: the default branch hasn't that record`);
    assert.equal(w.tool("evidence", "mine", "--id", TOTAL, "--by", "chat", "--verification", "looked", "--note").exit, 0);
    w.land(); w.git("add", ...SPEC); w.git("commit", "-qm", "spec again");
    await w.turn();
    // This receipt names the record alone: the words are the one before's.
    assert.deepEqual((await w.landed()).map((l) => [l.pins[TOTAL], l.commit]).slice(1), [[pin(), w.git("rev-parse", "HEAD")]]);
  }
});

test("a landing that merged other work's open differences into a promise's list, or left them on a record it doesn't change, counts", async () => {
  const w = await work(), id = (n: number) => `find_00000000-0000-4000-8000-00000000000${n}`;
  const lists = (dir: string, name: string, ids: string[]) => { const file = join(dir, `claims/shop/${name}.json`), json = JSON.parse(readFileSync(file, "utf8")) as Record<string, object>; writeFileSync(file, `${JSON.stringify({ [pid(name)]: { ...json[pid(name)], openFindings: ids } }, null, 2)}\n`); };
  const spec = join(w.root, ".sova/spec");
  lists(join(w.s.dir, "spec"), "total", [id(1)]); lists(spec, "total", [id(2)]); lists(spec, "tax", [id(3)]);
  w.git("add", ...SPEC); w.git("commit", "-qm", "other work's");
  assert.equal(w.tool("evidence", "mine", "--id", TOTAL, "--by", "chat", "--verification", "looked", "--note").exit, 0);
  w.land(); w.git("add", ...SPEC); w.git("commit", "-qm", "spec");
  assert.deepEqual((JSON.parse(readFileSync(join(spec, "claims/shop/total.json"), "utf8")) as Record<string, { openFindings: string[] }>)[TOTAL]!.openFindings, [id(1), id(2)]);
  await w.turn();
  assert.equal((await w.landed()).length, 1);
  // What becomes of its own list alone later leaves it landed, and is no landing of its own.
  lists(join(w.s.dir, "spec"), "total", [id(1), id(4)]);
  await w.turn();
  assert.deepEqual([(await w.landed()).length, draftLanded(await w.landed(), holds(w.root, "mine")!)], [1, true]);
});

test("the default branch's record lacks a decision that the draft and its receipt have: nothing landed until it has it", async () => {
  const w = await work(), DEC = { id: "dec_00000000-0000-4000-8000-000000000001", statement: "Keep what was built.", recordedBy: "the chat", at: "2027-01-01" };
  const own = join(w.s.dir, "spec/claims/shop/total.json"), main = join(w.root, ".sova/spec/claims/shop/total.json"), record = (file: string) => (JSON.parse(readFileSync(file, "utf8")) as Record<string, { decisions?: object[] }>)[TOTAL]!;
  writeFileSync(own, `${JSON.stringify({ [TOTAL]: { ...record(own), decisions: [DEC] } }, null, 2)}\n`);
  assert.equal(w.tool("evidence", "mine", "--id", TOTAL, "--by", "chat", "--verification", "looked", "--note").exit, 0);
  w.land();
  const whole = readFileSync(main, "utf8"), { decisions, ...rest } = record(main);
  assert.equal(decisions?.length, 1);
  writeFileSync(main, `${JSON.stringify({ [TOTAL]: rest }, null, 2)}\n`);
  w.git("add", ...SPEC); w.git("commit", "-qm", "spec, its decision dropped");
  await w.turn();
  assert.deepEqual(await w.landed(), []);
  writeFileSync(main, whole); w.git("add", ...SPEC); w.git("commit", "-qm", "and there");
  await w.turn();
  assert.deepEqual((await w.landed()).map((l) => l.commit), [w.git("rev-parse", "HEAD")]);
});

test("the draft refreshed with the draft tool after its landing: what landed stays on the work's record as it landed, also saved at the turn's end, and the review still covers it", async () => {
  const w = await work();
  w.land(); w.git("add", ...SPEC); w.git("commit", "-qm", "spec");
  await w.turn();
  const rows = (await keptDraft(w.s.work, w.root) as KeptDraft).rows!.rows;
  assert.equal(w.tool("refresh", "mine").exit, 0);
  assert.deepEqual([holds(w.root, "mine")!.promises, (await w.now()).plan!.covers, (await w.now()).still?.map((x) => x.row)], [[], true, rows]);
  await w.turn();
  assert.deepEqual((await keptDraft(w.s.work, w.root) as KeptDraft).rows!.rows, rows);
});

test("landed, committed and refreshed in one turn, on the default branch or in a worktree merged and caught up: on record as it landed, its rows kept, nothing asked again", async () => {
  for (const tree of [false, true]) {
    const w = await work(tree), rows = (await keptDraft(w.s.work, w.root) as KeptDraft).rows!.rows;
    w.land(); w.at("add", ...SPEC); w.at("commit", "-qm", "spec");
    if (tree) { w.git("merge", "-q", "--no-ff", "feat/one", "-m", "merge"); w.at("merge", "-q", "main"); }
    assert.equal(w.tool("refresh", "mine").exit, 0);
    assert.deepEqual(holds(w.root, "mine")!.promises, []);
    await w.turn();
    await w.turn();
    const [l, more] = await w.landed(), now = await w.now();
    assert.deepEqual([l!.pins, l!.commit, more], [Object.fromEntries(rows.map((r) => [r.id, r.pin])), w.git("rev-parse", "main"), undefined]);
    assert.deepEqual([now.still?.map((x) => x.row), now.missing, (await keptDraft(w.s.work, w.root) as KeptDraft).rows!.rows], [rows, [], rows]);
  }
});

test("landed and refreshed in the turn in which a promise's decisions or its named tests changed: that version was never saved, and no other is put on record for it; its open list alone changing is no other version", async () => {
  const DEC = { id: "dec_00000000-0000-4000-8000-000000000001", statement: "Keep what was built.", recordedBy: "the chat", at: "2027-01-01" }, find = "find_00000000-0000-4000-8000-000000000001";
  for (const [what, saved, landed, counts] of [["a decision written", {}, { decisions: [DEC] }, false], ["a decision taken out again", { decisions: [DEC] }, {}, false], ["a test named", {}, { tests: ["src/total.test.ts"] }, false], ["its open list", {}, { openFindings: [find] }, true]] as const) {
    const w = await work(), file = join(w.s.dir, "spec/claims/shop/total.json"), { [TOTAL]: record } = JSON.parse(readFileSync(file, "utf8")) as Record<string, object>, has = (more: object) => writeFileSync(file, `${JSON.stringify({ [TOTAL]: { ...record, ...more } }, null, 2)}\n`);
    has(saved); await w.turn();
    const was = (await keptDraft(w.s.work, w.root) as KeptDraft).rows!.rows.find((r) => r.id === TOTAL)!.pin;
    has(landed);
    assert.equal(w.tool("evidence", "mine", "--id", TOTAL, "--by", "chat", "--verification", "looked", "--note").exit, 0);
    w.land(); w.git("add", ...SPEC); w.git("commit", "-qm", "spec");
    assert.equal(w.tool("refresh", "mine").exit, 0);
    await w.turn(); await w.turn();
    assert.deepEqual((await w.landed()).map((l) => l.pins[TOTAL]).filter(Boolean), counts ? [was] : [], what);
  }
});

test("refreshed before its landing was on record, and Git doesn't have what the draft began from: nothing says which version landed", async () => {
  const w = await work(), json = join(w.s.dir, "draft.json"), away = () => refreshedAway(fold((store.read(w.s.work) as Ledger).lines), holds(w.root, "mine")!).map((r) => r.id);
  w.land(); w.git("add", ...SPEC); w.git("commit", "-qm", "spec"); w.tool("refresh", "mine");
  assert.deepEqual(away().sort(), [pid("tax"), TOTAL]);
  writeFileSync(json, readFileSync(json, "utf8").replaceAll(w.git("rev-parse", "HEAD~1"), "0".repeat(40)));
  assert.deepEqual(away(), []);
});

test("refreshed in the same turn and not landed, or put back in the folder: nothing landed", async () => {
  const a = await work(true);
  a.land(); a.at("add", ...SPEC); a.at("commit", "-qm", "spec");
  a.tool("refresh", "mine");
  await a.turn();
  assert.deepEqual([await a.landed(), holds(a.root, "mine")!.promises.length], [[], 2], "it isn't on main, and stays the draft's own change");
  const b = await work(), claim = join(b.root, ".sova/spec/claims/shop/total.md"), was = readFileSync(claim, "utf8");
  b.land(); b.git("add", ...SPEC); b.git("commit", "-qm", "spec");
  b.tool("refresh", "mine");
  for (const file of [claim, join(b.s.dir, "base/claims/shop/total.md"), join(b.s.dir, "spec/claims/shop/total.md")]) writeFileSync(file, was);
  b.git("commit", "-qam", "put back");
  await b.turn();
  assert.deepEqual((await b.landed()).flatMap((l) => Object.keys(l.pins)), []);
});

test("other work rewords a promise that landed, and the folder catches up and refreshes: it landed all the same, and nothing of it is asked again; put back in the folder alone it isn't there", async () => {
  const w = await work(true);
  w.land(); w.at("add", ...SPEC); w.at("commit", "-qm", "spec"); w.git("merge", "-q", "--no-ff", "feat/one", "-m", "merge");
  await w.turn();
  const ids = async () => (await w.now()).still?.map((x) => x.row.id), claim = (root: string) => join(root, ".sova/spec/claims/shop/total.md"), says = (root: string, words: string) => writeFileSync(claim(root), readFileSync(claim(root), "utf8").replace(/^The total.*$/m, words));
  says(w.main, "The total is shown in colours."); w.git("commit", "-qam", "other work");
  w.at("merge", "-q", "main");
  // The tool marks it as a clash, and the chat takes what the other work made of it.
  assert.throws(() => w.tool("refresh", "mine"), (e: { stdout: string }) => (JSON.parse(e.stdout) as { conflicts: { id: string }[] }).conflicts[0]?.id === TOTAL);
  writeFileSync(join(w.s.dir, "spec/claims/shop/total.md"), readFileSync(claim(w.root)));
  assert.deepEqual([await ids(), (await w.now()).missing, (await w.landed()).length], [[pid("tax"), TOTAL], [], 1]);
  says(w.root, "The total is shown."); assert.equal(w.tool("refresh", "mine").exit, 0);
  assert.deepEqual([await ids(), (await w.now()).missing.length > 0], [[pid("tax")], true]);
});

test("copied into the spec by hand, with no receipt: nothing landed", async () => {
  const w = await work();
  for (const f of ["total.md", "total.json", "tax.md", "tax.json"]) writeFileSync(join(w.root, ".sova/spec/claims/shop", f), readFileSync(join(w.s.dir, "spec/claims/shop", f)));
  w.git("add", ...SPEC); w.git("commit", "-qm", "spec");
  await w.turn();
  assert.deepEqual(await w.landed(), []);
});

test("a worktree the worktree tool merges: nothing before the merge, landed after it, also when the folder goes before a turn ends", async () => {
  const w = await work(true), env = { GIT_AUTHOR_NAME: "f", GIT_AUTHOR_EMAIL: "f@example.invalid", GIT_COMMITTER_NAME: "f", GIT_COMMITTER_EMAIL: "f@example.invalid" };
  const was = { ...process.env };
  Object.assign(process.env, env);
  try { assert.equal((await landDocs(async (args, cwd) => { const r = await execGit(args, { cwd }); return { ...r, code: r.code ?? 1 }; }, { path: w.root, branch: "feat/one", target: "main", targetDrafts: true }, { coreDir: core })).state, "landed"); }
  finally { for (const k of Object.keys(env)) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k]; }
  await w.turn();
  assert.deepEqual(await w.landed(), [], "it isn't on main");
  w.git("commit", "-q", "--allow-empty", "-m", "other"); w.git("merge", "-q", "--no-ff", "feat/one", "-m", "merge");
  await beforeRemoval(w.root);
  const [l, more] = await w.landed();
  assert.deepEqual([Object.keys(l!.pins).sort(), l!.commit, more], [[pid("tax"), TOTAL], w.git("rev-parse", "HEAD"), undefined], "the merge, not the branch's own commit");
});

test("a worktree merged in the turn is none of the chat's folders at its end: landed all the same", async () => {
  const w = await work(true);
  w.land(); w.at("add", ...SPEC); w.at("commit", "-qm", "spec");
  w.git("merge", "-q", "--no-ff", "feat/one", "-m", "merge");
  await saveSnapshot({ ...w.chat, roots: [w.main] }, "turn-end");
  assert.equal((await w.landed()).length, 1);
});

test("the merge queue's own receipt is left to the queue", async () => {
  const w = await work();
  w.land();
  w.git("add", ...SPEC); w.git("commit", "-qm", "spec", "-m", "Sova-Spec-Landing: merge-queue mr_1");
  await w.turn();
  assert.deepEqual(await w.landed(), []);
});

test("what a follow-up settled of an earlier work stays settled once it landed by the tool and its folder is gone; thrown away, it is open again", async () => {
  for (const how of ["fixed", "accepted"] as const) for (const lands of [true, false]) {
    const first = new Shop(["total", "tax"], { draft: "first" }), id = `first-${how}-${lands}`, from = new Hands({ ...first.seat(`${id}-r`), chat: id }, review), chat = new Hands(first.chat(id), (c, call) => review(c, call, () => [{ kind: "user", id: "aaaa1111", blocks: [] } as unknown as HEntry]));
    shops.push(first);
    await chat.call({ op: "plan" });
    await from.call({ op: "take" });
    const [find] = await from.reviews(TOTAL, { result: "differs", found: [differs()] });
    const state = async () => ((await standing({ root: first.root, draft: "first", work: first.work }, { needed: true })) as Standing).findings[0]!.state;
    // The follow-up begins from a spec that lists it, and takes it off.
    const w = await work(true), rec = { code: ["src/total.ts"], openFindings: [find!] }, at = w.s.words.get("total")!;
    at.recWas = rec;
    if (how === "accepted") {
      const said = await chat.call({ op: "answer", answers: [{ difference: find!, choice: "accept", text: "Fine", released: true }] });
      at.rec = { code: ["src/total.ts"], decisions: [{ id: /dec_[0-9a-f-]{36}/.exec(said)![0], statement: "Keep what was built.", recordedBy: "the chat", at: "2027-01-01" }] };
    } else at.rec = { code: ["src/total.ts"], openFindings: [find!] };
    w.s.writes(); w.s.json();
    w.git("-C", w.root, "add", ".sova/spec/claims"); w.git("-C", w.root, "commit", "-qm", "listed");
    const hands = new Hands(w.chat, review), again = new Hands({ ...w.s.seat(`${w.chat.session}-r`), chat: w.chat.chat }, review);
    if (how === "fixed") {
      w.s.code("total", 3); w.at("commit", "-qam", "mended");
      await hands.call({ op: "again" });
      await again.call({ op: "take" });
      await again.reviews(TOTAL, { settled: [find!] });
      await again.all();
      await hands.call({ op: "write_open" });
    } else await hands.call({ op: "again" }).catch(() => undefined);
    const SETTLED = how === "fixed" ? "settled-before" : "settled-accepted", open = how === "fixed" ? "found" : "accepted";
    assert.equal(await state(), SETTLED, `${how}, in its draft`);
    if (lands) {
      for (const p of [TOTAL, pid("tax")]) w.tool("evidence", "mine", "--id", p, "--by", "chat", "--verification", "looked", "--note");
      w.land(); w.at("add", ...SPEC); w.at("commit", "-qm", "spec"); w.git("merge", "-q", "--no-ff", "feat/one", "-m", "merge");
      await beforeRemoval(w.root);
      assert.equal((await w.landed()).length, 1, `${how}: on its own record`);
    }
    w.git("worktree", "remove", "--force", w.root);
    assert.equal(await state(), lands ? SETTLED : open, `${how}, ${lands ? "landed" : "thrown away"}, its folder gone`);
  }
});
