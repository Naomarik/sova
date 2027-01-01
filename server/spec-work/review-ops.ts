// The review itself: dividing it, giving it out, and taking each result. Each runs on one Desk.
import { randomUUID } from "node:crypto";
import type { Finding, FindingRound, LedgerCaller, LineOf, PlanLine, ReviewCall, Subject, SubjectVersion, Tried, Verdict, WorkId } from "../../shared/spec-ledger";
import { JOURNEY } from "../../shared/spec-ledger";
import { listedDrafts } from "../../pi-config/extensions/spec/core/agreed.mjs";
import { landsOn } from "../../pi-config/extensions/spec/core/layout.mjs";
import { ReviewedCode } from "../session-spec-code";
import { execGit, queueTargetOfTree } from "../worktrees";
import { againFirst, difference, division, inParts, nameOf, progress, SAID, some, stateWords } from "./answers";
import { Desk, heldBy, type Known, numberIn, placeOf, type Place, refuse, rootsFor } from "./desk";
import { divide, settle, weightOf } from "./division";
import { fold, type FoldedAssign, lastOf, roundOf, wasAnswered } from "./fold";
import { draftIdentity, headingFor, holds, officialPromise, sha } from "./held";
import { endCheckOf } from "./rests";
import { sessions } from "./sessions";
import { assignedOnly, covers, crossed, isChoice, lacksHeading, listTrouble, openSubjects, planOf, Reviewed, settled, standingOf } from "./standing";
import { isUnread, LedgerBroken } from "./store";
import { byOf, nowOf, officialWork, readsNow, store } from "./works";

type Of<K extends ReviewCall["op"]> = Extract<ReviewCall, { op: K }>;
export const AT_ONCE = 6;
const SHARED = 30;

const isLine = (id: string) => /^A\d+$/.test(id);
export const ledgerOf = (d: Desk) => { const got = store.read(d.place.work); return got && !isUnread(got) ? readsNow(got) : { header: { v: 1 as const, work: d.place.work, draft: d.place.draft, at: "" }, lines: [] }; };
const divided = (d: Desk) => ({ promises: d.held.promises.map((p) => ({ ...p, words: p.size.words, changed: p.size.changed })), lines: d.held.lines, listers: d.held.listers });
const usedGroups = (d: Desk) => d.f.plans.flatMap((p) => p.groups.map((g) => g.g));
const planNow = (d: Desk) => planOf(d.f, d.place.root);

// ── dividing ─────────────────────────────────────────────────────────────────

export async function status(caller: LedgerCaller, call: Of<"status">): Promise<string> {
  return Desk.at(caller, await placeOf(caller, call, true), async (d) => progress(endCheckOf(await standingOf(ledgerOf(d), d.now)), caller.seat?.duty === "coordinator", await numberIn(caller, d.place.work), againFirst(await unasked(d), caller.seat ? "The chat has to call" : "Call")), { reading: true });
}

export async function plan(caller: LedgerCaller, call: Of<"plan">): Promise<string> {
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    dividesNow(d);
    const now = await standingOf(ledgerOf(d), d.now);
    const next = !now.plan!.settled ? `Start a review team: team_create with review: "${d.place.draft}", one reviewer for each group but at most ${AT_ONCE}, and one more with last: true. Its coordinator settles these groups.`
      : now.groups.length > 1 ? "It is settled: status says who has what." : `Start one worker with review: "${d.place.draft}" (it built, coordinated and wrote none of it).`;
    return [division(now), againFirst(await unasked(d), "Call"), next].filter(Boolean).join("\n\n");
  });
}

/** The division of what the draft holds now: the one there is, or a new version. */
function dividesNow(d: Desk): void {
  const broken = [...d.held.problems, ...(d.held.listUnread ? [`agreed.md: ${d.held.listUnread}`] : [])];
  if (broken.length) refuse(`The draft can't be read whole: ${broken[0]}.`);
  const list = listTrouble(d.f, d.now);
  if (list.length) refuse(`${list.join(" ")} Then call plan again.`);
  if (!d.held.promises.length && !d.held.lines.length) refuse("The draft changes no promise and has no agreed line, so there is nothing to review.");
  const had = planNow(d);
  if (!covers(had, d.held, d.reviewed.subjects.still)) d.add({ kind: "plan", ...divide(d.place.root, divided(d), usedGroups(d), had) });
}

export async function settles(caller: LedgerCaller, call: Of<"settle">): Promise<string> {
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    const had = planNow(d);
    if (!had || !covers(had, d.held, d.reviewed.subjects.still)) return refuse("The draft changed since it was divided. Tell the chat to call plan again.");
    if (had.settled && had.groups.length <= 1) return refuse("There is one group, and it is settled already.");
    const got = settle(had, usedGroups(d), call.move, call.tooLarge, new Map(divided(d).promises.map((p) => [p.id, weightOf(p)])));
    if ("refused" in got) return refuse(got.refused);
    const key = (p: Omit<PlanLine, "kind">) => JSON.stringify([p.groups, p.last, p.settled]);
    if (key(got) !== key(had)) d.add({ ...plain(got), kind: "plan" });
    return division(await standingOf(ledgerOf(d), d.now));
  });
}
const plain = ({ root, version, lines, links, groups, last, settled }: Omit<PlanLine, "kind">) => ({ root, version, lines, links, groups, last, settled });

