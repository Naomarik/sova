// Which differences each record of a draft should list as open: by their ids alone, for that is what is published.
import type { FindingId, LedgerCaller, ReviewCall } from "../../shared/spec-ledger";
import { readSpecFs } from "../../pi-config/extensions/spec/core/layout.mjs";
import { type OpenLists, type ReadLists, readOpenLists, writeOpenLists } from "../spec-open-lists";
import { execGit } from "../worktrees";
import { some } from "./answers";
import { Desk, placeOf, refuse } from "./desk";
import { fold } from "./fold";
import { draftIdentity, headingFor, holds, openOf } from "./held";
import { carried, decisionsWith, isChoice, settled, stateOf } from "./standing";
import { isUnread } from "./store";
import { foldNow, store } from "./works";

export interface Wanted {
  lists: OpenLists;
  /** The headings this draft lacks: a difference of its own, or on a promise it removes, has nowhere else to be. */
  lacks: string[];
  /** The same for what landed open with other work, whose promise went since. */
  missing: string[];
}
/** What was open when it landed, of every landing that is part of this checkout: each id with the record it was on. */
async function landedHere(root: string): Promise<Map<FindingId, string>> {
  const out = new Map<FindingId, string>();
  for (const e of (await store.index()).values()) {
    const got = e.landed ? store.read(e.work) : null;
    for (const l of got && !isUnread(got) ? fold(got.lines).landed : []) {
      const open = Object.entries(l.open).flatMap(([home, ids]) => ids.map((id) => [id, home] as const));
      if (open.length && (await execGit(["merge-base", "--is-ancestor", l.commit, "HEAD"], { cwd: root }).catch(() => undefined))?.code === 0) for (const [id, home] of open) out.set(id, home);
    }
  }
  return out;
}

/**
 * What the lists should be, asked again for each reading of the draft. An id nobody here knows stays. One this draft began
 * with goes only where this draft carries what settled it; this work's own open ones are added at their home, and so is one
 * that landed open and is on no record any more; anything else that only the draft has was written by hand, and goes.
 */
export async function wantedLists(place: { root: string; draft: string }): Promise<(r: ReadLists) => Wanted> {
  const index = await store.index(), who = draftIdentity(place.root, place.draft), work = who && !("why" in who) ? who.work : undefined;
  const at = new Map<FindingId, string>();
  for (const e of index.values()) for (const id of e.finds) at.set(id, e.work);
  const foldOf = (w: string) => { const got = store.read(w); return got && !isUnread(got) ? foldNow(got) : undefined; };
  const landed = await landedHere(place.root), idsOf = (lists: OpenLists) => new Set(Object.values(lists).flat());
  return ({ base, now, records }) => {
    const held = holds(place.root, place.draft), here = { held, root: place.root }, out = new Map<string, Set<FindingId>>(), lacks = new Set<string>(), missing = new Set<string>();
    const add = (home: string, id: FindingId, without = lacks) => {
      // A promise that goes leaves its open ones to its area's heading.
      const to = records.has(home) ? home : held && headingFor(held, home).id;
      if (to && records.has(to)) out.set(to, (out.get(to) ?? new Set()).add(id));
      else if (to) without.add(to);
    };
    const known = (id: FindingId) => { const w = at.get(id), f = w === undefined ? undefined : foldOf(w), x = f?.findings.get(id); return x && { x, w: w!, state: stateOf(x, f!, decisionsWith(f!, held, w === work)) }; };
    for (const [home, ids] of Object.entries(base)) for (const id of ids) { const k = known(id); if (!k || !work || !carried(k.x, k.w, work, here, k.state)) add(home, id); }
    for (const [home, ids] of Object.entries(now)) for (const id of ids) if (!at.has(id)) add(home, id);
    const own = work === undefined ? undefined : foldOf(work);
    for (const x of own?.findings.values() ?? []) if (x.finding.home && !isChoice(x) && !carried(x, work!, work!, here, stateOf(x, own!, decisionsWith(own!, held, true)))) add(x.finding.home, x.finding.id);
    if (landed.size) {
      const spec = readSpecFs(place.root), official = new Set(spec.state === "present" ? Object.values(spec.records).flatMap(openOf) : []), [began, listed] = [idsOf(base), idsOf(now)];
      for (const [id, home] of landed) {
        const k = known(id);
        if (k && !settled(k.state) && !began.has(id) && (listed.has(id) || !official.has(id)) && ![...out.values()].some((ids) => ids.has(id))) add(home, id, missing);
      }
    }
    return { lists: Object.fromEntries([...out].map(([home, ids]) => [home, [...ids].sort()])), lacks: [...lacks].sort(), missing: [...missing].sort() };
  };
}

/** What the chat does about a heading that isn't there. */
export const headingNeeded = (lacks: readonly string[]): string => `Add ${lacks.join(" and ")} to the draft first, a title is enough: an open difference that no promise covers goes there, and nowhere else. Then call spec_review with op "again", so that it is reviewed too, and write_open once more.`;

export async function writeOpen(caller: LedgerCaller, call: Extract<ReviewCall, { op: "write_open" }>): Promise<string> {
  const place = await placeOf(caller, call);
  const got = await Desk.at(caller, place, async (d) => {
    const wanted = await wantedLists(d.place), lists = readOpenLists(d.place.root, d.place.draft), { lacks, missing } = "why" in lists ? { lacks: [], missing: [] } : wanted(lists);
    if (lacks.length) refuse(headingNeeded(lacks));
    const did = await writeOpenLists(d.place.root, d.place.draft, (r) => wanted(r).lists);
    if ("refused" in did) return refuse(did.refused);
    if (Object.keys(did.added).length || Object.keys(did.removed).length) d.add({ kind: "open-written", root: d.place.root, ...did });
    const { open, areaOf } = d.held, heads = new Set([...open.keys()].filter((id) => areaOf(id) !== id).map(areaOf));
    return { ...did, heads, missing };
  });
  const moved = [...new Set([...Object.keys(got.added), ...Object.keys(got.removed)])].sort();
  const left = got.missing.length ? ` A difference that landed open with earlier work is on no promise any more, and the spec has no ${got.missing.join(" or ")} to put it on. It shows once that heading is there.` : "";
  if (!moved.length) return `Every list of open differences is as it should be. Nothing changed.${left}`;
  const heads = moved.filter((id) => got.heads.has(id));
  // Its records are other versions now.
  await Desk.at(caller, place, async () => {});
  return `Written on ${moved.length === 1 ? "one record" : `${moved.length} records`}: ${some(moved.map((id) => `${id} (${[...(got.added[id]?.length ? [`${got.added[id]!.length} added`] : []), ...(got.removed[id]?.length ? [`${got.removed[id]!.length} taken off`] : [])].join(", ")})`), 40)}. Record your notes after this.${heads.length ? ` ${heads.join(" and ")} ${heads.length === 1 ? "is an area's heading: it needs" : "are areas' headings: each needs"} your note too, like any promise.` : ""}${left}`;
}
