// What becomes of the differences after a piece of work is marked done (§tools.spec-agreed/differences-card,
// §app.subagents-pane/spec-tab-work, -differences, -kept): left, accepted or changed, before a landing or after it. Each
// act is one whole journey: a chat that does what spec/AGREED.md section 4 says, workers that fix and check again, the
// project's own queue, and what the open tab says at every step, up to the chat opened again after its worktree went.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bash, agreedOf, builtOf, call, git, landing, type Late, LiveChat, NOT_SETTLED, nothingPrivate, pid, plain, says, Tab, type Target, text, until, Work } from "./session-spec-run.test.helper";
import type { SessionWorktreeInfo } from "../shared/protocol";
import type { Step } from "./session-spec-model.test.helper";

const openOf = (n: string) => `${builtOf(n)} ${NOT_SETTLED(`the ${n} is in numbers too`)}`;
const KEEP = "Keep it as built", CHANGE = "Change it to what we agreed";
const line = (left: number) => (left ? `checked; ${left} difference${left === 1 ? "" : "s"} not settled` : undefined);
const cap = (n: string) => n[0]!.toUpperCase() + n.slice(1);

/** What the tab says of one piece of work. `dots`: its step line as drawn, left to right, the optional ones in brackets. */
export interface Seen {
  dots: string; closed: string; sentence: string; chip: string;
  /** The optional block's title and count, and the quiet line; null: there is none. */
  block: string | null; left: string | null;
  /** The Differences section's own count, and each question's state. */
  meta: string | null; entries: Record<string, string>;
  /** Each row's word about its difference. */
  rows: Record<string, string>;
  /** Each row's state: what its check came to, then Landed. */
  states: Record<string, string>;
  /** What the End check section says of the report beside the fixes. */
  again: string | null;
  /** The opened Marked done step's own words. */
  marked: string | null;
  /** The opened steps' words, commits left out, and the time one shows. */
  facts: Record<string, string>; times: Record<string, string>;
  /** The Team and End check sections' own words, a time left out. */
  team: string | null; check: string | null;
  /** Earlier work of the same folder and name, a line above each: closed, its dots, its steps' words, and its list, `kept` when it says so. */
  earlier: Earlier[];
}
export interface Earlier { closed: string; dots: string; facts: Record<string, string>; lines: number; kept: boolean }
/** The opened list's steps, its Optional heads, and what the tab says needs the reader. */
interface Opened { list: string; optionalHeads: number; needs: number; decisions: string[]; twice: string[] }
const LETTER: Record<string, string> = { agreed: "A", promises: "P", divided: "V", built: "B", check: "C", marked: "M", landed: "L", differences: "D", fixes: "F" };
const DOT: Record<string, string> = { done: "●", todo: "○", "not-kept": "–" };
/** Behind the marked commit while the branch has a commit newer than its mark. */
const NEWER = ", newer work since";
/** The steps before the mark. */
export const BUILT = "A● P● B● C●";

/** A piece of work whose promises are all worded alike, each built as less than was agreed. */
export class Settling extends Work {
  constructor(chat: LiveChat, name: string, readonly names: string[], readonly cards = true) { super(chat, name); }
  q(n: string) { return `q${this.names.indexOf(n) + 1}`; }
  private round = 0;
  /** The promise as the draft has it now. */
  says(n: string): string {
    const text = readFileSync(`${this.dir}/spec/claims/app/boat.md`, "utf8");
    return text.includes(openOf(n)) ? "open" : text.includes(builtOf(n)) ? "built" : text.includes(agreedOf(n)) ? "agreed" : "other";
  }
  official(n: string): string {
    const text = git(this.root, "show", "master:.sova/spec/claims/app/boat.md");
    return text.includes(openOf(n)) ? "open" : text.includes(builtOf(n)) ? "built" : text.includes(agreedOf(n)) ? "agreed" : "other";
  }
  reports(what: string): Step { return { call: "write", args: { path: `${this.dir}/reports/check.md`, content: `# Check of ${this.name}\n\n${what}\n` } }; }
  align(...ops: Record<string, unknown>[]): Step { return { call: "align", args: { ops } }; }
  fix(q: string, step: string, worker: string): Step { return this.align({ op: "fix", q, step, worker }); }
  /** The change itself, in the code. */
  numbers(n: string): Step { return bash(`cd ${JSON.stringify(this.tree)} && echo 'export const v = 3.${this.round};' > src/${n}.ts && git add src && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m 'The ${n} in numbers too'`); }
  spawn(name: string, prompt: string): Step { return { call: "agent_ops", args: { op: "spawn", agents: [{ name, prompt, cwd: this.tree }] } }; }
  /** Everything up to the reply that shows the differences: the list, the promises, the code, the check, then, in that one
   * reply, each promise with what was built and the sentence, its review, which says that they differ, the card and the mark.
   * `mark` false: the old procedure. `draft` false: the review forgets to name the draft. */
  async checked(o: { mark?: boolean; words?: string; draft?: boolean } = {}) {
    const { names } = this, count = line(names.length)!;
    await this.start();
    await this.writeList();
    await this.chat.say("Write the promises and build them.", [...names.map((n) => this.edit(plain(n), agreedOf(n))), this.draftTool("first-wording"), this.code(names, `Built ${this.name}`), says("Built.")]);
    await this.chat.say("Check it.", [
      this.reports(`${names.length} differ: in words only.`),
      ...(o.mark === false ? [] : names.map((n) => this.edit(agreedOf(n), openOf(n)))),
      ...(o.draft === false ? this.finds(names, "disagreement", "It is in words only.", false) : this.compares(names, "disagreement", "It was agreed in numbers too, and is in words only.")),
      ...(this.cards ? [this.card(Object.fromEntries(names.map((n) => [n, [`The ${n}`, `Words and numbers were agreed for the ${n}. It has words only. Keep that?`]])))] : []),
      ...(o.mark === false ? [] : [...this.notes(names), this.done(count)]),
      says(o.words ?? `${names.length} of these differ from what we agreed. They are on the card, and you may leave them.`),
    ]);
  }
  /** The card's title names one promise in the singular. */
  override card(differ: Record<string, [string, string]>): Step {
    const step = super.card(differ), n = Object.keys(differ).length;
    assert.ok("call" in step);
    const card = (step.args.ops as { title: string; questions: { ask: string }[] }[])[0]!;
    if (n === 1) card.title = "1 place where this work differs from what you agreed";
    // Any of them may be answered, and the draft tool keeps no path on a promise.
    for (const q of card.questions) q.ask = q.ask.replace(/ See .*$/, "");
    return step;
  }
  /** Accepted as built: the promise without the sentence, the decision, the user's agreement, a review and a note on it, and a line on the list. */
  accepts(n: string): (Step | Late)[] { return [this.edit(openOf(n), builtOf(n)), () => this.recorded(this.q(n)), this.draftTool("agree", "--id", pid(n), "--by", "the user", "--verification", "Kept as built, on the card."), ...this.compares([n], "updated", "The user keeps it as it was built."), ...this.notes([n]), this.listed(`the ${n} stays in words only`)]; }

  /** Sent back: a worker that fixes when it is let go and says that the promise, which still says what was built, is out of date, then another that checks again when it is; each one's end wakes the
   * chat, which records it on the card and goes on. `sends`: the steps of the chat's own turn, after the answer. `first`: a draft of its own, whose first wording can
   * only be saved once it changes a promise. */
  async change(n: string, o: { finds?: "matches" | "differs"; q?: string; left?: number; later?: boolean; again?: (Step | Late)[]; record?: boolean; first?: boolean } = {}) {
    const finds = o.finds ?? "matches", q = o.q ?? this.q(n), key = `${this.name}-${n}-${++this.round}`, record = o.record ?? this.cards;
    const fixer = `${cap(n)} builder${this.round > 1 ? ` ${this.round}` : ""}`, checker = `${cap(n)} checker${this.round > 1 ? ` ${this.round}` : ""}`;
    const settles: (Step | Late)[] = finds === "differs" || o.later ? [] : [this.edit(openOf(n), agreedOf(n)), ...(o.first ? [this.draftTool("first-wording")] : []), ...(record ? [() => this.recorded(q)] : []), ...this.compares(this.names, "updated", "It says what is built now."), ...this.notes(this.names), this.done(line(o.left ?? 0))];
    const said = finds === "differs" ? `The ${n} still differs.` : o.later ? `The ${n} is right now. Its promise waits for the landing.` : `The ${n} is right now, and the branch is marked done.`;
    const checked = await this.chat.answers([...(record ? [this.fix(q, finds, checker)] : []), ...settles, ...(o.again ?? []), says(said)]);
    const fixed = await this.chat.answers([...(record ? [this.fix(q, "fixed", fixer)] : []), this.spawn(checker, `Check ${pid(n)} again. You didn't build it. [[run ${key}-check]]`), says(`The ${n} is fixed. Someone else checks it again.`)]);
    const { model } = this.chat.t;
    await model.script(`${key}-fix`, [{ hold: `${key}-fix`, then: this.numbers(n) }, this.report(fixer, n, "yes"), ...this.finds([n], "stale", "The code has numbers now, and the promise says words only."), says(`The ${n} has its numbers. ${fixed.tag}`)]);
    await model.script(`${key}-check`, [{ hold: `${key}-check`, then: this.reports(`Checked again: the ${n} ${finds}.`) }, says(`I looked: it ${finds}. ${checked.tag}`)]);
    return {
      fixer, checker,
      sends: [this.spawn(fixer, `Build ${pid(n)}. It was agreed that the ${n} is in numbers too. [[run ${key}-fix]]`), ...(record ? [this.fix(q, "sent", fixer)] : [])] as (Step | Late)[],
      fixes: async () => { await model.go(`${key}-fix`); await fixed.ends(); },
      checks: async () => { await model.go(`${key}-check`); await checked.ends(); },
    };
  }

