// A piece of work whose end check is a review of each promise, played by real chats, builders and reviewers on the scripted
// model, and what the open page says of it. The jobs are in session-spec-review-jobs.test.helper.ts.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { SessionWorktreeInfo } from "../shared/protocol";
import type { Finding, LedgerLine, LineOf, MarkCounts, ReviewCall, Subject, Tried } from "../shared/spec-ledger";
import { type Step, VERSION } from "./session-spec-model.test.helper";
import { agreedOf, bash, builtOf, call, git, landing, type Late, LiveChat, pid, plain, says, Tab, type Target, until, Work } from "./session-spec-run.test.helper";

export const KEEP = "Keep it as built", CHANGE = "Change it to what we agreed";
const READ: Tried[] = [{ how: "read", what: "its code and its promise" }];
/** What a reviewer says of one subject. */
export interface Says { result?: "matches" | "differs" | "unchecked"; found?: { line?: string; about?: string; with?: string; kind?: Finding["kind"]; what: string }[]; still?: string[]; settled?: string[]; mistaken?: { difference: string; why: string }[]; tried?: Tried[]; why?: string; links?: string[] }

export const rv = (c: ReviewCall): Step => ({ call: "spec_review", args: { ...c } });
/** begin, then report. A promise is named by its short name. */
export function reviewed(subject: string, s: Says = {}): Step[] {
  const found = s.found?.map(({ what, kind = "differs", ...at }) => ({ kind, ...at, agreed: `It was agreed that ${what}.`, built: "It has words only.", why: "Nobody built the rest." }));
  return [rv({ op: "begin", id: full(subject) }), rv({ op: "report", version: VERSION, result: s.result ?? (found ? "differs" : "matches"), tried: s.tried ?? READ, ...(s.why ? { why: s.why } : {}), ...(found ? { found } : {}), ...(s.still ? { still: s.still } : {}), ...(s.settled ? { settled: s.settled } : {}), ...(s.mistaken ? { mistaken: s.mistaken } : {}), ...(s.links ? { links: s.links } : {}) })];
}
export const full = (subject: string): Subject => (subject === "journey" || /^(A\d+$|§)/.test(subject) ? subject : pid(subject));

/** What the page says of one piece of work, all read in one question to it. null: that part isn't there. */
export interface Now {
  dots: string; closed: string; sentence: string; chip: string;
  needs: string[]; block: string | null; left: string | null;
  /** The bar's own name. */
  bar: string | null;
  /** The End check section's head. */
  check: string | null;
  /** Each row's facts, side by side. */
  rows: Record<string, string>;
  /** What builders recorded, on each row. */
  results: Record<string, string>;
  /** Each difference by its question's topic, or its place where it has none: how far it is. */
  entries: Record<string, string>;
  facts: Record<string, string>;
}
const LETTER: Record<string, string> = { agreed: "A", promises: "P", divided: "V", built: "B", check: "C", marked: "M", landed: "L", differences: "D", fixes: "F" };
const DOT: Record<string, string> = { done: "●", todo: "○" };

export class Reviewed extends Work {
  /** Counted over every work: a script's name used twice would be let on at once. */
  private static count = 0;
  private n = 0;
  /** `names`: the promises, each worded alike. `agreed`: what each line of the list says, A1 first. */
  constructor(chat: LiveChat, name: string, readonly names: string[], readonly agreed: string[] = names.map((n) => `the ${n} is in numbers too`)) { super(chat, name); }

  // ---------------------------------------------------------------- the record, read by the driver alone
  private id = "";
  get work(): string { return (this.id ||= (JSON.parse(readFileSync(join(this.dir, "draft.json"), "utf8")) as { work?: string }).work ?? ""); }
  get recordFile() { return join(this.chat.t.agentDir, "sova/spec-work", `${this.work}.jsonl`); }
  record(): LedgerLine[] { return this.work && existsSync(this.recordFile) ? readFileSync(this.recordFile, "utf8").split("\n").slice(1).flatMap((l) => (l ? [JSON.parse(l) as LedgerLine] : [])) : []; }
  of<K extends LedgerLine["kind"]>(kind: K): LineOf<K>[] { return this.record().filter((l): l is LineOf<K> => l.kind === kind); }
  /** The differences found in reviews of `subject`, in their order. */
  found(subject: string): string[] {
    const begins = new Map(this.of("begin").map((b) => [b.seq, b.subject]));
    return this.of("review").filter((r) => begins.get(r.begin) === full(subject)).flatMap((r) => r.found.map((f) => f.id));
  }

