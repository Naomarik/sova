// The acts of the Spec tab's full run and what the tab must say after each (session-spec-run.test.helper.ts has the
// chat, the work and the page). A tab stays open while the work goes on and is never refreshed by hand.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { WebSocket } from "ws";
import { authCookieName } from "./auth";
import type { Step } from "./session-spec-model.test.helper";
import { agreedOf, bash, builtOf, call, git, landing, LiveChat, nothingPrivate, pid, plain, says, SECRET_PATH, Tab, type Target, text, until, Work } from "./session-spec-run.test.helper";
import { full, type Now, Reviewed, reviewed, rv } from "./session-spec-review-work.test.helper";

const CARD = /3 places where this work differs/;
/** What a later visit needs, after the server was started again. */
export interface Landed { path: string; tree: string; branch: string; commit: string; /** Its dots, as read before the worktree went. */ dots?: string[] }
/** The same, for a work that is read whole. */
export interface Whole { work: Reviewed; last: Now; commit: string }
/** What Sova's records hold of the drafts of one name: each work's own. */
const keptOf = (t: Target, draft: string) => { const dir = `${t.agentDir}/sova/spec-work`; return readdirSync(dir).filter((f) => f.endsWith(".jsonl")).flatMap((f) => {
  const [head, ...lines] = readFileSync(`${dir}/${f}`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { draft?: string; kind?: string; list?: { text: string }; rows?: { id: string }[] });
  return head!.draft === draft ? lines.filter((l) => l.kind === "snapshot") : [];
}); };

/** The block's chip comes to say what the sentence says. */
async function chipSays(tab: Tab, want: RegExp, when: string) {
  const from = Date.now(), words: string[] = [], now = async () => (await tab.root.locator("[data-work]").allInnerTexts()).join("|").trim() || "none";
  await until(`the chip ${when}: ${want}`, async () => { const w = await now(); if (w !== words.at(-1)) words.push(w); return want.test(w); }, 45_000).catch((e: Error) => { throw new Error(`${e.message}: ${words.join(" → ")}`); });
  tab.t.log?.(`  chip ${when}: ${words.join(" → ")} in ${Date.now() - from} ms`);
}

/** Each of these promises' state, and nowhere that a decision is wanted: a review said that they differ, and the user may leave that. */
async function onlyOptional(tab: Tab, names: string[], state: string, when: string) {
  const states = () => Promise.all(names.map((n) => text(tab.row(n).locator(".spec-state:not([data-fact])"))));
  await until(`${names.join(", ")} ${when}: ${state}`, async () => (await states()).every((s) => s === state)).catch(async () => assert.deepEqual(await states(), names.map(() => state), when));
  assert.equal(await tab.root.locator(".spec-needs li").count(), 0, `${when}: a difference never needs the reader`);
  assert.doesNotMatch(await text(tab.root), /decisions? needed|needs? a decision/i, when);
}