  /** This worktree's row, as the page has it. */
  private async treeRow() {
    const { worktrees } = await call<{ worktrees?: SessionWorktreeInfo[] }>(this.chat.t, "GET", `/api/insights/session?path=${encodeURIComponent(this.chat.path)}`);
    return worktrees?.find((w) => w.path === this.tree);
  }
  /** Landed by the user's button. `n`: a promise that then says `has`. */
  async lands(tab: Tab, n: string, has: string) {
    // A folder made again is unknown to the server for a few seconds more, and its row offers no Land until then.
    await until("the row offers Land", async () => !!(await this.treeRow())?.mergeServed, 15_000);
    const before = git(this.root, "rev-parse", "master");
    await landing(tab.page, this.tree);
    await this.landed(before, n, has);
  }
  async landed(before: string, n: string, has: string) {
    await until("the queue landed it", () => git(this.root, "rev-parse", "master") !== before, 90_000).catch(async (e: Error) => {
      throw new Error(`${e.message}\n${JSON.stringify(await call(this.chat.t, "POST", "/api/project-services/merge.status", { project: this.root })).slice(0, 4000)}`);
    });
    assert.equal(this.official(n), has, `${n}, as it is official now`);
    // The queue still writes the landing's receipt into the folder after master has moved: it is done once the row says landed.
    const tip = git(this.root, "rev-parse", "master");
    await until("the queue is done", async () => { const q = (await this.treeRow())?.queue; return q?.state === "landed" && !!q.landed && tip.startsWith(q.landed.sha); }, 30_000);
  }

  /** What this reader opened in each tab. */
  private static opened = new WeakMap<Tab, Set<string>>();
  /** One reading of the tab, whole: everything in one question to the page, so it is never half from before a change and
   * half from after it. A part that isn't there reads as not there. */
  async seen(tab: Tab, branch = this.branch): Promise<Seen & Opened> {
    const opened = Settling.opened.get(tab) ?? new Set<string>();
    Settling.opened.set(tab, opened);
    for (const end = Date.now() + 20_000; ;) {
      // What is read must be open. What has gone since is no fault: the next reading says so.
      for (const head of await tab.root.evaluate((all, branch) => {
        const root = all.querySelector(`[data-branch="${branch}"]`) ?? all;
        return [".spec-steps-head", ...["differences", "check", "promises"].map((k) => `[data-section="${k}"] button.spec-fold`)].flatMap((sel) => [...root.querySelectorAll<HTMLElement>(sel)].flatMap((head, i) => {
          if (head.getAttribute("aria-expanded") === "true") return [];
          head.click();
          return [`${branch} ${head.closest("[data-earlier]")?.getAttribute("data-earlier") ?? ""}${sel} ${sel === ".spec-steps-head" ? "" : i}`];
        }));
      }, branch)) {
        // What was opened stays so, whatever the tab reads again (§app.subagents-pane/spec-tab-work).
        assert.ok(!opened.has(head), `${head} was opened, and is folded again`);
        opened.add(head);
      }
      await until("what was opened is read", async () => !(await tab.root.locator('[data-section] [aria-busy="true"], [data-earlier] [aria-busy="true"]').count()));
      const { folded, ...seen } = await this.reads(tab, branch);
      // Drawn only after the opening above: a draft caught while its folder was being deleted once had no step line for a moment.
      if (!folded) return seen;
      assert.ok(Date.now() < end, `${branch}: a part of the tab never stays open`);
    }
  }
  private reads(tab: Tab, branch: string): Promise<Seen & Opened & { folded: boolean }> {
    return tab.root.evaluate((tab, { names, branch, LETTER, DOT }) => {
      // This work's own block: follow-up work on a new branch has another. What stands above the blocks is the whole tab's.
      const root = tab.querySelector(`[data-branch="${branch}"]`) ?? tab, top = (sel: string) => words(tab.querySelector(sel));
      // Earlier work of the same name stands above, with a step line of its own: never read as this one's.
      const own = (el: Element) => !el.closest("[data-earlier]");
      const words = (el: Element | null | undefined) => (el ? (el as HTMLElement).innerText.replace(/\s+/g, " ").trim() : null);
      const all = (sel: string, at: Element = root) => [...at.querySelectorAll(sel)].filter((el) => at !== root || own(el)), one = (sel: string) => words(all(sel)[0]);
      const hash = (s: string | null) => (s ?? "").replace(/\bat [0-9a-f]{7}\b/g, "at #");
      const dot = (step: string | null, state: string | null) => `${LETTER[step!]}${DOT[state!]}`;
      const drawn = (heads: Element[]) => heads.map((el) => { const s = all("i", el).map((i) => dot(i.getAttribute("data-dot"), i.getAttribute("data-step-state"))).join(" "); return el.hasAttribute("data-optional") ? `(${s})` : s; }).join(" ");
      const facts = (steps: Element[]) => Object.fromEntries(steps.map((el) => [el.getAttribute("data-step"), hash(words(el.querySelector(".spec-step-fact")))]));
      const steps = all(".spec-step-list li");
      const rows = names.flatMap(([n, id]) => {
        const facts = all('[data-fact="differs"]', root.querySelector(`article[data-promise="${id}"]`) ?? document.createElement("i"));
        return facts.length ? [[n, facts.map(words).join(" | ")]] : [];
      });
      const states = names.flatMap(([n, id]) => { const el = root.querySelector(`article[data-promise="${id}"] .spec-state`); return el ? [[n, words(el)]] : []; });
      const block = top(".spec-optional .spec-need-title");
      return {
        folded: all(".spec-steps-head, [data-section] button.spec-fold", tab).some((el) => root.contains(el) && el.getAttribute("aria-expanded") !== "true" && !el.closest('[data-section="agreed"], [data-section="team"]')),
        dots: drawn(all(".spec-steps-head .spec-dots")), closed: hash(one(".spec-steps-line")), sentence: hash(one(".spec-say")), chip: all("[data-work]").map(words).join("|").toLowerCase(),
        block: block && [block, top(".spec-optional .spec-optional-count")].filter(Boolean).join(" "), left: one(".spec-left p"), meta: one('[data-section="differences"] .spec-section-meta'),
        entries: Object.fromEntries(all('[data-section="differences"] [data-question]').map((el) => [el.getAttribute("data-question"), words(el.querySelector(".spec-difference-state"))])),
        rows: Object.fromEntries(rows), states: Object.fromEntries(states), again: /(Written again after|Not written again since) the last fix on record\./.exec(one('[data-section="check"]') ?? "")?.[0] ?? null,
        marked: hash(one('.spec-step-list li[data-step="marked"] .spec-step-fact')) || null,
        facts: facts(steps), times: Object.fromEntries(steps.flatMap((el) => { const time = el.querySelector("time")?.getAttribute("datetime"); return time ? [[el.getAttribute("data-step"), time]] : []; })),
        team: one('[data-section="team"] .spec-section-meta'), check: one('[data-section="check"] .spec-section-meta')?.replace(/^(Report written) .+/, "$1") ?? null,
        earlier: [...root.querySelectorAll(".spec-steps[data-earlier]")].map((el) => ({ closed: hash(words(el.querySelector(".spec-steps-line"))), dots: drawn(all(".spec-steps-head .spec-dots", el)), facts: facts(all(".spec-step-list li", el)),
          lines: all(".spec-earlier-list [data-line]", el).length, kept: /Kept with this chat on /.test(words(el.querySelector(".spec-earlier-list")) ?? "") })),
        list: steps.map((el) => dot(el.getAttribute("data-step"), el.getAttribute("data-step-state"))).join(" "),
        optionalHeads: all(".spec-step-groups h5").filter((h) => /^optional$/i.test(words(h)!)).length, needs: all(".spec-needs li", tab).length,
        // More than one row of a promise here.
        twice: names.flatMap(([n, id]) => (all(`article[data-promise="${id}"]`).length > 1 ? [n] : [])),
        // Every place that says a decision is wanted: a row's state, the block's count, the filter.
        decisions: (words(tab)!.match(/decisions? needed|needs? a decision/gi) ?? []) as string[],
      };
    }, { names: this.names.map((n) => [n, pid(n)] as const), branch, LETTER, DOT });
  }