export async function again(caller: LedgerCaller, call: Of<"again">): Promise<string> {
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    if (!planNow(d)) refuse("The review isn't divided yet: call plan.");
    // An answer adds an agreed line: what is new gets its place here too, or its reviewer would be sent away.
    dividesNow(d);
    const r = d.reviewed, out = new Map<Subject, string>(), fresh: Subject[] = [], owed = await d.owed();
    for (const s of await d.awaited()) {
      if (s === JOURNEY) continue;
      const got = await r.of(s);
      if (!got.current && !got.outdated) fresh.push(s);
      else out.set(s, got.current ? owed.get(s)! : got.state === "words" ? "its words changed" : got.state === "code" ? `code it was read with changed: ${some(got.files ?? [], 5)}` : got.state === "code-unreadable" ? `it was read with a file that can't be read now: ${some(got.files ?? [], 5)}` : "it couldn't be checked at an earlier commit");
    }
    const adds = headingsToAdd(d).map((h) => `Add ${h} to the draft, a title is enough: an open difference that no promise covers goes there. Then call spec_review with op "again", and it is reviewed too.`);
    if (!out.size && !fresh.length && !owed.has(JOURNEY) && !(await r.of(JOURNEY)).outdated) refuse(["Nothing that was reviewed has changed, and no fix waits for a review.", ...adds].join("\n"));
    const subjects = [...out.keys(), JOURNEY], had = lastOf(d.f.agains, (a) => a.root === d.place.root);
    // The same call again, before anything of it was looked at.
    if ((out.size || !fresh.length) && !(had && JSON.stringify(had.subjects) === JSON.stringify(subjects) && !d.f.reviews.some((x) => x.assigned && x.begin.seq > had.seq && subjects.includes(x.begin.subject)))) d.add({ kind: "again", root: d.place.root, subjects });
    return [
      ...adds,
      ...(out.size ? ["To be reviewed again:", ...[...out].map(([s, why]) => `- ${nameOf(s)}: ${why}`)] : []), ...(fresh.length ? [`With no result yet: ${some(fresh.map(nameOf), 40)}.`] : []), "Then the journey as a whole, last.",
      `A reviewer that is there gets them with take, but the journey only as the team's last reviewer or when it works alone. With none there, start one.${planNow(d)!.settled ? "" : " The review's coordinator settles the groups first."}`,
    ].join("\n");
  });
}

// ── giving out ───────────────────────────────────────────────────────────────

const isThere = (d: Desk, s: Subject) => d.reviewed.all().includes(s);
/** A subject is given out when no review that counts was ever made of it, or the chat said since that it is to be made again.
 * Never what landed and the draft no longer changes, though the division still has it. */
async function offered(d: Desk, s: Subject): Promise<"first" | "again" | null> {
  if (!isThere(d, s)) return null;
  const mine = d.reviewed.counting(s).filter((r) => r.assigned);
  if (!mine.length) return "first";
  const named = lastOf(d.f.agains, (a) => a.root === d.place.root && a.subjects.includes(s));
  return named && !mine.some((r) => r.begin.seq > named.seq) ? "again" : null;
}
/** Reviewed once and to be reviewed again, which nobody is given before the chat asks for it with `again`. The journey needs no asking. */
async function unasked(d: Desk): Promise<Subject[]> {
  const out: Subject[] = [], { held } = d.now;
  if (held && !held.problems.length && !held.listUnread && !d.now.rests && !listTrouble(d.f, d.now).length && planNow(d)) for (const s of await d.awaited()) if (s !== JOURNEY && !(await offered(d, s))) out.push(s);
  return out;
}
const openAssigns = (d: Desk) => [...d.f.assigns.values()].filter((a) => a.line.root === d.place.root && openSubjects(d.f, a).length > 0);

