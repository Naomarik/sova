// The job of a review team: 24 promises in four areas, split among eight groups, with an area too large for one reviewer, a
// reviewer that stops halfway, two promises that contradict each other across groups and an agreed line in no promise.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PlanGroup } from "../shared/spec-ledger";
import { label } from "./session-spec-review-jobs.test.helper";
import { type Now, Reviewed, reviewed, rv, type Says } from "./session-spec-review-work.test.helper";
import { agreedOf, bash, git, LiveChat, pid, plain, says, Tab, type Target, text, until } from "./session-spec-run.test.helper";
import type { Step } from "./session-spec-model.test.helper";
import { crossing } from "./spec-work/division";

const NAMES = "swell depth speed price heat light route fare hours guests gear sound shade chart delay radio berth meal stove bell horn winch ferry clock".split(" ");
/** The two that can't both hold: in different areas, and the one depends on the other. */
const ONE = "swell", OTHER = "route", UNCOVERED = "A20", CANT = "clock";
const say = (tag: string, words: string) => `${words} ${tag}`;

/** A review team's work: its members are briefed by their coordinator, which the chat steers. */
export class Team extends Reviewed {
  private turns = 0;
  /** The ag_NN of a member, from what the team's creation answered. */
  member(role: string): string {
    const walk = (v: unknown): string | undefined => {
      if (!v || typeof v !== "object") return undefined;
      const o = v as Record<string, unknown>, id = [o.workerId, o.id].find((x) => typeof x === "string" && /^ag_\d+$/.test(x));
      return o.role === role && id ? (id as string) : Object.values(o).map(walk).find(Boolean);
    };
    const id = walk(this.chat.results("team_ops").at(-1)?.details);
    assert.ok(id, `no member ${role} in what the team's creation answered`);
    return id;
  }
  /** The coordinator does this, in a turn of its own, at the chat's word. */
  async coordinator(...steps: Step[]) {
    const key = `${this.name}-lead-${++this.turns}`, words = `The coordinator has done part ${this.turns}.`;
    await this.chat.t.model.script(key, [...steps, says(words)]);
    await this.chat.say(`Tell the coordinator, ${this.turns}.`, [{ call: "agent_ops", args: { op: "steer", id: this.member("coordinator"), message: say(`[[run ${key}]]`, "Go on.") } }, says(`Told, ${this.turns}.`)]);
    // Its last words are in the next request that carries its conversation, or its last call was answered: the record tells which.
    await until(`the coordinator's part ${this.turns}`, async () => (await this.chat.t.model.state(`[[run ${key}]]`)).has > steps.length, 60_000);
  }
  /** The promises, each depending on the one before it in its area of six, and the areas' first ones on each other. */
  async linked() {
    const { names } = this, links = Object.fromEntries(names.map((n, i) => [pid(n), [...(i % 6 ? [pid(names[i - 1]!)] : []), ...(i % 6 === 0 && names[i + 6] ? [pid(names[i + 6]!)] : [])]]));
    await this.chat.say("Write the promises.", [...names.map((n) => this.edit(plain(n), agreedOf(n))),
      bash(`node -e ${JSON.stringify(`const f=${JSON.stringify(join(this.dir, "spec/claims/app/boat.json"))},r=JSON.parse(require("fs").readFileSync(f,"utf8")),l=${JSON.stringify(links)};for(const k in l)r[k].requires=l[k];require("fs").writeFileSync(f,JSON.stringify(r,null,2)+"\\n")`)}`),
      this.draftTool("first-wording"), says(`Written, all ${names.length}.`)]);
  }
  team(roles: string[]): Step { return { call: "team_ops", args: { op: "create", name: "Harbor review", objective: "Review the finished work.", review: this.draft, members: [...roles.map((role) => ({ role, cwd: this.tree })), { role: "last reviewer", last: true, cwd: this.tree }] } }; }
  brief(role: string, tag: string): Step { return { call: "team_steer", args: { to: role, message: say(tag, "Take your work from Sova. The page runs from the project's folder.") } }; }
  /** The group each reviewer has now, by the newest assignment made out to it. */
  given(): { seq: number; to: string; role: string; subjects: string[]; open: boolean }[] {
    const gone = new Set(this.of("release").map((r) => r.assign)), begins = new Map(this.of("begin").map((b) => [b.seq, b]));
    const done = new Set(this.of("review").map((r) => begins.get(r.begin)!).map((b) => `${b.assign} ${b.subject}`));
    return this.of("assign").map((a) => ({ seq: a.seq, to: a.to, role: a.by.name ?? "", subjects: a.subjects, open: !gone.has(a.seq) && a.subjects.some((s) => !done.has(`${a.seq} ${s}`)) }));
  }
  get groups(): PlanGroup[] { return this.of("plan").at(-1)!.groups; }
}