  /** The tab comes to say all of `want` by itself; then what holds at every step is looked at too. `branch`: another block than the first work's. */
  async shows(tab: Tab, when: string, want: Partial<Seen>, branch = this.branch): Promise<Seen> {
    const reads = tab.reads.length, read = async () => { const now = await this.seen(tab, branch); at = new Date(); return now; };
    let at = new Date(), got = await read();
    const mine = () => Object.fromEntries(Object.keys(want).map((k) => [k, got[k as keyof Seen]]));
    await until(when, async () => JSON.stringify(mine()) === JSON.stringify(want) || (got = await read(), false), 40_000).catch(async (e: Error) => {
      // Which one is behind, the reader (its error), the page or the server's answer.
      const server = (await this.chat.view()).groups.flatMap((g) => (g.works ?? []).map((w) => w.differences));
      assert.deepEqual(mine(), want, `${when}\n${e.message}\nlast read ${Math.round((Date.now() - at.getTime()) / 100) / 10} s before this, at ${at.toISOString()}: ${JSON.stringify(got, null, 1)}\nthe page asked ${tab.reads.length - reads} times meanwhile\nthe server says now: ${JSON.stringify(server)}\nthe chat's last change of the card: ${this.chat.results("align").at(-1)?.details?.line}`);
      throw e;
    });
    this.chat.t.log?.(`  ${when}: ${got.dots} · ${got.closed} · ${got.sentence} · ${got.chip} · ${Object.entries(got.states).map(([n, s]) => `${n} ${s}`).join(", ")}`);
    // The step and the word on the block never contradict each other: a mark that is there and no longer counts says why.
    const newer = (got.marked ?? "").endsWith(NEWER), beside = `${when}: "${got.chip}" beside "Marked done ${got.marked}"`;
    if (got.dots.includes("M●") && /^(not marked done|in progress)/.test(got.chip)) assert.ok(newer, beside);
    if (newer) assert.doesNotMatch(got.chip, /^(ready to land|marked done|landing specs|drafts to land|landed)/, beside);
    // No empty step in front of a ticked one, whichever of the two kinds.
    assert.doesNotMatch(got.dots, /○.*●/, `${when}: an empty step stands in front of a ticked one`);
    // The opened list has the same steps in the same order, the optional ones under a head of their own.
    assert.equal(got.list, got.dots.replace(/[()]/g, ""), `${when}: the opened list`);
    assert.equal(got.optionalHeads, got.dots.includes("(") ? 1 : 0, `${when}: the Optional head`);
    assert.equal(got.needs, 0, `${when}: nothing needs the reader`);
    assert.deepEqual(got.decisions, [], `${when}: nor is a decision wanted: ${JSON.stringify(got.states)}`);
    assert.deepEqual(got.twice, [], `${when}: one row for each promise`);
    assert.deepEqual(got.earlier, want.earlier ?? [], `${when}: earlier work of the same name`);
    await this.waitsForNobody(tab, when);
    return got;
  }

  private shownCard(tab: Tab) { return tab.page.locator("#transcript article.align-doc").filter({ hasText: /places? where this work differs from what you agreed/ }).last(); }
  /** Said on the page itself: `picks` ticked on the card ("q1 with a"), `words` typed beside them, and Send. */
  async byPage(tab: Tab, picks: string[], words: string, steps: (Step | Late)[]) {
    const { tag, ends } = await this.chat.answers(steps), card = this.shownCard(tab);
    for (const pick of picks) await card.locator("label.align-q-pick").filter({ has: tab.page.getByRole("radio", { name: new RegExp(`^Answer ${pick}:`) }) }).click();
    await tab.page.locator(".composer-input").fill([words, tag].filter(Boolean).join(" "));
    await tab.page.getByRole("button", { name: "Send", exact: true }).click();
    await until("the message is in the chat", () => this.chat.lines().some((l) => l.message?.role === "user" && JSON.stringify(l.message.content).includes(tag)), 30_000);
    await ends();
  }
  /** The differences answered once the first worktree is gone: a new branch, with a draft of its own of the same name. With
   * the first one's `name` again, the branch and the folder are the same too, as after a clean-up that deletes the branch. */
  async follows(name: string, answer: string, decision: string) {
    if (name === this.name) git(this.root, "branch", "-D", this.branch);
    await this.chat.say(`al_1: my answers: ${answer}.`, [this.answer("q1", decision), { call: "worktree", args: { action: "create", name } }, says("The first folder is gone, so this goes on a new branch.")]);
    this.tree = git(this.root, "worktree", "list", "--porcelain").split("\n").find((l) => l.startsWith("worktree ") && l.endsWith(`-${name}`))!.slice("worktree ".length);
  }

  /** The follow-up draft's own list: the one line the answer made. */
  lists(words: string): Late { return (turn) => ({ call: "write", args: { path: `${this.dir}/agreed.md`, content: `Replies are message ids in chat ${this.chat.id}.\n\n- A1. You accepted (${turn}, "${words}"): ${words}.\n` } }); }

  /** The earlier work's own list, a line above, opened: the first one's four lines, to read, and the way to a reply of the user's. */
  async earlierList(tab: Tab) {
    const list = tab.root.locator(".spec-steps[data-earlier] .spec-earlier-list");
    await this.seen(tab);
    await until("the earlier work's own list", async () => (await list.locator("[data-line]").count()) === 4 && /Show the deck plan/.test(await text(list)));
    await tab.lands(list.locator('[data-line="A1"] button'), /Boats need better rules/);
  }

  /** The card of differences, its questions answered, on screen: no Begin and no hint of it, for the chat acts by itself. */
  async noBegin(tab: Tab, when: string) {
    const card = this.shownCard(tab);
    await card.scrollIntoViewIfNeeded();
    const words = await text(card);
    assert.match(words, /Decided/i, `${when}: the answered card is on screen`);
    assert.equal(await card.getByRole("button", { name: "Begin" }).count(), 0, `${when}: no Begin`);
    assert.doesNotMatch(words, /type what to change below/i, `${when}: no hint of it`);
  }