export async function take(caller: LedgerCaller, call: Of<"take">): Promise<string> {
  const seat = caller.seat;
  if (!seat || seat.duty === "coordinator") return refuse("Only a reviewer the chat started for this review takes work.");
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    const plan = planNow(d);
    if (!plan) return refuse("The review isn't divided yet. The chat has to call plan first; end your turn and say so.");
    if (!covers(plan, d.held, d.reviewed.subjects.still)) return refuse("The draft changed since it was divided. The chat has to call plan again; end your turn and say so.");
    if (!plan.settled) return refuse("The review's coordinator hasn't settled the groups yet. End your turn and say so.");
    // Work of something that isn't there any more can't be finished: what is left of it is given out anew.
    letGo(d, heldBy(d.f, caller.session).filter((a) => a.line.root === d.place.root && openSubjects(d.f, a).some((s) => !isThere(d, s))), "ended");
    const mine = heldBy(d.f, caller.session).find((a) => a.line.root === d.place.root && openSubjects(d.f, a).length > 0);
    if (mine) return assignment(d, plan, mine, call.part);
    const others = openAssigns(d), working = new Set(others.filter((a) => sessions().working(a.line.to)).map((a) => a.line.to));
    const give = (job: LineOf<"assign">["job"], subjects: Subject[]) => {
      // Six hold work at most, so that one which comes back to its own is never a seventh.
      const idle = others.filter((a) => !working.has(a.line.to) && openSubjects(d.f, a).length > 0);
      if (working.size < AT_ONCE && idle.length && new Set([...working, ...idle.map((a) => a.line.to)]).size >= AT_ONCE) letGo(d, idle.filter((a) => a.line.to === idle[0]!.line.to), "ended");
      if (working.size >= AT_ONCE) return refuse(`${AT_ONCE} reviewers are at work already. End your turn; the coordinator or the chat lets you on when one has ended.`);
      const line = d.add({ kind: "assign", root: d.place.root, plan: plan.seq, to: caller.session, seat: seat.id, job, subjects }) as LineOf<"assign">;
      return assignment(d, planNow(d)!, d.f.assigns.get(line.seq)!, call.part);
    };
    const look = await lookFor(d, caller, others, working);
    if (look) {
      if (look.held) letGo(d, [look.held], "ended");
      return give({ why: "look", find: look.line.find, round: look.line.round }, leftOf(d, look.line));
    }
    // A second look at a promise can be out beside its group: then the one that is at work on it has it.
    const taken = new Map([...others].sort((a, b) => Number(working.has(a.line.to)) - Number(working.has(b.line.to))).flatMap((a) => openSubjects(d.f, a).map((s) => [s, a] as const)));
    if (seat.duty !== "last") {
      let idle: { g: string; subjects: Subject[]; again: boolean } | undefined;
      for (const g of plan.groups) {
        const free: Subject[] = [], left: Subject[] = [];
        let again = false;
        for (const s of [...g.promises, ...g.lines]) {
          const why = await offered(d, s);
          if (!why) continue;
          const by = taken.get(s);
          if (!by) { free.push(s); again ||= why === "again"; } else if (!working.has(by.line.to)) { left.push(s); if (!free.length) again ||= why === "again"; }
        }
        if (free.length) return give({ why: again ? "again" : "group", g: g.g }, free);
        if (left.length) idle ??= { g: g.g, subjects: left, again };
      }
      // Nothing else is free: what somebody holds who is in no turn. What they reported stays theirs.
      if (idle) {
        const { subjects } = idle;
        letGo(d, others.filter((a) => openSubjects(d.f, a).some((s) => subjects.includes(s))), "ended");
        return give({ why: idle.again ? "again" : "group", g: idle.g }, idle.subjects);
      }
    }
    if (seat.duty === "reviewer") return "There is nothing to take now: every group has its results or is with another reviewer. End your turn.";
    // The last part, once every group has its results.
    const waits = await d.awaited(), lines: Subject[] = [];
    for (const s of plan.last.lines) if (await offered(d, s)) lines.push(s);
    const missing = [...waits].filter((s) => s !== JOURNEY && !lines.includes(s));
    if (missing.length) return refuse(`The last part comes when everything else has a result for what is there now. Still missing: ${[`${some(missing.map(nameOf))}.`, againFirst(await unasked(d), "The chat has to call")].filter(Boolean).join(" ")} End your turn and say so.`);
    if (!waits.has(JOURNEY) && !lines.length) return "There is nothing to take: everything has its result. End your turn.";
    const holder = [...lines, JOURNEY].map((s) => taken.get(s)).find((a) => !!a);
    if (holder && working.has(holder.line.to)) return `The last part is with ${holder.line.by.name ?? "another reviewer"}. End your turn.`;
    if (holder) letGo(d, new Set([holder]), "ended");
    return give({ why: "last" }, [...lines, JOURNEY]);
  });
}
/** Those who took work here, but for one and who took over from it. */
const others = (d: Desk, session: string | undefined, caller?: LedgerCaller): boolean => {
  const same = new Set([session, ...(caller ? [caller.session, ...(caller.took ?? [])] : [])]);
  return [...d.f.assigns.values()].some((a) => !same.has(a.line.to));
};
/** The one that found it says nothing about whether it is one, unless nobody else reviews this work. */
const findersOwn = (d: Desk, caller: LedgerCaller, k: Known): boolean => {
  const by = k.x.by.session ?? "";
  return (by === caller.session || !!caller.took?.includes(by)) && others(d, by, caller);
};
/** What is left of a look: its subjects with no review under it yet, as long as the difference is there and unanswered. */
const leftOf = (d: Desk, l: LineOf<"look">): Subject[] => {
  const k = d.known(l.find), r = k && roundOf(k.x);
  if (!r || r.n !== l.round || r.answer || r.ended) return [];
  const done = new Set(d.f.reviews.filter((x) => { const a = x.begin.assign === undefined ? undefined : d.f.assigns.get(x.begin.assign)?.line; return a?.job.why === "look" && a.job.find === l.find && a.job.round === l.round && x.line.seq > l.seq; }).map((x) => x.begin.subject));
  return l.subjects.filter((s) => !done.has(s) && isThere(d, s));
};
async function lookFor(d: Desk, caller: LedgerCaller, open: readonly FoldedAssign[], working: ReadonlySet<string>): Promise<{ line: LineOf<"look">; held?: FoldedAssign } | undefined> {
  for (const line of d.f.looks) {
    if (line.root !== d.place.root || !leftOf(d, line).length || findersOwn(d, caller, d.known(line.find)!)) continue;
    const held = open.find((a) => a.line.job.why === "look" && a.line.job.find === line.find);
    if (!held || !working.has(held.line.to)) return { line, ...(held ? { held } : {}) };
  }
}
export async function secondLook(caller: LedgerCaller, call: Of<"second_look">): Promise<string> {
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    const id = call.difference.trim(), k = d.known(id) ?? refuse(`${id} is no difference of ${d.place.draft}.`), r = roundOf(k.x);
    if (isChoice(k.x)) refuse(`${id} is a choice left to you: it needs no second look.`);
    if (settled(d.state(k))) refuse(`${id} is settled already: ${stateWords(d.state(k))}.`);
    if (wasAnswered(k.x)) refuse(`The user has answered ${id}, so their answer stands.`);
    const at: { s: Subject; begin: LineOf<"begin">; current: boolean }[] = [];
    for (const s of d.reviewed.all()) {
      const got = await d.reviewed.of(s), v = got.review;
      if (v && (v.line.found.some((x) => x.id === id) || v.line.still.some((x) => x.find === id))) at.push({ s, begin: v.begin, current: got.current });
    }
    // The journey comes again after any other review as it is.
    const subjects = at.map((x) => x.s).filter((s, _, all) => s !== JOURNEY || all.length === 1), names = subjects.map(nameOf).join(" and ");
    if (!at.length) refuse(`No review that stands has named ${id}: whoever reviews its promise next is shown it, and can say so.`);
    const said = `Asked for: a reviewer who didn't find ${id} looks whether it is one at all, with take. It leaves the reviews as they are but for ${names}, and the journey comes again after it. Nobody is told of it: steer a reviewer that is there to take, or start one.`;
    const had = lastOf(d.f.looks, (l) => l.find === id && l.round === r.n && l.root === d.place.root);
    if (had && leftOf(d, had).length) return said;
    const moved = at.filter((x) => x.s !== JOURNEY || at.length === 1).find((x) => !x.current);
    if (moved) refuse(`${nameOf(moved.s)} or its code changed since ${id} was last seen. Use the op "again" instead: its next review says whether it is still there.`);
    const same = (x: (typeof at)[number]) => { const then = lastOf(d.f.reviews, (v) => v.assigned && v.line.seq < had!.seq && v.begin.root === d.place.root && v.begin.subject === x.s)?.begin.version; return !then || (then.rev === x.begin.version.rev && then.files === x.begin.version.files); };
    if (had && at.every(same)) refuse(`${id} was looked at a second time already, and nothing changed since. It stays, and the user decides.`);
    d.add({ kind: "look", root: d.place.root, find: id, round: r.n, subjects });
    return said;
  });
}
function letGo(d: Desk, them: Iterable<FoldedAssign>, why: LineOf<"release">["why"]): Subject[] {
  const free: Subject[] = [];
  for (const a of them) { free.push(...openSubjects(d.f, a)); d.add({ kind: "release", assign: a.line.seq, why }); }
  return free;
}