/** The whole way of one piece of work, from the list to the landing, with the tab open. */
export async function wholeWay(t: Target): Promise<Whole> {
  const did = (what: string) => t.log?.(what);
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "boat-rules", ["deck", "crew", "fuel"]);
  work.list = (needs?: string) => Work.prototype.list.call(work, needs);
  await work.start();

  // ---- 1. the list, with a replaced line and one thing left to ask
  await work.writeList("which name goes first? The one in /home/zoe/boats/crew.md?");
  const tab = await Tab.open(t, chat.path);
  await tab.sentenceIs("What you agreed is written: 3 lines. No promise is written yet.");
  const waiting = tab.need("What you agreed has a line waiting for you");
  assert.match(await text(waiting), /which name goes first\? The one in \[private\]\? Answer in Chat$/);
  assert.equal(await tab.meta("agreed"), "3 lines · 1 replaced");
  const list = tab.section("agreed");
  await until("the list opens by itself", async () => (await list.locator("[data-line]").count()) === 4);
  assert.deepEqual(await list.locator("[data-line]").evaluateAll((els) => els.map((e) => [e.getAttribute("data-line"), e.hasAttribute("data-replaced"), !!e.querySelector("button")])),
    [["A1", false, true], ["A2", false, true], ["A3", true, true], ["A4", false, true]]);
  assert.match(await text(list.locator('[data-line="A1"]')), /You said .*"Show the deck plan" from \[private\], as in chat \[private\]\./);
  assert.match(await text(list.locator('[data-line="A2"]')), /You accepted .*every heading is blue\./);
  assert.match(await text(list.locator('[data-line="A3"]')), /You said · [0-9a-f]{8} · Replaced "list the crew" with full names/);
  await tab.lands(list.locator('[data-line="A1"] button'), /Boats need better rules/);
  await tab.lands(list.locator('[data-line="A4"] button'), /Blue headings, and first names only/);
  await waiting.getByRole("button").click();
  await until("the cursor is in the message box", () => tab.page.evaluate(() => /textarea|input/i.test(document.activeElement?.tagName ?? "") || (document.activeElement as HTMLElement)?.isContentEditable));
  await nothingPrivate(chat);
  await tab.shot("01-list");
  did("1 the list, its replies and what waits");

  // ---- 2. the promises, then one reworded; the question is settled
  await work.promises();
  await tab.sentenceIs("3 promises written.");
  await work.writeList();
  await until("nothing waits any more", async () => !(await waiting.count()));
  assert.match(await text(tab.row("crew")), /Reworded since first written/);
  assert.doesNotMatch(await text(tab.row("deck")), /first written|first wording/);
  await tab.row("crew").locator(".spec-toggle").click();
  const views = tab.row("crew").getByRole("button", { name: /^(Since First Written|Since the Draft Began|As It Is Now|Changes|Before|After)$/ });
  await until("the three views", async () => (await views.allInnerTexts()).join("|") === "Since First Written|Since the Draft Began|As It Is Now");
  const words = tab.row("crew").locator(".spec-words").first();
  assert.match(await text(words.locator("ins").first()), /the captain first/);
  await views.nth(2).click();
  assert.equal(await words.locator("ins, del").count(), 0, "as it is now has no marks");
  await tab.row("crew").locator(".spec-toggle").click();
  await tab.shot("02-promises");
  did("2 the promises, and how the wording moved");

  // ---- 3. two workers, the division, a promise nobody can take, their results and reports
  const result = (n: string, said: "met" | "partly", question?: string) => rv({ op: "result", results: [{ id: pid(n), result: said }, ...(question ? [{ id: "A4", result: "stopped" as const, question }] : [])] });
  await t.model.script("deck", [{ hold: "build", then: work.code(["deck"], "Deck plan") }, work.report("Deck builder", "deck", "yes"), result("deck", "met"), says("Built the deck plan.")]);
  await t.model.script("crew", [{ hold: "build", then: work.code(["crew"], "Crew list") }, work.report("Crew builder", "crew", "yes, but with full names"), result("crew", "partly", `The crew table in ${SECRET_PATH} has no first names. What goes there?`), says("Stopped: A4\nThat table has no first names.")]);
  await chat.say("Build it.", [work.division({ deck: "Deck builder (all)", crew: "Crew builder (all)", fuel: "see below" }), rv({ op: "nobody", id: pid("fuel"), why: `no one knows the price table in ${SECRET_PATH}` }),
    { call: "agent_ops", args: { op: "spawn", agents: [{ name: "Deck builder", prompt: "Build §app.boat/deck. [[run deck]]", cwd: work.tree }, { name: "Crew builder", prompt: "Build §app.boat/crew. [[run crew]]", cwd: work.tree }] } }, says("Two builders are at it.")]);
  await until("2 workers running", async () => (await text(tab.root.locator(".spec-live"))) === "2 workers running");
  const nobody = tab.need("Nobody can take Fuel is counted in the price");
  await until("nobody can take one", async () => !!(await nobody.count()));
  assert.match(await text(nobody), /no one knows the price table in \[private\] Answer in Chat$/);
  assert.match(await text(tab.row("fuel")), /Nobody can take it/);
  await t.model.go("build");
  await tab.sentenceIs("3 promises, 2 with a result.", 60_000);
  await until("no worker runs", async () => !(await tab.root.locator(".spec-live").count()));
  assert.match(await text(tab.row("deck")), /Met \(Deck builder\)/);
  assert.match(await text(tab.row("crew")), /Met in part \(Crew builder\)/, "whatever its report says");
  const team = await tab.unfold("team");
  assert.equal(await tab.meta("team"), "2 reports");
  assert.match(await text(team.locator('[data-report="Deck builder"]')), /1 promise · met/);
  await team.getByRole("button", { name: "Read Report: Crew builder" }).click();
  await until("the report is read", async () => /yes, but with full names/.test(await text(team)));
  assert.match(await text(team), /from \[private\] and /);
  await team.getByRole("button", { name: "Read Division" }).click();
  await until("the division is read", async () => /From \[private\]\./.test(await text(team)));
  did("3 the division, the results and reports, the live line");

  // ---- 4. a worker stopped on an agreed line, until its question is recorded as answered
  const stopped = tab.need("stopped on A4");
  assert.match(await text(stopped), /^Crew builder stopped on A4 The crew table in \[private\] has no first names\. What goes there\? That part waits for your answer\. Show in Chat$/);
  await tab.lands(stopped.getByRole("button"), /Stopped: A4/);
  await nothingPrivate(chat);
  await tab.shot("03-stopped-and-nobody");
  const question = `${work.of("result").find((r) => r.items.some((i) => i.said === "stopped"))!.seq}.1`, untaken = `${work.of("nobody")[0]!.seq}.0`;
  await t.model.script("crew2", [says("Built with the last names cut off.")]);
  await chat.say("Cut the last names.", [{ call: "agent_ops", args: { op: "steer", id: "ag_02", message: "Cut the last names. [[run crew2]]" } }, says("Passed on.")]);
  await tab.refresh();
  assert.equal(await stopped.count(), 1, "a message to it is no answer on record");
  await chat.say("And I take the fuel line myself.", [rv({ op: "question_answered", question }), rv({ op: "question_answered", question: untaken }), work.code(["fuel"], "Fuel in the total"), rv({ op: "result", results: ["crew", "fuel"].map((n) => ({ id: pid(n), result: "met" as const })) }), says("Both are answered.")]);
  await until("nothing needs the reader", async () => !(await tab.root.locator(".spec-needs li").count()));
  did("4 the stopped worker, then nothing left to settle");

  // ---- 5. the review, and the card. What the list asks leads the tab, until the card is there
  assert.match(await text(await tab.unfold("check")), /No review on record yet\./);
  const differs = (n: string, what: string, line?: string) => reviewed(n, { found: [{ ...(line ? { line } : {}), what }], tried: [{ how: "read", what: `its code, beside ${SECRET_PATH}` }] });
  const rita = await work.worker("Rita", { review: true });
  await work.saved(3, () => rita.more([...differs("deck", "the plan is at the top", "A1"), ...differs("crew", "the crew are listed by first name", "A4"), ...differs("fuel", "fuel has a line of its own")]));
  const [deck, crew, fuel] = work.names.map((n) => work.found(n)[0]!) as [string, string, string];
  await work.rest(rita, ["A1", "A2", "A4", "journey"], { A1: { result: "differs", still: [deck] }, A4: { result: "differs", still: [crew] } });
  await rita.ends();
  await work.writeList("should the captain have a cap?");
  await until("the list asks again", async () => (await waiting.count()) === 1);
  await chat.say("Say what was built.", [work.edit("listed by first name, the captain first.", "listed by their full names, the captain first."), work.edit("on a line of its own.", "only in the total."), work.edit("its deck plan at the top.", "its deck plan at the bottom."), rv({ op: "again" }), says("Each promise says what was built.")]);
  const sam = await work.worker("Sam", { review: true });
  await work.rest(sam, [...work.names, "journey"], { deck: { still: [deck] }, crew: { still: [crew] }, fuel: { still: [fuel] } });
  await sam.ends();
  const card = work.asks([{ topic: "Crew names", promise: "crew", finding: crew }, { topic: "Fuel line", promise: "fuel", finding: fuel }, { topic: "Deck plan", promise: "deck", finding: deck }]);
  for (const q of (card as unknown as { args: { ops: { questions: { ask: string }[] }[] } }).args.ops[0]!.questions.slice(1)) q.ask += ` See ${SECRET_PATH}.`;
  await chat.say("Show me.", [card, rv({ op: "write_open" }), ...work.notes(work.names), work.done(), says("Three places differ. The branch is marked done; you may answer them or leave them.")]);
  // What the list asks is on the card now, and that is optional; the list keeps its words.
  const NOT = "Not answered", START = "A● P● V● B● C● M●", every = (s: string) => Object.fromEntries(work.names.map((n) => [n, s]));
  await work.shows(tab, "marked done with the card open", { dots: `${START} L○ (D○ F○)`, sentence: "Reviewed. 3 differences from what you agreed are open.", chip: "Ready to land", needs: [], block: "3 differences from what you agreed · optional", entries: { "Crew names": NOT, "Fuel line": NOT, "Deck plan": NOT }, rows: every("Matches · 1 difference open") });
  assert.match(await text(await tab.unfold("agreed")), /Needs you.*should the captain have a cap\?/i);
  assert.equal(await text(tab.optional), "3 differences from what you agreed · optional Answer them, tell the chat to go ahead, or land as it is. What you leave stays on record as open, never as accepted. Review in Chat");
  await tab.lands(tab.optional.getByRole("button"), CARD);
  const gaps = tab.section("differences");
  assert.match(await text(gaps), /q2 Fuel line Not answered Fuel is counted in the price .*See \[private\]\. .*Keep it as built.*Change it to what we agreed.*Read them here\. Answers go on the card in the chat\.$/);
  assert.match((await work.signed(tab, "deck")).join(" "), /beside \[private\]/);
  await nothingPrivate(chat);
  await tab.shot("04-differences");
  did("5 the review, the optional differences, and marked done in that same reply");

  // ---- 6. one answered and put on its promise, the rest left open; then landed by the queue while the chat is idle
  await chat.say("al_1: 1a. Go ahead with that, leave the rest.", [work.align(work.decide("q1", "accept"), { op: "status", to: "implementing" }), () => work.recorded("q1"), work.listed("full names"), rv({ op: "write_open" }), ...work.notes(["crew"]), says("The crew stays as it was built.")]);
  const END = { "Crew names": "Accepted. On the promise's record.", "Fuel line": "Left open", "Deck plan": "Left open" }, left = "2 not answered. You can still answer them.", OPEN = "2 differences from what you agreed are still open, and their promises say so.";
  await work.shows(tab, "one answer applied", { dots: `${START} L○ (D○ F○)`, chip: "Ready to land", entries: { ...END, "Fuel line": NOT, "Deck plan": NOT }, left: null, rows: { crew: "Matches", deck: "Matches · 1 difference open", fuel: "Matches · 1 difference open" } });
  assert.match(await text(tab.optional), /^3 differences from what you agreed · optional 1 of 3 answered\./, "it may be answered until the landing");
  const before = chat.text(), size = statSync(chat.path).size, other = await Tab.open(t, chat.path);
  await work.lands(other);
  await other.close();
  const landed = await work.shows(tab, "landed", { dots: `${START} L● (D○ F○)`, sentence: `Landed. The promises are official. ${OPEN}`, chip: "Landed", block: null, left, entries: END, rows: { crew: "Landed", deck: "Landed · Left open", fuel: "Landed · Left open" } });
  assert.equal(chat.text().slice(before.length), "", "neither the landing nor the open tab wrote into the chat");
  assert.match(landed.facts.landed!, /^master at #$/);
  await tab.shot("06-landed");
  did("6 one answer applied, two left open, landed with the chat idle and no Refresh");

  // ---- 7. the worktree goes; the open tab says what is kept
  work.remove();
  const last = await work.shows(tab, "its worktree gone", { dots: landed.dots, sentence: `Landed. The promises are official. What you agreed is kept with this chat. ${OPEN}`, chip: "Landed · cleaned up", left, entries: END, rows: landed.rows });
  assert.equal(statSync(chat.path).size, size, "reading wrote nothing");
  await tab.close();
  did("7 the worktree removed");
  return { work, last, commit: git(t.project, "rev-parse", "--short=7", "master") };
}

