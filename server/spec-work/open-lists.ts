// Which differences each record of a draft should list as open: by their ids alone, for that is what is published.
import type { FindingId, LedgerCaller, ReviewCall } from "../../shared/spec-ledger";
import { type OpenLists, type ReadLists, writeOpenLists } from "../spec-open-lists";
import { some } from "./answers";
import { Desk, placeOf, refuse } from "./desk";
import { fold } from "./fold";
import { draftIdentity, holds } from "./held";
import { carried, decisionsWith, isChoice, settled, stateOf } from "./standing";
import { isUnread } from "./store";
import { store } from "./works";

/**
 * What the lists should be, asked again for each reading of the draft. An id nobody here knows stays. One this draft began
 * with goes only where this draft carries what settled it; this work's own open ones are added at their home; anything
 * else that only the draft has was written by hand, and goes.
 */
export async function wantedLists(place: { root: string; draft: string }): Promise<(r: ReadLists) => OpenLists> {
  const index = await store.index(), who = draftIdentity(place.root, place.draft), work = who && !("why" in who) ? who.work : undefined;
  const at = new Map<FindingId, string>();
  for (const e of index.values()) for (const id of e.finds) at.set(id, e.work);
  const foldOf = (w: string) => { const got = store.read(w); return got && !isUnread(got) ? fold(got.lines) : undefined; };
  return ({ base, now, records }) => {
    const held = holds(place.root, place.draft), here = { held, root: place.root }, out = new Map<string, Set<FindingId>>();
    const add = (home: string, id: FindingId) => {
      // A promise the draft removes leaves its open ones to its area.
      const to = records.has(home) ? home : held?.areaOf(home);
      if (to && records.has(to)) out.set(to, (out.get(to) ?? new Set()).add(id));
    };
    const known = (id: FindingId) => { const w = at.get(id), f = w === undefined ? undefined : foldOf(w), x = f?.findings.get(id); return x && { x, w: w!, state: stateOf(x, f!, decisionsWith(f!, held)) }; };
    for (const [home, ids] of Object.entries(base)) for (const id of ids) { const k = known(id); if (!k || !work || !carried(k.x, k.w, work, here, k.state)) add(home, id); }
    for (const [home, ids] of Object.entries(now)) for (const id of ids) if (!at.has(id)) add(home, id);
    const own = work === undefined ? undefined : foldOf(work);
    for (const x of own?.findings.values() ?? []) if (x.finding.home && !isChoice(x) && !settled(stateOf(x, own!, decisionsWith(own!, held)))) add(x.finding.home, x.finding.id);
    return Object.fromEntries([...out].map(([home, ids]) => [home, [...ids].sort()]));
  };
}

export async function writeOpen(caller: LedgerCaller, call: Extract<ReviewCall, { op: "write_open" }>): Promise<string> {
  const place = await placeOf(caller, call);
  const got = await Desk.at(caller, place, async (d) => {
    const did = await writeOpenLists(d.place.root, d.place.draft, await wantedLists(d.place));
    if ("refused" in did) return refuse(did.refused);
    if (Object.keys(did.added).length || Object.keys(did.removed).length) d.add({ kind: "open-written", root: d.place.root, ...did });
    const { open, areaOf } = d.held, heads = new Set([...open.keys()].filter((id) => areaOf(id) !== id).map(areaOf));
    return { ...did, heads };
  });
  const moved = [...new Set([...Object.keys(got.added), ...Object.keys(got.removed)])].sort();
  if (!moved.length) return "Every list of open differences is as it should be. Nothing changed.";
  const heads = moved.filter((id) => got.heads.has(id));
  // Its records are other versions now.
  await Desk.at(caller, place, async () => {});
  return `Written on ${moved.length === 1 ? "one record" : `${moved.length} records`}: ${some(moved.map((id) => `${id} (${[...(got.added[id]?.length ? [`${got.added[id]!.length} added`] : []), ...(got.removed[id]?.length ? [`${got.removed[id]!.length} taken off`] : [])].join(", ")})`), 40)}. Record your notes after this.${heads.length ? ` ${heads.join(" and ")} ${heads.length === 1 ? "is an area's heading: it needs" : "are areas' headings: each needs"} your note too, like any promise.` : ""}`;
}