export async function release(caller: LedgerCaller, call: Of<"release">): Promise<string> {
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    const who = call.reviewer.trim(), all = [...d.f.assigns.values()].filter((a) => a.line.root === d.place.root), key = who.toLowerCase();
    const named = new Set(all.filter((a) => (/^ag_\d+$/.test(key) ? a.line.by.worker === key : a.line.by.name?.toLowerCase() === key)).map((a) => a.line.to));
    if (named.size !== 1) refuse(named.size ? `${who} is the name of ${named.size} reviewers: give the one's ag_NN.` : `${who} has taken nothing here.`);
    const free = letGo(d, openAssigns(d).filter((a) => named.has(a.line.to)), "asked");
    return free.length ? `Free again: ${free.map(nameOf).join(", ")}. What ${who} had reported stays.` : `${who} has no unfinished work.`;
  });
}
/** A successor has its place: what it hadn't finished is free again. */
export async function releaseSeat(seat: { id: string; work: WorkId }): Promise<void> {
  await store.locked([seat.work], () => {
    const got = store.read(seat.work);
    if (!got || isUnread(got)) return;
    for (const a of fold(got.lines).assigns.values()) if (a.line.seat === seat.id && openSubjects(fold(got.lines), a).length) store.append(seat.work, { kind: "release", assign: a.line.seq, why: "handed-over" }, { role: "server" }, { draft: got.header.draft });
  });
}

/** What a reviewer is given to read, whole. The head is as of now; the rest is the same each time, so its parts fit together. */
async function assignment(d: Desk, plan: LineOf<"plan">, a: FoldedAssign, part?: number): Promise<string> {
  const { job, subjects } = a.line, left = openSubjects(d.f, a), last = job.why === "last", { held } = d, words = new Map(held.promises.map((p) => [p.id, p]));
  const promises = subjects.filter((s) => words.has(s)), lines = subjects.filter(isLine), body: string[] = [];
  // One it depends on that landed, and that the draft no longer changes, is as the folder's own spec has it.
  const text = (id: string) => { const p = words.get(id); if (!p) return `[It has landed and isn't part of this work now: no review of it is asked for. It says:]\n${officialPromise(d.place.root, id)?.text ?? ""}`.trim(); return `${p.change === "removed" ? `[This work removes it. It said:]\n${p.before}` : p.text}`.trim(); };
  const said = (id: string) => { const r = lastOf(d.f.reviews, (x) => x.begin.subject === id && x.begin.root === d.place.root && x.assigned); return r ? `${SAID[r.line.verdict]}${r.line.why ? `: ${r.line.why}` : ""}` : "no result"; };
  const head = [
    `Your work in the review of ${d.place.draft}: ${last ? "the last part" : job.why === "look" ? "a second look" : `${job.why === "again" ? "a second review in " : ""}group ${job.g}`}. Give each a result of its own: begin, compare, report. One at a time.`,
    ...subjects.map((s) => `- ${nameOf(s)}${s === JOURNEY ? "" : words.has(s) ? ` (${words.get(s)!.change === "added" ? "new" : words.get(s)!.change === "removed" ? "removed" : "changed"})` : ""}${left.includes(s) ? "" : ": has its result"}`),
  ];
  const open = d.shown(...left), owed = await d.owed();
  if (left.some(isLine)) head.push(`Before you give an agreed line its result, run reworded ${d.place.draft} as your instructions say and read the replies it cites.`);
  if (job.why === "look") head.push(`The chat thinks ${job.find} is no difference. Look for yourself. If it never was one, name it in mistaken with why; if it is one, in still. Each result is of ${subjects.map(nameOf).join(" or ")} as a whole.`);
  if (open.length) head.push(`Differences still there:\n${open.map((k) => difference(k, d.state(k))).join("\n")}`);
  for (const s of left) {
    const before = job.why === "group" ? undefined : lastOf(d.f.reviews, (r) => r.assigned && r.begin.subject === s && r.begin.root === d.place.root);
    if (!before) continue;
    const got = await d.reviewed.of(s);
    head.push(`${nameOf(s)}, reviewed before by ${before.line.by.name ?? "a reviewer"}: ${said(s)}. Tried: ${before.line.tried.map((t) => t.what).join("; ")}. ${job.why === "look" ? "Nothing changed since" : `Since then ${got.state === "words" ? (s === JOURNEY ? "the reviews it was made on changed" : words.get(s)?.words === before.begin.version.words ? "its record changed" : "its words changed") : got.state === "code" ? `code it was read with changed: ${some(got.files ?? [], 20)}` : owed.get(s) ?? "a difference on it was fixed"}`}.`);
  }
  if (promises.length) body.push("# The promises", ...promises.map((id) => `${text(id)}\n`));
  const links = plan.links.map((l, i) => ({ l, n: `L${i + 1}` })), across = crossed(plan), crosses = links.filter(({ l }) => across.some(([x, y]) => x === l[0] && y === l[1]));
  if (last) {
    // What there is none of is said too, else it is looked for.
    if (!crosses.length) body.push("# The links that cross groups", "No link crosses the groups. There is none to look for.", "");
    else {
      body.push("# The links that cross groups", "For each: do the two fit together? Name the ones you checked in links when you report the journey.",
        ...crosses.map(({ l: [x, y], n }) => `${n}: ${x} (${said(x)}) depends on ${y} (${said(y)})`), "", ...[...new Set(crosses.flatMap(({ l }) => l))].map((id) => `${text(id)}\n`));
    }
    const shared = await sharedFiles(d, plan);
    body.push("# Changed code that more than one group's promises list", ...(shared.length ? ["Something to look at on the way; none of it needs a result.", ...shared] : ["No changed code file is listed by promises of more than one group. There is none to look for."]), "");
  } else {
    const near = links.filter(({ l: [x, y] }) => promises.includes(x) !== promises.includes(y));
    if (near.length) body.push("# What they are linked with elsewhere", ...near.map(({ l: [x, y] }) => `${x} depends on ${y}`), "", ...[...new Set(near.flatMap(({ l }) => l).filter((id) => !promises.includes(id)))].map((id) => `${text(id)}\n`));
  }
  if (lines.length) body.push("# The agreed lines you review", ...held.lines.filter((l) => lines.includes(l.id)).map((l) => l.text), "");
  body.push("# What builders said they finished", ...(d.f.results.filter((r) => r.root === d.place.root && (last || promises.includes(r.promise ?? ""))).map((r) => `- ${r.promise ?? r.line}: ${r.said}${r.part ? `, a part: ${r.part}` : ""} (${r.by.name ?? "a worker"})`)), "");
  if (held.list) body.push("# The agreed list, whole", held.list.text);
  return inParts(head.join("\n"), body.join("\n"), part);
}