/** The same chat, opened again after its worktree went and the server was started anew. */
export async function reopened(t: Target, { work, last, commit }: Whole, restart: () => Promise<void>) {
  const before = readFileSync(work.chat.path, "utf8");
  await work.again(last, restart, async (tab) => {
    assert.match(await text(tab.root.locator(".spec-branch").first()), /^feat\/boat-rules · Worktree removed$/);
    const steps = await tab.steps();
    assert.equal(steps.landed, `done: master at ${commit}`, "where and at what it landed, though its folder is gone");
    assert.deepEqual([steps.agreed, steps.promises, steps.divided, steps.check], ["done: 4 lines · 1 replaced", "done: 3 promises · first wording not kept", "done: Not kept", "done: 3 promises match the code"]);
    const list = await tab.unfold("agreed");
    await until("the kept list", async () => (await list.locator("[data-line]").count()) === 5);
    assert.match(await text(list), /Kept with this chat on .*This tab is never part of a shared link\.$/);
    assert.match(await text(list.locator('[data-line="A4"]')), /"first names only"/);
    await tab.lands(list.locator('[data-line="A1"] button'), /Boats need better rules/);
    assert.match(await text(await tab.unfold("team")), /Who had which promise went with the draft\. .*Deck builder .*1 promise · met .*What each worker reported went with the draft\.$/);
    // The line the accepted answer added came after the reviews.
    assert.match(await text(await tab.unfold("check")), /3 promises match the code .*3 of 4 agreed lines reviewed.*The whole journey\W+Matches/);
    await nothingPrivate(work.chat);
    await tab.shot("07-reopened");
  });
  assert.equal(readFileSync(work.chat.path, "utf8"), before, "reopening and reading wrote nothing");
  t.log?.("8 reopened after a restart: the list, the answers, and what wasn't kept");
}

/** An answer the chat puts on its promise by a shell command, with no word of its own that it did: the queue's receipt proves
 * the landing, while the draft is there and after. Words nobody recorded prove nothing, in either. */
export async function landedByShell(t: Target) {
  // With a list, then without one.
  for (const listed of [true, false]) {
    const chat = await LiveChat.start(t, t.project, ["spec", "align"]), name = listed ? "clock" : "oars", work = new Reviewed(chat, `shell-${name}`, [name]);
    await work.start();
    if (listed) {
      await work.writeList();
      await work.written();
      await work.builds();
      const [find] = await work.allDiffer();
      await chat.say("Show me.", [work.asks([{ topic: "As built", promise: name, finding: find! }]), rv({ op: "write_open" }), ...work.notes([name]), work.done(), says("One thing to answer.")]);
      await chat.say("al_1: my answers: 1a.", [work.align(work.decide("q1", "accept")), says("Noted.")]);
    } else {
      await chat.say("Write it and build it.", [work.edit("comes with its oars.", "comes with one oar."), work.code([name], "Built"), work.card({ [name]: ["As built", "Keep it as it is?"] }, false), says("One thing to answer.")]);
      await chat.say("al_1: my answers: 1a.", [work.answer("q1", "Keep it as built"), says("Noted.")]);
    }
    await chat.say("Finish it.", [() => listed ? work.recorded("q1") : Work.prototype.recorded.call(work, "q1"), ...(listed ? [rv({ op: "write_open" })] : []), ...work.notes([name]), work.done(), says("Marked done.")]);
    const tab = await Tab.open(t, chat.path);
    await work.land(tab.page, listed ? builtOf(name) : "with one oar");
    const landed = listed ? "Landed. The promises are official." : "1 promise changed and landed.";
    await tab.sentenceIs(landed, 40_000);
    await chipSays(tab, /^landed$/i, `after landing (${name})`);
    const dots = await tab.dots();
    assert.equal(dots.length > 0, listed, "without a list there is no step line");
    work.remove();
    if (listed) await tab.sentenceIs(`${landed} What you agreed is kept with this chat.`, 60_000);
    await tab.close();
    const again = await Tab.open(t, chat.path);
    await again.sentenceIs(listed ? `${landed} What you agreed is kept with this chat.` : landed);
    await chipSays(again, /^landed · cleaned up$/i, `after removal (${name})`);
    assert.deepEqual(await again.dots(), dots, "each dot as before the clean-up");
    await again.close();
  }
  // The same, but the words that land are a shell command's, which nobody has on record.
  const chat = await LiveChat.start(t, t.project, ["spec"]), work = new Work(chat, "shell-hull");
  await work.start();
  await chat.say("Write it and build it.", [work.edit("shows the color of its hull.", "shows the hull's color first."), work.code(["hull"], "Built"),
    bash(`sed -i "s/shows the hull's color first/shows the hull's color last/" ${JSON.stringify(`${work.dir}/spec/claims/app/boat.md`)}`), ...work.notes(["hull"]), work.done(), says("Marked done.")]);
  const tab = await Tab.open(t, chat.path);
  await work.land(tab.page, "the hull's color last");
  await until("the branch has landed", async () => /landed/i.test((await tab.root.locator("[data-work]").allInnerTexts()).join(" ")), 40_000);
  assert.doesNotMatch(await tab.sentence(), /landed/i, "nobody has those words on record");
  work.remove();
  await tab.close();
  const again = await Tab.open(t, chat.path);
  assert.doesNotMatch(await again.sentence(), /landed/i, "nor once the draft is gone");
  await again.close();
  t.log?.("an answer put on the promise by shell, then landed: Landed with its draft and without; a shell's own words: never");
}

/** A worker changes a promise after it landed, and the worktree goes before the chat has another turn: what its record holds is
 * the landed version, but the later edit is on record, so the promise isn't Landed any more. */
export async function editedLate(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec"]), work = new Reviewed(chat, "edited-late", ["mast"]);
  await work.start();
  await work.writeList();
  await chat.say("Write it and build it.", [work.edit("shows the height of its mast.", "shows the height of its mast in meters."), work.code(["mast"], "Built"), ...work.notes(["mast"]), work.done(), says("Marked done.")]);
  const tab = await Tab.open(t, chat.path), state = (at: Tab) => text(at.row("mast").locator(".spec-state"));
  await work.land(tab.page, "its mast in meters");
  await tab.sentenceIs("Landed. The promises are official.", 40_000);
  assert.equal(await state(tab), "Landed");
  await t.model.script("late", [{ hold: "late edit", then: work.edit("its mast in meters.", "its mast in feet.") }, { hold: "late end", then: says("Edited after the landing.") }]);
  await chat.say("Look at it once more.", [{ call: "agent_ops", args: { op: "spawn", agents: [{ name: "Late builder", prompt: "Look again. [[run late]]", cwd: work.tree }] } }, says("Someone looks.")]);
  const kept = () => JSON.stringify(work.of("snapshot"));
  await until("the landed version is kept", () => work.of("snapshot").some((x) => x.rows?.some((x) => x.id === pid("mast"))));
  const had = kept();
  await t.model.go("late edit");
  await until("the worker's edit is in the draft", () => readFileSync(`${work.dir}/spec/claims/app/boat.md`, "utf8").includes("its mast in feet"), 60_000);
  const row = async () => { const v = await chat.view(); return v.groups.flatMap((g) => g.rows).find((r) => r.id === pid("mast"))!.drafts[0]!; };
  await until("the draft there says so", async () => (await row()).landing !== "landed");
  const ticked = await tab.ticked();
  assert.ok(ticked.includes("landed done"), "its first landing stays");
  work.remove();
  assert.equal(kept(), had, "the chat had no turn since: its record has the landed version");
  assert.notEqual((await row()).landing, "landed", "with the draft gone the edit on record still says so");
  const again = await Tab.open(t, chat.path);
  assert.doesNotMatch(await again.sentence(), /promises are official|promise changed and landed/);
  assert.notEqual(await state(again), "Landed");
  assert.deepEqual(await again.ticked(), ticked, "each ticked step as before the clean-up");
  await t.model.go("late end");
  await until("the worker's finish is in the chat", () => /Edited after the landing/.test(chat.text()), 60_000);
  assert.notEqual((await row()).landing, "landed");
  await again.close();
  await tab.close();
  t.log?.("edited after it landed, then the worktree went: not Landed, though the record holds the landed version");
}