  /** Nothing anywhere says this chat waits for the user. */
  async waitsForNobody(tab: Tab, when: string) {
    const { t, id, path } = this.chat, row = (await call<Record<string, unknown>[]>(t, "GET", "/api/sessions")).find((s) => s.path === path)!;
    assert.deepEqual([row.align, row.alignOpen, row.signals], [undefined, undefined, undefined], `${when}: the chat's row`);
    const { items } = await call<{ items: { id: string; kind: string; tier: string }[] }>(t, "GET", "/api/overseer/attention");
    assert.deepEqual(items.filter((i) => i.id === id && (i.tier === "act" || ["open-questions", "asks-you", "unverified"].includes(i.kind))).map((i) => i.kind), [], `${when}: Needs you, briefs and push`);
    // Nor does Sova ask the chat for anything: a marked branch whose promise is just being rewritten is no fault.
    assert.doesNotMatch(this.chat.text(), /Requests from Sova's merge queue/, `${when}: no request to the chat`);
    // What the page draws: the badge in the message box, and the chat's own row.
    assert.equal(await tab.page.locator(".composer-field .waiting-badge-count").count(), 0, `${when}: the badge's number`);
    assert.equal(await tab.page.locator(".composer-field .waiting-badge-dot").count(), 0, `${when}: the badge's dots`);
    assert.doesNotMatch((await tab.page.locator(".sidebar .session-sigil").evaluateAll((els) => els.map((el) => el.getAttribute("title") ?? ""))).join(" "), /open question|alignment/, `${when}: the row's sigil`);
    const { groups } = await call<{ groups: unknown[] }>(t, "GET", `/api/sessions/spec?path=${encodeURIComponent(path)}`);
    assert.ok(groups.length);
    const trees = JSON.stringify((await call<{ worktrees?: { readiness?: { chat?: { openQuestions?: number } } }[] }>(t, "GET", `/api/insights/session?path=${encodeURIComponent(path)}`)).worktrees ?? []);
    assert.doesNotMatch(trees, /"openQuestions"/, `${when}: the note on its branch's row`);
  }

  /** The worktree goes; what a chat opened again says, and what it is to say once more after a restart. Its dots are those read
   * just before, whatever they were: `want` says them once more, by hand. */
  async goes(tab: Tab, want: Partial<Seen>): Promise<Reopen> {
    const before = await this.shows(tab, `${this.name}, just before its worktree goes`, { dots: want.dots! });
    this.remove();
    const all: Partial<Seen> = { ...want, ...keptOf(before), chip: "landed · cleaned up" };
    const after = await this.shows(tab, `${this.name}, its worktree gone`, all);
    assert.equal(after.times.check, before.times.check, "the report's time is kept, though the report isn't");
    await nothingPrivate(this.chat);
    await tab.close();
    return { path: this.chat.path, name: this.name, names: this.names, cards: this.cards, want: all };
  }
  /** The follow-up's worktree goes as well. In a page opened anew: the block says nothing new, so an old one proves nothing. */
  async goesToo(tab: Tab, want: Partial<Seen>, second?: Reopen["second"]): Promise<Pick<Reopen, "want" | "second">> {
    const read = (branch: string, dots: string, earlier?: Earlier[]) => this.shows(tab, `${branch}, just before the second worktree goes`, { dots, ...(earlier ? { earlier } : {}) }, branch);
    const kept = keptOf(await read(this.branch, want.dots!, want.earlier)), mine = { ...want, ...kept, facts: { ...kept.facts, ...want.facts } }, theirs = second && { branch: second.branch, want: { ...second.want, ...keptOf(await read(second.branch, second.want.dots!)) } };
    await tab.close();
    this.remove();
    const anew = await Tab.open(this.chat.t, this.chat.path);
    await this.shows(anew, `${this.name}, its second worktree gone too`, mine);
    if (theirs) await this.shows(anew, `${theirs.branch}, gone too`, theirs.want, theirs.branch);
    await nothingPrivate(this.chat);
    await anew.close();
    return { want: mine, ...(theirs ? { second: theirs } : {}) };
  }
}
/** What a clean-up leaves of the step line: every dot as it was, and in words what wasn't kept. */
export function keptOf({ dots, facts, team, check }: Seen): Pick<Seen, "dots" | "facts" | "team" | "check"> {
  const reports = !!team && /report/.test(team);
  return { dots, facts: { ...facts, promises: facts.promises!.replace("first wording saved", "first wording not kept"), ...("divided" in facts ? { divided: "Not kept" } : {}), ...(reports ? { built: "Reports not kept" } : {}), ...("check" in facts && check !== "None on record yet" ? { check: "Report not kept" } : {}) },
    team: team && "Not kept", check: check && "Report not kept" };
}
/** The first work as the line above a follow-up that took its folder and name: what it was before, less the optional pair and the mark's own words. */
export function earlierOf({ want }: Reopen, lines = 4): Earlier {
  const { differences: _, fixes: __, ...facts } = want.facts!;
  return { closed: "Earlier work · Landed · master at #", dots: want.dots!.replace(/ \(.*?\)/, ""), facts: { ...facts, marked: "at #" }, lines, kept: true };
}

/** What a journey leaves for a visit after the server was started again. */
export interface Reopen { path: string; name: string; names: string[]; cards: boolean; want: Partial<Seen>; reply?: string; /** Follow-up work with a block of its own. */ second?: { branch: string; want: Partial<Seen> } }
export async function openedAgain(t: Target, was: Reopen) {
  const chat = new LiveChat(t, was.path), work = new Settling(chat, was.name, was.names, was.cards), before = chat.text(), tab = await Tab.open(t, was.path);
  await work.shows(tab, `${was.name}, opened again after a restart`, was.want);
  if (was.second) await work.shows(tab, `${was.second.branch}, opened again after a restart`, was.second.want, was.second.branch);
  if (was.want.earlier) await work.earlierList(tab);
  if (was.reply) await linkLands(tab, was.reply);
  await tab.shot(`40-${was.name}-reopened`);
  await tab.close();
  assert.equal(chat.text(), before, "opening and reading wrote nothing");
}

export const LANDED = "Landed. The promises are official.", KEPT_WITH = " What you agreed is kept with this chat.";
export const chat = (t: Target, minor = ["spec", "align"]) => LiveChat.start(t, t.project, minor);

/** The user's first case: landed as it is, then answered in the same chat, fixed on the same branch, and landed again. */
export async function landedThenFixed(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "landed-then-fixed", ["swell", "depth"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "marked done with the card open", {
    dots: `${BUILT} M● L○ (D○ F○)`, sentence: "Checked; 2 differences not settled.", chip: "ready to land", closed: "Marked done · at # · Differences: 2 not answered",
    block: "2 differences from what you agreed · optional", left: null, meta: "2 not settled", entries: { q1: "Not answered", q2: "Not answered" }, rows: { swell: "Differs · not answered", depth: "Differs · not answered" }, states: { swell: "Checked", depth: "Checked" }, again: null,
  });
  await tab.lands(tab.optional.getByRole("button"), /2 places where this work differs/);
  await tab.shot("20-marked-with-the-card");
  await work.lands(tab, "swell", "open");
  const two = " 2 differences are not settled, and their promises say so.";
  await work.shows(tab, "landed, nothing answered", { dots: `${BUILT} M● L● (D○ F○)`, sentence: `${LANDED}${two}`, chip: "landed", closed: "Landed · master at # · Differences: 2 left open", block: null, left: "2 not answered. You can still answer them.", entries: { q1: "Left open", q2: "Left open" }, rows: { swell: "Difference left open", depth: "Difference left open" }, states: { swell: "Landed", depth: "Landed" } });
  await tab.shot("21-landed-with-the-card");

  // Back in the chat. One answer alone changes nothing.
  await work.chat.say("al_1: my answers: 1a.", [work.answer("q1", KEEP), says("Noted. One more is open, so nothing is changed yet.")]);
  await work.shows(tab, "half answered after the landing", { dots: `${BUILT} M● L● (D○ F○)`, sentence: `${LANDED}${two}`, closed: "Landed · master at # · Differences: 1 left open", left: "1 not answered. You can still answer it.", entries: { q1: "Answered, not applied: the promise still says it isn't settled.", q2: "Left open" }, rows: { swell: "Differs · answered", depth: "Difference left open" } });
  assert.deepEqual([work.says("swell"), work.says("depth")], ["open", "open"], "a half answer changes no promise");

  // The other: seen between the answer and what is done about it, then the whole of it.
  const change = await work.change("depth");
  const [first, ...rest] = [...work.accepts("swell"), ...change.sends];
  const turn = work.chat.say("al_1: my answers: 2b.", [work.answer("q2", CHANGE), { hold: "both-answered", then: first as Step }, ...rest, says("One is applied, one is with a worker.")]);
  // The answer is on the card already, and the open tab reads again when the turn ends: here the reader asks sooner.
  await until("the answer is on the card", () => (work.chat.results("align").at(-1)?.details?.line ?? "").includes("q2 decided"));
  await tab.root.getByRole("button", { name: "Refresh" }).click();
  await work.shows(tab, "both answered, nothing applied yet", { dots: `${BUILT} M● L● (D○ F○)`, closed: "Landed · master at # · Differences: 2 answered, not applied", left: null, entries: { q1: "Answered, not applied: the promise still says it isn't settled.", q2: "Answered, not applied: the promise still says it isn't settled." } });
  await t.model.go("both-answered");
  await turn;
  await work.shows(tab, "one applied, one being changed", { dots: `${BUILT} M● L● (D● F○)`, closed: "Landed · master at # · Fixes: 1 being changed", marked: "at #", meta: "1 not settled", entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: `Being changed · ${change.fixer}` }, rows: { swell: "Differs · answered", depth: "Being changed" } });
  assert.deepEqual([work.says("swell"), work.says("depth")], ["built", "open"], "a promise says it isn't settled until the change is checked");
  await work.noBegin(tab, "answered after the landing");
  await tab.shot("22-being-changed");
  await change.fixes();
  await work.shows(tab, "fixed, not checked again", { dots: `${BUILT} M● L● (D● F○)`, closed: "Landed · master at # · Fixes: 1 not checked again yet", marked: `at #${NEWER}`, meta: "1 not settled", entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: "Changed, not checked again yet" }, rows: { swell: "Differs · answered", depth: "Changed · not checked again" }, states: { swell: "Checked", depth: "Landed" }, again: "Not written again since the last fix on record." });
  assert.equal(work.says("depth"), "open");
  await change.checks();
  const done = { dots: `${BUILT} M● L● (D● F●)`, meta: "2 of 2 answered", entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: "Changed and checked again" }, rows: { swell: "Differs · answered", depth: "Changed · checked again" } };
  await work.shows(tab, "changed, checked again and marked again", { ...done, states: { swell: "Checked", depth: "Checked" }, chip: "ready to land", marked: "at #", closed: "Landed · master at # · Fixes: 1 changed and checked again", again: "Written again after the last fix on record." });
  assert.equal(work.says("depth"), "agreed");
  assert.match(await text(tab.section("differences").locator('[data-question="q2"]')), new RegExp(`Answered: ${CHANGE} As the chat recorded it: fixed [^·]+ · ${change.fixer}; checked again [^·]+ · ${change.checker}`));
  await tab.shot("23-changed-and-checked");
  await work.lands(tab, "depth", "agreed");
  assert.equal(work.official("swell"), "built");
  await work.shows(tab, "landed again", { ...done, states: { swell: "Landed", depth: "Landed" }, sentence: `${LANDED} 1 changed and checked again.`, chip: "landed" });
  await work.noBegin(tab, "changed, and landed again");
  await tab.shot("24-landed-again");
  return work.goes(tab, { ...done, sentence: `${LANDED}${KEPT_WITH} 1 changed and checked again.` });
}