/** Each changed code file that promises of more than one group list, those most groups share first. */
async function sharedFiles(d: Desk, plan: PlanLine): Promise<string[]> {
  if (plan.groups.length < 2) return [];
  const changed = await changedFiles(d.place.root);
  if ("why" in changed) return [`Which files this work changed can't be told: ${changed.why}.`];
  const at = new Map(plan.groups.flatMap((g) => g.promises.map((id) => [id, g.g] as const)));
  const all = changed.files.flatMap((file) => {
    const who = d.held.promises.filter((p) => p.code.includes(file)).map((p) => p.id), groups = new Set(who.map((id) => at.get(id)));
    return groups.size > 1 ? [{ file, who, groups: groups.size }] : [];
  }).sort((a, b) => b.groups - a.groups || b.who.length - a.who.length || (a.file < b.file ? -1 : 1));
  return [...all.slice(0, SHARED).map((x) => `${x.file}: ${x.who.join(", ")}`), ...(all.length > SHARED ? [`and ${all.length - SHARED} more files`] : [])];
}
/** What the work changed: from where its branch left the one it lands on to the files as they are now. */
export async function changedFiles(root: string): Promise<{ files: string[] } | { why: string }> {
  try {
    const main = landsOn(root, queueTargetOfTree(root));
    if (!main) return { why: "there is no branch it lands on" };
    const base = await execGit(["merge-base", "HEAD", main.commit], { cwd: root });
    if (base.code !== 0) return { why: `it shares no history with ${main.name}` };
    const [diff, fresh] = await Promise.all([execGit(["diff", "--name-only", "--relative", "-z", base.stdout.trim()], { cwd: root }), execGit(["ls-files", "--others", "--exclude-standard", "-z"], { cwd: root })]);
    if (diff.code !== 0 || fresh.code !== 0) return { why: "Git didn't answer" };
    return { files: [...new Set(`${diff.stdout}${fresh.stdout}`.split("\0").filter(Boolean))] };
  } catch { return { why: "Git didn't answer" }; }
}

// ── one review ───────────────────────────────────────────────────────────────

const VERSION = /^((?:wk|chat)_[A-Za-z0-9-]+)-(\d+)$/;
const versionId = (work: WorkId, seq: number) => `${work}-${seq}`;
const filesHash = (files: Record<string, string | null>) => sha(JSON.stringify(Object.entries(files)));

/** The version a review is of, read now. `files`: those to read. Unsafe or unreadable ones make it unreadable. */
async function versionNow(r: Reviewed, subject: Subject, words: string | undefined, files: readonly string[]): Promise<{ version: SubjectVersion; read: Record<string, string | null> }> {
  const code = new ReviewedCode(), read: Record<string, string | null> = {};
  let unreadable: string | undefined;
  for (const file of [...new Set(files)].sort()) try { read[file] = await code.file(r.now.root, file); } catch { unreadable ??= file; }
  return { read, version: { rev: (await r.rev(subject))!, ...(words ? { words } : {}), ...(Object.keys(read).length ? { files: filesHash(read) } : {}), commit: r.now.commit, ...(unreadable ? { unreadable } : {}) } };
}
/** A chat's reviews of official promises have a record of their own. */
function officialDesk(caller: LedgerCaller, root: string, id: string) {
  const work = officialWork(caller.chat), promise = officialPromise(root, id);
  if (!promise) return refuse(`There is no promise ${id} in the spec of ${root}.`);
  return { work, promise, read: async () => { const got = store.read(work); if (got && isUnread(got)) throw new LedgerBroken(got); const f = fold(got?.lines ?? []); return new Reviewed(f, { ...(await nowOf(root, "", work, false)), held: null }, { promises: [promise], lines: [] }); } };
}

export async function begin(caller: LedgerCaller, call: Of<"begin">): Promise<string> {
  const id = call.id.trim();
  if (call.draft === undefined && !caller.seat) {
    if (id === JOURNEY || isLine(id)) refuse(`Name the draft whose ${id === JOURNEY ? "journey" : "agreed line"} it is.`);
    const roots = rootsFor(caller, call.root), root = roots[0]!, at = officialDesk(caller, root, id);
    return store.locked([at.work], async () => {
      const r = await at.read(), files = safe([...at.promise.code, ...(call.files ?? [])], call.files);
      const saw = [...r.f.findings.values()].filter((x) => x.subject === id && x.root === root && !roundOf(x).ended).map((x) => ({ find: x.finding.id, round: roundOf(x).n }));
      const add = (fact: Parameters<Desk["add"]>[0]) => store.append(at.work, fact, byOf(caller), { draft: "" });
      const seq = await opens(r, add, caller, { subject: id, words: at.promise.words, files, saw, root });
      const listing = [...new Set(roots.flatMap((x) => draftsWith(x, id)))];
      return begun(at.work, seq, r.f.begins.get(seq) ?? fold(ledgerLines(at.work)).begins.get(seq)!, files, [],
        listing.length ? `This is the official promise. ${some(listing)} changes it too: name that draft to review its words.` : undefined);
    });
  }
  return Desk.at(caller, await placeOf(caller, call), async (d) => {
    const promise = d.held.promises.find((p) => p.id === id);
    if (!promise && id !== JOURNEY && !d.held.lines.some((l) => l.id === id)) {
      refuse(isLine(id) ? `The agreed list has no line ${id} that stands.` : `${d.place.draft} doesn't change ${id}. For the official promise leave draft out.`);
    }
    let assign: number | undefined;
    if (caller.seat) {
      const a = lastOf(heldBy(d.f, caller.session), (x) => x.line.subjects.includes(id) && x.line.root === d.place.root);
      if (!a) refuse(`${nameOf(id)} wasn't given to you. Call take for your work.`);
      if (!openSubjects(d.f, a!).includes(id)) return `${nameOf(id)} has your result already. Go on with the rest of your work, or call take.`;
      assign = a!.line.seq;
      if (id === JOURNEY) {
        const rest = openSubjects(d.f, a!).filter((s) => s !== JOURNEY);
        for (const s of await d.awaited()) if (s !== JOURNEY && !rest.includes(s)) rest.push(s);
        if (rest.length) refuse(`The journey comes last. Still without a result for what is there now: ${some(rest)}.`);
      }
    }
    const files = safe([...(promise?.code ?? []), ...(call.files ?? [])], call.files);
    const shown = d.shown(id);
    const saw = shown.map((k): FindingRound & { fix?: number } => { const r = roundOf(k.x); return { find: k.x.finding.id, round: r.n, ...(r.fixed ? { fix: r.fixed.seq } : {}) }; });
    const seq = await opens(d.reviewed, (fact) => d.add(fact), caller, { subject: id, words: promise?.words, files, saw, root: d.place.root, draft: d.place.draft, assign });
    return begun(d.place.work, seq, d.f.begins.get(seq)!, files, shown.map((k) => difference(k, d.state(k))));
  });
}
const ledgerLines = (work: WorkId) => { const got = store.read(work); return got && !isUnread(got) ? got.lines : []; };
const draftsWith = (root: string, id: string): string[] => listedDrafts(root).map((d) => d.name).filter((name) => holds(root, name)?.promises.some((p) => p.id === id));
const safe = (files: string[], named: string[] | undefined): string[] => {
  for (const f of named ?? []) if (!f || f.startsWith("/") || /[\\\0]/.test(f) || f.split("/").some((p) => !p || p === "." || p === ".." || p === ".git")) refuse(`${f} is no path below the project's folder.`);
  return [...new Set(files)].sort();
};