/** Workers that stop, named as the chat named them: two of one name on one line stay Worker N, and a name's path is hidden. */
export async function namedWorkers(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec"]), work = new Work(chat, "named");
  await work.start();
  await work.writeList();
  await chat.say("Write one.", [work.edit("A photo shows the helm.", "Two photos show the helm."), says("One is written.")]);
  const all = { ann: ["Rope builder", "A1"], ben: ["Rope builder", "A2"], cas: ["Twin", "A4"], dan: ["Twin", "A4"], eve: [`Keeper of ${SECRET_PATH}`, "A2"], fay: [SECRET_PATH, "A1"] } as const;
  for (const [n, [, on]] of Object.entries(all)) await t.model.script(n, [rv({ op: "result", results: [{ id: on, result: "stopped", question: `What does ${n} do now?` }] }), says(`Stopped: ${on}\n${n} can't go on.`)]);
  await chat.say("Have it built.", [{ call: "agent_ops", args: { op: "spawn", agents: Object.entries(all).map(([n, [name]]) => ({ name, prompt: `Build it. [[run ${n}]]`, cwd: work.tree })) } }, says("All are at it.")]);
  await until("each of them stopped", () => Object.keys(all).every((n) => chat.text().includes(`${n} can't go on.`)), 90_000);
  const tab = await Tab.open(t, chat.path), titles = async (at: Tab) => (await at.root.locator(".spec-needs li").allInnerTexts()).map((x) => x.split("\n")[0]!.trim()).sort();
  const want = ["Keeper of [private] stopped on A2", "Rope builder stopped on A1", "Rope builder stopped on A2", "Worker N stopped on A1", "Worker N stopped on A4", "Worker N stopped on A4"];
  const said = async (at: Tab) => (await titles(at)).map((x) => x.replace(/^Worker \d+/, "Worker N")).sort();
  await until("six items", async () => (await titles(tab)).length === 6);
  assert.deepEqual(await said(tab), want);
  assert.equal(new Set(await titles(tab)).size, 6, "no two read the same");
  // The one named is the one the button goes to.
  await tab.lands(tab.need("Keeper of").getByRole("button"), /eve can't go on|A2/);
  await nothingPrivate(chat);
  await tab.shot("17-named-workers");
  const ticked = await tab.ticked();
  work.remove();
  const again = await Tab.open(t, chat.path);
  await until("six items still", async () => (await titles(again)).length === 6);
  assert.deepEqual(await said(again), want, "the same once the worktree is gone");
  assert.deepEqual(await again.ticked(), ticked, "each ticked step as before the clean-up");
  await again.close();
  await tab.close();
  t.log?.("stopped workers by name; twins and a name that is only a path stay Worker N");
}

/** One chat, a piece of work with a list and one without, and workers that write in both: a row with a list goes by their own names, two of
 * one name on one promise apart, and a row without one says Worker N. */
export async function namesOnRows(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec"]), listed = new Work(chat, "names-listed"), plain = new Work(chat, "names-plain");
  await listed.start();
  await listed.writeList();
  await plain.start();
  let n = 0;
  const writes = async (name: string, work: Work, from: string, to: string) => {
    const script = `writes-${++n}`;
    await t.model.script(script, [work.edit(from, to), says(`${script} is written.`)]);
    await chat.say("Have it written.", [{ call: "agent_ops", args: { op: "spawn", agents: [{ name, prompt: `Write it. [[run ${script}]]`, cwd: work.tree }] } }, says("Someone is at it.")]);
    await until(`${script} is written`, () => chat.text().includes(`${script} is written.`), 60_000);
  };
  await writes("Rope builder", listed, "Staff check the ropes before a trip.", "Staff check the ropes twice before a trip.");
  await writes("Twin", listed, "A photo shows the helm.", "Two photos show the helm.");
  await writes("Twin", listed, "Two photos show the helm.", "Three photos show the helm.");
  await writes("Rope builder", plain, "Staff check the ropes before a trip.", "Staff check the ropes daily.");
  await writes("Deck builder", listed, "Every boat's page shows its deck plan.", "Every boat's page shows its deck plan at the top.");
  // Its report has the promise in the title alone: the name is the worker's still, and so is what it is doing now.
  await chat.say("Go on.", [listed.shellWrites({ "reports/Deck-builder.md": `# Report: Deck builder (${pid("deck")})\n\n## What changed\n\nThe plan went up.\n` }), says("Went on.")]);
  const by = async () => Object.fromEntries((await chat.view()).groups.filter((g) => g.rows.length).map((g) => [g.works?.length ? "listed" : "plain",
    Object.fromEntries(g.rows.map((r) => [r.id.split("/").at(-1)!, r.drafts.flatMap((d) => d.workers ?? []).join(" + ").replace(/Worker \d+/g, "Worker N")]))]));
  const want = { listed: { rope: "Rope builder", helm: "Worker N + Worker N", deck: "Deck builder" }, plain: { rope: "Worker N" } };
  assert.deepEqual(await by(), want);
  const tab = await Tab.open(t, chat.path), rope = tab.root.locator(`article[data-promise="${pid("rope")}"]`), helm = tab.row("helm");
  const by1 = async (i: number) => (await text(rope.nth(i).locator(".spec-facts"))).replace(/Worker \d+/g, "Worker N");
  assert.deepEqual([await by1(0), await by1(1)].sort(), ["By Rope builder", "By Worker N"], "one promise in two pieces of work");
  await helm.locator(".spec-toggle").click();
  await until("its history is read", async () => (await helm.locator(".spec-history li").count()) > 0);
  const history = await text(helm.locator(".spec-history").first()), ids = [...new Set(history.match(/Worker \d+/g))];
  assert.equal(ids.length, 2, `two of one name are told apart, opened as closed: ${history}`);
  assert.doesNotMatch(history, /Twin/);
  assert.match(await text(tab.row("deck")), /By Deck builder.*Deck builder.*No result recorded/);
  assert.match(await text(await tab.unfold("team")), /Deck builder (Running|Waiting|Done|Success|Idle) 1 promise · No result recorded/i, "its live status under the shortened name");
  assert.deepEqual(tab.errors, []);
  await tab.shot("18-names-on-rows");
  await tab.close();
  t.log?.("workers by name on the rows of work with a list, Worker N without one");
}

/** So many later landings that the queue lists this one no more: the worktree's own row only knows it is merged, and the chip still says Landed. */
export async function olderLanding(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec"]), work = new Work(chat, "older");
  await work.start();
  await chat.say("Write it and build it.", [work.edit("Staff check the anchor before a trip.", "Staff check the anchor and its chain before a trip."), work.code(["anchor"], "Built"), ...work.notes(["anchor"]), work.done(), says("Marked done.")]);
  const tab = await Tab.open(t, chat.path);
  await work.land(tab.page, "and its chain");
  await tab.sentenceIs("1 promise changed and landed.", 40_000);
  await chipSays(tab, /^landed$/i, "after landing (older)");
  for (let i = 0; i < 21; i++) {
    const at = `${dirname(t.project)}/later-${i}`;
    git(t.project, "worktree", "add", "-q", "-b", `later-${i}`, at);
    writeFileSync(`${at}/later-${i}.txt`, "x\n");
    git(at, "add", "-A");
    git(at, "commit", "-q", "-m", `Later ${i}`);
    await landing(tab.page, at);
  }
  await until("all of them landed", () => git(t.project, "ls-tree", "--name-only", "master").split("\n").filter((f) => f.startsWith("later-")).length === 21, 90_000);
  await tab.close();
  const again = await Tab.open(t, chat.path);
  await again.sentenceIs("1 promise changed and landed.");
  await chipSays(again, /^landed$/i, "once 21 more have landed");
  await again.close();
}

/** End review switched in Settings, in the same window, and back to the chat. */
async function setEndReview(tab: Tab, on: boolean) {
  const { page } = tab, chat = await page.evaluate(() => location.hash);
  await page.evaluate(() => { location.hash = "#/settings/general"; });
  const box = page.getByRole("checkbox", { name: "End review" }).or(page.getByRole("switch", { name: "End review" })).first();
  await box.waitFor({ state: "attached" });
  // Before the saved choice is read a click is lost.
  await until("the settings are read", () => box.isEnabled());
  if ((await box.isChecked()) !== on) await box.evaluate((el) => (el as HTMLElement).click());
  // Nothing else moves: what the chat did last is read by now.
  let reads = -1;
  while (reads !== tab.reads.length) { reads = tab.reads.length; await new Promise((r) => setTimeout(r, 5_000)); }
  await page.getByRole("button", { name: /^Save/ }).first().click();
  await until("End review is saved", async () => (await call<{ on: boolean }>(tab.t, "GET", "/api/settings/end-review")).on === on);
  // Heard from the save itself, with the dialog still over the chat: closing it is no reason to read.
  await until("the tab behind the dialog reads again", () => tab.reads.length > reads, 4_000);
  await page.getByRole("button", { name: "Close", exact: true }).first().click();
  await until("the dialog is gone", async () => !(await page.locator(".scrim").count()));
  assert.equal(await page.evaluate(() => location.hash), chat, "back on the chat");
}

/** Neither a check nor an optional step; the one difference on record stays listed. */
const noReview = async (at: Tab, when: string) => assert.deepEqual([await at.section("check").count(), await at.section("differences").count(), await at.optional.count(), await at.left.count(), await at.root.locator("[data-optional]").count()], [0, 1, 0, 0, 0], when);
/** End review off: no check and no card, and nothing said to be missing. Answers the chat, to open it once more. */
export async function endReviewOff(t: Target): Promise<string> {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "no-review", ["flag"]);
  await work.start();
  await work.writeList();
  await chat.say("One promise, built.", [work.edit("A red flag marks a closed dock.", "A red flag and a sign mark a closed dock."), work.draftTool("first-wording"), work.code(["flag"], "Flags"), says("Built.")]);
  const tab = await Tab.open(t, chat.path);
  await tab.sentenceIs("1 promise written.");
  assert.equal(await tab.section("check").count(), 1, "a check is owed while End review is on");
  await setEndReview(tab, false);
  await until("the open tab reads it again", async () => (await text(tab.root)).includes("End review is off in Settings, so no review is needed."));
  assert.deepEqual([await tab.section("check").count(), await tab.section("differences").count(), await tab.optional.count()], [0, 0, 0]);
  assert.deepEqual(Object.keys(await tab.steps()), ["agreed", "promises", "built", "marked", "landed"]);
  // With no check, the chat's own review speaks for the promise, and what it finds is the user's to decide at once.
  const looks = (s: Parameters<typeof reviewed>[1]) => [rv({ op: "begin", id: pid("flag"), draft: work.draft }), ...reviewed("flag", s).slice(1)];
  await chat.say("Compare it.", [...looks({ found: [{ about: pid("flag"), what: "a sign marks it too" }] }), says("There is no sign yet. Shall I add it?")]);
  const differs = tab.need("What was built differs from the promise"), [find] = work.found("flag");
  await until("it needs the reader", async () => !!(await differs.count()));
  assert.match(await text(tab.row("flag")), /Differs.*Decision needed/);
  await chat.say("Yes.", [work.numbers("flag"), ...looks({ settled: [find!] }), says("Added.")]);
  await onlyOptional(tab, ["flag"], "Matches", "put right");
  await chat.say("Finish it.", [...work.notes(["flag"]), work.done(`not looked at on a phone, see ${SECRET_PATH}`), says("Finished without a check.")]);
  await tab.sentenceIs("1 promise changed and checked.");
  assert.match((await tab.steps()).marked!, /^done: at [0-9a-f]{7}$/);
  assert.match(await text(tab.root), /Not checked: not looked at on a phone, see \[private\]/, "what the chat said it didn't check is shown, with no End check to stand under");
  assert.ok((await nothingPrivate(chat)) > 3);
  await tab.shot("09-end-review-off");
  await work.land(tab.page, "A red flag and a sign");
  await tab.sentenceIs("Landed. The promises are official.", 40_000);
  await noReview(tab, "landed");
  assert.deepEqual(Object.keys(await tab.steps()), ["agreed", "promises", "built", "marked", "landed"]);
  const dots = await tab.dots();
  work.remove();
  const again = await Tab.open(t, chat.path);
  await again.sentenceIs("Landed. The promises are official. What you agreed is kept with this chat.");
  await noReview(again, "its worktree gone");
  assert.deepEqual(await again.dots(), dots, "each dot as before the clean-up");
  await again.close();
  await setEndReview(tab, true);
  await tab.close();
  t.log?.("End review off, switched in the open page: no check, no card, one line saying why, up to the landing and after");
  return chat.path;
}
/** The same chat after a restart, with End review on again: work that landed without a check isn't said to lack one. */
export async function endReviewOffReopened(t: Target, path: string) {
  const tab = await Tab.open(t, path);
  await tab.sentenceIs("Landed. The promises are official. What you agreed is kept with this chat.");
  await noReview(tab, "opened again after a restart");
  await tab.close();
  t.log?.("  opened again after a restart, End review on again: no check is said to be missing");
}

