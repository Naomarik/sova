import type { SessionSpecGroup, SessionSpecRow, SpecActivity, SpecDraftStatus, SpecRead } from "../../shared/session-spec";
import { wordDiff } from "./diff/intraline";

const readLabel: Record<SpecRead, string> = {
  read: "Read", partial: "Partial", match: "Match", failed: "Failed", missing: "Missing result",
  unreadable: "Unreadable", "no-spec": "No spec",
};
export const outcomeLabel = {
  unchanged: "No wording change needed", updated: "Reviewed update", stale: "Stale wording · decision needed",
  disagreement: "Implementation differs · decision needed",
};
const changeLabel = {
  added: "New", removed: "Removed", rewritten: "Wording updated", details: "Details only",
  reverted: "Reverted", unknown: "Change unknown",
};

export function activityLabel(event: SpecActivity) {
  switch (event.kind) {
    case "review": return event.outcome ? outcomeLabel[event.outcome] : "Review";
    case "change": return event.change ? changeLabel[event.change] : "Change unknown";
    case "intent": return "Reason";
    case "updating": return "Updating";
    case "read": case "partial": return `${readLabel[event.kind]} · ${event.frame ? "in the frame" : "requested"}`;
    case "match": return "Search match · title only";
    default: return readLabel[event.kind];
  }
}

/** These are independent facts, not a progress score: landing does not imply review. */
export function draftStage(d: SpecDraftStatus) {
  const label = d.updating ? "Updating" : d.change ? changeLabel[d.change] : d.draft ? "Draft" : "Review";
  const state = { pending: "Draft · pending", current: "Already current", conflict: "Draft conflict", unavailable: "Draft unavailable" }[d.status];
  const landing = { landed: "Landed", unreadable: "Landing history not read", unknown: "Landing unknown" }[d.landing];
  const review = d.checked ? "Checked" : "Needs checking";
  const decision = d.outcome === "stale" || d.outcome === "disagreement";
  const warn = decision || d.status === "conflict" || d.status === "unavailable";
  const short = [d.draft && (d.status !== "pending" ? state : label !== "Draft" && "Draft"),
    d.change !== "reverted" && review, decision && "Decision needed", d.landing === "landed" && landing].filter(Boolean).join(" · ");
  return { label, short, state, landing, review, tone: warn ? "warn" : d.updating ? "accent" : d.landing === "landed" || d.change === "added" ? "success" : "info" };
}

export const rowLabel = (row: SessionSpecRow) => row.drafts.length
  ? row.drafts.map(draftStage).map(s => [s.label, s.short].filter(Boolean).join(" · ")).join(", ")
  : row.read ? readLabel[row.read] : "Unknown";

export function specLayout(groups: SessionSpecGroup[]) {
  const projects = new Map<string, { name: string; trees: string[]; count: number }>();
  const trees = new Map<string, { group: SessionSpecGroup; work: string[]; reads: string[]; matches: string[] }>();
  const rows = new Map<string, SessionSpecRow>();
  const peers = new Map<string, { tree: string; row: SessionSpecRow }[]>();
  let matches = 0, work = 0, reads = 0;
  for (const group of groups) {
    if (!group.rows.length) continue;
    const project = projects.get(group.projectKey) ?? { name: group.project, trees: [], count: 0 };
    project.count += group.rows.length;
    project.trees.push(group.key);
    projects.set(group.projectKey, project);
    const tree = { group, work: [] as string[], reads: [] as string[], matches: [] as string[] };
    trees.set(group.key, tree);
    for (const row of group.rows) {
      rows.set(row.key, row);
      const id = JSON.stringify([group.projectKey, row.id]);
      const same = peers.get(id) ?? [];
      same.push({ tree: group.key, row });
      peers.set(id, same);
      if (row.drafts.length) { tree.work.push(row.key); work++; }
      else if (row.read === "match") { tree.matches.push(row.key); matches++; }
      else {
        tree.reads.push(row.key);
        if (row.read === "read" || row.read === "partial") reads++;
      }
    }
  }
  const failed = rows.size - work - reads - matches;
  const summary = [work && `${work} ${work === 1 ? "promise" : "promises"} with draft or review activity`,
    reads && `${reads} read${work ? " only" : ""}`, matches && `${matches} search ${matches === 1 ? "match" : "matches"}`,
    failed && `${failed} not read`].filter(Boolean).join(" · ");
  return { projects, trees, rows, summary, onlyMatches: matches === rows.size,
    others: (group: SessionSpecGroup, id: string) => peers.get(JSON.stringify([group.projectKey, id]))?.filter(p => p.tree !== group.key) ?? [] };
}

/** Preserve the exact text, including whitespace. Long or dissimilar passages use a full block mark. */
export function markedWording(before: string | undefined, after: string | undefined) {
  const ranges = before && after ? wordDiff(before, after) : null;
  function parts(text: string | undefined, spans?: [number, number][]) {
    if (!text) return [];
    if (!spans || before === after) return [{ text, mark: before !== after }];
    const result = [];
    let from = 0;
    for (const [start, end] of spans) {
      if (start > from) result.push({ text: text.slice(from, start), mark: false });
      result.push({ text: text.slice(start, end), mark: true });
      from = end;
    }
    if (from < text.length) result.push({ text: text.slice(from), mark: false });
    return result;
  }
  return { Before: parts(before, ranges?.del), After: parts(after, ranges?.add) };
}