/** The begin that stands for this version, or a new one: one caller has one open begin of one version. */
async function opens(r: Reviewed, add: Desk["add"], caller: LedgerCaller, o: { subject: Subject; words?: string; files: string[]; saw: LineOf<"begin">["saw"]; root: string; draft?: string; assign?: number }): Promise<number> {
  const { version, read } = await versionNow(r, o.subject, o.words, o.files), key = JSON.stringify([version, o.saw]);
  const had = lastOf([...r.f.begins.values()], (b) => b.subject === o.subject && b.root === o.root && b.by.session === caller.session && b.assign === o.assign && !r.f.reported.has(b.seq));
  if (had && JSON.stringify([had.version, had.saw]) === key) return had.seq;
  if (version.files && !r.f.files.has(version.files)) add({ kind: "files", fh: version.files, files: read });
  return add({ kind: "begin", root: o.root, subject: o.subject, ...(o.draft ? { draft: o.draft } : {}), ...(o.assign ? { assign: o.assign } : {}), version, saw: o.saw }).seq;
}
function begun(work: WorkId, seq: number, b: LineOf<"begin">, files: string[], shown: string[], note?: string): string {
  return [
    `Compare ${nameOf(b.subject)} with what was built now, then report with version ${versionId(work, seq)}, which is for this one alone.`,
    ...(b.version.unreadable ? [`${b.version.unreadable} can't be read, so only unchecked can be reported.`] : []),
    ...(note ? [note] : []),
    ...(b.subject === JOURNEY || isLine(b.subject) ? [] : [files.length ? `Its code: ${files.join(", ")}` : "It lists no code. Name in files what you read for it, or say in tried what you read."]),
    ...(shown.length ? [`Differences still there. Name each you find again in still, each that is gone in settled${b.assign === undefined ? "" : ", each that never was one in mistaken with why"}:\n${shown.join("\n")}`] : []),
  ].join("\n");
}

export async function report(caller: LedgerCaller, call: Of<"report">): Promise<string> {
  const at = VERSION.exec(call.version.trim());
  if (!at) return refuse("That is no version begin gave. Call begin, compare, and report with its version.");
  const work = at[1]!, seq = Number(at[2]), lines = ledgerLines(work), b = fold(lines).begins.get(seq);
  if (!b || b.by.session !== caller.session) return refuse("That is no version begin gave you. Call begin, compare, and report with its version.");
  const said = checked(call);
  if (work.startsWith("chat_")) return store.locked([work], async () => {
    const there = officialDesk(caller, b.root, b.subject), r = await there.read(), add: Desk["add"] = (fact) => store.append(work, fact, byOf(caller), { draft: "" });
    const known = (id: string) => { const x = r.f.findings.get(id); return x && { x, work, from: r.f }; };
    return saves({ r, b, add, caller, call: said, known, work, home: () => b.subject, decides: () => true, counts: true, lineOf: () => false });
  });
  const place: Place = { root: b.root, draft: b.draft!, work }, id = draftIdentity(b.root, b.draft!);
  if (!id || "why" in id || id.work !== work) refuse(`The draft ${b.draft} isn't there any more.`);
  return Desk.at(caller, place, (d) => {
    const all = d.held, a = b.assign === undefined ? undefined : d.f.assigns.get(b.assign);
    // Saved already, it is answered so whatever happened to the assignment since. What was given out takes one result, whichever begin it is of.
    if (a && a.released === undefined && !d.f.reported.has(seq) && !openSubjects(d.f, a).includes(b.subject)) {
      const has = lastOf(d.f.reviews, (r) => r.begin.assign === b.assign && r.begin.subject === b.subject)!.line;
      refuse(`${nameOf(b.subject)} has your result already: ${SAID[has.verdict]}. It takes no second one. If you see a difference only now, say so in your last message: the chat can ask for a second look at one that is on record, and for a new review once something changed.`);
    }
    if (a?.released !== undefined && !d.f.reported.has(seq)) refuse(`${nameOf(b.subject)} was taken back from you, so nothing more of it can be saved. Call take for what is there now.`);
    const home = (about?: string): string | undefined => {
      const p = about ?? (b.subject.startsWith("§") ? b.subject : undefined);
      if (p) {
        // Only a promise this work changes and keeps has a list of its own here.
        const at = all.promises.find((x) => x.id === p);
        if (at && at.change !== "removed") return p;
      }
      const its = p ? headingFor(all, p) : undefined, works = headingFor(all);
      return (its && (its.there || !works.there) ? its : works).id || undefined;
    };
    return saves({ r: d.reviewed, b, add: (f) => d.add(f), caller, call: said, known: (x) => d.known(x), work, home, decides: (h) => all.promises.some((x) => x.id === h && x.decides && (b.subject === h || !!call.found?.some((f) => f.about?.trim() === h))), counts: b.assign !== undefined || !assignedOnly(d.f, d.now.needed), d,
      lineOf: (l) => all.lines.some((x) => x.id === l), promiseOf: (p) => all.open.has(p) || all.promises.some((x) => x.id === p) });
  });
}