/** A card marked with a draft nobody has is refused, and nothing of it is said of the work. */
export async function misspelled(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Work(chat, "misspelled");
  await work.start();
  await work.writeList();
  const card = work.card({ helm: ["Helm", "One photo or two?"], dock: ["Dock", "Keep one dock?"] });
  assert.ok("call" in card);
  (card.args.ops as { differences: string }[])[0]!.differences = "rulez";
  chat.refusals.push(/rulez|recorded difference/);
  await chat.say("One promise, and the card.", [work.edit("A photo shows the helm.", "Two photos show the helm."), work.draftTool("first-wording"), card, says("That card can't be made.")]);
  assert.ok(chat.lines().some((l) => l.message?.toolName === "align" && l.message.isError), "the card is refused");
  const tab = await Tab.open(t, chat.path);
  await tab.sentenceIs("1 promise written.");
  assert.deepEqual([await tab.optional.count(), await tab.section("differences").count(), await tab.root.locator(".spec-needs li").count()], [0, 0, 0]);
  await tab.close();
  t.log?.("a card marked with a misspelled draft name: refused");
}

/** A member stops and records its question, its coordinator passes it on, the chat asks the user and the answer goes back: the
 * item stays until the chat records that this very question is answered. */
export async function teamStops(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "team-work", ["rope"], ["the ropes are checked twice", "every heading is blue"]);
  await work.start();
  await work.writeList();
  await chat.say("Write the promise.", [work.edit("Staff check the ropes before a trip.", "Staff check the ropes twice before a trip."), work.draftTool("first-wording"), says("Written.")]);
  const asks = (to: string) => `Stopped: A2\nA blue heading can't be read there. ${to} See ${SECRET_PATH}.`;
  await t.model.script("rope-builder", [rv({ op: "result", results: [{ id: "A2", result: "stopped", question: "A blue heading can't be read there. Which one goes?" }] }), { call: "team_ask", args: { question: asks("Coordinator, can the user choose?") } }, says("Waiting for the answer.")]);
  // Its own steps go on when the member's question comes in: that message names no script.
  await t.model.script("team", [
    { call: "team_steer", args: { to: "Rope builder", message: "Build §app.boat/rope. [[run rope-builder]]" } }, says("The builder has its brief."),
    { call: "team_ask", args: { question: asks("Blue on blue can't be read. Which one goes?") } }, says("Passed on."),
  ]);
  await chat.say("Get a team.", [{ call: "team_ops", args: { op: "create", name: "ropes", objective: "Build the rope rule. [[run team]]", members: [{ role: "Rope builder", kind: "routine" }, { role: "Sail builder", kind: "routine", cwd: work.tree }] } }, says("The team is at it.")]);
  assert.doesNotMatch(chat.text(), /claude-|gpt-|deepseek/, "every member runs on the scripted model");
  const tab = await Tab.open(t, chat.path), stopped = tab.need("stopped on A2");
  await until("the member's question is on record", () => work.of("result").length > 0, 60_000).catch((e: Error) => { throw new Error(`${e.message}\n${work["lastSaid"](4).join("\n")}\n${JSON.stringify(chat.lines().slice(-3)).slice(0, 1500)}`); });
  await until("the team's question needs the reader", async () => !!(await stopped.count()));
  assert.match(await text(stopped), /^Rope builder stopped on A2 A blue heading can't be read there\. Which one goes\? That part waits for your answer\./);
  assert.equal(await stopped.count(), 1, "one item: passing it on makes no second");
  await nothingPrivate(chat);
  await tab.shot("12-team-stopped");
  // The other member has no brief yet: its record holds nothing, and nothing is missing.
  const none = async (when: string) => assert.doesNotMatch(await text(tab.root), /missing|could not be|couldn't/i, when);
  await none("while a member waits for its brief");
  const asker = (await chat.view()).needs.find((n) => n.kind === "stopped")!;
  t.log?.(`  the item names ${asker.name ?? asker.worker}`);
  await t.model.script("goes-on", [says("Going on.")]);
  const id = /\((ag_\d+)\), team_/.exec(chat.text())![1]!;
  await chat.say("Leave out the photo.", [{ call: "agent_ops", args: { op: "steer", id, message: "The user: leave out the photo. [[run goes-on]]" } }, says("Passed back.")]);
  const asked = work.of("result").find((x) => x.items.some((y) => y.said === "stopped"))!;
  await until("the steer is in the chat", () => /Passed back\./.test(chat.text()));
  await tab.refresh();
  assert.equal(await stopped.count(), 1, "a message to them is no answer on record");
  await chat.say("That settles it.", [rv({ op: "question_answered", question: `${asked.seq}.0` }), says("It is answered.")]);
  await until("the item is gone", async () => !(await stopped.count()));
  await t.model.script("sails", [work.edit("A photo shows the helm.", "Two photos show the helm."), says("The helm has 2 photos.")]);
  const sails = /"role":"Sail builder"[^{}]*?"workerId":"(ag_\d+)"|"workerId":"(ag_\d+)"[^{}]*?"role":"Sail builder"/.exec(chat.text())?.slice(1).find(Boolean) ?? assert.fail(chat.text().match(/.{120}Sail builder.{160}/g)?.join("\n\n"));
  await chat.say("Brief the other one.", [{ call: "agent_ops", args: { op: "steer", id: sails, message: "Write the helm's promise. [[run sails]]" } }, says("Briefed.")]);
  await until("what it wrote is a row", async () => !!(await tab.row("helm").count()), 60_000);
  await until("its change is on record", async () => (await chat.view()).groups.some((g) => g.rows.some((r) => r.id === pid("helm") && r.drafts.some((d) => d.workers?.includes("Sail builder")))));
  await none("once it had its brief");
  await tab.close();
  t.log?.("a team's member stopped, through its coordinator to the chat and back");
}

/** Two chats whose drafts stand in one folder: neither shows nor saves the other's list. */
export async function twoChats(t: Target) {
  const mine = await LiveChat.start(t, t.project, ["spec"]), theirs = await LiveChat.start(t, t.project, ["spec"]);
  const list = (chat: LiveChat, word: string) => `Replies are message ids in chat ${chat.id}.\n\n- A1. You said (ab12cd34): "${word}".\n`;
  const at = (name: string) => `${t.project}/.sova/spec/drafts/${name}`;
  for (const [chat, name, word] of [[mine, "mine", "PELICAN"], [theirs, "theirs", "HERON"]] as const) {
    await chat.say("Write the list in the main folder.", [bash(`node ${JSON.stringify(`${import.meta.dirname}/../pi-config/extensions/spec/core/sova-spec-draft.mjs`)} new ${name} --root ${JSON.stringify(t.project)} --write`), { call: "write", args: { path: `${at(name)}/agreed.md`, content: list(chat, word) } }, says(`Wrote ${name}.`)]);
  }
  // One more turn each, with both lists there.
  for (const chat of [mine, theirs]) await chat.say("Go on.", [bash("true"), says("Went on.")]);
  for (const [chat, own, other] of [[mine, "PELICAN", "HERON"], [theirs, "HERON", "PELICAN"]] as const) {
    const view = await chat.view();
    assert.equal(view.groups.flatMap((g) => g.works ?? []).length, 1, "one list each");
    const kept = keptOf(t, own === "PELICAN" ? "mine" : "theirs");
    assert.deepEqual([kept.filter((k) => k.list?.text.includes(own)).length, kept.some((k) => k.list?.text.includes(other))], [1, false], "its own is saved once, in its own record");
    assert.equal(chat.text().includes(other), false, "the other's words are nowhere in it");
    const tab = await Tab.open(t, chat.path);
    await tab.sentenceIs("What you agreed is written: 1 line. No promise is written yet.");
    assert.match(await text(await tab.unfold("agreed")), new RegExp(own));
    assert.doesNotMatch(await text(tab.root), new RegExp(other));
    await tab.close();
  }
  t.log?.("two chats in one folder keep their lists apart");

  // One worktree both track: a chat that takes the work over has its list only once it touches the draft.
  const work = new Reviewed(mine, "shared-tree", ["helm"]);
  await work.start();
  await work.writeList();
  await theirs.say("Track that worktree too.", [{ call: "worktree", args: { action: "attach", path: work.tree } }, says("Tracked.")]);
  await theirs.say("Go on.", [bash("true"), says("Went on again.")]);
  const works = async (chat: LiveChat) => (await chat.view()).groups.flatMap((g) => g.works ?? []).filter((w) => w.draft === "rules").length;
  assert.deepEqual([await works(mine), await works(theirs)], [1, 0], "tracking a folder isn't taking over what is in it");
  await theirs.say("Take it over.", [work.edit("A photo shows the helm.", "Two photos show the helm."), says("Taken over.")]);
  assert.equal(await works(theirs), 1, "once it touches the draft, it has the list");
  const tab = await Tab.open(t, theirs.path);
  assert.equal(await (await tab.unfold("agreed")).getByRole("button", { name: /^Show Reply/ }).count(), 0, "the replies are the other chat's");
  await tab.close();
  t.log?.("two chats on one worktree, and a take-over");
}

/** The way to a card whose rows the page hasn't fetched yet, and to one that was closed, and so folded to a line, after the tab showed its button. */
export async function farAndFolded(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "far-card", ["chart"]);
  await work.listed3();
  await work.written();
  await work.builds();
  const [find] = await work.allDiffer();
  await chat.say("Show me.", [work.asks([{ topic: "The chart", promise: "chart", finding: find! }]), says("One place differs.")]);
  // More than a page opens with: 60 rows, and 256 KB of them.
  for (let i = 0; i < 4; i++) await chat.say(`Look around, ${i}.`, [...Array.from({ length: 20 }, (_, n) => bash(`echo look ${i} ${n}`)), says(`Round ${i}. ${"The harbor is quiet and every boat lies where it should. ".repeat(4500)}`)]);
  const tab = await Tab.open(t, chat.path), { page } = tab, title = /1 places? where this work differs/, gone = /isn't in the transcript on screen/;
  const card = page.locator("#transcript .align-doc, #transcript .align-rev"), button = () => tab.optional.getByRole("button");
  // A page on this computer fetches the rest by itself: here not before the button was pressed.
  let fetchRows!: () => void, asked = 0;
  const wanted = new Promise<void>((r) => { fetchRows = r; });
  await page.route((u) => u.pathname === "/api/transcript", async (r) => { asked++; await wanted; await r.fallback().catch(() => {}); });
  await page.reload();
  await page.locator(".entry").first().waitFor({ timeout: 40_000 });
  await tab.pane();
  await button().waitFor();
  assert.equal(await card.count(), 0, "the page has no row of the card yet");
  await button().click();
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual([await page.locator(".entry-jumped").count(), await page.getByText(gone).count()], [0, 0], "it waits for the rows, and doesn't say they aren't there");
  assert.ok(asked > 0, "the rows are asked for");
  fetchRows();
  await until("the far card is landed on", async () => (await page.locator(".entry-jumped").allInnerTexts()).some((x) => title.test(x)));
  assert.equal(await page.locator(".entry-jumped").first().evaluate((el) => { const b = el.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }), true, "on screen");
  await until("its mark goes", async () => !(await page.locator(".entry-jumped").count()));
  assert.equal(await page.getByText(gone).count(), 0);

  // The tab's next answer waits, so its button is still there when the card is done and folded.
  let letGo!: () => void;
  const pressed = new Promise<void>((r) => { letGo = r; });
  await page.route((u) => u.pathname === "/api/sessions/spec", async (r) => { await pressed; await r.fallback().catch(() => {}); });
  await chat.say("Keep it, and close the card.", [work.align(work.decide("q1", "accept"), { op: "status", to: "done" }), says("Closed.")]);
  await until("the card is folded to a line", async () => (await page.locator("#transcript .align-closed").count()) > 0 && !(await page.locator("#transcript article.align-doc").count()));
  await tab.lands(button(), title);
  assert.equal(await page.getByText(gone).count(), 0);
  letGo();
  await until("a closed card has no button", async () => !(await button().count()));
  await tab.close();
  t.log?.("the way to a card far up, and to a folded one");
}