/** The user's second case: changed before anything lands. The fixer can't check their own work. */
export async function fixedBeforeLanding(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "fixed-first", ["speed", "price"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path), builder = "Price builder";
  work.chat.refusals = [/fixed q2: someone other than the fixer checks it again/];
  const change = await work.change("price", { again: [work.align({ op: "status", to: "done" })] });
  await work.chat.say("al_1: my answers: 1a, 2b.", [work.align({ op: "decide", q: "q1", decision: KEEP, basis: "stated" }, { op: "decide", q: "q2", decision: CHANGE, basis: "stated" }), ...work.accepts("speed"), ...change.sends, says("One is applied, one is with a worker.")]);
  await work.shows(tab, "answered, being changed, not landed", { dots: `${BUILT} M● (D● F○) L○`, sentence: "Checked. 1 difference not settled.", closed: "Marked done · at # · Fixes: 1 being changed", marked: "at #", block: null, left: null, meta: "1 not settled", rows: { speed: "Differs · answered", price: "Being changed" }, states: { speed: "Checked", price: "Checked" } });
  await work.noBegin(tab, "answered before the landing");
  await tab.shot("25-being-changed-before-landing");
  await change.fixes();
  await work.shows(tab, "fixed, not landed", { dots: `${BUILT} M● (D● F○) L○`, sentence: "Checked. 1 difference not settled.", closed: `Marked done · at #${NEWER} · Fixes: 1 not checked again yet`, marked: `at #${NEWER}`, chip: "not marked done" });
  await work.chat.say("Is it right now?", [work.fix("q2", "matches", builder.toUpperCase()), says("The one who fixed it can't say so. Someone else is at it.")]);
  await work.shows(tab, "the fixer's own word counts for nothing", { dots: `${BUILT} M● (D● F○) L○`, entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: "Changed, not checked again yet" } });
  await change.checks();
  const done = { dots: `${BUILT} M● (D● F●) L○`, meta: "2 of 2 answered", entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: "Changed and checked again" }, rows: { speed: "Differs · answered", price: "Changed · checked again" } };
  await work.shows(tab, "changed, checked again, marked again", { ...done, states: { speed: "Checked", price: "Checked" }, sentence: "Checked. No open difference on record. 1 changed and checked again.", chip: "ready to land", closed: "Marked done · at # · Fixes: 1 changed and checked again", marked: "at #" });
  await tab.shot("26-changed-before-landing");
  await work.lands(tab, "price", "agreed");
  assert.equal(work.official("speed"), "built");
  const over = { ...done, dots: `${BUILT} M● (D● F●) L●` };
  await work.shows(tab, "then landed", { ...over, states: { speed: "Landed", price: "Landed" }, sentence: `${LANDED} 1 changed and checked again.`, chip: "landed", closed: "Landed · master at # · Fixes: 1 changed and checked again" });
  await tab.shot("27-changed-then-landed");
  return work.goes(tab, { ...over, sentence: `${LANDED}${KEPT_WITH} 1 changed and checked again.` });
}

/** Everything kept as it was built, before the landing: nothing is left to fix. */
export async function allAccepted(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "all-accepted", ["heat"]);
  await work.checked({ draft: false });
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "one difference", { dots: `${BUILT} M● L○ (D○ F○)`, sentence: "Checked; 1 difference not settled.", block: "1 difference from what you agreed · optional" });
  await work.chat.say("al_1: my answers: 1a.", [work.answer("q1", KEEP), ...work.accepts("heat"), work.done(), says("Kept as it is, and marked done.")]);
  const all = { dots: `${BUILT} M● (D●) L○`, meta: "1 of 1 answered", entries: { q1: `Answered: ${KEEP} On the promise's record.` }, rows: { heat: "Differs · answered" } };
  await work.shows(tab, "accepted", { ...all, sentence: "Checked. No open difference on record.", chip: "ready to land", closed: "Marked done · at # · Differences: 1 answered", block: null, left: null });
  await work.noBegin(tab, "accepted before the landing");
  await tab.shot("28-all-accepted");
  await work.lands(tab, "heat", "built");
  await work.shows(tab, "accepted, then landed", { ...all, dots: `${BUILT} M● (D●) L●`, sentence: LANDED, chip: "landed" });
  return work.goes(tab, { ...all, dots: `${BUILT} M● (D●) L●`, sentence: `${LANDED}${KEPT_WITH}` });
}

/** Nothing differs in the end: the first check, by a worker, finds something simple, which is mended before there is any card.
 * So there is no optional step at all, and meanwhile nothing asks for a decision. */
export async function noDifferences(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "no-differences", ["light"]);
  await work.start();
  await work.writeList();
  const again = await work.chat.answers([...work.finds(["light"], "updated", "It is in numbers too, as agreed."), ...work.notes(["light"]), work.done(), says("Fixed back to what you agreed: the light has its numbers. All met. Marked done.")]);
  const found = await work.chat.answers([says("One thing is simple to mend. I mend it before I show you anything.")]);
  await t.model.script("light-check", [work.reports("Matches 0 of 1. The light has no numbers: simple to mend."), ...work.finds(["light"], "disagreement", "It has no numbers."), says(`I looked: 1 differs. ${found.tag}`)]);
  await t.model.script("light-check-again", [work.reports("Matches 1 of 1."), says(`I looked again: it matches. ${again.tag}`)]);
  await work.chat.say("Write it, build it and have it checked.", [work.edit(plain("light"), agreedOf("light")), work.draftTool("first-wording"), work.code(["light"], "Built the light"), work.spawn("Light checker", "Check the work. [[run light-check]]"), says("Someone checks it.")]);
  await found.ends();
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "something simple is found, and there is no card", { dots: `${BUILT} M○ L○`, states: { light: "Checked" }, entries: {}, rows: {} });
  await work.chat.say("Go on.", [work.numbers("light"), work.spawn("Second light checker", "Check it again. [[run light-check-again]]"), says("Mended. Someone looks again.")]);
  await again.ends();
  const all = { block: null, left: null, meta: null, entries: {}, rows: {}, again: null };
  await work.shows(tab, "nothing differs", { ...all, dots: `${BUILT} M● L○`, sentence: "Checked. No open difference on record.", chip: "ready to land", closed: "Marked done · at #" });
  await tab.shot("29-no-differences");
  await work.lands(tab, "light", "agreed");
  await work.shows(tab, "nothing differs, landed", { ...all, dots: `${BUILT} M● L●`, sentence: LANDED, chip: "landed", closed: "Landed · master at #" });
  return work.goes(tab, { ...all, dots: `${BUILT} M● L●`, sentence: `${LANDED}${KEPT_WITH}` });
}

/** Left alone and landed: it stays said, and never becomes something that waits. */
export async function ignored(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "ignored", ["route", "fare"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path);
  await work.lands(tab, "route", "open");
  const left = { dots: `${BUILT} M● L● (D○ F○)`, block: null, left: "2 not answered. You can still answer them.", meta: "2 not settled", entries: { q1: "Left open", q2: "Left open" }, rows: { route: "Difference left open", fare: "Difference left open" }, states: { route: "Landed", fare: "Landed" }, closed: "Landed · master at # · Differences: 2 left open" };
  await work.shows(tab, "ignored and landed", { ...left, sentence: `${LANDED} 2 differences are not settled, and their promises say so.` });
  return work.goes(tab, { ...left, sentence: `${LANDED}${KEPT_WITH} 2 differences are not settled, and their promises say so.` });
}