type Said = Of<"report"> & { tried: Tried[] };
/** What can be said of a report without knowing what it is of. */
function checked(call: Of<"report">): Said {
  const tried = (call.tried ?? []).filter((t) => t?.what?.trim()).map((t) => ({ how: t.how, what: t.what.trim() }));
  if (!tried.length) refuse("Say in tried what you tried: a test you ran, what you ran, or what you read.");
  if (call.result === "unchecked" && !call.why?.trim()) refuse("Say in why what stopped you from checking it.");
  const names = [...(call.still ?? []), ...(call.settled ?? []), ...(call.mistaken ?? []).map((m) => m.difference)];
  if (new Set(names).size !== names.length) refuse("One difference is named twice in still, settled and mistaken.");
  for (const m of call.mistaken ?? []) if (!m.why?.trim()) refuse(`Say why ${m.difference} was never a difference.`);
  for (const f of call.found ?? []) if (![f.agreed, f.built, f.why].every((x) => x?.trim())) refuse("Each new difference says what was agreed, what was built, and why.");
  if (call.result === "matches" && call.found?.some((f) => f.kind !== "choice")) refuse("It has a new difference, so it differs. Only a choice left to the chat goes with matches.");
  if (call.result === "differs" && !call.found?.length && !call.still?.length) refuse("Name at least one difference: a new one in found, or one you were shown in still.");
  return { ...call, tried };
}