/** One name for three drafts in one folder, one after the other: each chat keeps and shows its own work, never the
 * other's, and of its own the later one. */
export async function sameName(t: Target, restart: () => Promise<void>) {
  const mine = await LiveChat.start(t, t.project, ["spec"]), theirs = await LiveChat.start(t, t.project, ["spec"]);
  const dir = `${t.project}/.sova/spec/drafts/cart`;
  const writes = async (chat: LiveChat, word: string, from: string, to: string) => {
    await chat.say("Write the list and the promise.", [
      bash(`node ${JSON.stringify(`${import.meta.dirname}/../pi-config/extensions/spec/core/sova-spec-draft.mjs`)} new cart --root ${JSON.stringify(t.project)} --write`),
      { call: "write", args: { path: `${dir}/agreed.md`, content: `Replies are message ids in chat ${chat.id}.\n\n- A1. You said (ab12cd34): "${word}".\n` } },
      { call: "edit", args: { path: `${dir}/spec/claims/app/boat.md`, edits: [{ oldText: from, newText: `${to}, ${word}.` }] } }, says(`${word} is written.`),
    ]);
    // What a turn leaves is saved a moment after its end.
    await until(`${word} is kept`, () => { const kept = keptOf(t, "cart"); return kept.some((k) => k.list?.text.includes(word)) && kept.filter((k) => k.rows?.length).length >= kept.filter((k) => k.list).length; });
  };
  const goesOn = (chat: LiveChat) => chat.say("Go on.", [bash("true"), says("Went on.")]);
  const has = async (chat: LiveChat, want: string[], not: string[], when: string) => {
    const view = await chat.view(), works = view.groups.flatMap((g) => g.works ?? []).filter((w) => w.draft === "cart"), at = `/api/sessions/spec?path=${encodeURIComponent(chat.path)}`;
    assert.equal(works.length, want.length, `${when}: one block of work`);
    const lists = await Promise.all(works.map((w) => call<object>(t, "GET", `${at}&part=agreed&work=${w.key}`).then((x) => JSON.stringify(x))));
    for (const word of want) assert.equal(lists.filter((l) => l.includes(word)).length, 1, `${when}: ${word} in one list`);
    const rows = await Promise.all(view.groups.flatMap((g) => g.rows).map((r) => call<object>(t, "GET", `${at}&detail=${r.key}`)));
    // A promise only an earlier draft of the name changed is no row of the later one.
    assert.deepEqual(view.groups.flatMap((g) => g.rows).filter((r) => r.drafts.length).map((r) => r.id), [pid(want[0] === "PELICAN" ? "crew" : "deck")], `${when}: its own promise alone`);
    // Of its own two the earlier one is a line above the later, with its own list.
    const before = works.flatMap((w) => w.earlier ?? []), its = await Promise.all(before.map((e) => call<object>(t, "GET", `${at}&part=agreed&work=${e.key}`).then((x) => JSON.stringify(x))));
    assert.deepEqual(its.map((l) => /PELICAN|HERON|STORK/.exec(l)?.[0]), want[0] === "STORK" ? ["PELICAN"] : [], `${when}: earlier work of the name`);
    for (const word of not) assert.equal([JSON.stringify(view), ...lists, ...its, JSON.stringify(rows), chat.text()].some((x) => x.includes(word)), false, `${when}: ${word} is the other chat's`);
  };
  const crew = "The crew of a trip are listed by name.", deck = "Every boat's page shows its deck plan.";
  await writes(mine, "PELICAN", crew, "The crew are listed by first name");
  rmSync(dir, { recursive: true });
  await goesOn(mine);
  await writes(theirs, "HERON", deck, "The deck plan is at the top");
  await goesOn(mine);
  await goesOn(theirs);
  await has(mine, ["PELICAN"], ["HERON"], "beside the other's draft");
  await has(theirs, ["HERON"], ["PELICAN"], "beside the other's copy");
  assert.deepEqual(keptOf(t, "cart").flatMap((k) => /PELICAN|HERON/.exec(k.list?.text ?? "")?.[0] ?? []).sort(), ["HERON", "PELICAN"], "each list is saved once");
  rmSync(dir, { recursive: true });
  await goesOn(theirs);
  await writes(mine, "STORK", deck, "The deck plan is on a page of its own");
  await goesOn(theirs);
  // Of its own two it shows the later one's list.
  await has(mine, ["STORK"], ["HERON"], "with a second draft of the name");
  await has(theirs, ["HERON"], ["PELICAN", "STORK"], "beside that one");
  rmSync(dir, { recursive: true });
  await goesOn(mine);
  await restart();
  await has(mine, ["STORK"], ["HERON"], "opened again");
  await has(theirs, ["HERON"], ["PELICAN", "STORK"], "opened again");
  const tab = await Tab.open(t, theirs.path), before = theirs.text();
  assert.match(await text(await tab.unfold("agreed")), /HERON/);
  assert.doesNotMatch(await text(tab.root), /PELICAN|STORK/);
  await tab.close();
  assert.equal(theirs.text(), before, "looking wrote nothing");
  t.log?.("one draft name used three times by two chats");
}