/** Answered with a change, and landed before the change is done: the change is finished after the landing, and lands on its own. */
export async function landedMeanwhile(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "landed-meanwhile", ["hours"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path), change = await work.change("hours");
  await work.chat.say("al_1: my answers: 1b.", [work.answer("q1", CHANGE), ...change.sends, says("It is with a worker.")]);
  await work.shows(tab, "being changed", { dots: `${BUILT} M● (D● F○) L○`, sentence: "Checked. 1 difference not settled." });
  await work.lands(tab, "hours", "open");
  await work.shows(tab, "landed while it is being changed", { dots: `${BUILT} M● L● (D● F○)`, sentence: `${LANDED} 1 difference is not settled, and its promise says so.`, closed: "Landed · master at # · Fixes: 1 being changed", block: null, left: null, chip: "landed" });
  await tab.shot("30-landed-while-being-changed");
  await change.fixes();
  await work.shows(tab, "fixed after the landing", { dots: `${BUILT} M● L● (D● F○)`, closed: "Landed · master at # · Fixes: 1 not checked again yet", marked: `at #${NEWER}`, chip: "not marked done" });
  await change.checks();
  const done = { dots: `${BUILT} M● L● (D● F●)`, meta: "1 of 1 answered", entries: { q1: "Changed and checked again" }, rows: { hours: "Changed · checked again" } };
  await work.shows(tab, "finished after the landing", { ...done, chip: "ready to land", marked: "at #" });
  await work.lands(tab, "hours", "agreed");
  await work.shows(tab, "landed on its own", { ...done, sentence: `${LANDED} 1 changed and checked again.`, chip: "landed" });
  return work.goes(tab, { ...done, sentence: `${LANDED}${KEPT_WITH} 1 changed and checked again.` });
}

/** Checked again, it still differs: a new question about the same promise takes the first one's place. */
export async function secondRound(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "second-round", ["guests"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path), first = await work.change("guests", { finds: "differs" });
  await work.chat.say("al_1: my answers: 1b.", [work.answer("q1", CHANGE), ...first.sends, says("It is with a worker.")]);
  await first.fixes();
  await first.checks();
  await work.shows(tab, "it still differs", { dots: `${BUILT} M● (D● F○) L○`, sentence: "Checked. 1 difference not settled.", closed: `Marked done · at #${NEWER} · Fixes: 1 still differs`, marked: `at #${NEWER}`, chip: "not marked done", entries: { q1: "Checked again: it still differs" }, rows: { guests: "Changed · still differs" } });
  assert.equal(work.says("guests"), "open");
  await tab.shot("31-still-differs");
  await work.chat.say("And now?", [...work.compares(["guests"], "disagreement", "Children are still in words."), work.align({ op: "add", questions: [{ topic: "The guests, once more", ask: "It has numbers for adults only. Keep that?", spec: pid("guests"), options: [{ label: KEEP, tradeoff: "Children are in words." }, { label: CHANGE, tradeoff: "One more round of work." }], recommendation: { choice: CHANGE, why: "It is what was agreed." } }] }), says("One more question is on the card.")]);
  await work.shows(tab, "asked anew", { dots: `${BUILT} M● (D○ F○) L○`, sentence: "Checked. 1 difference not settled.", block: "2 differences from what you agreed · optional 1 of 2 answered.", entries: { q1: "Checked again: it still differs", q2: "Not answered" }, states: { guests: "Checked" } });
  await tab.shot("32-second-round");
  const second = await work.change("guests", { q: "q2" });
  await work.chat.say("al_1: my answers: 2b.", [work.answer("q2", CHANGE), ...second.sends, says("It is with a worker once more.")]);
  await work.shows(tab, "being changed once more", { dots: `${BUILT} M● (D● F○) L○`, sentence: "Checked. 1 difference not settled.", closed: `Marked done · at #${NEWER} · Fixes: 1 being changed`, rows: { guests: "Being changed" } });
  await second.fixes();
  await second.checks();
  const done = { dots: `${BUILT} M● (D● F●) L○`, meta: "2 of 2 answered", entries: { q1: "Checked again: it still differs", q2: "Changed and checked again" }, rows: { guests: "Changed · checked again" } };
  await work.shows(tab, "right the second time", { ...done, sentence: "Checked. No open difference on record. 1 changed and checked again.", closed: "Marked done · at # · Fixes: 1 changed and checked again", marked: "at #", chip: "ready to land" });
  await work.lands(tab, "guests", "agreed");
  await work.shows(tab, "landed after two rounds", { ...done, dots: `${BUILT} M● (D● F●) L●`, sentence: `${LANDED} 1 changed and checked again.` });
  return work.goes(tab, { ...done, dots: `${BUILT} M● (D● F●) L●`, sentence: `${LANDED}${KEPT_WITH} 1 changed and checked again.` });
}