  // ---------------------------------------------------------------- the work
  override list() {
    return `Replies are message ids in chat ${this.chat.id}.\n\n${this.agreed.map((a, i) => `- A${i + 1}. You said (${this.replies.ask}): ${a}.`).join("\n")}\n\nLeft to us (${this.replies.blue}): the order of the page.\n`;
  }
  async listed3() { await this.start(); await this.writeList(); }
  /** The promises as agreed, their first wording, and the code. */
  written() { return this.chat.say("Write the promises.", [...this.names.map((n) => this.edit(plain(n), agreedOf(n))), this.draftTool("first-wording"), says("The promises are written.")]); }
  builds() { return this.chat.say("Build them.", [this.code(this.names, `Built ${this.name}`), says("Built.")]); }
  spawn(name: string, prompt: string, review = false): Step { return { call: "agent_ops", args: { op: "spawn", agents: [{ name, prompt, cwd: this.tree, ...(review ? { review: this.draft } : {}) }] } }; }
  /** The ag_NN of the worker started last. */
  get last(): string { return [...JSON.stringify(this.chat.lines().filter((l) => l.message?.toolName === "agent_ops").at(-1) ?? "").matchAll(/ag_\d+/g)].at(-1)![0]; }
  /** A script let on part by part: a part may need what the one before it saved. `more` plays the next steps, `end` its last words. */
  async plays(key: string, first: Step[] = []) {
    const { model } = this.chat.t, steps = [...first];
    let part = 0;
    const play = () => model.script(key, [...steps, { hold: `${key}-${part}`, then: says("Not let on.") }]);
    await play();
    return {
      tag: `[[run ${key}]]`,
      more: async (add: Step[]) => { steps.push(...add); const was = part++; await play(); await model.go(`${key}-${was}`); },
      /** What comes after its last words is played when something wakes it again. */
      end: async (words: string, later: Step[] = []) => { steps.push(says(words), ...later); await model.script(key, steps); await model.go(`${key}-${part}`); },
    };
  }
  /** One worker from its start to its end; its last words wake the chat, as a real one's do. */
  async worker(name: string, o: { review?: boolean; first?: Step[]; ends?: (Step | Late)[]; sends?: (Step | Late)[] } = {}) {
    const n = (this.n = ++Reviewed.count), back = await this.chat.answers([...(o.ends ?? []), says(`${name} is done, part ${n} of ${this.name}.`)]);
    const w = await this.plays(`${this.name}-${n}`, [...(o.review ? [rv({ op: "take" })] : []), ...(o.first ?? [])]);
    await this.chat.say(o.review ? `Have it reviewed by ${name}.` : `Give it to ${name}.`, [...(o.review ? [rv({ op: "plan", ...this.at })] : []), this.spawn(name, `${o.review ? "Review this work: call take." : "Build your part."} ${w.tag}`, o.review), ...(o.sends ?? []), says(`${name} is at it, ${n}.`)]);
    return { more: w.more, ends: async () => { await w.end(`That is all from me, ${name}. ${back.tag}`); await back.ends(); } };
  }
  /** A builder that records what it finished, and may say more later: what it says then of a promise takes its earlier word's place. */
  async builder(name: string) {
    const w = await this.worker(name);
    return { ends: w.ends, records: async (results: Extract<ReviewCall, { op: "result" }>["results"]) => {
      const had = this.of("result").length;
      await w.more([rv({ op: "result", results: results.map((r) => ({ ...r, id: full(r.id) })) })]);
      await until(`${name}'s results are on record`, () => this.of("result").length > had).catch((e: Error) => { throw new Error(`${e.message}\n${this.lastSaid(3).join("\n")}`); });
    } };
  }
  async recorded_(name: string, results: Extract<ReviewCall, { op: "result" }>["results"]) { const b = await this.builder(name); await b.records(results); await b.ends(); }
  /** The review tool's newest answers in the chat's and its workers' files, newest first: for a failure to say why. */
  protected lastSaid(n = 6): string[] {
    return readdirSync(dirname(this.chat.path)).filter((f) => f.endsWith(".jsonl")).flatMap((f) => readFileSync(join(dirname(this.chat.path), f), "utf8").split("\n").flatMap((l) => {
      try { const e = JSON.parse(l) as { timestamp?: string; message?: { role: string; toolName?: string; content: unknown } }; return e.message?.role === "toolResult" && e.message.toolName === "spec_review" ? [`${e.timestamp ?? ""} ${JSON.stringify(e.message.content).slice(0, 400)}`] : []; } catch { return []; }
    })).sort().reverse().slice(0, n);
  }
  /** What the review tool refuses this chat, where the refusal is the point. */
  async refuses(c: ReviewCall, why: RegExp) {
    this.chat.refusals.push(why);
    await this.chat.say("Try that.", [rv(c), says("It was refused.")]);
    const last = this.chat.lines().filter((l) => l.message?.toolName === "spec_review").at(-1)!;
    assert.ok(last.message!.isError, "it was taken");
    assert.match(JSON.stringify(last.message!.content), why);
  }
  /** Until the record holds `n` more reviews than it did. */
  async saved(n: number, act: () => Promise<unknown>) {
    const had = this.of("review").length;
    await act();
    await until(`${n} more reviews are saved`, () => this.of("review").length >= had + n, 60_000).catch(async (e: Error) => { throw new Error(`${e.message}: ${this.of("review").length - had} were. What the review tool said last:\n${this.lastSaid().join("\n")}\n${await this.workers()}`); });
  }
  /** What the workers are at, and what each of their files says last: for a failure to say why. */
  private async workers(): Promise<string> {
    const files = readdirSync(dirname(this.chat.path)).filter((f) => f.endsWith(".jsonl")).map((f) => `${f}: ${readFileSync(join(dirname(this.chat.path), f), "utf8").trim().split("\n").slice(-2).map((l) => l.slice(0, 500)).join(" | ")}`);
    const run = this.chat.lines().filter((l) => l.message?.toolName === "agent_ops").at(-1);
    return [`Its workers' files:`, ...files, `The last start: ${JSON.stringify(run?.message?.details ?? {}).slice(0, 1500)}`, `Requests with this work's scripts: ${(await this.chat.t.model.state(`[[run ${this.name}-`)).has}`].join("\n");
  }
  /** A reviewer does all it has and takes more until `needs` was given to it: the journey is a part of its own, handed out once
   * the rest has results. As `said` has it, else each matches. */
  async rest(w: { more(add: Step[]): Promise<void> }, needs: string[], said: Record<string, Says> = {}) {
    const by = new Map(Object.entries(said).map(([k, v]) => [full(k), v])), wants = new Set(needs.map(full)), given: string[] = [];
    // What was taken back from another isn't its own.
    const gone = new Set(this.of("release").map((r) => r.assign));
    for (let last = 0, turn = 0; wants.size; turn++) {
      const at = () => this.of("assign").filter((a) => !gone.has(a.seq)).at(-1);
      await until("work is given", () => (at()?.seq ?? 0) > last && this.left(at()!.seq).length > 0, 20_000)
        .catch(() => assert.fail(`given: ${given.join(", ") || "nothing"}; still wanted: ${[...wants].join(", ")}\n${this.lastSaid(3).join("\n")}`));
      const { seq, subjects } = at()!, left = this.left(seq);
      last = seq;
      given.push(...subjects);
      // A second look may give what was reviewed once more; more often than that it would never end.
      for (const x of subjects) assert.ok(given.filter((g) => g === x).length < 3, `${x} is given out again and again; still wanted: ${[...wants].join(", ")}`);
      for (const x of subjects) wants.delete(x);
      await this.saved(left.length, () => w.more([...left.flatMap((x) => reviewed(x, by.get(x))), ...(wants.size ? [rv({ op: "take" })] : [])]));
    }
  }
  /** What an assignment still waits for. */
  private left(seq: number): string[] {
    const begins = new Map(this.of("begin").filter((b) => b.assign === seq).map((b) => [b.seq, b.subject])), done = new Set(this.of("review").map((r) => begins.get(r.begin)));
    return this.of("assign").find((a) => a.seq === seq)!.subjects.filter((x) => !done.has(x));
  }
  /** `worktree done`, which has to be refused. Answers the refusal. */
  async refusedMark(why: RegExp): Promise<string> {
    this.chat.refusals.push(/Nothing was marked/);
    await this.chat.say("Mark it done.", [this.done(), says("It can't be marked yet.")]);
    const answer = this.chat.lines().filter((l) => l.message?.role === "toolResult" && l.message.toolName === "worktree").at(-1)!, words = JSON.stringify(answer.message!.content);
    assert.match(words, /Nothing was marked/, "the mark is refused");
    assert.match(words, why);
    return words;
  }
  /** The card of differences: one question for each, by its topic. */
  asks(differ: { topic: string; promise: string; finding: string }[]): Step {
    const n = differ.length, matches = this.names.length - new Set(differ.map((d) => d.promise)).size;
    return { call: "align", args: { ops: [{ op: "create", title: n === 1 ? "1 place where this work differs from what you agreed" : `${n} places where this work differs from what you agreed`, summary: `Matches ${matches} of ${this.names.length} agreed promises.`, differences: this.draft,
      questions: differ.map((d) => ({ topic: d.topic, ask: `Words and numbers were agreed. It has words only. Keep that?`, spec: d.promise.startsWith("§") ? d.promise : pid(d.promise), finding: d.finding, options: [{ label: KEEP, tradeoff: "Nothing more is done.", outcome: "accept" }, { label: CHANGE, tradeoff: "One more round of work.", outcome: "change" }], recommendation: { choice: CHANGE, why: "It is a small change." } })) }] } };
  }
  align(...ops: Record<string, unknown>[]): Step { return { call: "align", args: { ops } }; }
  decide(q: string, outcome: "accept" | "change") { return { op: "decide", q, decision: outcome === "accept" ? KEEP : CHANGE, basis: "stated", outcome }; }
  /** The answer to `q` put on its promise, with the very record the card's own tool gave the chat for it. */
  override recorded(q: string): Step {
    const doc = this.chat.results("align").at(-1)!.details!.doc as { questions: { id: string; decision?: { id: string } }[] }, id = doc.questions.find((x) => x.id === q)!.decision!.id;
    const given = this.chat.lines().filter((l) => l.message?.toolName === "align").flatMap((l) => (l.message!.content as { text?: string }[]).flatMap((c) => (c.text ?? "").split("\n"))).filter((l) => l.startsWith('{"spec":') && l.includes(`"id":"${id}"`)).at(-1);
    assert.ok(given, `the card gave the chat no record of its answer to ${q}`);
    return this.draftTool("decision", "--id", (JSON.parse(given) as { spec: string }).spec, "--from-align", given);
  }
  /** One more question for the card there is. */
  addsQuestion(d: { topic: string; promise: string; finding: string }): Step {
    const { questions } = ((this.asks([d]) as unknown as { args: { ops: { questions: unknown[] }[] } }).args.ops)[0]!;
    return this.align({ op: "add", questions });
  }
  /** The code changed, as a fix is. */
  numbers(n: string): Step { return bash(`cd ${JSON.stringify(this.tree)} && echo 'export const v = 3.${this.n};' > src/${n}.ts && git add src && git -c user.name=Fixture -c user.email=fixture@example.invalid commit -q -m 'The ${n} in numbers too'`); }
  /** The promise says what was built, in place of what was agreed; or the other way round. */
  says_(n: string, to: "built" | "agreed"): Step { return to === "built" ? this.edit(agreedOf(n), builtOf(n)) : this.edit(builtOf(n), agreedOf(n)); }

  /** The change is made, and recorded as the fix of that difference. */
  async fixes(fixer: { more(add: Step[]): Promise<void> }, n: string, find: string) {
    const had = this.fixed(find);
    await fixer.more([this.numbers(n), rv({ op: "result", results: [{ id: pid(n), result: "met", fixes: find }] })]);
    await until("the fix is on record", () => this.fixed(find) > had).catch((e: Error) => { throw new Error(`${e.message}\n${this.lastSaid(3).join("\n")}`); });
  }
  private fixed(find: string) { return this.of("result").filter((r) => r.items.some((i) => i.fixes?.find === find)).length; }
  /** One round of a change: given to `by`, who makes it, the promise reworded to what was agreed, and `reviewer` looks.
   * `gives`: how the chat records who has it. `landed`: the promise is reworded before the fix, as the chat is told to after a landing. */
  async round(o: { n: string; find: string; by: string; reviewer: string; gives: () => Step; landed?: boolean; still?: boolean; needs?: string[]; says?: Record<string, Says>; between?: () => Promise<unknown> }) {
    if (o.landed) await this.chat.say(`The ${o.n} says what we agreed again.`, [this.says_(o.n, "agreed"), says("It does.")]);
    const fixer = await this.worker(o.by, { sends: [o.gives] });
    await o.between?.();
    await this.fixes(fixer, o.n, o.find);
    await fixer.ends();
    await this.chat.say(`The ${o.n}, on.`, [...(o.landed ? [] : [this.says_(o.n, "agreed")]), rv({ op: "again", ...this.at }), says(`Someone else looks at the ${o.n}.`)]);
    const reviewer = await this.worker(o.reviewer, { review: true });
    await this.rest(reviewer, [o.n, ...(o.needs ?? []), "journey"], { [o.n]: o.still ? { still: [o.find] } : { settled: [o.find] }, ...o.says });
    await reviewer.ends();
  }
  /** The first round of a work whose promises all differ from their lines, as many as `names`: found, reworded to what was
   * built, reviewed again. Answers the differences in the order of `names`. */
  async allDiffer(reviewer = "Rita", second = "Sam"): Promise<string[]> {
    const first = await this.worker(reviewer, { review: true });
    await this.saved(this.names.length, () => first.more(this.names.flatMap((n, i) => reviewed(n, { found: [{ line: `A${i + 1}`, what: `the ${n} is in numbers too` }] }))));
    const finds = this.names.map((n) => this.found(n)[0]!);
    await this.rest(first, ["journey"], Object.fromEntries(finds.map((f, i) => [`A${i + 1}`, { result: "differs", still: [f] }])));
    await first.ends();
    await this.chat.say("Say what was built.", [...this.names.map((n) => this.says_(n, "built")), rv({ op: "again", ...this.at }), says("Each promise says what was built.")]);
    const next = await this.worker(second, { review: true });
    await this.rest(next, [...this.names, "journey"], Object.fromEntries(this.names.map((n, i) => [n, { still: [finds[i]!] }])));
    await next.ends();
    return finds;
  }

  // ---------------------------------------------------------------- the landing
  private async row() { return (await call<{ worktrees?: SessionWorktreeInfo[] }>(this.chat.t, "GET", `/api/insights/session?path=${encodeURIComponent(this.chat.path)}`)).worktrees?.find((w) => w.path === this.tree); }
  /** Sova's own counts for the mark, on the branch's row. */
  async counted(want: MarkCounts) {
    let got: unknown;
    await until("the row has the mark's counts", async () => (got = (await this.row())?.readiness?.mark) !== undefined && !!(got as { reviewed?: unknown }).reviewed, 15_000).catch(async () => assert.fail(`the row has no counts: ${JSON.stringify(await this.row())}`));
    assert.deepEqual((got as { reviewed?: unknown }).reviewed, want, "Sova's own counts on the row");
    // The project's Merge Queue page lists the same branch from the queue's own reading.
    const queued = async () => ((await call<{ merge?: { view?: { ready?: { branch: string; mark?: { reviewed?: unknown } }[] } } }>(this.chat.t, "POST", "/api/project-services/merge.status", { project: this.root })).merge?.view?.ready ?? []).find((b) => b.branch === git(this.tree, "branch", "--show-current"))?.mark;
    await until("the Merge Queue page's row has them too", async () => { try { assert.deepEqual((got = await queued() as unknown) && (got as { reviewed?: unknown }).reviewed, want); return true; } catch { return false; } }, 15_000).catch(() => assert.fail(`the Merge Queue page's row: ${JSON.stringify(got)}`));
  }
  async lands(tab: Tab) {
    const before = git(this.root, "rev-parse", "master");
    await until("the row offers Land", async () => !!(await this.row())?.mergeServed, 15_000);
    await landing(tab.page, this.tree);
    await until("the queue landed it", async () => git(this.root, "rev-parse", "master") !== before && (await this.row())?.queue?.state === "landed", 90_000)
      .catch(async (e: Error) => { throw new Error(`${e.message}\n${JSON.stringify(await call(this.chat.t, "POST", "/api/project-services/merge.status", { project: this.root })).slice(0, 4000)}`); });
  }

  // ---------------------------------------------------------------- the page
  /** The chat has other works too: each call names this one, and of the page only its block is read, with what stands above all. */
  beside = false;
  get at() { return this.beside ? { root: this.tree, draft: this.draft } : {}; }
  async now(tab: Tab): Promise<Now & { list: string; twice: string[]; bars: number; words: string }> {
    for (const sel of [".spec-steps:not([data-earlier]) .spec-steps-head", '[data-section="promises"] button.spec-fold', '[data-section="differences"] button.spec-fold']) for (const head of await tab.root.locator(sel).all()) if ((await head.getAttribute("aria-expanded").catch(() => "true")) !== "true") await head.click().catch(() => {});
    await until("what was opened is read", async () => !(await tab.root.locator('[data-section] [aria-busy="true"]').count()));
    return tab.root.evaluate((root, { names, LETTER, DOT, branch }) => {
      const words = (el: Element | null | undefined) => (el ? (el as HTMLElement).innerText.replace(/\s+/g, " ").trim() : null);
      const all = (sel: string, at: Element = root) => [...at.querySelectorAll(sel)].filter((el) => !el.closest("[data-earlier]") && (!branch || [undefined, branch].includes(el.closest<HTMLElement>(".spec-work")?.dataset.worktree))), one = (sel: string, at: Element = root) => words(all(sel, at)[0]);
      const hash = (s: string | null) => (s ?? "").replace(/\bat [0-9a-f]{7}\b/g, "at #");
      const dot = (step: string | null, state: string | null) => `${LETTER[step ?? ""] ?? step}${DOT[state ?? ""] ?? state}`;
      const steps = all(".spec-step-list li"), row = (id: string) => all(`article[data-promise="${id}"]`), facts = (sel: string) => Object.fromEntries(names.flatMap(([n, id]) => { const got = row(id).flatMap((r) => all(sel, r)).map(words).filter(Boolean); return got.length ? [[n, got.join(" · ")]] : []; }));
      return {
        dots: all(".spec-steps-head .spec-dots").map((el) => { const s = all("i", el).map((i) => dot(i.getAttribute("data-dot"), i.getAttribute("data-step-state"))).join(" "); return el.hasAttribute("data-optional") ? `(${s})` : s; }).join(" "),
        closed: hash(one(".spec-steps-line")), sentence: hash(one(".spec-say")), chip: all("[data-work]")[0]?.textContent?.trim() ?? "", needs: all(".spec-needs li").map((el) => words(el)!.replace(/ ?(Show|Answer) in Chat/g, "").trim()),
        block: one(".spec-optional .spec-need-title"), left: one(".spec-left p"),
        bar: all('[role="progressbar"]')[0]?.getAttribute("aria-label") ?? null, bars: all('[role="progressbar"], progress, .meter').filter((el, i, l) => !l.some((x, j) => j !== i && x.contains(el))).length,
        check: one('[data-section="check"] .spec-section-meta'),
        rows: facts('.spec-state, [data-fact="open"]'), results: facts('[data-fact="result"]'),
        entries: Object.fromEntries(all('[data-section="differences"] [data-difference]').map((el, i) => [(el.hasAttribute("data-question") && (one(".spec-difference-topic", el)?.replace(/^q\d+ /, "") ?? el.getAttribute("data-question"))) || `#${i + 1}`, one(".spec-difference-state", el) ?? ""])),
        facts: Object.fromEntries(steps.map((el) => [el.getAttribute("data-step"), hash(words(el.querySelector(".spec-step-fact")))])),
        list: steps.map((el) => dot(el.getAttribute("data-step"), el.getAttribute("data-step-state"))).join(" "), twice: names.filter(([, id]) => row(id).length > 1).map(([n]) => n), words: words(root)!,
      };
    }, { names: this.names.map((n) => [n, pid(n)] as const), LETTER, DOT, branch: this.beside ? basename(this.tree) : "" });
  }
  /** The page comes to say all of `want` by itself; then what holds at every step is looked at too. */
  async shows(tab: Tab, when: string, want: Partial<Now>): Promise<Now & { words: string }> {
    let got = await this.now(tab);
    const mine = () => Object.fromEntries(Object.keys(want).map((k) => [k, got[k as keyof Now]]));
    await until(when, async () => { try { assert.deepEqual(mine(), want); return true; } catch { got = await this.now(tab); return false; } }, 30_000).catch(async () => { if (want.chip && got.chip !== want.chip) this.chat.t.log?.(`  the branch's own row: ${JSON.stringify((await this.row())?.readiness)}`); assert.deepEqual(mine(), want, when); });
    this.chat.t.log?.(`  ${this.name}, ${when}: ${got.dots} · ${got.sentence} · ${got.bar ?? "no bar"} · ${got.needs.length} needs · ${got.block ?? "no block"} · ${Object.entries(got.rows).map(([n, s]) => `${n}: ${s}`).join(", ")}`);
    assert.doesNotMatch(got.dots, /○.*●/, `${when}: an empty step stands in front of a ticked one`);
    assert.equal(got.list, got.dots.replace(/[()]/g, ""), `${when}: the opened list has the same steps`);
    assert.deepEqual(got.twice, [], `${when}: one row for each promise`);
    assert.ok(got.bars <= 1 && (got.bars === 1) === (got.bar !== null), `${when}: ${got.bars} bars`);
    assert.doesNotMatch(got.words, /\d ?%/, `${when}: a percentage`);
    if (got.dots.includes("M●") && !/newer work since|by another chat/.test(got.facts.marked ?? "")) assert.doesNotMatch(got.chip, /not marked done|in progress/i, `${when}: "${got.chip}" beside a ticked Marked done`);
    if (!want.needs?.length) { assert.deepEqual(got.needs, [], `${when}: nothing needs the reader`); await this.waitsForNobody(when); }
    return got;
  }
  /** Neither the chat's row nor Needs you counts anything. */
  private async waitsForNobody(when: string) {
    const { t, id, path } = this.chat, row = (await call<Record<string, unknown>[]>(t, "GET", "/api/sessions")).find((s) => s.path === path)!;
    assert.deepEqual([row.align, row.alignOpen], [undefined, undefined], `${when}: the chat's row`);
    const { items } = await call<{ items: { id: string; kind: string; tier: string }[] }>(t, "GET", "/api/overseer/attention");
    assert.deepEqual(items.filter((i) => i.id === id && i.tier === "act").map((i) => i.kind), [], `${when}: Needs you`);
  }
  /** The End check section, opened. */
  async unfold(tab: Tab) { return tab.unfold("check"); }
  /** The sign-offs of one promise, newest first. */
  async signed(tab: Tab, name: string): Promise<string[]> {
    const row = tab.row(name), at = row.locator("[data-sign-off]");
    if (!(await at.count())) await row.locator("button[aria-expanded]").first().click();
    await at.first().waitFor();
    return (await at.allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
  }
  /** Earlier works of the same folder and name: a line above each, opened. */
  async earlier(tab: Tab): Promise<{ closed: string; dots: string; words: string }[]> {
    const lines = tab.root.locator(".spec-steps[data-earlier]");
    for (const head of await lines.locator(".spec-steps-head").all()) if ((await head.getAttribute("aria-expanded")) !== "true") await head.click();
    await until("the earlier work is read", async () => !(await lines.locator('[aria-busy="true"]').count()));
    return lines.evaluateAll((els, { LETTER, DOT }) => els.map((el) => {
      const words = (e: Element | null) => (e ? (e as HTMLElement).innerText.replace(/\s+/g, " ").trim() : "");
      return { closed: words(el.querySelector(".spec-steps-line")).replace(/\bat [0-9a-f]{7}\b/g, "at #"), words: words(el),
        dots: [...el.querySelectorAll(".spec-steps-head .spec-dots")].map((g) => { const s = [...g.querySelectorAll("i")].map((i) => `${LETTER[i.getAttribute("data-dot")!]}${DOT[i.getAttribute("data-step-state")!]}`).join(" "); return g.hasAttribute("data-optional") ? `(${s})` : s; }).join(" ") };
    }), { LETTER, DOT });
  }
  /** Every answer the tab can ask for, each row, part, sign-off and earlier work: none holds a chat's id or a path of here. */
  async nothingPrivate() {
    const { chat } = this, { t } = chat, at = `/api/sessions/spec?path=${encodeURIComponent(chat.path)}`, view = await chat.view(), all: [string, unknown][] = [["the view", view]];
    const part = async (work: string, name: string, more = "") => void all.push([`${name}${more}`, await call(t, "GET", `${at}&part=${name}&work=${work}${more}`)]);
    for (const g of view.groups) {
      for (const x of g.rows) all.push([`the detail of ${x.id}`, await call(t, "GET", `${at}&detail=${x.key}`)]);
      for (const w of g.works ?? []) {
        for (const name of ["agreed", "division", ...(w.differing ? ["differing"] : []), ...(w.review?.summary ? ["summary"] : [])]) await part(w.key, name);
        for (const x of w.reports) await part(w.key, "report", `&report=${x.key}`);
        for (const key of [...(w.review?.lines.open ?? []).map((l) => l.key), w.review?.journey.key]) if (key) await part(w.key, "review", `&subject=${encodeURIComponent(key)}`);
        for (const e of w.earlier ?? []) for (const name of ["agreed", ...(e.differing ? ["differing"] : [])]) await part(e.key, name);
      }
    }
    assert.ok(all.length > 2, "hardly anything was read");
    for (const [what, answer] of all) for (const secret of [chat.id, t.project, t.agentDir, this.tree, dirname(this.recordFile)]) {
      const wire = JSON.stringify(answer), i = wire.indexOf(secret);
      assert.equal(i, -1, `${what} holds ${secret}: …${wire.slice(Math.max(0, i - 80), i + 80)}…`);
    }
  }
  /** Opened again after a restart, it reads as it did, and that writes nothing. */
  async again(want: Now, restart: () => Promise<void>, more?: (tab: Tab) => Promise<unknown>) {
    // A landing starts the queue's own chat. One that is still starting when the server goes isn't taken back, and for the
    // minute the next server gives it no worker starts.
    await new Promise((r) => setTimeout(r, 4_000));
    await restart();
    const chat = this.chat.text(), record = readFileSync(this.recordFile, "utf8"), tab = await Tab.open(this.chat.t, this.chat.path), { list: _l, twice: _t, bars: _b, words: _w, ...said } = want as Now & Record<string, unknown>;
    await this.shows(tab, "opened again after a restart", said as unknown as Now);
    await more?.(tab);
    await this.nothingPrivate();
    await tab.close();
    assert.equal(this.chat.text(), chat, "opening and reading wrote nothing to the chat");
    assert.equal(readFileSync(this.recordFile, "utf8"), record, "nor to the record");
  }
}
