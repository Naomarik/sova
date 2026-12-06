// The sidebar's "Needs you" region: the sessions the attention digest puts in its act tier
// (server/attention.ts — a dialog open, an errored turn, a subagent error, open alignment questions
// waiting on you, a baton hand-off), said once more above Recent, then, as a softer tier under
// them, the turn card's guesses (soft items: a reply that waits on you, one that says it's done
// without checking). A team gone quiet and a branch ready to merge are decide items: quiet marks
// on their rows, never listed here.
//
// One decide-tier kind lists too: a roster proposal (§app.organizations/referrals) waits on the
// operator's Approve or Decline and on nothing else, so it is a thing to act on here.
//
// Like Recent it is a SHORTCUT: every session it lists keeps its row wherever it lives. The digest,
// not the session list, is the source, because two act kinds (a hosted pending dialog, a worker
// error) and every detail sentence reach only the digest.
//
// Pure on purpose, like `recent` and `group-open`: the rules run under tsx --test, and the sidebar
// keeps the (sessionStorage) state.

import { listsInNeedsYou } from "../../shared/needs-you";
import type { AttentionDigest, AttentionItem, OverseerProactivity, SessionSummary } from "../../shared/protocol";

export { listsInNeedsYou };

/** Collapsed by default; an open is remembered for the tab, like the Archive's `sova:archive-open`. */
export const NEEDS_YOU_KEY = "sova:needs-you-open";

/** One session in the region: its row, and the digest's sentence that replaces the row's line 2. */
export interface NeedsYouRow {
  session: SessionSummary;
  /** The newest act item's detail ("2 open questions in al_3 …", "Waiting on a dialog."); null when it has none. */
  detail: string | null;
  /** Every act item's detail for this session, newest first, for the line's tooltip. */
  details: string[];
  /** ms epoch of the session's newest listed item, whatever the digest's cap cut; 0 unknown. */
  since: number;
  /** A proposed verb playbook run's item (`playbook-review`): what the row's Merge Branch needs
      (§app.project-runtime/review), the one button a Needs you row carries. */
  playbook?: NonNullable<AttentionItem["playbook"]>;
  /** The kind of the item its line says (its chip's word, lib/needs-you-row). */
  kind: AttentionItem["kind"];
  /** Only guesses list it (soft items): it sits in the softer tier, under the blockers. */
  soft: boolean;
}


/**
 * The region's rows: one per session with at least one act item (or roster proposal), newest first by that session's
 * newest act item, joined by path to `sessions` — the sidebar's hit list, so a search or the host
 * filter narrows this region like every other and it never lists a row the rest of the pane hides.
 * A digest session the list doesn't carry is dropped: the count is the rows.
 */
export function needsYouRows(
  digest: Pick<AttentionDigest, "items" | "newestListed"> | undefined,
  sessions: readonly SessionSummary[],
  /** Sessions listed only for a proposal waiting on you (a `playbook-review` item): a project's own Setup chat, which
      the region otherwise leaves to its project's block, keeps its Merge Branch / Land / Run Dry Run row here; its other items
      (a failed turn) stay with its project. */
  reviewsOf: readonly SessionSummary[] = [],
): NeedsYouRow[] {
  if (!digest) return [];
  const byPath = new Map(sessions.map((s) => [s.path, s]));
  const reviewOnly = new Map(reviewsOf.filter((s) => !byPath.has(s.path)).map((s) => [s.path, s]));
  const acc = new Map<string, { session: SessionSummary; since: number; details: { at: number; text: string; kind: AttentionItem["kind"] }[]; first: AttentionItem["kind"]; playbook?: NeedsYouRow["playbook"]; soft: boolean }>();
  for (const it of digest.items) {
    if (!listsInNeedsYou(it)) continue;
    const session = byPath.get(it.path) ?? (it.kind === "playbook-review" && it.playbook ? reviewOnly.get(it.path) : undefined);
    if (!session) continue;
    let a = acc.get(it.path);
    if (!a) acc.set(it.path, (a = { session, since: it.since, details: [], first: it.kind, soft: true }));
    if (!it.soft) a.soft = false;
    a.since = Math.max(a.since, it.since);
    if (it.detail) a.details.push({ at: it.since, text: it.detail, kind: it.kind });
    if (it.kind === "playbook-review" && it.playbook) a.playbook = it.playbook;
  }
  return [...acc.values()]
    .map((a) => {
      // Newest first; the sort is stable, so one time keeps the digest's own order (most urgent kind first).
      const newest = a.details.sort((x, y) => y.at - x.at);
      // A card or offer raised during an alignment doesn't change what the row is: an open question still reads as one.
      const question = newest[0] && WAITS_BESIDE_A_QUESTION.has(newest[0].kind) ? newest.find((d) => d.kind === "open-questions") : undefined;
      const sorted = question ? [question, ...newest.filter((d) => d !== question)] : newest;
      const details = sorted.map((d) => d.text);
      // The wire's newest: the digest's cap may have cut it, and a Dismiss must cover it (§app.session-list/needs-you-dismiss).
      return { session: a.session, since: Math.max(a.since, digest.newestListed?.[a.session.path] ?? 0), details, detail: details[0] ?? null, kind: sorted[0]?.kind ?? a.first, soft: a.soft, ...(a.playbook ? { playbook: a.playbook } : {}) };
    })
    // Blockers first, then the softer tier; each newest first.
    .sort((a, b) => Number(a.soft) - Number(b.soft) || b.since - a.since || a.session.path.localeCompare(b.session.path));
}