/** A change finished while the landing waits in line: no promise moves meanwhile, so what the user approved lands. */
export async function fixedWhileQueued(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "while-queued", ["gear"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path), change = await work.change("gear", { later: true }), before = git(t.project, "rev-parse", "master");
  const queue = (verb: string) => tab.page.evaluate(async ({ verb, project }) => (await fetch(`/api/project-services/${verb}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ project }) })).text(), { verb, project: t.project });
  assert.match(await queue("merge.pause"), /"ok":true/);
  await landing(tab.page, work.tree);
  await work.chat.say("al_1: my answers: 1b.", [work.answer("q1", CHANGE), ...change.sends, says("It is with a worker. The landing goes on without it.")]);
  await work.shows(tab, "queued, being changed", { dots: `${BUILT} M● (D● F○) L○` });
  await change.fixes();
  await change.checks();
  assert.equal(work.says("gear"), "open", "no promise changes while the landing waits");
  await work.shows(tab, "queued, changed", { states: { gear: "Checked" }, dots: `${BUILT} M● (D● F●) L○`, closed: `Marked done · at #${NEWER} · Fixes: 1 changed and checked again`, marked: `at #${NEWER}`, chip: "queued", entries: { q1: "Changed and checked again" } });
  await tab.shot("33-changed-while-queued");
  assert.match(await queue("merge.resume"), /"ok":true/);
  await work.landed(before, "gear", "open");
  const done = { dots: `${BUILT} M● L● (D● F●)`, meta: "1 of 1 answered", entries: { q1: "Changed and checked again" }, rows: { gear: "Changed · checked again" } };
  await work.shows(tab, "what was approved landed; the change stands after it", { ...done, marked: `at #${NEWER}`, chip: "not marked done" });
  await work.chat.say("It landed.", [work.edit(openOf("gear"), agreedOf("gear")), () => work.recorded("q1"), ...work.compares(["gear"], "updated", "It is in numbers too now, as agreed."), ...work.notes(["gear"]), work.done(), says("Its promise says what we agreed again. It is marked done, and you can press Land.")]);
  await work.shows(tab, "the promise written after the landing", { ...done, chip: "ready to land", marked: "at #" });
  await work.lands(tab, "gear", "agreed");
  await work.shows(tab, "the change landed", { ...done, sentence: `${LANDED} 1 changed and checked again.`, chip: "landed" });
  return work.goes(tab, { ...done, sentence: `${LANDED}${KEPT_WITH} 1 changed and checked again.` });
}

/** Accepted after the landing: a change of words alone, which takes no mark, and lands with Land. */
export async function acceptedAfter(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "accepted-after", ["sound"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path);
  await work.lands(tab, "sound", "open");
  await work.shows(tab, "landed, one left open", { dots: `${BUILT} M● L● (D○ F○)`, closed: "Landed · master at # · Differences: 1 left open" });
  await work.chat.say("al_1: my answers: 1a.", [work.answer("q1", KEEP), ...work.accepts("sound"), says("Its promise says what was built. It is ready, and you can press Land.")]);
  const done = { dots: `${BUILT} M● L● (D●)`, meta: "1 of 1 answered", entries: { q1: `Answered: ${KEEP} On the promise's record.` }, rows: { sound: "Differs · answered" }, block: null, left: null, closed: "Landed · master at # · Differences: 1 answered", marked: "at #" };
  await work.shows(tab, "accepted after the landing", done);
  await tab.shot("34-accepted-after-landing");
  await work.lands(tab, "sound", "built");
  await work.shows(tab, "its words landed", { ...done, sentence: LANDED, chip: "landed" });
  return work.goes(tab, { ...done, sentence: `${LANDED}${KEPT_WITH}` });
}

/** The user goes ahead with what they answered, then answers the rest on the same card: all of it on the page itself. */
export async function goAheadWithSome(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "go-ahead-with-some", ["berth", "meal"]);
  await work.checked();
  const tab = await Tab.open(t, work.chat.path), keeps = (q: string) => ({ op: "decide", q, decision: KEEP, basis: "stated" });
  await work.byPage(tab, ["q1 with a"], "Go ahead with what I answered, leave the rest open.", [work.align(keeps("q1"), { op: "status", to: "implementing" }), ...work.accepts("berth"), work.done(line(1)), says("One is applied. The other stays open.")]);
  await work.shows(tab, "gone ahead with one of two", { dots: `${BUILT} M● L○ (D○ F○)`, sentence: "Checked; 1 difference not settled.", closed: "Marked done · at # · Differences: 1 of 2 answered", chip: "ready to land",
    block: "2 differences from what you agreed · optional 1 of 2 answered.", entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: "Not answered" } });
  assert.deepEqual([work.says("berth"), work.says("meal")], ["built", "open"]);
  const card = tab.page.locator("#transcript article.align-doc").last(), go = card.getByRole("button", { name: "Go With Recommendations" });
  assert.match(await text(card), /Implementing/i, "the card is implementing");
  assert.deepEqual([await go.count(), await go.getAttribute("aria-disabled"), await card.getByRole("button", { name: "Begin" }).count()], [1, null, 0], "it still takes answers");
  await tab.shot("38-gone-ahead-with-some");
  await work.byPage(tab, ["q2 with a"], "", [work.align(keeps("q2")), ...work.accepts("meal"), work.done(), says("Both are applied, and the branch is marked done.")]);
  assert.match(work.chat.text(), new RegExp(`My answers: 2a — ${KEEP}`, "i"), "sent from the card, as the user would type it");
  const done = { meta: "2 of 2 answered", entries: { q1: `Answered: ${KEEP} On the promise's record.`, q2: `Answered: ${KEEP} On the promise's record.` } };
  await work.shows(tab, "the rest answered on the same card", { ...done, dots: `${BUILT} M● (D●) L○`, sentence: "Checked. No open difference on record.", chip: "ready to land", block: null });
  await work.noBegin(tab, "answered in two rounds");
  await work.lands(tab, "meal", "built");
  await work.shows(tab, "answered in two rounds, landed", { ...done, dots: `${BUILT} M● (D●) L●`, sentence: LANDED });
  return work.goes(tab, { ...done, dots: `${BUILT} M● (D●) L●`, sentence: `${LANDED}${KEPT_WITH}` });
}

/** Landed with one open and cleaned up; opened again, accepted, and the wording landed from a new branch, with a draft of the
 * same name. `next`: the new worktree's name; the first one's again unless said. */
async function acceptedLater(t: Target, name: string, n: string, next: string, landed: string): Promise<Reopen> {
  const work = new Settling(await chat(t), name, [n]), kept = `${BUILT} M● L● (D○ F○)`;
  await work.checked();
  const first = await Tab.open(t, work.chat.path);
  await work.lands(first, n, "open");
  const was = await work.goes(first, { dots: kept, left: "1 not answered. You can still answer it.", entries: { q1: "Left open" } });
  // In the first one's folder the new draft has the block, and the first work is a line above it.
  const above = next === name ? { earlier: [earlierOf(was)] } : {};
  const tab = await Tab.open(t, work.chat.path);
  await work.follows(next, "1a", KEEP);
  await work.shows(tab, "accepted after the clean-up, nothing written yet", { dots: kept, entries: { q1: "Answered, not applied: the promise still says it isn't settled." }, meta: "1 not settled" });
  await work.chat.say("Go on.", [work.draftTool("new"), work.edit(openOf(n), builtOf(n)), () => work.recorded("q1"), ...work.compares([n], "updated", "The user keeps it as it was built."), ...work.notes([n]), work.lists(`the ${n} stays in words only`), says("Its promise says what was built. It is ready, and you can press Land.")]);
  // Neither marked nor landed yet: nothing is settled by what stands in a draft.
  await work.shows(tab, "written on the new branch, not landed", next === name ? { ...above, dots: "A● P● B○ M○ L○ (D○)", sentence: "1 promise written.", chip: "drafts to land", entries: { q1: `Answered: ${KEEP} On the promise's record.` } }
    : { dots: kept, chip: "landed · cleaned up", entries: { q1: "Answered, not applied: the promise still says it isn't settled." } });
  await work.lands(tab, n, "built");
  const done: Partial<Seen> = { meta: "1 of 1 answered", entries: { q1: `Answered: ${KEEP} On the promise's record.` }, left: null, block: null, dots: landed, ...above };
  await work.shows(tab, "its words landed from the new branch", { ...done, ...(next === name ? { chip: "landed", sentence: LANDED } : {}) });
  await tab.shot(`39-${name}`);
  // A branch that carried words alone has no commit, and its row says nothing once its folder is gone.
  const gone = { ...done, chip: next === name ? "" : "landed · cleaned up", sentence: `${LANDED}${KEPT_WITH}` };
  if (next === name) await work.earlierList(tab);
  return { path: work.chat.path, name: work.name, names: work.names, cards: true, ...(await work.goesToo(tab, gone)) };
}
/** The user's first case with a clean-up in between: the same folder, branch and draft name are used again. */
export const acceptedAfterCleanup = (t: Target) => acceptedLater(t, "accepted-later", "stove", "accepted-later", "A● P● B● (D●) L●");
/** The same with a branch and a folder of another name. */
export const acceptedElsewhere = (t: Target) => acceptedLater(t, "accepted-elsewhere", "knot", "knot-words", `${BUILT} M● L● (D●)`);
/** The same with a change instead: fixed on the new branch, checked again there, with a report of that draft's own. */
async function changedLater(t: Target, name: string, n: string, listed: boolean): Promise<Reopen> {
  const work = new Settling(await chat(t), name, [n]);
  await work.checked();
  const first = await Tab.open(t, work.chat.path);
  await work.lands(first, n, "open");
  const was = await work.goes(first, { dots: `${BUILT} M● L● (D○ F○)`, entries: { q1: "Left open" } }), above = listed ? { earlier: [earlierOf(was)] } : {};
  const tab = await Tab.open(t, work.chat.path);
  await work.follows(name, "1b", CHANGE);
  const change = await work.change(n);
  await work.chat.say("Go on.", [work.draftTool("new"), ...(listed ? [work.lists(`the ${n} is in numbers too`)] : []), ...change.sends, says("It is with a worker.")]);
  // With a list of its own the new draft has the block, and starts from nothing; without one the first draft keeps it.
  const old = `${BUILT} M● L●`, going = listed ? "A● P○ B○ M○ (D○ F○) L○" : `${old} (D● F○)`;
  await work.shows(tab, "being changed on the new branch", { ...above, dots: going, entries: { q1: `Being changed · ${change.fixer}` } });
  await change.fixes();
  if (listed) await work.earlierList(tab);
  await work.shows(tab, "fixed on the new branch", { ...above, dots: going, entries: { q1: "Changed, not checked again yet" }, chip: "not marked done" });
  await change.checks();
  const done = { ...above, meta: "1 of 1 answered", block: null, left: null, entries: { q1: "Changed and checked again" }, rows: { [n]: "Changed · checked again" } }, again = " 1 changed and checked again.";
  await work.shows(tab, "checked again on the new branch", { ...done, dots: listed ? `${BUILT} M● (D● F●) L○` : `${old} (D● F●)`, chip: "ready to land", ...(listed ? { sentence: `Checked. No open difference on record.${again}` } : {}) });
  await work.lands(tab, n, "agreed");
  const over = listed ? `${BUILT} M● (D● F●) L●` : `${old} (D● F●)`;
  await work.shows(tab, "the change landed from the new branch", { ...done, dots: over, chip: "landed", sentence: listed ? `${LANDED}${again}` : `${LANDED}${KEPT_WITH}${again}` });
  await tab.shot(`39-${name}`);
  // Without a list nothing of the new draft is kept, so nothing knows any more when its report was written.
  const gone = { ...done, chip: "landed · cleaned up", dots: over, ...(listed ? { sentence: `${LANDED}${KEPT_WITH}${again}` }
    : { sentence: `${LANDED}${KEPT_WITH}`, facts: { fixes: "1 changed, said to be checked again" }, entries: { q1: "Changed · the chat says it was checked again" }, rows: { [n]: "Changed · said to be checked again" } }) };
  return { path: work.chat.path, name: work.name, names: work.names, cards: true, ...(await work.goesToo(tab, gone)) };
}
export const changedAfterCleanup = (t: Target) => changedLater(t, "changed-later", "bell", true);
/** The new draft has no agreed list of its own. */
export const changedUnlisted = (t: Target) => changedLater(t, "changed-unlisted", "horn", false);

/** The same change with nothing of the first work's names used again, as spec/AGREED.md asks: the first block stays as it landed
 * and tells how the change goes, and the follow-up, with a list of its own, has a block of its own. */
export async function changedElsewhere(t: Target): Promise<Reopen> {
  const n = "winch", next = "winch-numbers", second = `feat/${next}`, work = new Settling(await chat(t), "changed-elsewhere", [n]);
  await work.checked();
  const first = await Tab.open(t, work.chat.path);
  await work.lands(first, n, "open");
  const main = `${BUILT} M● L●`, stays = { chip: "landed · cleaned up", block: null, states: { [n]: "Landed" }, marked: "at #" };
  await work.goes(first, { dots: `${BUILT} M● L● (D○ F○)`, left: "1 not answered. You can still answer it.", entries: { q1: "Left open" } });
  const tab = await Tab.open(t, work.chat.path), list = async (when: string) => {
    const lines = tab.root.locator(`[data-branch="${work.branch}"] [data-section="agreed"]`);
    if ((await lines.locator(".spec-fold").first().getAttribute("aria-expanded")) !== "true") await lines.locator(".spec-fold").first().click();
    await until(`${when}: the first work's own list`, async () => (await lines.locator("[data-line]").count()) === 4 && /Show the deck plan/.test(await text(lines)));
  };
  await work.follows(next, "1b", CHANGE);
  work.draft = next;
  const change = await work.change(n, { first: true });
  await work.chat.say("Go on.", [work.draftTool("new"), work.lists(`the ${n} is in numbers too`), ...change.sends, says("It is with a worker, on a branch and in a draft of their own.")]);
  await work.shows(tab, "being changed, on a branch and in a draft of new names", { ...stays, dots: `${main} (D● F○)`, entries: { q1: `Being changed · ${change.fixer}` }, rows: { [n]: "Being changed" } });
  await list("being changed");
  await work.shows(tab, "the follow-up's own block", { entries: {}, block: null, dots: "A● P○ B○ M○ L○" }, second);
  await change.fixes();
  await work.shows(tab, "fixed there", { ...stays, dots: `${main} (D● F○)`, entries: { q1: "Changed, not checked again yet" }, rows: { [n]: "Changed · not checked again" } });
  await work.shows(tab, "the follow-up, fixed", { entries: {}, chip: "not marked done", dots: "A● P○ B○ M○ L○" }, second);
  await change.checks();
  const done = { ...stays, dots: `${main} (D● F●)`, meta: "1 of 1 answered", left: null, entries: { q1: "Changed and checked again" }, rows: { [n]: "Changed · checked again" }, sentence: `${LANDED}${KEPT_WITH} 1 changed and checked again.` };
  await work.shows(tab, "checked again there and marked done", done);
  await work.shows(tab, "the follow-up, marked done", { entries: {}, chip: "ready to land", dots: `${BUILT} M● L○`, sentence: "Checked. No open difference on record." }, second);
  await list("checked again");
  await work.lands(tab, n, "agreed");
  await work.shows(tab, "the change landed from there", done);
  const over = { entries: {}, chip: "landed", dots: `${BUILT} M● L●`, sentence: LANDED };
  await work.shows(tab, "the follow-up, landed", over, second);
  await tab.shot("39-changed-elsewhere");
  const gone = { branch: second, want: { ...over, chip: "landed · cleaned up", sentence: `${LANDED}${KEPT_WITH}` } };
  return { path: work.chat.path, name: work.name, names: work.names, cards: true, ...(await work.goesToo(tab, done, gone)) };
}

/** The earlier work's line, opened by the reader, stays open while the page reads again and while the server is started anew,
 * and what the later work's block and the chat's row say is what they said. */
export async function earlierStaysOpen(t: Target, was: Reopen, restart: () => Promise<void>) {
  const work = new Settling(new LiveChat(t, was.path), was.name, was.names), tab = await Tab.open(t, was.path), head = tab.root.locator(".spec-steps[data-earlier] .spec-steps-head");
  const folded = await tab.root.locator(".spec-steps-head").evaluateAll((els) => els.map((el) => el.getAttribute("aria-expanded")));
  assert.deepEqual(folded, ["false", "false"], "both lines start closed");
  await work.shows(tab, "the earlier line opened", was.want);
  await tab.refresh();
  await work.shows(tab, "read again with the earlier line open", was.want);
  await restart();
  const reads = tab.reads.length;
  await until("the open page reads again by itself", () => tab.reads.length > reads, 60_000);
  await work.shows(tab, "the server started anew under the open page", was.want);
  assert.equal(await head.getAttribute("aria-expanded"), "true");
  await tab.close();
}

/** The way to the chat's reply, wherever the tab offers it. */
export async function linkLands(tab: Tab, words: string) {
  const inside = (await tab.unfold("differences")).getByRole("button", { name: "Open the Reply" });
  assert.equal(await inside.count(), 1, "the way to the reply is there");
  await tab.lands(inside, new RegExp(words));
  if (await tab.optional.count()) await tab.lands(tab.optional.getByRole("button", { name: "Open the Reply" }), new RegExp(words));
}
/** Cards off: the differences are in the chat's reply alone, and the tab goes on linking to that one reply. */
export async function cardsOff(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t, ["spec"]), "cards-off", ["shade"], false), words = "The shade is in words only";
  await work.checked({ words: `1. ${words}. a. Keep it. b. Change it. You may leave it.` });
  const tab = await Tab.open(t, work.chat.path);
  const fact = "1 not settled, in the chat's reply";
  await work.shows(tab, "the reply and the mark in one", { dots: `${BUILT} M● L○ (D○)`, sentence: "Checked; 1 difference not settled.", closed: "Marked done · at #", block: "The end check has run · optional", left: null, meta: "1 not settled", entries: {}, rows: {}, states: { shade: "Checked" } });
  assert.equal((await tab.steps()).differences, `todo: ${fact}`);
  await linkLands(tab, words);
  await tab.shot("35-cards-off");
  const change = await work.change("shade");
  await work.chat.say("1b.", [...change.sends, says("It is with a worker.")]);
  await linkLands(tab, words);
  await change.fixes();
  await work.shows(tab, "fixed, cards off", { states: { shade: "Checked" }, chip: "not marked done", marked: `at #${NEWER}` });
  await linkLands(tab, words);
  // The report is written again and the branch marked again, with no count: the link stays on the reply that has them.
  await change.checks();
  await work.shows(tab, "changed and marked again", { dots: `${BUILT} M● L○`, sentence: "Checked. No open difference on record.", chip: "ready to land", block: "The end check has run · optional" });
  await linkLands(tab, words);
  await work.lands(tab, "shade", "agreed");
  await work.shows(tab, "landed, cards off", { states: { shade: "Landed" }, dots: `${BUILT} M● L●`, sentence: LANDED, block: null });
  await linkLands(tab, words);
  await tab.shot("36-cards-off-landed");
  const later = await work.goes(tab, { dots: `${BUILT} M● L●`, sentence: `${LANDED}${KEPT_WITH}` });
  return { ...later, reply: words };
}

