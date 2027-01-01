// Seeds for the Spec tab's page tests: a project with a real spec, real drafts edited step by step, and chats whose
// saved files hold what a chat's own tools would have written. Invented data ("Harbor", a boat rental).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { projectKey } from "./merge-queue/store";
import { comparePromise } from "./spec-comparison";
import { ReviewedCode } from "./session-spec-code";
import {
  assistant, call, complete, git, isoAgo, MANIFEST, NOW, repo, result, sessionText, SPEC_HISTORY, stateEntry, user, wholeAnswer, WORKER_MARK, write, type Entry,
} from "./session-spec-tab-browser.test.helper";

const CLAIM = "claims/app/boat.md", RECORD = "claims/app/boat.json";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const LETTERS = "abcdefghijklmnopqrstuvwxyz";
/** a, b, … z, za, zb: a promise's id holds letters only. */
export const nth = (i: number) => (i < 26 ? LETTERS[i]! : `z${LETTERS[i - 26]}`);
export const pid = (name: string) => `§app.boat/${name}`;
export interface Promise_ { title: string; body: string; code?: string[] }
export type Promises = Record<string, Promise_>;

const files = (p: Promises, name: string) => p[name]!.code ?? [`src/${name}.ts`];
const doc = (p: Promises) => `# §app/boat — Boats\n\n${Object.entries(p).map(([n, c]) => `## ${pid(n)} — ${c.title}\n\n${c.body}\n`).join("\n")}`;
const records = (p: Promises) => `${JSON.stringify({
  "§app/boat": { kind: "surface" },
  ...Object.fromEntries(Object.keys(p).map((n) => [pid(n), { kind: "behavior", authority: "accepted", evidence: "verified", code: files(p, n), requires: [] }])),
}, null, 2)}\n`;

/** A committed project whose official spec holds `promises`, with one code file for each. */
export function project(root: string, promises: Promises, extra: Record<string, string> = {}): string {
  repo(root, {
    ".gitignore": ".sova/spec/drafts/\n", ".sova/spec/manifest.json": MANIFEST, [`.sova/spec/${CLAIM}`]: doc(promises), [`.sova/spec/${RECORD}`]: records(promises),
    ...Object.fromEntries(Object.keys(promises).flatMap((n) => files(promises, n)).map((f) => [f, `export const at = ${JSON.stringify(f)};\n`])), ...extra,
  });
  return realpathSync(root);
}
export function worktree(root: string, at: string, branch: string): string {
  git(root, ["worktree", "add", "-q", "-b", branch, at]);
  return realpathSync(at);
}

/** One draft in one worktree, edited as the chat goes. */
export class Draft {
  now: Promises;
  constructor(readonly root: string, readonly name: string, readonly base: Promises) {
    this.now = structuredClone(base);
    const texts = { "manifest.json": MANIFEST, [CLAIM]: doc(base), [RECORD]: records(base) };
    for (const [rel, text] of Object.entries(texts)) write(join(this.dir, "base", rel), text);
    write(join(this.dir, "draft.json"), JSON.stringify({ format: "sova-spec-draft/1", name, createdAt: isoAgo(600), base: { specExisted: true, claimsRoot: "claims", files: Object.fromEntries(Object.entries(texts).map(([r, t]) => [r, sha(t)])) }, evidence: [], promotions: [] }));
    this.save();
  }
  get dir() { return join(this.root, ".sova/spec/drafts", this.name); }
  save() {
    write(join(this.dir, "spec/manifest.json"), MANIFEST);
    write(join(this.dir, "spec", CLAIM), doc(this.now));
    write(join(this.dir, "spec", RECORD), records(this.now));
  }
  /** null removes it. */
  set(name: string, to: Partial<Promise_> | null) {
    if (to) this.now[name] = { ...(this.now[name] ?? { title: "", body: "" }), ...to };
    else delete this.now[name];
    this.save();
  }
}