/**
 * The digest with this tab's own presses applied ahead of the server's next push (§app.session-list/needs-you-dismiss):
 * `pressed`, session path → the newest item covered. The same rule as the server's: a chat's items that list in Needs
 * you leave while none is newer. A row whose server-side save fails drops out of `pressed` and is simply back.
 */
export function withPressedDismissals<D extends Pick<AttentionDigest, "items" | "dismissed">>(digest: D | undefined, pressed: ReadonlyMap<string, number>): D | undefined {
  if (!digest || !pressed.size) return digest;
  const newer = new Set(digest.items.filter((i) => listsInNeedsYou(i) && i.path && i.since > (pressed.get(i.path) ?? Infinity)).map((i) => i.path));
  const covers = (path: string) => pressed.has(path) && !newer.has(path);
  const dismissed = { ...digest.dismissed };
  for (const [path, since] of pressed) if (covers(path)) dismissed[path] = Math.max(since, dismissed[path] ?? since);
  return { ...digest, dismissed, items: digest.items.filter((i) => !(listsInNeedsYou(i) && covers(i.path))) };
}

/** A project's release items: each opens its Releases tab. */
const WAITS_BESIDE_A_QUESTION: ReadonlySet<AttentionItem["kind"]> = new Set(["card-waiting", "offer-waiting"]);

export const RELEASE_KINDS: readonly AttentionItem["kind"][] = ["release-ready", "release-request", "release-held", "release-failed", "release-quiet"];
export const isReleaseItem = (it: Pick<AttentionItem, "kind">): boolean => RELEASE_KINDS.includes(it.kind);

/** The digest kinds of no session the region lists itself (a project's deploy, §app.project-services/deploy-status;
    a project's release waiting on you: ready to publish, asked for, a step held or failed, its chat quiet;
    WhatsApp sending down, §app.outreach/sender-health; an org owner's request, outage or ask for a new link,
    §app.project-assistant/requests). */
const DEPLOY_KINDS: ReadonlySet<AttentionItem["kind"]> = new Set(["deploy-failed", "deploy-request", "whatsapp-down", "owner-request", "owner-outage", "owner-link-request", "owner-version-request", "owner-feature-ended", "owner-request-closed", ...RELEASE_KINDS]);

/**
 * The region's items of no session: a deploy target whose latest deploy failed, an overseer's request to deploy,
 * and WhatsApp sending down. Each opens its page (the project's; Settings → Outreach) and says the digest's own
 * sentence; a search keeps those whose project, folder or sentence matches. Newest first.
 */
export function needsYouItems(digest: Pick<AttentionDigest, "items"> | undefined, query = ""): AttentionItem[] {
  const q = query.trim().toLowerCase();
  return (digest?.items ?? [])
    .filter((it) => DEPLOY_KINDS.has(it.kind) && it.tier === "act" && (!q || `${it.title} ${it.where} ${it.detail ?? ""}`.toLowerCase().includes(q)))
    .sort((a, b) => b.since - a.since || a.id.localeCompare(b.id));
}

/** Whether the digest's 30-item cap dropped act items, so the region may be short. */
export const needsYouCut = (digest: Pick<AttentionDigest, "items" | "counts"> | undefined): boolean =>
  !!digest && digest.counts.act > digest.items.filter((i) => i.tier === "act").length;

/**
 * Whether the region is on screen: ONE rule, read by the region and by the spine's door to it.
 * Omitted at 0 rows, and while Overseer proactivity is Off — or not yet known, so it never flashes
 * in before the first Overseer read says Off.
 */
export const needsYouShown = (proactivity: OverseerProactivity | undefined, rows: number): boolean =>
  !!proactivity && proactivity !== "off" && rows > 0;

/** The stored choice: only "1" (the user opened it) opens the region; anything else, nothing stored included, is collapsed. */
export const storedNeedsYouOpen = (raw: string | null): boolean => raw === "1";

/** Open while a search is on (every hit visible), else the user's choice for the tab. */
export const needsYouOpen = (input: { stored: boolean; searching: boolean }): boolean => input.searching || input.stored;

/** The head's title: what the region is, with its count. */
export const needsYouTitle = (n: number, deploys = 0, whatsapp = false, releases = 0): string => {
  const others = [
    ...(deploys ? [`${deploys} deploy item${deploys === 1 ? "" : "s"}`] : []),
    ...(releases ? [`${releases} release item${releases === 1 ? "" : "s"}`] : []),
    ...(whatsapp ? ["WhatsApp sending"] : []),
  ].join(" and ");
  if (!n) return `${others || "Nothing"} waiting on you.`;
  const sessions = n === 1 ? "The 1 session waiting on you" : `The ${n} sessions waiting on you, newest first`;
  return others ? `${sessions}, and ${others}.` : `${sessions}.`;
};