/** A chat still on the old procedure: it shows its card, waits with no mark, and records nothing of a change. */
export async function oldProcedure(t: Target): Promise<Reopen> {
  const work = new Settling(await chat(t), "old-procedure", ["chart", "delay"]);
  await work.checked({ mark: false });
  const tab = await Tab.open(t, work.chat.path);
  await work.shows(tab, "the card alone", { dots: `${BUILT} M○ L○ (D○ F○)`, sentence: "Checked. 2 differences from what you agreed.", closed: "End check · Report written · Differences: 2 not answered", block: "2 differences from what you agreed · optional" });
  await work.chat.say("al_1: my answers: 1a, 2b.", [work.align({ op: "decide", q: "q1", decision: KEEP, basis: "stated" }, { op: "decide", q: "q2", decision: CHANGE, basis: "stated" }), work.edit(agreedOf("chart"), builtOf("chart")), () => work.recorded("q1"), work.numbers("delay"), work.reports("Checked again: it matches."), ...work.compares(["chart"], "updated", "The user keeps it as it was built."), ...work.compares(["delay"], "unchanged", "It is in numbers too now."), says("Both are applied.")]);
  await work.shows(tab, "answered and applied, not marked", { sentence: "Checked. All 2 differences are answered.", block: null, left: null, dots: `${BUILT} M○ L○ (D○)` });
  assert.doesNotMatch(await text(tab.root), /missing|not recorded|isn't on record/i, "nothing is said to be missing");
  await work.chat.say("Mark it.", [...work.notes(["chart", "delay"]), work.done(), says("Marked done.")]);
  const done = { dots: `${BUILT} M● (D●) L○`, meta: "2 of 2 answered", rows: { chart: "Differs · answered", delay: "Differs · answered" } };
  await work.shows(tab, "marked at last", { ...done, sentence: "Checked. No open difference on record.", chip: "ready to land" });
  await tab.shot("37-old-procedure");
  await work.lands(tab, "delay", "agreed");
  await work.shows(tab, "the old procedure, landed", { ...done, dots: `${BUILT} M● (D●) L●`, sentence: LANDED });
  return work.goes(tab, { ...done, dots: `${BUILT} M● (D●) L●`, sentence: `${LANDED}${KEPT_WITH}` });
}