export type Need = { q: string; spec?: string; decided?: boolean };
/** A chat's or worker's saved file, entry by entry. Every record sits beside the call that made it. */
export class Chat {
  private entries: Entry[] = [];
  private minute: number;
  private n = 0;
  constructor(readonly path: string, readonly id: string, readonly cwd: string, o: { worker?: boolean; from?: number; says?: string } = {}) {
    this.minute = o.from ?? 500;
    this.entries.push(user(this.at(), o.says ?? "Work on the boat promises."));
    if (o.worker) this.entries.push(stateEntry(this.at(), WORKER_MARK, { v: 1 }));
  }
  private at(): string { return isoAgo(this.minute--); }
  /** The entry id the next line gets (sessionText numbers them). */
  get next(): string { return `e${this.entries.length + 1}`; }
  /** The clock the next line gets, so another file can follow or come before it. */
  get clock(): number { return this.minute; }
  set clock(m: number) { this.minute = m; }
  say(text: string) { this.entries.push(assistant(this.at(), text)); return this; }
  spec(on: boolean) {
    this.entries.push(stateEntry(this.at(), "mode", { mode: "normal", active: { version: 1, mode: "normal", strict: false, minorModes: on ? ["spec"] : [] } }));
    return this;
  }
  trees(...trees: { path: string; branch: string; base: string }[]) {
    this.entries.push(stateEntry(this.at(), "worktrees", { version: 1, trees: trees.map((t, i) => ({ ...t, baseBranch: "master", status: "active", session: this.id, how: "created", at: NOW + i })) }));
    return this;
  }
  read(name: string, title: string, text: string) {
    const id = `r${++this.n}`;
    this.entries.push(call(this.at(), id, "spec", { op: "read", id: pid(name), whole: true }), result(this.at(), id, "spec", wholeAnswer(pid(name), title, text)));
    return this;
  }
  failed(name?: string) {
    const id = `f${++this.n}`;
    this.entries.push(call(this.at(), id, "spec", name ? { op: "read", id: pid(name) } : { op: "where", query: "boats" }), result(this.at(), id, "spec", "private failure words", true));
    return this;
  }
  private async record(root: string, draft: string | undefined, name: string, tool: string, ev: (v: NonNullable<Awaited<ReturnType<typeof comparePromise>>>) => Record<string, unknown>): Promise<string> {
    const v = await comparePromise(root, draft, pid(name));
    assert.ok(v, `${name} compares`);
    const callId = `c${++this.n}`, row = this.next;
    this.entries.push(
      tool === "edit" ? call(this.at(), callId, "edit", { path: `${root}/.sova/spec/drafts/${draft}/spec/${CLAIM}`, edits: [{ oldText: "a", newText: "b" }] }) : call(this.at(), callId, "spec_review", { id: pid(name), draft }),
      result(this.at(), callId, tool, "Saved."),
    );
    const min = this.minute--;
    this.entries.push(stateEntry(isoAgo(min), SPEC_HISTORY, { root, draft, id: pid(name), title: v.title, revision: v.revision, callId, at: NOW - min * 60_000, ...ev(v) }));
    return row;
  }
  /** Edit the draft, and record the change as the chat's own. `why` adds the stated reason. */
  async change(d: Draft, name: string, to: Partial<Promise_> | null, why?: string) {
    d.set(name, to);
    await this.record(d.root, d.name, name, "edit", (v) => ({ kind: "change", change: v.change, before: v.before, after: v.after, pin: v.pin }));
    if (why) await this.record(d.root, d.name, name, "spec_review", () => ({ kind: "intent", reason: why }));
  }
  /** A finished review at today's words and code. Answers the row its call draws. */
  async review(d: Draft | { root: string }, name: string, outcome: "unchanged" | "updated" | "stale" | "disagreement", reason: string, code = [`src/${name}.ts`]): Promise<string> {
    const digest = await new ReviewedCode().digest(d.root, code);
    return this.record(d.root, d instanceof Draft ? d.name : undefined, name, "spec_review", () => ({ kind: "review", outcome, reason, files: code, digest }));
  }
  /** One revision of an alignment card. Answers the call's row. */
  card(id: string, rev: number, questions: Need[], phase = "open"): string {
    const callId = `al${++this.n}`, row = this.next;
    const iso = isoAgo(this.minute);
    const qs = questions.map(({ q, spec, decided }) => ({ id: q, topic: "SECRET-TOPIC", ask: "SECRET-ASK?", recommendation: { choice: "SECRET-CHOICE", why: "SECRET-WHY" }, ...(spec ? { spec: pid(spec) } : {}), ...(decided ? { decision: { text: "yes", by: "user", at: iso } } : {}) }));
    const details = { v: 1, changes: [{ kind: "created" }], line: "", doc: { v: 1, id, title: "Boat rules", summary: "What the rules say.", findings: [], approach: [], rejected: [], questions: qs, phase, next: { f: 1, a: 1, x: 1, q: 9 }, rev, createdAt: iso, updatedAt: iso } };
    const done = result(this.at(), callId, "align", "Recorded.");
    this.entries.push(call(this.at(), callId, "align", { op: "create" }), { ...done, message: { ...done.message, details } });
    return row;
  }
  /** A worker's finish message in this chat. Answers its row. */
  finished(worker: Chat, n: number): string {
    const row = this.next;
    this.entries.push(complete(this.at(), `worker-${n}`, "SECRET-NAME", worker.path, "SECRET-REPORT"));
    return row;
  }
  text(): string { return sessionText(this.id, this.cwd, this.entries); }
  save() { write(this.path, this.text()); return this; }
}
export const saved = (path: string) => (existsSync(path) ? readFileSync(path, "utf8") : "");