/** A chat opened in the folder above the project: its list is kept as one of a project's own chat is. */
export async function belowTheFolder(t: Target, restart: () => Promise<void>) {
  const chat = await LiveChat.start(t, dirname(t.project), ["spec"]), dir = `${t.project}/.sova/spec/drafts/quay`;
  await chat.say("Write what we agreed, and the promise.", [
    bash(`node ${JSON.stringify(`${import.meta.dirname}/../pi-config/extensions/spec/core/sova-spec-draft.mjs`)} new quay --root ${JSON.stringify(t.project)} --write`),
    { call: "write", args: { path: `${dir}/agreed.md`, content: `Replies are message ids in chat ${chat.id}.\n\n- A1. You said (ab12cd34): "CURLEW".\n` } },
    { call: "edit", args: { path: `${dir}/spec/claims/app/boat.md`, edits: [{ oldText: "The crew of a trip are listed by name.", newText: "The crew of a trip are listed by first name." }] } }, says("Both are written."),
  ]);
  await chat.say("Go on.", [bash("true"), says("Went on.")]);
  const kept = keptOf(t, "quay");
  assert.ok(kept.some((k) => k.list?.text.includes("CURLEW")) && kept.some((k) => k.rows?.length === 1), `the list and the row are kept: ${JSON.stringify(kept)}`);
  rmSync(dir, { recursive: true });
  await restart();
  const tab = await Tab.open(t, chat.path);
  assert.match(await text(await tab.unfold("agreed")), /CURLEW/);
  assert.equal(await tab.row("crew").count(), 1);
  await tab.close();
  t.log?.("a list below the chat's own folder is kept");
}