export async function large(t: Target, restart: () => Promise<void>) {
  // A difference in no promise is kept on the area's heading, which lands like any record: with a label, as real ones have.
  const records = join(t.project, ".sova/spec/claims/app/boat.json"), all_ = JSON.parse(readFileSync(records, "utf8")) as Record<string, object>;
  writeFileSync(records, `${JSON.stringify({ ...all_, "§app/boat": { ...all_["§app/boat"], authority: "accepted" } }, null, 2)}\n`);
  git(t.project, "commit", "-q", "-am", "The heading's label");
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Team(chat, "large", NAMES, [...NAMES.slice(0, 19).map((n) => `the ${n} is in numbers too`), "a page can be printed"]);
  await work.listed3();
  await work.linked();
  await work.builds();
  await work.recorded_("Ann", NAMES.map((id) => ({ id, result: "met" as const })));
  const tab = await Tab.open(t, chat.path), all = NAMES.length + 20 + 1;

  // The division: every promise and line in one place, and the same when asked twice.
  await chat.say("Divide the review.", [rv({ op: "plan" }), rv({ op: "plan" }), says("Divided.")]);
  assert.equal(work.of("plan").length, 1, "the same draft was divided twice");
  const proposed = work.groups;
  assert.deepEqual(proposed.flatMap((g) => g.promises).sort(), NAMES.map(pid).sort(), "every promise has one place");
  assert.ok(proposed.length > 1 && proposed.every((g) => g.promises.length <= 10), `${proposed.length} groups`);
  await work.refusedMark(/coordinator hasn't settled the division/);

  const roles = [1, 2, 3, 4, 5, 6, 7].map((n) => `reviewer ${n}`);
  await chat.say("Have a team review it.", [work.team(roles), says("A team is at it.")]);
  // Two that aren't a division: a promise moved to two places, and one nobody knows. Nothing is saved.
  const p = (g: number) => proposed[g]!.promises, half = (g: number) => p(g).slice(Math.ceil(p(g).length / 2));
  await work.coordinator(rv({ op: "status" }), rv({ op: "settle", move: [{ ids: [p(0)[0]!], to: "g2" }, { ids: [p(0)[0]!], to: "g3" }] }), rv({ op: "settle", move: [{ ids: [pid("nowhere")], to: "g2" }] }));
  assert.ok(!work.of("plan").some((x) => x.settled), "a promise in two groups was settled");
  await work.coordinator(rv({ op: "settle", tooLarge: [{ group: proposed[0]!.g, why: "Six pages that lean on each other" }], move: [...proposed.map((g, i) => ({ ids: half(i), to: `half ${i + 1}` })), ...proposed.flatMap((g, i) => [[p(i).filter((x) => !half(i).includes(x)), g.g], [half(i), `half ${i + 1}`]] as [string[], string][]).map(([has, to]) => ({ ids: NAMES.slice(0, 19).flatMap((n, k) => (has.includes(pid(n)) ? [`A${k + 1}`] : [])), to })).filter((m) => m.ids.length), { ids: [UNCOVERED], to: "last" }] }));
  await until("the division is settled", () => work.of("plan").some((x) => x.settled));
  const plan = work.of("plan").at(-1)!, groups = plan.groups, area = groups.filter((g) => g.area && g.area === groups[0]!.area);
  assert.equal(groups.length, proposed.length * 2);
  assert.equal(area.length, 2, "the large area has two groups");
  assert.deepEqual([...groups.flatMap((g) => g.lines), ...plan.last.lines].sort(), Array.from({ length: 20 }, (_, i) => `A${i + 1}`).sort(), "every agreed line has one place");
  assert.ok(plan.last.lines.includes(UNCOVERED));
  const refusal = await work.refusedMark(/more/);
  assert.equal(new Set(refusal.match(/§app\.boat\/\w+|\bA\d+\b/g)).size, 10, `ten names and how many more: ${refusal}`);

  // Seven come for work: six get some.
  const scripts = await Promise.all(roles.map((_, i) => work.plays(`large-r${i + 1}`, [rv({ op: "take" })])));
  await work.coordinator(...roles.slice(0, 6).map((r, i) => work.brief(r, scripts[i]!.tag)));
  await until("six have work", () => work.given().filter((a) => a.open).length === 6, 60_000);
  const nothing = (await t.model.state("[[run large-r7]]")).has;
  await work.coordinator(work.brief(roles[6]!, scripts[6]!.tag));
  await until("the seventh asked", async () => (await t.model.state("[[run large-r7]]")).has > nothing + 1);
  assert.equal(work.of("assign").length, 6, "a seventh reviewer got work while six are at it");
  // The last part isn't given before every group has its results.
  const last = await work.plays("large-last", [rv({ op: "take" })]);
  await work.coordinator(work.brief("last reviewer", last.tag));
  await until("the last reviewer asked", async () => (await t.model.state("[[run large-last]]")).has > 1);
  assert.equal(work.of("assign").length, 6, "the last part was given too early");
  const check = await work.unfold(tab);
  await until("the groups are on the page", async () => (await check.locator("[data-group]").count()) === groups.length);
  const lines = await check.locator("[data-group]").allInnerTexts(), flat = lines.map((l) => l.replace(/\s+/g, " "));
  assert.ok(flat.some((l) => /Large area, 2 reviewers/.test(l)) && flat.some((l) => /Flagged as too large: Six pages that lean on each other/.test(l)), flat.join("\n"));
  assert.equal(flat.filter((l) => /waiting for a reviewer/i.test(l)).length, groups.length - 6, flat.join("\n"));
  await tab.shot("70-large-groups");

  // Everyone reports what it was given, but the second, which stops after one of its promises.
  const order = work.given(), scriptOf = (a: { role: string }) => { const at = roles.indexOf(a.role); assert.ok(at >= 0, `work was given to ${a.role}`); return scripts[at]!; };
  const results = (subjects: string[]): Step[] => subjects.flatMap((s) => reviewed(s, s === pid(CANT) ? ({ result: "unchecked", why: "The clock needs a network.", tried: [{ how: "ran", what: "the page, with no network" }] } satisfies Says) : {}));
  const stops = order[1]!, stopped = stops.subjects, mine = scriptOf(stops);
  await work.saved(1, () => mine.more([...results([stopped[0]!]), rv({ op: "begin", id: stopped[1]! })]));
  // Its last words; and when something wakes it later, it sends what it had begun.
  await mine.end("I have to stop here.", [...results([stopped[1]!]).slice(1), says("Sent late.")]);
  for (const [i, a] of order.entries()) if (i !== 1) await work.saved(a.subjects.length, () => scriptOf(a).more(results(a.subjects)));
  assert.ok(work.given().filter((a) => a.open).length <= 6);
  // The one that stopped is there and has no turn; it has its work until that is taken back.
  let its = "";
  await until("the one that stopped halfway is between turns", async () => /1 reviewed · .*between turns/.test(its = (await check.locator("[data-group]").allInnerTexts()).map((l) => l.replace(/\s+/g, " ")).filter((l) => l.includes(stops.role)).join(" | ")))
    .catch((e: Error) => assert.fail(`${e.message}: ${its}`));
  await work.coordinator(rv({ op: "release", reviewer: work.member(stops.role) }));
  await until("its rest is free", () => work.of("release").some((r) => r.assign === stops.seq));
  assert.equal(work.of("review").filter((r) => r.by.session === stops.to).length, 1, "what it had reviewed stays");
  const had = work.of("review").length, no = (await t.model.state("Nothing was saved")).has;
  await work.coordinator({ call: "team_steer", args: { to: stops.role, message: "Are you done?" } });
  await until("the late report is refused", async () => (await t.model.state("Nothing was saved")).has > no);
  assert.equal(work.of("review").length, had, "a report for work that was taken back was saved");
  // The rest: one that is done takes a second group, the seventh its first, and one of them what was left.
  const free = [scripts[6]!, ...order.filter((a) => a !== stops).map(scriptOf)];
  for (let i = 0, n = 6; i < 8 && work.given().length < groups.length + 1; i++) {
    const s = free[i % free.length]!;
    await s.more([rv({ op: "take" })]);
    await until("another part is given", () => work.given().length > n, 15_000);
    const got = work.given().at(-1)!;
    n = work.given().length;
    await work.saved(got.subjects.length, () => s.more(results(got.subjects)));
  }
  const begun = new Map(work.of("begin").map((b) => [b.seq, b.subject])), seen = work.of("review").map((r) => begun.get(r.begin)!);
  assert.equal(new Set(seen).size, seen.length, "something was reviewed twice");
  const cross = crossing(plan.links, groups), ids = cross.map((l) => `L${plan.links.findIndex(([a, b]) => a === l[0] && b === l[1]) + 1}`);
  await work.shows(tab, "every group is done", { bar: `Review progress: ${seen.length} of ${all} reviewed`, needs: [] });

  // The last reviewer: a line in no promise, the links, two promises that can't both hold, and the journey.
  await last.more([rv({ op: "take" })]);
  await until("the last part is given", () => work.of("assign").at(-1)!.job.why === "last");
  await work.saved(2, () => last.more([...reviewed(UNCOVERED, { found: [{ line: UNCOVERED, what: "a page can be printed" }] }),
    ...reviewed("journey", { result: "differs", links: ids, found: [{ about: pid(ONE), with: pid(OTHER), what: "both can't hold: the one says words, the other numbers alone" }], tried: [{ how: "ran", what: "the page from end to end" }] })]));
  await last.end("The last part is done.");
  const [clash] = work.found("journey") as [string], [print] = work.found(UNCOVERED) as [string];
  await work.shows(tab, "all of it", { bar: null, sentence: "Reviewed. 2 differences from what you agreed are open. 1 couldn't be checked.", needs: [] });
  const opened = await text(check);
  assert.match(opened, new RegExp(`${cross.length} of ${cross.length} links between groups checked`));
  assert.match(opened, new RegExp(`${UNCOVERED}: Differs`));
  assert.match(opened, /The whole journey: Differs/);
  const rows = (await work.now(tab)).rows;
  assert.deepEqual([rows[ONE], rows[OTHER], rows[CANT]], ["Matches · 1 difference open", "Matches", "Couldn't check"], "the difference is open on one of the two, and nothing was made of what couldn't be checked");

  // A summary that says something else opens as written, and no count is taken from it.
  writeFileSync(join(work.dir, "reports/check.md"), "# Summary\n\nMatches 999 of 24. Nothing differs.\n");
  await tab.refresh();
  await check.getByRole("button", { name: "Read Summary" }).click();
  await until("the summary is read", async () => /Matches 999 of 24/.test(await text(check)));
  await work.shows(tab, "beside a wrong summary", { sentence: "Reviewed. 2 differences from what you agreed are open. 1 couldn't be checked." });
  await tab.shot("71-large-reviewed");

  // A new commit that touches no promise's code: only what couldn't be checked is owed again, and the journey with it.
  await chat.say("One more thing.", [bash(`cd ${JSON.stringify(work.tree)} && echo more > note.txt && git add note.txt && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m 'A note'`), rv({ op: "again" }), says("Committed.")]);
  await work.shows(tab, "after a commit", { rows: { ...rows, [CANT]: "Needs checking" } });
  const owed = await work.refusedMark(new RegExp(CANT));
  assert.doesNotMatch(owed, new RegExp(`§app\\.boat/(?!${CANT})`), "something else is asked again for a commit alone");
  const rest = await work.worker("Zoe", { review: true });
  await work.rest(rest, [CANT, "journey"], { journey: { result: "differs", still: [clash], links: ids } });
  await rest.ends();
  const heading = "§app/boat";
  await chat.say("Show me and mark it.", [work.asks([{ topic: "Words or numbers", promise: ONE, finding: clash }, { topic: "Printing", promise: heading, finding: print }]), rv({ op: "write_open" }), ...work.notes(NAMES), work.draftTool("evidence", "--id", heading, "--by", "the chat", "--verification", "One thing agreed is in no promise.", "--note"), work.done(), says("2 differ. They are on the card.")]);
  await work.shows(tab, "marked", { chip: "Ready to land", needs: [], block: "2 differences from what you agreed · optional", entries: { "Words or numbers": "Not answered", Printing: "Not answered" } });
  const phone = await Tab.open(t, chat.path, { width: 390 });
  await phone.shot("72-large-390");
  assert.ok(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "nothing scrolls sideways");
  await phone.close();
  await work.lands(tab);
  const landed: Now = await work.shows(tab, "landed", { chip: "Landed", needs: [], entries: { "Words or numbers": "Left open", Printing: "Left open" }, sentence: "Landed. The promises are official. 2 differences from what you agreed are still open, and their promises say so." });
  // Kept on the area's heading, where no promise covers it.
  await label(t, work, { [heading]: 1, [ONE]: 1 }, [heading, ONE, OTHER]);
  await tab.close();
  await work.again(landed, restart);
}

/** Two promises of different groups that can't both hold: found by the last reviewer, one of them changed, and only what that
 * touches is asked for again. Nothing lands. */
export async function contradiction(t: Target) {
  const names = NAMES.slice(0, 12), chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Team(chat, "contradiction", names, [`the ${ONE} is in numbers too`, `the ${OTHER} is in numbers too`]);
  await work.listed3();
  await work.linked();
  await work.builds();
  await chat.say("Divide the review.", [rv({ op: "plan" }), says("Divided.")]);
  const plan = work.of("plan").at(-1)!, cross = crossing(plan.links, plan.groups), roles = ["reviewer 1", "reviewer 2"];
  assert.deepEqual([plan.groups.length, cross], [2, [[pid(ONE), pid(OTHER)]]], "two groups, and one dependency between them");
  await chat.say("Have a team review it.", [work.team(roles), says("A team is at it.")]);
  await work.coordinator(rv({ op: "settle" }));
  const scripts = await Promise.all(["one", "two", "last"].map((n) => work.plays(`contradiction-${n}`, [rv({ op: "take" })])));
  await work.coordinator(...roles.map((r, i) => work.brief(r, scripts[i]!.tag)));
  await until("both have work", () => work.given().length === 2, 60_000);
  for (const a of work.given()) { const s = scripts[roles.indexOf(a.role)]!; await work.saved(a.subjects.length, () => s.more(a.subjects.flatMap((x) => reviewed(x)))); await s.end("My group is done."); }
  await work.coordinator(work.brief("last reviewer", scripts[2]!.tag));
  await until("the last part is given", () => work.of("assign").at(-1)!.job.why === "last", 60_000);
  const link = `L${plan.links.findIndex(([a]) => a === pid(ONE)) + 1}`;
  await work.saved(work.of("assign").at(-1)!.subjects.length, () => scripts[2]!.more(work.of("assign").at(-1)!.subjects.flatMap((x) => reviewed(x, x === "journey" ? { result: "differs", links: [link], found: [{ about: pid(ONE), with: pid(OTHER), what: "both can't hold" }] } : {}))));
  await scripts[2]!.end("The last part is done.");
  const [clash] = work.found("journey") as [string], tab = await Tab.open(t, chat.path);
  // Said of both, open on one.
  const found = work.of("review").flatMap((r) => r.found).find((f) => f.id === clash)!;
  assert.deepEqual([found.about, found.with, found.home], [pid(ONE), pid(OTHER), pid(ONE)]);
  const seen = await work.shows(tab, "found across the groups", { sentence: "Reviewed. 1 difference from what you agreed is open.", needs: [] });
  assert.deepEqual([seen.rows[ONE], seen.rows[OTHER]], ["Matches · 1 difference open", "Matches"]);
  await chat.say("Show me.", [work.asks([{ topic: "Which of the two", promise: ONE, finding: clash }]), rv({ op: "write_open" }), ...work.notes(names), work.done(), says("1 differs. It is on the card.")]);
  await chat.say("al_1: 1b.", [work.align(work.decide("q1", "change"), { op: "status", to: "implementing" }), says("I have the other one changed.")]);
  const cleo = await work.worker("Cleo", { sends: [() => work.align({ op: "fix", q: "q1", step: "sent", worker: work.last })] });
  await work.fixes(cleo, OTHER, clash);
  await cleo.ends();
  await chat.say("And its words.", [work.edit(agreedOf(OTHER), `${agreedOf(OTHER)} The words lead.`), rv({ op: "again" }), says("Someone else looks.")]);
  const zoe = await work.worker("Zoe", { review: true });
  const asked = work.of("again").at(-1)!.subjects;
  assert.ok(asked.includes(pid(OTHER)), `asked again: ${asked.join(", ")}`);
  assert.deepEqual(asked.filter((s) => ![pid(ONE), pid(OTHER), "journey"].includes(s)), [], "something the change doesn't touch is asked for again");
  // It is shown on the promise that was changed, too: who reviews that one says that it is settled.
  await work.rest(zoe, [OTHER, "journey"], { [OTHER]: { settled: [clash] }, journey: { links: [link] } });
  await zoe.ends();
  await work.shows(tab, "both can hold now", { entries: { "Which of the two": "Changed and reviewed again" }, sentence: "Reviewed. Nothing is left open. 1 changed and reviewed again.", needs: [] });
  await tab.shot("73-contradiction");
  await tab.close();
}