/** The queue's own record of a landing, as it files one: the entry in its history, and what its docs step made official. */
export async function landed(agentDir: string, root: string, o: { chat: Chat; tree: string; branch: string; draft: Draft; names: string[]; n: number }): Promise<void> {
  const commit = String(o.n).repeat(40).slice(0, 40), run = `mr_page${o.n}`, dir = join(realpathSync(agentDir), "sova", "merge-queue", projectKey(root));
  const pins: Record<string, string> = {};
  for (const name of o.names) pins[pid(name)] = (await comparePromise(o.tree, o.draft.name, pid(name)))!.pin!;
  const id = `mq_page${o.n}`, at = isoAgo(5);
  write(join(dir, "history", "2026-12.jsonl"), `${saved(join(dir, "history", "2026-12.jsonl"))}${JSON.stringify({ id, finalAt: at, branch: o.branch, target: "master", commit, state: "landed", entry: { id, project: "", target: "master", branch: o.branch, worktree: o.tree, session: o.chat.id, commit, approval: { by: "operator", at, commit }, state: "landed", runs: [run], picks: [], landed: { sha: commit, at } } })}\n`);
  write(join(dir, "runs", run, "docs-landed.json"), JSON.stringify({ commit, drafts: { [o.draft.name]: { hash: sha(o.draft.name), promotions: [], pins } } }));
}

const HARBOR: Promises = {
  deck: { title: "A boat shows its deck plan", body: "Every boat's page shows its deck plan." },
  crew: { title: "Crew are listed by name", body: "The crew of a trip are listed by name." },
  fuel: { title: "Fuel is counted in the price", body: "The price of a trip has its fuel in it." },
  safe: { title: "A safety talk comes first", body: "A trip starts with a safety talk." },
  sail: { title: "A trip can be sailed or motored", body: "The renter picks sail or motor." },
  dock: { title: "A dock can be picked", body: "The renter picks the dock to start from." },
  rope: { title: "Ropes are checked before a trip", body: "Staff check the ropes before a trip." },
  mast: { title: "The mast height is shown", body: "A boat's page shows the height of its mast." },
  keel: { title: "The keel depth is shown", body: "A boat's page shows the depth of its keel." },
  hull: { title: "A hull with damage takes the boat off the list until staff say in writing that it was repaired and seen by two people", body: "A damaged hull takes the boat off the list." },
  helm: { title: "The helm is shown in a photo", body: "A photo shows the helm." },
  oars: { title: "Oars come with a rowing boat", body: "A rowing boat comes with 2 oars.\n\n- One spare oar is on the dock.\n- Lost oars are **charged**." },
  wake: { title: "Slow boats near the wall", body: "Boats go slowly near the harbor wall." },
  lamp: { title: "A lamp after sunset", body: "A boat out after sunset has a lamp." },
  port: { title: "The home port is shown", body: "A boat's page names its home port." },
  flag: { title: "Flags mark a closed dock", body: "A red flag marks a closed dock." },
};
const fleetOf = (n: number): Promises => Object.fromEntries(Array.from({ length: n }, (_, i) => [nth(i), { title: `Fleet rule ${i + 1}`, body: `Rule ${i + 1} holds for every boat.` }]));

