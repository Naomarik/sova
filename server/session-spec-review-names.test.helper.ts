// Jobs about things with one name: workers called as Sova calls its own files, two projects with the same promises and
// drafts, an earlier work's questions answered after a later one took its folder and name; and work finished in the
// project's own folder, where no queue lands it.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { Step } from "./session-spec-model.test.helper";
import { KEPT, label, OFFICIAL } from "./session-spec-review-jobs.test.helper";
import { KEEP, Reviewed, rv } from "./session-spec-review-work.test.helper";
import { bash, call, git, harbor, LiveChat, pid, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";

/** What a whole review that found nothing says. */
const ALL = "Reviewed: everything matches what you agreed.";
const START = "A● P● B● C●", NOT = "Not answered", LEFT = "Left open", RECORDED = "Accepted. On the promise's record.", RIGHT = "Changed and reviewed again";
const begin = async (t: Target, name: string, names: string[], agreed?: string[], chat?: LiveChat) => {
  const work = new Reviewed(chat ?? (await LiveChat.start(t, t.project, ["spec", "align"])), name, names, agreed);
  await work.listed3();
  await work.written();
  await work.builds();
  return work;
};

/** Where Sova told the worker of that name to keep its report: from the worker's own instructions, never a guess. */
function toldReport(work: Reviewed, name: string): string {
  const at = join(dirname(dirname(work.chat.path)), "workers"), all = readdirSync(at).map((f) => JSON.parse(readFileSync(join(at, f), "utf8")) as { spec: { name?: string; appendSystemPrompt?: string } });
  const told = all.filter((w) => w.spec.name === name).flatMap((w) => [...(w.spec.appendSystemPrompt ?? "").matchAll(/\/[^\s`"]*\/reports\/[\w.-]+\.md/g)].map((m) => m[0]));
  assert.ok(told.length, `${name} was told of no report: ${all.map((w) => w.spec.name).join(", ")}`);
  return told[0]!;
}

/** Builders with the names of files Sova keeps beside a draft: each report is its worker's, and nothing is taken for a check or a division. */
export async function namedCheck(t: Target, restart: () => Promise<void>) {
  const work = await begin(t, "named-check", ["swell", "depth", "speed"]), [one, two, three] = work.names as [string, string, string];
  const writes = async (name: string, promises: string[], results: Parameters<Awaited<ReturnType<Reviewed["builder"]>>["records"]>[0]) => {
    const w = await work.worker(name), path = toldReport(work, name), had = work.of("result").length;
    t.log?.(`  named-check: ${name} keeps its report in ${basename(path)}`);
    await w.more([{ call: "write", args: { path, content: `# Report: ${name}\n\n${promises.map((p) => `## ${pid(p)}\n\n**Built**: ${name} built the ${p}.\n`).join("\n")}` } }, rv({ op: "result", results: results.map((r) => ({ ...r, id: pid(r.id) })) })]);
    await until(`${name}'s results are on record`, () => work.of("result").length > had);
    await w.ends();
    return path;
  };
  const check = await writes("check", [one, three], [{ id: one, result: "met" }, { id: three, result: "met", part: "the first half" }]);
  const division = await writes("division", [two], [{ id: two, result: "met" }]);
  assert.notEqual(check, division);
  const tab = await Tab.open(t, work.chat.path), team = async () => Object.fromEntries(await (await tab.unfold("team")).locator("[data-report]").evaluateAll((els) => els.map((el) => [el.getAttribute("data-report"), (el as HTMLElement).innerText.replace(/\s+/g, " ").trim()])));
  const reads = async (name: string, has: RegExp) => { const item = (await tab.unfold("team")).locator(`[data-report="${name}"]`), button = item.getByRole("button", { name: new RegExp(`Read Report: ${name}`) }); assert.equal(await button.count(), 1, `${name}'s report can't be opened`); if ((await button.getAttribute("aria-expanded")) !== "true") await button.click(); await until(`${name}'s own words`, async () => has.test(await text(item))); };
  const none = async (when: string) => { const words = await text(tab.root); for (const no of [/Read Summary/, /Read Division/, /Report written/, /from before reviews were recorded/, /\bDivided\b/]) assert.doesNotMatch(words, no, when); };

  await work.shows(tab, "built, nothing reviewed", { dots: "A● P● B○ C○ M○ L○", results: { [one]: "Met (check)", [two]: "Met (division)", [three]: "Part met (check)" }, check: "None on record yet" });
  const lines = await team();
  assert.deepEqual(Object.keys(lines).sort(), ["check", "division"], `one line for each worker: ${JSON.stringify(lines)}`);
  await reads("check", new RegExp(`check built the ${one}\\.`));
  await reads("division", new RegExp(`division built the ${two}\\.`));
  await none("before any review");
  await work.refusedMark(/review/i);

  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, [...work.names, "A1", "A2", "A3", "journey"]);
  await rita.ends();
  await work.shows(tab, "reviewed", { dots: `${START} M○ L○`, sentence: ALL });
  await none("reviewed");
  await tab.shot("C0-named-check");

  // A summary under the one name Sova gives it.
  const SUMMARY = "A summary of the whole review, in the coordinator's words.";
  if (basename(check) !== "check.md") {
    await work.chat.say("Keep the summary.", [{ call: "write", args: { path: join(dirname(check), "check.md"), content: `${SUMMARY}\n` } }, says("It is kept.")]);
    await tab.refresh();
    const section = await tab.unfold("check");
    await section.getByRole("button", { name: "Read Summary" }).click();
    await until("the summary's own words", async () => (await text(section)).includes(SUMMARY));
    await reads("check", new RegExp(`check built the ${one}\\.`));
    assert.deepEqual(Object.keys(await team()).sort(), ["check", "division"], "the summary is nobody's report");
  } else assert.fail("a worker called check is told to write its report where the review's summary goes");

  await work.chat.say("Mark it.", [rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Checked against what you agreed: all met.")]);
  await work.lands(tab);
  const landed = await work.shows(tab, "landed", { dots: `${START} M● L●`, sentence: OFFICIAL });
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { chip: "Landed · cleaned up", dots: landed.dots, sentence: OFFICIAL + KEPT });
  assert.doesNotMatch(await text(tab.root), /Who had which promise/, "a division that never was isn't said to be gone");
  await tab.close();
  await work.again(last, restart);
}

/** A work in another project than the chat's own: the chat attaches a worktree somebody made there. */
class Elsewhere extends Reviewed {
  constructor(readonly home: string, chat: LiveChat, name: string, names: string[]) { super(chat, name, names); this.beside = true; }
  override get root() { return this.home; }
  override async start() {
    const tree = join(dirname(this.home), ".worktrees", `${basename(this.home)}-${this.name}`);
    git(this.home, "worktree", "add", "-q", "-b", this.branch, tree);
    this.replies.ask = await this.chat.say("The same in Lagoon, please.", [{ call: "worktree", args: { action: "attach", path: tree } }, says("I have Lagoon's too. Which color?")]);
    this.tree = git(tree, "rev-parse", "--show-toplevel");
    this.replies.blue = await this.chat.say("Green there.", [this.draftTool("new"), says("Green it is.")]);
  }
}

/** One chat, two projects with the same promises, the same branch and the same draft: what happens in one never moves the other. */
export async function twoProjects(t: Target, restart: () => Promise<void>) {
  const home = harbor(join(dirname(t.project), "lagoon")), lagoon = { ...t, project: home };
  await call(t, "POST", "/api/projects", { root: home, name: "Lagoon", origin: "folder" });
  await until("the queue serves Lagoon", () => readFileSync(join(t.agentDir, "sova/merge-served.json"), "utf8").includes(JSON.stringify(home)), 40_000);
  const one = await begin(t, "twin", ["hours", "price"]);
  one.beside = true;
  const two = new Elsewhere(home, one.chat, "twin", one.names);
  await two.listed3();
  await two.written();
  await two.builds();
  assert.deepEqual([two.branch, two.draft, basename(two.tree)], [one.branch, one.draft, "lagoon-twin"]);
  const tab = await Tab.open(t, one.chat.path), [hours, price] = one.names as [string, string], ROWS = { [hours]: "Needs checking", [price]: "Needs checking" };
  const fresh = { dots: "A● P● B○ C○ M○ L○", sentence: "2 promises written.", rows: ROWS, entries: {}, bar: null };
  await one.shows(tab, "before any review, Harbor", fresh);
  await two.shows(tab, "before any review, Lagoon", fresh);
  const heads = await tab.root.locator("section[data-project] > :first-child").allInnerTexts().catch(() => [] as string[]);
  assert.deepEqual(heads.map((h) => h.replace(/\s+/g, " ").trim()).sort(), ["Harbor 1 branch", "Lagoon 1 branch"]);
  assert.doesNotMatch(await text(tab.root), /Also in/, "the same § of another project isn't the same promise");

  const all = ["hours", "price", "A1", "A2", "journey"], rita = await one.worker("Rita", { review: true });
  await one.rest(rita, all);
  await rita.ends();
  const done = { dots: `${START} M○ L○`, rows: { [hours]: "Matches", [price]: "Matches" }, entries: {} };
  await one.shows(tab, "Harbor reviewed", { ...done, sentence: ALL });
  await two.shows(tab, "Lagoon, while Harbor was reviewed", fresh);
  assert.equal(two.of("review").length, 0);
  await one.chat.say("Mark Harbor.", [rv({ op: "write_open", ...one.at }), ...one.notes(one.names), one.done(), says("Harbor is marked done.")]);
  await one.shows(tab, "Harbor marked", { ...done, dots: `${START} M● L○`, chip: "Ready to land" });
  await two.shows(tab, "Lagoon, while Harbor was marked", fresh);
  t.log?.(`  twin, Lagoon's own mark refused: ${await two.refusedMark(/review/i)}`);

  // Lagoon's own: both differ, on a card of its own.
  const finds = await two.allDiffer("Sam", "Tess") as [string, string];
  await two.chat.say("Show me.", [two.asks([{ topic: "Lagoon's hours", promise: hours, finding: finds[0] }, { topic: "Lagoon's price", promise: price, finding: finds[1] }]), rv({ op: "write_open", ...two.at }), ...two.notes(two.names), two.done(), says("In Lagoon 2 differ. They are on the card.")]);
  const OPEN = `Matches · 1 difference open`, marked = { ...done, dots: `${START} M● L○`, chip: "Ready to land" };
  await two.shows(tab, "Lagoon marked, two open", { dots: `${START} M● L○ (D○ F○)`, entries: { "Lagoon's hours": NOT, "Lagoon's price": NOT }, rows: { [hours]: OPEN, [price]: OPEN } });
  await one.shows(tab, "Harbor, with Lagoon's card there", marked);
  await tab.shot("C4-two-projects");
  // What is Lagoon's can't be answered as Harbor's.
  await one.chat.say("al_1: 1a. Go ahead with that.", [two.align(two.decide("q1", "accept"), { op: "status", to: "implementing" }), () => two.recorded("q1"), rv({ op: "write_open", ...two.at }), ...two.notes([hours]), says("Lagoon keeps its hours.")]);
  const answered = { entries: { "Lagoon's hours": RECORDED, "Lagoon's price": NOT }, rows: { [hours]: "Matches", [price]: OPEN } };
  await two.shows(tab, "Lagoon, one answered", answered);
  await one.shows(tab, "Harbor, while Lagoon was answered", marked);
  one.chat.refusals.push(/./);
  const had = one.record().length;
  await one.chat.say("Put it under Harbor too.", [one.asks([{ topic: "Not Harbor's", promise: price, finding: finds[1] }]), says("That one is Lagoon's.")]);
  const last = one.chat.lines().filter((l) => l.message?.toolName === "align").at(-1)!;
  assert.ok(last.message!.isError, "a card for Harbor took Lagoon's difference");
  one.chat.refusals.pop();
  assert.equal(one.record().slice(had).filter((l) => l.kind === "answer" || l.kind === "card").length, 0, "Harbor's record has a card of Lagoon's difference");

  await one.lands(tab);
  const end1 = { dots: `${START} M● L●`, rows: { [hours]: "Landed", [price]: "Landed" }, sentence: OFFICIAL, entries: {} };
  await one.shows(tab, "Harbor landed", end1);
  await two.shows(tab, "Lagoon, while Harbor landed", { ...answered, dots: `${START} M● L○ (D○ F○)` });
  await two.lands(tab);
  const end2 = { dots: `${START} M● L● (D○ F○)`, rows: { [hours]: "Landed", [price]: `Landed · ${LEFT}` }, entries: { "Lagoon's hours": RECORDED, "Lagoon's price": LEFT } };
  await two.shows(tab, "Lagoon landed", end2);
  await one.shows(tab, "Harbor, once Lagoon landed", end1);
  await label(t, one, {});
  await label(lagoon, two, { [price]: 1 });
  await tab.close();
  await new Promise((r) => setTimeout(r, 4_000));
  await restart();
  const again = await Tab.open(t, one.chat.path);
  await one.shows(again, "Harbor, opened again", end1);
  await two.shows(again, "Lagoon, opened again", end2);
  await again.close();
}

/** A later work has the first one's folder and name; then the user answers what the first one left open. */
export async function earlierAnswered(t: Target, restart: () => Promise<void>) {
  const first = await begin(t, "answered-later", ["clock", "stove", "horn"]), [clock, stove, horn] = (await first.allDiffer()) as [string, string, string];
  await first.chat.say("Show me.", [first.asks([{ topic: "The clock", promise: "clock", finding: clock }, { topic: "The stove", promise: "stove", finding: stove }, { topic: "The horn", promise: "horn", finding: horn }]), rv({ op: "write_open" }), ...first.notes(first.names), first.done(), says("3 differ. They are on the card.")]);
  await first.chat.say("al_1: 1a. Go ahead with that.", [first.align(first.decide("q1", "accept"), { op: "status", to: "implementing" }), () => first.recorded("q1"), rv({ op: "write_open" }), ...first.notes(["clock"]), says("The clock stays.")]);
  const tab = await Tab.open(t, first.chat.path);
  await first.shows(tab, "one answered", { entries: { "The clock": RECORDED, "The stove": NOT, "The horn": NOT } });
  await first.lands(tab);
  await first.shows(tab, "the first work, landed", { dots: `${START} M● L● (D○ F○)`, left: "2 not answered. You can still answer them.", entries: { "The clock": RECORDED, "The stove": LEFT, "The horn": LEFT } });
  await label(t, first, { stove: 1, horn: 1 });
  first.remove();
  git(first.root, "branch", "-D", first.branch);

  const next = new Reviewed(first.chat, "answered-later", ["shade"]);
  await next.start();
  await next.writeList();
  await next.written();
  assert.notEqual(next.work, first.work);
  const NONE = { entries: {}, block: null, left: null, needs: [] as string[] };
  /** The earlier work's line, and how far each of its differences is there. */
  const above = async (page: Tab, when: string, fact: string, far: Record<string, string>) => {
    let said = "", closed = "";
    await until(when, async () => {
      const [line, ...rest] = await first.earlier(page);
      assert.equal(rest.length, 0, `${when}: one line`);
      [said, closed] = [line!.words, line!.closed];
      return closed === `Earlier work · Landed · master at # · ${fact}` && Object.entries(far).every(([topic, state]) => said.includes(topic) && said.slice(said.indexOf(topic)).includes(state));
    }).catch(() => assert.deepEqual({ closed, said }, { closed: `Earlier work · Landed · master at # · ${fact}`, far }, when));
    t.log?.(`  the earlier work, ${when}: ${closed}`);
  };
  await next.shows(tab, "the later work has nothing of it", { ...NONE, dots: "A● P● B○ C○ M○ L○", sentence: "1 promise written.", rows: { shade: "Needs checking" } });
  await above(tab, "left open", "Differences: 2 left open", { "The clock": RECORDED, "The stove": LEFT, "The horn": LEFT });
  await tab.shot("C1-earlier-open");
  // Each difference names its promise by the title that work kept, also one the later work doesn't change.
  assert.doesNotMatch((await next.earlier(tab))[0]!.words, /§app\.boat/, "a difference of the earlier work names its promise by its id");

  // The server goes and comes back under the open page, its line opened.
  await new Promise((r) => setTimeout(r, 4_000));
  await restart();
  await until("the page reads again", async () => { await tab.refresh().catch(() => {}); return (await tab.root.getAttribute("data-spec-session-state")) === "ok"; }, 60_000);
  assert.equal(await tab.root.locator(".spec-steps[data-earlier] .spec-steps-head").getAttribute("aria-expanded"), "true", "the earlier line was folded by the restart");
  await above(tab, "after the server came back", "Differences: 2 left open", { "The clock": RECORDED, "The stove": LEFT, "The horn": LEFT });

  // One answered alone waits; once every question has its answer, the card needs no other word.
  await first.chat.say("al_1: 2a.", [first.align(first.decide("q2", "accept")), says("Noted. The horn is still open.")]);
  await above(tab, "one answered, not released", "Differences: 1 left open", { "The stove": `Answered: ${KEEP} · waiting for your go-ahead`, "The horn": LEFT });
  await next.shows(tab, "the later work, while the earlier one is answered", { ...NONE, dots: "A● P● B○ C○ M○ L○", rows: { shade: "Needs checking" } });
  await first.chat.say("And 3b.", [first.align(first.decide("q3", "change")), says("That was the last one. I go on with both.")]);
  await above(tab, "every one answered", "Fixes: 1 to be changed", { "The stove": "Accepted, not on the promise yet", "The horn": "To be changed" });
  // The decision goes on the promise in the later draft: there is no other.
  await next.chat.say("And write it down.", [() => first.recorded("q2"), next.says_("horn", "agreed"), says("The stove's answer is on its promise.")]);
  await above(tab, "on the promise's record", "Fixes: 1 to be changed", { "The stove": "Accepted, not landed yet", "The horn": "To be changed" });
  await next.builds();
  const cleo = await next.worker("Cleo", { sends: [() => first.align({ op: "fix", q: "q3", step: "sent", worker: next.last })] });
  await above(tab, "with Cleo", "Fixes: 1 being changed", { "The horn": "Being changed · Cleo" });
  await cleo.more([next.numbers("horn"), rv({ op: "result", results: [{ id: pid("horn"), result: "met", fixes: horn }] })]);
  await above(tab, "changed", "Fixes: 1 not reviewed again yet", { "The horn": "Changed, not reviewed again yet" });
  await cleo.ends();
  const tess = await next.worker("Tess", { review: true });
  await next.rest(tess, ["shade", "stove", "horn", "A1", "journey"], { horn: { settled: [horn] } });
  await tess.ends();
  await above(tab, "settled by the later work's review", "Fixes: 1 changed and reviewed again", { "The clock": RECORDED, "The stove": "Accepted, not landed yet", "The horn": `${RIGHT}, not landed yet` });
  await next.shows(tab, "the later work has none of its own", { ...NONE, dots: `${START} M○ L○` });
  await label(t, first, { stove: 1, horn: 1 });
  await next.chat.say("Mark it.", [rv({ op: "write_open" }), ...next.notes(["shade", "stove", "horn"]), next.done(), says("Done.")]);
  await next.lands(tab);
  const last = await next.shows(tab, "the later work, landed", { ...NONE, dots: `${START} M● L●`, chip: "Landed" });
  await label(t, first, {});
  const END = { "The clock": RECORDED, "The stove": RECORDED, "The horn": RIGHT };
  await above(tab, "at the end", "Fixes: 1 changed and reviewed again", END);
  await tab.shot("C2-earlier-settled");
  await tab.close();
  await next.again(last, restart, (page) => above(page, "opened again after a restart", "Fixes: 1 changed and reviewed again", END));
}

/** Small work in the project's own folder, made official by the draft tool's own landing. */
export async function onMaster(t: Target, restart: () => Promise<void>) {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "on-master", ["route", "bell"]);
  work.tree = t.project;
  work.draft = "on-master";
  work.replies.ask = await chat.say("The route and the bell in numbers too.", [says("Right here. Blue?")]);
  work.replies.blue = await chat.say("Blue.", [work.draftTool("new"), says("The draft is open.")]);
  await work.writeList();
  await work.written();
  await work.builds();
  const rita = await work.worker("Rita", { review: true });
  await work.rest(rita, ["route", "bell", "A1", "A2", "journey"]);
  await rita.ends();
  const tab = await Tab.open(t, chat.path);
  await work.shows(tab, "reviewed", { dots: `${START} M○ L○`, sentence: ALL, rows: { route: "Matches", bell: "Matches" }, chip: "" });
  const commit = (message: string) => `git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m '${message}'`;
  await chat.say("Make it official.", [...work.notes(work.names), bash(`cd ${JSON.stringify(t.project)} && node "$SOVA_SPEC_CORE/sova-spec-draft.mjs" land --commit HEAD --by user --verification 'Reviewed.' --root . --write --draft ${work.draft} && git add .sova/spec && ${commit("Spec: what was agreed")}`), says("It is official.")]);
  const LANDED = { dots: `${START} L●`, sentence: OFFICIAL, rows: { route: "Landed", bell: "Landed" }, bar: null, block: null, chip: "" };
  await work.shows(tab, "official by its own landing", LANDED);
  const clean = async (when: string) => assert.doesNotMatch(await text(tab.root), /Draft conflict|review again|Already current|since its check/i, when);
  await clean("official");
  // What its row and its end check say opened, now and after later work: what it landed with.
  const inside = async () => {
    const row = tab.row("route"), head = row.locator("button[aria-expanded]").first();
    if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    await row.locator("[data-sign-off]").first().waitFor();
    const said = { row: await text(row), check: await text(await tab.unfold("check")) };
    await tab.shot("C6-on-master-opened");
    // Folded again: opened, a row may say that its draft is already current.
    await head.click();
    return said;
  };
  const before = await inside();
  assert.match(before.row, /Matches/);
  assert.match(before.check, /2 promises match the code.*The whole journey: Matches/);
  chat.refusals.push(/Nothing was marked|tracks no worktrees/);
  await chat.say("Mark it.", [{ call: "worktree", args: { action: "done" } }, says("There is nothing to mark here.")]);
  await work.shows(tab, "the mark refused", LANDED);
  await chat.say("One more thing there.", [bash(`cd ${JSON.stringify(t.project)} && echo 'export const v = 9;' > src/route.ts && git add src && ${commit("Later work")}`), says("Done.")]);
  await tab.refresh();
  await work.shows(tab, "after later work on the same code", LANDED);
  assert.deepEqual(await inside(), before, "later work changed what is said inside");
  await clean("after later work");
  await label(t, work, {});
  await tab.shot("C3-on-master");
  const last = await work.shows(tab, "at the end", LANDED);
  await tab.close();
  await work.again(last, restart);
}

/** The other side: what is put on the default branch by hand, with no receipt of a landing, certifies nothing. */
export async function byHand(t: Target) {
  const commit = (message: string) => `git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m '${message}'`, step = (command: string): Step => bash(`cd ${JSON.stringify(t.project)} && ${command}`);
  const copies = (work: Reviewed) => `cp ${JSON.stringify(join(work.dir, "spec/claims/app"))}/boat.* .sova/spec/claims/app/ && git add .sova/spec && ${commit("The words, by hand")}`;
  const nothing = (got: { rows: Record<string, string>; sentence: string }, when: string) => { assert.doesNotMatch(JSON.stringify(got.rows), /Landed/, `${when}: a row reads Landed`); assert.doesNotMatch(got.sentence, /official|[Ll]anded/, when); };
  // In the project's own folder.
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), here = new Reviewed(chat, "by-hand-here", ["ferry"]);
  here.tree = t.project;
  here.draft = "by-hand";
  here.replies.ask = await chat.say("The ferry in numbers too.", [says("Right here. Blue?")]);
  here.replies.blue = await chat.say("Blue.", [here.draftTool("new"), says("The draft is open.")]);
  await here.writeList();
  await here.written();
  await here.builds();
  const uma = await here.worker("Uma", { review: true });
  await here.rest(uma, ["ferry", "A1", "journey"]);
  await uma.ends();
  const first = await Tab.open(t, chat.path);
  await here.shows(first, "reviewed in the project's own folder", { dots: `${START} M○ L○` });
  await chat.say("Put the words in the spec.", [step(copies(here)), says("They are there.")]);
  await first.refresh();
  nothing(await here.shows(first, "the words copied by hand", { dots: `${START} M○ L○` }), "by hand, in place");
  await first.close();

  // On a branch: the merge itself is seen, and its step says so; no promise is landed by it.
  const work = await begin(t, "by-hand", ["canoe"]), sam = await work.worker("Sam", { review: true });
  await work.rest(sam, ["canoe", "A1", "journey"]);
  await sam.ends();
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "reviewed", { dots: `${START} M○ L○` });
  await work.chat.say("Put it on master.", [step(`git -c user.name=Fixture -c user.email=fixture@example.invalid merge -q --no-ff -m 'By hand' ${work.branch} && ${copies(work)}`), says("It is there.")]);
  await tab.refresh();
  nothing(await work.shows(tab, "merged by hand", {}), "merged by hand");
  await tab.close();
}
