// The worktree tool's merge into a branch that isn't the default one, against the record of the review: the real tool,
// the real answer behind its question, real repositories. And branches stacked on one another: who is asked for what.
import { dropScratchAgentDir, scratchAgentDir } from "./testing/scratch-agent-dir";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, chmodSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import type { SessionSummary } from "../shared/protocol";
import { mayBeOfficial } from "./merge-readiness";
import { draftNeed } from "./spec-review-needed";
import { prepareMark, recordLanded } from "./spec-work/index";
import { holds } from "./spec-work/held";
import { review } from "./spec-work/tool";
import { Hands, pid, Shop } from "./spec-work/work.test.helper";
import { scratchRoot } from "./test-scratch";

delete process.env.SOVA_CHAT_STATE_ROOT;
delete process.env.SOVA_CHAT_SOCK;
const { default: worktrees } = await import("../pi-config/extensions/worktrees/index.ts");

const core = join(dirname(fileURLToPath(import.meta.url)), "../pi-config/extensions/spec/core/sova-spec-draft.mjs");
const shops: Shop[] = [];
after(() => { for (const s of shops) s.drop(); dropScratchAgentDir(); });
const gitAt = (cwd: string) => (...a: string[]) => execFileSync("git", ["-c", "user.name=f", "-c", "user.email=f@example.invalid", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
let n = 0;

/** One repository, one chat with Spec on, and its worktree tool. */
async function repo() {
  const main = scratchRoot("merge-review-"), git = gitAt(main), chat = `01a0f222-e385-72b1-a202-${String(++n).padStart(12, "0")}`;
  const first = new Shop(["total", "tax"], { draft: "none", root: main });
  first.put(".gitignore", "/trees/\n.sova/spec/drafts/\n"); first.removes();
  shops.push(first);
  git("init", "-q", "-b", "main"); git("config", "user.name", "f"); git("config", "user.email", "f@example.invalid");
  git("add", "-A"); git("commit", "-qm", "one"); git("branch", "side");
  const path = first.root + `/../${chat}.jsonl`;
  writeFileSync(path, [{ type: "session", version: 3, id: chat, timestamp: "2026-11-01T10:00:00.000Z", cwd: main },
    { type: "custom", id: "e0000000", parentId: null, timestamp: "2026-11-01T10:00:00.000Z", customType: "mode", data: { version: 1, active: { version: 1, mode: "normal", strict: false, minorModes: ["spec"] } } }].map((l) => `${JSON.stringify(l)}\n`).join(""));
  const on = new Map<string, ((e: unknown, c: unknown) => unknown)[]>(), entries: object[] = [];
  let tool: { execute(id: string, p: object, s: undefined, u: undefined, c: unknown): Promise<{ content: { text: string }[] }> } | undefined;
  worktrees({
    on: (name: string, fn: never) => on.set(name, [...(on.get(name) ?? []), fn]), events: { on: () => {}, emit: () => {} }, registerTool: (t: never) => (tool = t), registerMessageRenderer: () => {},
    appendEntry: (customType: string, data: unknown) => entries.push({ type: "custom", customType, data: structuredClone(data) }), sendMessage: () => {},
  } as never, { mergeQueue: false, mark: async (q) => (await mayBeOfficial({ id: chat, path } as SessionSummary, q)).body as never });
  const ctx = { cwd: main, hasUI: true, sessionManager: { getSessionId: () => chat, getBranch: () => entries }, ui: { confirm: async () => true } };
  for (const fn of on.get("session_start") ?? []) await fn({ type: "session_start" }, ctx);
  const call = async (p: object) => (await tool!.execute("t1", p, undefined, undefined, ctx)).content[0]!.text;
  return {
    main, git, chat,
    /** A worktree with a draft of its own, its code committed, from `base`. */
    async tree(name: string, draft: string, promise: "total" | "tax", base = "main") {
      const root = join(main, "trees", name);
      await call({ action: "create", name, base, path: root });
      const s = new Shop(["total", "tax"], { draft, root, work: `wk_${n}${name}00000`.slice(0, 11), lines: [`the ${promise} is in numbers too`] }), at = gitAt(root);
      at("checkout", "-q", "--", ".sova/spec/claims", ".sova/spec/manifest.json");
      const other = promise === "total" ? "tax" : "total";
      s.says(other, s.words.get(other)!.was);
      s.code(promise, `${name}2`); at("add", "src"); at("commit", "-qm", `code of ${name}`);
      const lead = new Hands({ ...s.chat(chat), roots: [root] }, review), reviewer = new Hands({ ...s.seat(`${chat}-${name}`), chat }, review);
      return {
        s, root, at, branch: `feat/${name}`, needs: (d = draft) => draftNeed(root, d),
        async reviewed(d = draft) { await lead.call({ op: "plan", draft: d }); await (d === draft ? reviewer : new Hands({ ...s.worker(`${chat}-${name}-${d}`), chat, roots: [root], seat: { id: `seat-${name}-${d}`, work: JSON.parse(readFileSync(join(root, ".sova/spec/drafts", d, "draft.json"), "utf8")).work, root, draft: d, duty: "alone" } }, review)).all(); },
        /** The chat's own notes, without which no draft becomes official. */
        noted() { execFileSync("node", [core, "evidence", draft, "--id", pid(promise), "--by", "chat", "--verification", "looked", "--note", "--root", root, "--json", "--write"], { cwd: root, stdio: "ignore" }); },
        merges: (target: string, more: object = {}) => call({ action: "merge", path: root, target, ...more }),
        mark: (drafts = [draft]) => prepareMark({ root, branch: `feat/${name}`, commit: at("rev-parse", "HEAD"), by: s.chat(chat), drafts }),
        record: join(scratchAgentDir, "sova", "spec-work", `${s.work}.jsonl`),
        recorded: (commit = git("rev-parse", "main")) => recordLanded(s.work, { root, run: "r1", target: "main", commit, pins: Object.fromEntries(holds(root, draft)!.promises.map((p) => [p.id, p.pin!])), open: {} }),
      };
    },
  };
}

test("a record that can't be read merges nothing into another branch, and the answer names the draft it is of", async () => {
  const r = await repo(), a = await r.tree("one", "mine", "total"), side = r.git("rev-parse", "side");
  await a.reviewed();
  const whole = readFileSync(a.record, "utf8"), stays = async (why: RegExp) => {
    const head = a.at("rev-parse", "HEAD");
    await assert.rejects(a.merges("side"), (e: Error) => { assert.match(e.message, why); return true; });
    assert.deepEqual([r.git("rev-parse", "side"), a.at("rev-parse", "HEAD"), a.at("status", "--porcelain")], [side, head, ""], "nothing was made official or merged");
  };
  appendFileSync(a.record, "rubbish\n");
  await stays(/^Nothing was merged: Sova can't use the record of the draft mine's review: it is damaged \(.*\)\. So it can't tell whether feat\/one's spec drafts were reviewed, and they may not become official in another branch\. Tell the user\. Only .* withoutDocs true\.$/);
  writeFileSync(a.record, whole);
  if (process.getuid?.() !== 0) {
    chmodSync(a.record, 0);
    await stays(/^Nothing was merged: Sova can't use the record of the draft mine's review: it can't be read \(/);
    chmodSync(a.record, 0o600);
  }
  a.noted();
  await a.merges("side");
  assert.match(r.git("show", "side:.sova/spec/claims/shop/total.md"), /in words and numbers/, "read again, it is reviewed, and it merges");
});

test("into the branch the project says it lands onto nothing is asked first, whatever it is called; into main it is, where that is another", async () => {
  const r = await repo();
  r.git("branch", "-m", "side", "trunk"); r.git("checkout", "-q", "trunk");
  const a = await r.tree("one", "mine", "total", "trunk");
  a.noted();
  await assert.rejects(a.merges("trunk"), /before they were reviewed/, "it isn't said yet");
  mkdirSync(join(r.main, ".sova"), { recursive: true }); writeFileSync(join(r.main, ".sova/project.json"), JSON.stringify({ merge: { target: "trunk" } }));
  r.git("add", ".sova/project.json"); r.git("commit", "-qm", "project");
  await assert.rejects(a.merges("main"), /before they were reviewed/);
  await a.merges("trunk");
  assert.match(r.git("show", "trunk:.sova/spec/claims/shop/total.md"), /in words and numbers/);
  assert.equal(await a.needs(), false);
});

// Branches stacked on one another, each case by its number in the reading the rule was built from.
test("3a: one merged into the branch another worktree has: refused until its own work was reviewed, and then it goes in", async () => {
  const r = await repo(), one = await r.tree("one", "mine", "total"), two = await r.tree("two", "yours", "tax");
  one.noted();
  const at = two.at("rev-parse", "HEAD");
  await assert.rejects(one.merges("feat/two"), /^Error: Nothing was merged: this would make feat\/one's spec drafts official in another branch before they were reviewed\./);
  assert.equal(two.at("rev-parse", "HEAD"), at);
  await two.reviewed();
  await assert.rejects(one.merges("feat/two"), /before they were reviewed/, "the other's review is no review of this");
  await one.reviewed();
  await one.merges("feat/two");
  assert.match(two.at("show", "HEAD:.sova/spec/claims/shop/total.md"), /in words and numbers/);
  const got = await two.mark();
  assert.ok("id" in got, JSON.stringify(got));
  assert.deepEqual(got.covers.map((c) => c.draft), ["yours"], "the upper branch is asked for its own alone");
});

test("3b: made from a branch whose draft isn't in Git: the upper folder has nothing of it, so nothing of it is asked there", async () => {
  const r = await repo(), one = await r.tree("one", "mine", "total"), two = await r.tree("two", "yours", "tax", "feat/one");
  assert.match(two.at("log", "--format=%s"), /code of one/);
  assert.deepEqual([await two.needs("mine"), await two.needs(), await one.needs()], [false, true, true]);
  await two.reviewed();
  assert.ok("id" in await two.mark());
  assert.equal(await one.needs(), true, "and that is no review of the lower one");
});

/** A branch whose draft is committed on it, and another made from it. */
async function stacked() {
  const r = await repo(), one = await r.tree("one", "mine", "total");
  one.at("add", "-f", ".sova/spec/drafts/mine"); one.at("commit", "-qm", "its draft");
  return { r, one, two: await r.tree("two", "yours", "tax", "feat/one") };
}

test("3c, 3e: made from a branch whose draft is committed: the upper folder's copy is asked for there, also once the lower one was reviewed in its own, and the review can be given there", async () => {
  const { one, two } = await stacked();
  await one.reviewed();
  assert.ok("id" in await one.mark());
  assert.equal(await two.needs("mine"), true, "a review is of one folder");
  await two.reviewed();
  const no = await two.mark(["mine", "yours"]);
  assert.match("refused" in no ? no.refused : "", /^The review isn't complete: mine/);
  await two.reviewed("mine");
  assert.ok("id" in await two.mark(["mine", "yours"]), "the lower one never landed");
});

test("3d: the lower one landed first: its copy above is asked for nothing while the default branch says it, and is once it was reworded there", async () => {
  const { r, one, two } = await stacked();
  await one.reviewed();
  one.noted();
  await one.recorded();
  assert.equal(await two.needs("mine"), true, "a landing on record is the lower folder's own; nothing of it is on the default branch yet");
  await one.merges("main");
  assert.match(r.git("show", "main:.sova/spec/claims/shop/total.md"), /in words and numbers/);
  assert.deepEqual([await one.needs(), await two.needs("mine"), await two.needs()], [false, false, true]);
  const file = join(two.root, ".sova/spec/drafts/mine/spec/claims/shop/total.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("in words and numbers", "in blue"));
  assert.deepEqual([await one.needs(), await two.needs("mine")], [false, true]);
});