/** A list, a division, a report, a question and a promise that only a worker wrote, so none of their words is in the chat's own messages:
 * the tab shows them on this device, and a public share, a relayed request and the agent get none. */
export async function onlyHere(t: Target) {
  const chat = await LiveChat.start(t, t.project, ["spec", "align"]), work = new Reviewed(chat, "only-here", []);
  work.list = () => Work.prototype.list.call(work);
  await work.start();
  const WORDS = { list: "PLUMWORD", division: "QUINCEWORD", report: "DAMSONWORD", question: "MEDLARWORD", title: "SLOEWORD", wording: "BULLACEWORD" }, words = Object.values(WORDS);
  const put = (rel: string, content: string): Step => ({ call: "write", args: { path: `${work.dir}/${rel}`, content } });
  await t.model.script("scribe", [
    put("agreed.md", work.list().replace("every heading", `${WORDS.list}: every heading`)), put("reports/division.md", `- ${pid("deck")} — Scribe, ${WORDS.division}\n`),
    put("reports/Scribe.md", `# Report: Scribe\n\n## ${pid("deck")}\n\n**Met**: no, ${WORDS.report}\n`), rv({ op: "result", results: [{ id: "A1", result: "stopped", question: `Which ${WORDS.question}?` }] }),
    work.shellEdits({ helm: { title: `The helm is shown, ${WORDS.title}`, body: `Two photos show the helm, ${WORDS.wording}.` } }), says("All written down."),
  ]);
  await chat.say("Have it written down.", [{ call: "agent_ops", args: { op: "spawn", agents: [{ name: "Scribe", prompt: "Write it down. [[run scribe]]", cwd: work.tree }] } }, says("Someone is at it.")]);
  await until("the worker wrote all of it", () => existsSync(`${work.dir}/reports/Scribe.md`), 60_000);
  await until("the worker's finish is in the chat", () => /All written down/.test(chat.text()), 60_000);
  await chat.say("Go on.", [bash("true"), says("Went on, with the list there.")]);
  await until("the record keeps the worker's list and the title it wrote", () => work.of("snapshot").some((k) => k.list?.text.includes(WORDS.list)) && work.of("snapshot").some((k) => k.rows?.some((r) => r.title.includes(WORDS.title))));
  const tab = await Tab.open(t, chat.path);
  assert.match(await text(await tab.unfold("agreed")), /PLUMWORD/);
  assert.match(await text(tab.root.locator(".spec-needs")), /MEDLARWORD/);
  assert.match(await text(tab.row("helm").locator(".spec-toggle")), /SLOEWORD/);
  await tab.row("helm").locator(".spec-toggle").click();
  await until("its words are shown", async () => /BULLACEWORD/.test(await text(tab.row("helm"))));

  const none = (what: string, answer: string) => {
    for (const word of words) assert.equal(answer.includes(word), false, `${what} has ${word}: …${answer.slice(Math.max(0, answer.indexOf(word) - 200), answer.indexOf(word) + 80)}…`);
  };
  // A public share, as its link's reader gets it, on the port that serves nothing else.
  const preview = await call<{ cut?: unknown }>(t, "GET", `/api/session-shares/preview?session=${chat.id}`);
  none("the preview", JSON.stringify(preview));
  for (const mode of ["snapshot", "live"]) {
    // Only the user's own page may make a link.
    const { links } = await tab.page.evaluate(async (body) => (await fetch("/api/session-shares", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json() as Promise<{ links: { link: string }[] }>,
      { sessionId: chat.id, title: "Boats", mode, ...(mode === "snapshot" ? { cut: preview.cut } : {}), expiresInDays: 1, recipients: ["Ana"], anyone: false });
    const { origin, pathname } = new URL(links[0]!.link), key = pathname.split("/").at(-1)!;
    assert.notEqual(origin, t.base, "a listener of its own");
    const got = await fetch(`${origin}/api/s/${key}`), seen = await got.text();
    assert.ok(got.ok && seen.includes("Boats need better rules"), `the ${mode} share shows the chat: ${got.status} ${seen.slice(0, 300)}`);
    none(`the ${mode} share`, seen);
    assert.doesNotMatch(seen, /sova-spec-kept|agreed\.md/);
    const asked = await fetch(`${origin}/api/sessions/spec?path=${encodeURIComponent(chat.path)}`);
    assert.notEqual(asked.status, 200, "the share's port has no Spec tab");
  }
  await tab.close();
  // Another computer asking through its own Sova.
  const at = `/api/sessions/spec?path=${encodeURIComponent(chat.path)}`, view = await chat.view(), w = view.groups.flatMap((g) => g.works ?? [])[0]!;
  const parts = ["agreed", "division", "differing"].map((part) => `${at}&part=${part}&work=${w.key}`);
  parts.push(...view.groups.flatMap((g) => g.rows).map((r) => `${at}&detail=${r.key}`));
  for (const url of [at, ...parts, `${at}&part=report&work=${w.key}&report=${w.reports[0]!.key}`, `/api/transcript?path=${encodeURIComponent(chat.path)}`, `/api/transcript?path=${encodeURIComponent(chat.path)}&wire=2&view=light`]) {
    const got = await fetch(`${t.base}${url}`, { headers: { "x-sova-token": t.token, "x-sova-relayed": "1" } }), seen = await got.text();
    none(`relayed ${got.status} ${url.slice(0, 60)}`, seen);
    if (url.startsWith(at)) assert.doesNotMatch(seen, /"agreed"|"works"/, "nothing of the work either");
  }
  // The chat's sockets, a page's and a watcher's.
  for (const socket of ["chat", "watch"]) {
    const heard: string[] = [], ws = new WebSocket(`${t.base.replace("http", "ws")}/ws/${socket}?path=${encodeURIComponent(chat.path)}`, { headers: { Cookie: `${authCookieName(t.agentDir)}=${t.token}`, Origin: t.base } });
    ws.on("message", (data) => void heard.push(String(data)));
    await until(`the ${socket} socket sends the chat`, () => heard.join("").includes("Went on, with the list there."), 20_000).finally(() => ws.terminate());
    none(`the ${socket} socket`, heard.join(""));
    assert.doesNotMatch(heard.join(""), /sova-spec-kept/);
  }
  // The agent was never told any of it by Sova: only the worker's own calls hold the words.
  for (const word of words) assert.equal((await t.model.state(word)).has, 0, `${word} was sent to the model`);
  t.log?.("what only the tab may show: not in a share, a relayed request or the agent's context");
}