interface Saving {
  r: Reviewed; b: LineOf<"begin">; add: Desk["add"]; caller: LedgerCaller; call: Said; work: WorkId; counts: boolean; d?: Desk;
  known(id: string): Known | undefined;
  home(about?: string): string | undefined;
  decides(home: string): boolean;
  lineOf(id: string): boolean;
  promiseOf?(id: string): boolean;
}
async function saves(o: Saving): Promise<string> {
  const { r, b, call, caller, work } = o, f = r.f, { subject } = b, verdict = call.result, still = call.still ?? [], gone = call.settled ?? [], never = (call.mistaken ?? []).map((m) => ({ find: m.difference, why: m.why.trim() }));
  // Saved already, it is read as it was said then: what it names may be gone since, and is no reason to refuse it.
  const before = f.reported.get(b.seq), anew = before === undefined;
  const found = (call.found ?? []).map((x): Omit<Finding, "id"> => {
    const line = x.line?.trim() || (isLine(subject) ? subject : undefined), about = x.about?.trim(), other = x.with?.trim();
    if (anew && line && !o.lineOf(line) && line !== subject) refuse(`The agreed list has no line ${line} that stands.`);
    if (about && subject.startsWith("§") && about !== subject) refuse(`You are reviewing ${subject}: a difference about ${about} belongs in its own review, or name it in with.`);
    for (const p of [about, other]) if (anew && p && o.promiseOf && !o.promiseOf(p)) refuse(`There is no promise ${p} in this draft.`);
    const home = !anew || x.kind === "choice" ? undefined : o.home(about);
    return { kind: x.kind, ...(line ? { line } : {}), ...(about && about !== subject ? { about } : {}), ...(other ? { with: other } : {}), ...(home ? { home, ...(o.decides(home) ? {} : { undecided: true as const }) } : {}), agreed: x.agreed.trim(), built: x.built.trim(), why: x.why.trim(), ...(x.cost?.trim() ? { cost: x.cost.trim() } : {}) };
  });
  const links = call.links?.map((n) => {
    if (subject !== JOURNEY) refuse("Links are named when the journey is reported.");
    const plan = lastOf(f.plans, (p) => p.root === b.root && (anew || p.seq < before)), l = plan?.links[Number(/^L(\d+)$/.exec(n.trim())?.[1] ?? 0) - 1];
    return l && crossed(plan!).some(([x, y]) => x === l[0] && y === l[1]) ? l : refuse(`${n} is no link that crosses groups.`);
  });
  const bare = (l: Omit<Finding, "id"> & { id?: string }) => { const { id: _, home: _h, undecided: _u, ...rest } = l; return rest; };
  const says = (l: Pick<LineOf<"review">, "verdict" | "why" | "tried" | "links"> & { found: readonly Omit<Finding, "id">[]; still: readonly string[]; settled: readonly string[]; never: readonly { find: string; why: string }[] }) => JSON.stringify([l.verdict, l.why ?? "", l.tried, l.found.map(bare), [...l.still].sort(), [...l.settled].sort(), l.links ?? [], l.never.map((x) => [x.find, x.why]).sort()]);
  if (!anew) {
    const l = f.reviews.find((x) => x.line.seq === before)!.line;
    if (says({ ...l, still: l.still.map((x) => x.find), settled: l.settled.map((x) => x.find), never: l.mistaken ?? [] }) !== says({ verdict, ...(call.why?.trim() ? { why: call.why.trim() } : {}), tried: call.tried, found, still, settled: gone, never, links })) refuse(`Version ${call.version.trim()} is of ${nameOf(subject)}, which has its result: ${SAID[l.verdict]}. To report another one, use the version its own begin gave you. ${caller.seat ? "This result stands." : `To change this result, begin ${nameOf(subject)} again.`}`);
    return savedWords(o, l);
  }
  // What it compared has to be what is there.
  const files = b.version.files === undefined ? [] : Object.keys(f.files.get(b.version.files) ?? {}), now = await versionNow(r, subject, b.version.words, files);
  if (now.version.rev !== b.version.rev) refuse(`${nameOf(subject)} changed since you began: its words or its record. Begin again and compare what is there now.`);
  if (b.version.unreadable && verdict !== "unchecked") refuse(`${b.version.unreadable} couldn't be read, so only unchecked can be reported.`);
  if (verdict !== "unchecked" && (now.version.files !== b.version.files || now.version.unreadable)) refuse("Code you read for it changed since you began. Begin again and compare what is there now.");
  if (verdict === "unchecked" && now.version.commit !== b.version.commit) refuse("The commit changed since you began. Begin again.");
  const saw = new Map(b.saw.map((s) => [s.find, s])), who = new Set([caller.session, ...(caller.took ?? [])]);
  const ofLine = (k: Known | undefined): boolean => !!o.d && k?.work === work && !!k.x.finding.line && !isChoice(k.x);
  const at = (id: string): FindingRound => {
    const s = saw.get(id), k = o.known(id), rd = k && roundOf(k.x);
    if (!s || !k) return refuse(`${id} isn't one begin showed you for ${nameOf(subject)}${ofLine(k) ? `: say that in the review of ${k!.x.finding.line}` : ""}.`);
    if (rd!.n !== s.round || rd!.fixed?.seq !== s.fix || rd!.ended?.settled) return refuse(`${id} moved on since you began. Begin again.`);
    return { find: id, round: s.round };
  };
  // A difference from an agreed line is one, also where the promise's review has it too. Named where begin didn't show it, nothing
  // of it may change by that: so never one that was fixed in the round it is in.
  const named = (id: string): FindingRound => {
    if (saw.has(id)) return at(id);
    const k = o.known(id), rd = k && roundOf(k.x), mine = ofLine(k), over = mine && settled(o.d!.state(k!));
    if (mine && !over && !rd!.fixed) return { find: id, round: rd!.n };
    return refuse(`${id} isn't one begin showed you for ${nameOf(subject)}. still takes those, and one that differs from an agreed line, was found in this work, is open and wasn't fixed since${over ? ": this one is settled" : mine ? `: this one was fixed, and the review of ${k!.x.finding.line} says whether it is still there` : ""}.`);
  };
  const stillThere = still.map(named), settledNow = gone.map(at), mistaken = never.map((m) => ({ ...at(m.find), why: m.why }));
  for (const { find } of mistaken) {
    const k = o.known(find)!, r = roundOf(k.x);
    if (!o.d || b.assign === undefined) refuse("Only a reviewer who was given this can say that a difference never was one.");
    if (who.has(r.fixed?.by.session ?? "")) refuse(`${find} was fixed by you: someone else has to say that it never was one.`);
    if (findersOwn(o.d!, caller, k)) refuse(`You found ${find} yourself: another reviewer has to say that it never was one.`);
    if (wasAnswered(k.x)) refuse(`The user has answered ${find}, so their answer stands. Report again without it in mistaken.`);
  }
  for (const { find } of settledNow) {
    const { x, from } = o.known(find)!, fix = roundOf(x).fixed;
    if (fix && who.has(fix.by.session ?? "")) refuse(`${find} was fixed by you: someone else has to say that it is settled.`);
    if (!fix && !(await movedSince(r, x, from, b))) refuse(`Nothing changed since ${find} was found, so it can't be settled now. If it was never a difference, name it in mistaken, with why.`);
  }
  // A fix waits for a word on it, from anyone but who made it.
  if (verdict !== "unchecked") for (const { find } of b.saw) {
    const k = o.known(find), fix = k && roundOf(k.x).fixed;
    if (fix && !roundOf(k.x).ended && !who.has(fix.by.session ?? "") && !still.includes(find) && !gone.includes(find) && !never.some((m) => m.find === find)) refuse(`${find} was fixed: say whether it is settled, still there, or was found by mistake.`);
  }
  const line = o.add({
    kind: "review", begin: b.seq, verdict, ...(call.why?.trim() ? { why: call.why.trim() } : {}), tried: call.tried, found: found.map((x) => ({ id: `find_${randomUUID()}`, ...x })), still: stillThere, settled: settledNow, ...(mistaken.length ? { mistaken } : {}),
    ...(o.counts ? { moves: true as const } : {}), ...(links?.length ? { links } : {}),
  }) as LineOf<"review">;
  o.d?.tell();
  return savedWords(o, line);
}
/** The headings that open differences of this work wait for, all or of those named. */
const headingsToAdd = (d: Desk, of?: readonly string[]): string[] => [...new Set(d.open().flatMap((k) => (k.work === d.place.work && k.x.finding.home && (!of || of.includes(k.x.finding.id)) && lacksHeading(d.held, k.x.finding.home) ? [headingFor(d.held, k.x.finding.home).id] : [])))];
function savedWords(o: Saving, line: LineOf<"review">): string {
  const { b, d, caller } = o, left = d && b.assign !== undefined ? openSubjects(d.f, d.f.assigns.get(b.assign)!) : [];
  return [
    `Saved: ${nameOf(b.subject)} ${SAID[line.verdict]}.${o.counts ? "" : " It doesn't count for the done mark, and settles nothing: only a reviewer started for this review does that."}`,
    ...(d ? headingsToAdd(d, line.found.map((f) => f.id)).map((h) => `${h} has to be added to the draft, a title is enough: no promise covers what you found, and it goes on that heading. ${caller.seat ? "Say so in your last message." : 'Then call spec_review with op "again".'}`) : []),
    ...line.found.map((f) => `${f.id}: ${f.kind === "choice" ? "a choice left to the chat" : f.line ? `differs from ${f.line}` : f.kind === "stale" ? "the words are out of date" : "differs"}. ${f.built}`),
    ...(caller.seat ? [left.length ? `Still to do: ${left.map(nameOf).join(", ")}.` : "That was all of it. Call take for more while you have room for it; else end your turn."] : []),
  ].join("\n");
}

/** Whether what a difference is about moved since a review last found it: for one from an agreed line the code, else the words or the code. One
 * that wasn't shown it and named it all the same didn't find it on what it read. */
async function movedSince(r: Reviewed, x: Known["x"], from: Known["from"], b: LineOf<"begin">): Promise<boolean> {
  const id = x.finding.id, last = lastOf(from.reviews, (v) => v.line.found.some((f) => f.id === id) || v.begin.saw.some((s) => s.find === id) && v.line.still.some((s) => s.find === id));
  if (!last) return true;
  const was = last.begin.version, files = was.files === undefined ? undefined : from.files.get(was.files);
  if (files) {
    const code = new ReviewedCode();
    for (const [file, had] of Object.entries(files)) try { if (await code.file(b.root, file) !== had) return true; } catch { return true; }
  } else if (was.commit !== r.now.commit) return true; // read with no file named: a newer commit is all there is to go by
  return !x.finding.line && last.begin.subject === b.subject && was.rev !== b.version.rev;
}