export interface World {
  harbor: string; fleet: string;
  chats: Record<"states" | "n25" | "n26" | "n34" | "off" | "offEarlier" | "offGap" | "on" | "two" | "gone" | "detached" | "reverted" | "old" | "folder" | "answered", string>;
  /** Rows of the states chat a Needs you button must land on. */
  rows: { deck: string; crew: string; safe: string };
  trees: Record<string, string>;
  /** Later turns, saved into the chats: q1 is answered; one row of the 34 is checked. */
  answer(): void;
  check34(name: string): Promise<void>;
}
/** Everything the page tests and the pictures draw. */
export async function harborWorld({ agentDir, work }: { agentDir: string; work: string }): Promise<World> {
  const harbor = project(join(work, "harbor"), HARBOR);
  const fleet = project(join(work, "fleet"), fleetOf(30));
  const at = (name: string) => join(work, ".worktrees", name);
  const sessions = join(realpathSync(agentDir), "sessions");
  let n = 0;
  const chat = (cwd: string, o: ConstructorParameters<typeof Chat>[3] = {}) => {
    const id = `30000000-0000-7000-8000-${String(++n).padStart(12, "0")}`;
    return new Chat(join(sessions, `${id}.jsonl`), id, cwd, o);
  };
  const base = git(harbor, ["rev-parse", "HEAD"]).trim(), fleetBase = git(fleet, ["rev-parse", "HEAD"]).trim();
  const trees: World["trees"] = {};

  // ---- every state in one block
  const states = trees.states = worktree(harbor, at("harbor-states"), "feat/boat-rules");
  const main = chat(harbor).spec(true).trees({ path: states, branch: "feat/boat-rules", base });
  const d = new Draft(states, "rules", HARBOR);
  const more = (name: string) => ({ body: `${HARBOR[name]!.body.split("\n")[0]} It is easy to find.` });
  const w1 = chat(states, { worker: true, from: 480, says: "SECRET-BRIEF" }), w2 = chat(states, { worker: true, from: 200, says: "SECRET-BRIEF" });
  main.read("port", HARBOR.port!.title, HARBOR.port!.body).failed("flag").failed();
  await main.change(d, "deck", more("deck"), "Renters asked where the plan was.");
  const deck = await main.review(d, "deck", "disagreement", "The page shows the plan only for boats over 6 meters.");
  await w1.change(d, "crew", more("crew"), "Guests want to know who comes along.");
  await w1.review(d, "crew", "stale", "The official wording still speaks of a captain.");
  main.clock = Math.min(main.clock, w1.clock - 1);
  const crew = main.finished(w1, 1);
  main.finished(w2, 2);
  w2.clock = Math.min(w2.clock, main.clock - 1);
  await w2.change(d, "fuel", more("fuel"));
  await w2.review(d, "fuel", "disagreement", "Fuel is added on top.");
  main.clock = Math.min(main.clock, w2.clock - 1);
  await main.change(d, "safe", more("safe"));
  await main.review(d, "safe", "updated", "The talk is the first step of every trip.");
  await main.change(d, "sail", more("sail"));
  await main.review(d, "sail", "disagreement", "Only motor trips can be booked.");
  await main.change(d, "dock", more("dock"));
  await main.review(d, "dock", "updated", "The dock list matches.");
  await main.change(d, "dock", { body: "The renter picks the dock to start from and the one to end at." }, "One-way trips exist now.");
  for (const name of ["rope", "mast", "keel", "hull"]) {
    await main.change(d, name, more(name));
    await main.review(d, name, "updated", `Read the code for ${name}.`);
  }
  await main.change(d, "helm", null, "Photos were dropped.");
  await main.change(d, "buoy", { title: "A buoy marks the swimming area", body: "A buoy marks where people swim." });
  await main.change(d, "oars", { title: "Two oars come with a rowing boat" }, "The old title didn't say how many.");
  await main.change(d, "wake", { code: ["src/wake.ts", "src/lamp.ts"] });
  await main.review({ root: states }, "lamp", "unchanged", "The lamp rule matches.");
  main.card("al_1", 1, [{ q: "q1", spec: "sail" }, { q: "q2" }, { q: "q3", spec: "safe" }]);
  main.card("al_2", 1, [{ q: "q1", spec: "deck" }], "done");
  const safe = main.card("al_1", 2, [{ q: "q1", spec: "sail" }, { q: "q2" }, { q: "q3", spec: "safe" }]);
  main.say("The boat rules are written.");
  write(join(states, "src/rope.ts"), "export const at = 'moved';\n");
  rmSync(join(states, "src/mast.ts"));
  symlinkSync("hull.ts", join(states, "src/mast.ts"));
  d.set("keel", { code: ["src/keel.ts", "src/hull.ts"] }); // the record alone, by nobody we know
  main.save(); w1.save(); w2.save();

  // ---- 25, 26 and 34 changed promises
  const later = new Map<number, (name: string) => Promise<void>>();
  const many = async (count: number, added: number, removed: number, decisions: number) => {
    const tree = trees[`n${count}`] = worktree(fleet, at(`fleet-${count}`), `feat/rules-${count}`), official = fleetOf(30);
    const c = chat(fleet).spec(true).trees({ path: tree, branch: `feat/rules-${count}`, base: fleetBase }), draft = new Draft(tree, `rules-${count}`, official);
    for (let i = 0; i < count; i++) {
      const name = nth(i < added ? 30 + i : i - added);
      if (i < added) await c.change(draft, name, { title: `New rule ${i + 1}`, body: `New rule ${i + 1} holds.` });
      else if (i < added + removed) await c.change(draft, name, null);
      else await c.change(draft, name, { body: `Rule ${i} holds for every boat but the ferry.` });
      if (i >= count - decisions) await c.review(draft, name, "stale", "The rule was already out of date.");
      else if (i % 3 === 0 && i >= added + removed) await c.review(draft, name, "updated", "Read its code.");
    }
    c.say("The fleet rules are written.").save();
    later.set(count, async (name) => { await c.review(draft, name, "updated", "Read its code."); c.save(); });
    return c.path;
  };
  const n25 = await many(25, 10, 5, 0), n26 = await many(26, 10, 0, 0), n34 = await many(34, 20, 4, 3);

  // ---- spec on and off
  const off = chat(harbor).spec(false).say("Hello.").save(), on = chat(harbor).spec(true).say("Hello.").save();
  const offGap = chat(harbor).spec(false).failed().say("Hello.").save();
  const offTree = trees.off = worktree(harbor, at("harbor-off"), "feat/off");
  const offEarlier = chat(harbor).spec(true).trees({ path: offTree, branch: "feat/off", base });
  await offEarlier.change(new Draft(offTree, "off", HARBOR), "deck", more("deck"));
  offEarlier.read("port", HARBOR.port!.title, HARBOR.port!.body).spec(false).say("Done.").save();

  // ---- two projects, one of them on its main branch; the same promise in two worktrees of one project
  const twoTree = trees.two = worktree(harbor, at("harbor-two"), "feat/deck-two"), fleetTree = trees.twoFleet = worktree(fleet, at("fleet-two"), "feat/fleet-two");
  const two = chat(harbor).spec(true).trees({ path: twoTree, branch: "feat/deck-two", base }, { path: fleetTree, branch: "feat/fleet-two", base: fleetBase });
  const mainDraft = new Draft(harbor, "main-draft", HARBOR), twoDraft = new Draft(twoTree, "two", HARBOR), fleetDraft = new Draft(fleetTree, "fleet-two", fleetOf(30));
  await two.change(mainDraft, "deck", more("deck"));
  await two.change(twoDraft, "deck", { body: "Every boat's page shows its deck plan, drawn to scale." });
  await two.review(twoDraft, "deck", "updated", "The drawing is to scale.");
  await two.change(fleetDraft, "a", { body: "Rule 1 holds for boats over 4 meters." });
  two.say("Done.").save();

  // ---- worktrees removed after their landing: one where Sova puts them, one elsewhere
  const goneTree = worktree(harbor, at("harbor-gone"), "feat/gone"), sideTree = worktree(harbor, join(work, "side", "boats"), "feat/side");
  const gone = chat(harbor).spec(true).trees({ path: goneTree, branch: "feat/gone", base }, { path: sideTree, branch: "feat/side", base });
  const goneDraft = new Draft(goneTree, "gone", HARBOR), sideDraft = new Draft(sideTree, "side", HARBOR);
  await gone.change(goneDraft, "deck", more("deck"), "Renters asked where the plan was.");
  await gone.review(goneDraft, "deck", "updated", "The plan is on every page.");
  await gone.change(goneDraft, "crew", more("crew"));
  await gone.change(sideDraft, "sail", more("sail"));
  gone.say("Landed.").save();
  await landed(agentDir, harbor, { chat: gone, tree: goneTree, branch: "feat/gone", draft: goneDraft, names: ["deck"], n: 1 });
  await landed(agentDir, harbor, { chat: gone, tree: sideTree, branch: "feat/side", draft: sideDraft, names: ["sail"], n: 2 });
  for (const t of [goneTree, sideTree]) git(harbor, ["worktree", "remove", "--force", t]);
  Object.assign(trees, { gone: goneTree, side: sideTree });

  // ---- no branch checked out; a promise put back as it was; a chat saved before titles, pins and modes were recorded
  const detachedTree = trees.detached = worktree(harbor, at("harbor-detached"), "feat/detached");
  git(detachedTree, ["checkout", "-q", "--detach"]);
  const detached = chat(detachedTree).spec(true);
  await detached.change(new Draft(detachedTree, "detached", HARBOR), "deck", more("deck"));
  detached.say("Done.").save();
  const revertedTree = trees.reverted = worktree(harbor, at("harbor-reverted"), "feat/reverted");
  const reverted = chat(revertedTree).spec(true), back = new Draft(revertedTree, "back", HARBOR);
  await reverted.change(back, "deck", more("deck"));
  await reverted.change(back, "deck", { body: HARBOR.deck!.body });
  reverted.say("Put back.").save();
  const oldTree = trees.old = worktree(harbor, at("harbor-old"), "feat/old"), old = chat(oldTree);
  await old.change(new Draft(oldTree, "old", HARBOR), "deck", more("deck"));
  await old.review({ root: oldTree }, "lamp", "unchanged", "Matches.");
  old.say("Done.");
  write(old.path, old.text().split("\n").map((l) => {
    if (!l.includes(SPEC_HISTORY)) return l;
    const j = JSON.parse(l);
    delete j.data.pin;
    return JSON.stringify(j);
  }).join("\n"));

  // ---- a review of the official promise that asked for a decision, then what came after it
  const answeredTree = trees.answered = worktree(harbor, at("harbor-answered"), "feat/answered"), besideTree = trees.beside = worktree(harbor, at("harbor-beside"), "feat/beside");
  const answered = chat(harbor).spec(true).trees({ path: answeredTree, branch: "feat/answered", base }, { path: besideTree, branch: "feat/beside", base });
  const reply = new Draft(answeredTree, "reply", HARBOR);
  const asks = (c: Chat, name: string, tree = answeredTree) => c.review({ root: tree }, name, "stale", "The official wording was already wrong.");
  const settles = async (c: Chat, name: string) => { await c.change(reply, name, more(name)); await c.review(reply, name, "updated", "The new wording matches the code."); };
  for (const name of ["deck", "fuel", "rope", "mast", "helm"]) { await asks(answered, name); await settles(answered, name); }
  answered.card("al_1", 1, [{ q: "q1", spec: "fuel" }]);
  await answered.change(reply, "mast", { body: "The page shows no mast at all." });
  await answered.change(reply, "helm", HARBOR.helm!);
  await asks(answered, "sail");
  await answered.change(reply, "sail", more("sail"));
  await answered.review(reply, "sail", "disagreement", "Only motor trips can be booked.");
  await settles(answered, "safe");
  await asks(answered, "safe");
  await asks(answered, "port");
  await answered.review(reply, "port", "unchanged", "The words can stay."); // the draft never touched this one
  await asks(answered, "deck", besideTree);
  const asker = chat(answeredTree, { worker: true, from: answered.clock - 1 }), settler = chat(answeredTree, { worker: true, from: answered.clock - 20 });
  await asks(asker, "crew");
  await settles(settler, "crew");
  answered.clock = settler.clock - 1;
  answered.finished(asker, 1);
  answered.finished(settler, 2);
  answered.say("The answers are in.").save(); asker.save(); settler.save();
  write(join(answeredTree, "src/rope.ts"), "export const at = 'moved';\n");

  // A folder Git knows nothing of: there is no branch to name.
  write(join(work, "notes", ".sova/spec/manifest.json"), MANIFEST);
  write(join(work, "notes", ".sova/spec", CLAIM), doc(HARBOR));
  write(join(work, "notes", ".sova/spec", RECORD), records(HARBOR));
  const notes = realpathSync(join(work, "notes")), folder = chat(notes).spec(true);
  await folder.change(new Draft(notes, "notes", HARBOR), "deck", more("deck"));
  folder.say("Done.").save();

  return {
    harbor, fleet, trees, rows: { deck, crew, safe },
    answer: () => { main.card("al_1", 3, [{ q: "q1", spec: "sail", decided: true }, { q: "q2" }, { q: "q3", spec: "safe" }]); main.save(); },
    check34: later.get(34)!,
    chats: { states: main.path, n25, n26, n34, off: off.path, offEarlier: offEarlier.path, offGap: offGap.path, on: on.path, two: two.path, gone: gone.path, detached: detached.path, reverted: reverted.path, old: old.path, folder: folder.path, answered: answered.path },
  };
}
