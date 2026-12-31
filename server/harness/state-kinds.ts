// The registry of Sova's per-session state kinds (§app.harness/state): one StateKind per type Sova writes or
// folds, pi-free. Each `parse` wraps the strict read today's fold applies (a normalizer, or the predicate the
// reader checks before it uses a record), so a fold through the view (state-view.ts) gives what the fold
// gives; server/harness/state-kinds.test.ts checks it, kind by kind, and pins this list. Adding a kind is the
// route for new state (§app.harness/new-work); writing a type outside it is not.
//
// Types whose writer lives in chat-manager.ts or insights.ts are spelled again here, as insights.ts does:
// importing chat-manager would pull pi into every reader of this registry. The test checks the spellings.
import { CLAUDE_LOGIN_ENTRY, type ClaudeLoginEntry } from "../../pi-config/extensions/claude-code/accounts.ts";
import { MODE_ENTRY_TYPE, normalizeActive as normalizeMode, type ModeActive } from "../../pi-config/extensions/mode/state.ts";
import { normalizeActive as normalizeSandbox, SANDBOX_ENTRY_TYPE, type SandboxActive } from "../../pi-config/extensions/sandbox/state.ts";
import { normalizePick, PICK_ENTRY_TYPE, type PickEntryData } from "../../pi-config/extensions/subagents/subagent-profiles.ts";
import { normalizeActive as normalizeWorktrees, WORKTREES_ENTRY_TYPE, type WorktreesActive } from "../../pi-config/extensions/worktrees/state.ts";
import {
  BATON_DECISION_ENTRY,
  BATON_DONE_ENTRY,
  BATON_ENTRY,
  BATON_HANDOFF_ENTRY,
  BATON_LEASE_ENTRY,
  BATON_OFFER_ENTRY,
  BATON_PROPOSAL_ENTRY,
  BATON_SENT_ENTRY,
  BATON_WRAPUP_ENTRY,
  type BatonDecisionData,
  type BatonDoneData,
  type BatonHandoffData,
  type BatonLeaseData,
  type BatonMarkerData,
  type BatonOfferData,
  type BatonProposalData,
  type BatonSentData,
  type BatonWrapupData,
} from "../../shared/baton";
import { isAbsolute } from "node:path";
import type { StateFold, StateKind } from "../../shared/harness";
import {
  GRANT_ENTRY,
  normalizeGrant,
  normalizeRevoke,
  normalizeRule,
  normalizeUse,
  REVOKE_ENTRY,
  RULE_ENTRY,
  USE_ENTRY,
  type GrantEntry,
  type RevokeEntry,
  type RuleEntry,
  type UseEntry,
} from "../../shared/overseer-grants";
import { LINK_MEMBER_ENTRY, type LinkMemberData } from "../../shared/mesh-links";
import { normalizeChatList, type McpChatList } from "../mcp/list-shape";
import type { McpNote } from "../../shared/mcp";
import { PROFILE_ENTRY, RETIRED_REMOVABLE, SESSION_SENT_ENTRY, type ProfileEntryData, type SessionSentData } from "../../shared/profiles";
import { CHAT_PROFILE_ENTRY, normalizeChatProfile, type ChatProfileEntryData } from "../../shared/profile-switch";
import { PROJECT_OVERSEER_ENTRY, type ProjectOverseerMarkerData } from "../../shared/project-overseer";
import { PROJECT_ASSISTANT_ENTRY, type ProjectAssistantMarkerData } from "../../shared/project-assistant";
import { MEMBER_SENT_ENTRY, type MemberSentData } from "../../shared/senders";
import {
  OVERSEER_DIALOG_ANSWER_ENTRY,
  OVERSEER_ENTRY,
  OVERSEER_SENT_ENTRY,
  type OverseerDialogAnswerData,
  type OverseerSentMarkerData,
} from "../../shared/protocol";
import { normalizeLoadout, type LoadoutEntryData } from "../session-loadout";
import { normalizeTourAttachment, normalizeTourDetachment, TOUR_ATTACHMENT_ENTRY, TOUR_DETACHMENT_ENTRY, type TourAttachment, type TourDetachment } from "../../shared/tour";

const isRecord = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
/** An object, as the readers that test `!d || typeof d !== "object"` take it (an array included). */
const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null;
const filled = (v: unknown): v is string => typeof v === "string" && v !== "";

function kind<T>(type: string, fold: StateFold, parse: (data: unknown) => T | null, owner: StateKind<T>["owner"] = "sova"): StateKind<T> {
  return Object.freeze({ type, owner, fold, parse });
}

// ---- Sova's own -------------------------------------------------------------------------------------

type SpecVersion = { root: string; draft?: string; id: string; title: string; revision: string; at: number; callId: string };
export type SpecReview = SpecVersion & {
  kind: "review"; outcome: "unchanged" | "updated" | "stale" | "disagreement"; reason: string; files: string[]; digest: string;
  /** What the promise said then (wordsOnly in spec-comparison.ts): whether its words moved since, though nobody recorded the edit. Older reviews have none. */
  words?: string;
};
export type SpecHistoryEvent = SpecReview | (SpecVersion & (
  | { kind: "intent"; reason: string }
  | { kind: "change"; draft: string; change: "added" | "removed" | "rewritten" | "details" | "reverted" | "unknown"; before?: string; after?: string; pin?: string }
));

export const SPEC_HISTORY = kind<SpecHistoryEvent>("sova-spec-history", "branch-list", (d) => {
  if (!isRecord(d) || !filled(d.root) || !isAbsolute(d.root) || !filled(d.callId) || !Number.isFinite(d.at) || !filled(d.revision) || typeof d.title !== "string"
    || !filled(d.id) || !/^§[a-z][a-z-]*(?:\.[a-z][a-z-]*)?\/[a-z][a-z-]*$/.test(d.id)
    || (d.draft !== undefined && (!filled(d.draft) || !/^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(d.draft)))) return null;
  if (d.kind === "change") {
    if (!d.draft || !["added", "removed", "rewritten", "details", "reverted", "unknown"].includes(d.change)
      || [d.before, d.after, d.pin].some((value) => value !== undefined && typeof value !== "string")) return null;
  } else {
    if (!filled(d.reason) || !d.reason.trim() || d.reason.length > 600) return null;
    if (d.kind === "review") {
      if (!["unchanged", "updated", "stale", "disagreement"].includes(d.outcome) || !filled(d.digest) || !/^[0-9a-f]{64}$/.test(d.digest)
        || !Array.isArray(d.files) || !d.files.length || !d.files.every(filled)) return null;
    } else if (d.kind !== "intent") return null;
  }
  return d as SpecHistoryEvent;
});

export interface SpecKeptRow { id: string; title: string; change: "added" | "rewritten" | "removed" | "details"; words?: string; /** How many differences its words said aren't settled yet; none, or a copy from before this was kept, says nothing. */ open?: number }
/** A draft's agreed list as it last stood, and what sat beside it (§app.subagents-pane/spec-tab-kept): what a chat
    still shows once the draft's folder is gone. `list` and `rows` only when they changed since that draft's newest record. */
export interface SpecKeptData {
  v: 1;
  root: string;
  draft: string;
  /** When that draft was made, epoch ms (draft.json's createdAt): another draft can have its name later. */
  made?: number;
  at: number;
  /** hash: of the whole file. text: cut at a line end past 64 KB, and then `cut`. */
  list?: { hash: string; text: string; cut?: true };
  /** checkAt: when the check's report was last written, epoch ms: whether a change on the card of differences was checked
      again after it was fixed. Absent without a report, and in a copy from before this was kept. */
  beside: { firstWording: boolean; division: boolean; reports: number; check: boolean; checkAt?: number };
  /** Every promise the draft changes, up to SPEC_KEPT_ROWS. words: wordsPin of its words and baseline, what a landing
      still proves of a change to words. */
  rows?: SpecKeptRow[];
  /** Instead of `rows`, what is different from the rows before it on the branch, so that each step of a long draft costs
      little: the new and moved ones with their place (`at`), the changed ones, and the ids that are gone. sum: of all the rows as
      they then stand; when it doesn't fit, a record between was lost. */
  edits?: { rows: (SpecKeptRow & { at?: number })[]; gone: string[]; sum: string };
  /** How many more there were than are kept. Goes with `rows` or `edits`. */
  moreRows?: number;
}
/** The kept text's limit, in UTF-8 bytes. */
export const SPEC_KEPT_BYTES = 64 * 1024;
export const SPEC_KEPT_ROWS = 500;
const keptRows = (rows: unknown) => Array.isArray(rows) && rows.length <= SPEC_KEPT_ROWS && rows.every((r) => isRecord(r) && filled(r.id) && r.id.startsWith("§")
  && typeof r.title === "string" && ["added", "rewritten", "removed", "details"].includes(r.change as string)
  && (r.words === undefined || (filled(r.words) && /^[0-9a-f]{64}$/.test(r.words))));
const badOpen = (r: SpecKeptRow) => r.open !== undefined && !(Number.isInteger(r.open) && r.open > 0);
/** An `open` that makes no sense reads as none, and never costs the list beside it. */
const openRows = <R extends SpecKeptRow>(rows: R[]): R[] => rows.some(badOpen) ? rows.map((r) => { if (!badOpen(r)) return r; const { open: _, ...rest } = r; return rest as R; }) : rows;
export const SPEC_KEPT = kind<SpecKeptData>("sova-spec-kept", "branch-list", (d) => {
  if (!isRecord(d) || d.v !== 1 || !filled(d.root) || !isAbsolute(d.root) || !Number.isFinite(d.at)
    || !filled(d.draft) || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(d.draft)) return null;
  if (d.made !== undefined && !Number.isFinite(d.made)) return null;
  const b = d.beside, l = d.list, rows = d.rows, e = d.edits;
  if (!isRecord(b) || ![b.firstWording, b.division, b.check].every((v) => typeof v === "boolean") || !Number.isInteger(b.reports) || b.reports < 0
    || (b.checkAt !== undefined && !Number.isFinite(b.checkAt))) return null;
  if (l !== undefined && (!isRecord(l) || !filled(l.hash) || !/^[0-9a-f]{64}$/.test(l.hash) || typeof l.text !== "string"
    || Buffer.byteLength(l.text) > SPEC_KEPT_BYTES || (l.cut !== undefined && l.cut !== true))) return null;
  if (rows !== undefined && (e !== undefined || !keptRows(rows))) return null;
  if (e !== undefined && (!isRecord(e) || !keptRows(e.rows) || !(e.rows as { at?: unknown }[]).every((r) => r.at === undefined || (Number.isInteger(r.at) && (r.at as number) >= 0))
    || !Array.isArray(e.gone) || !e.gone.every(filled) || !filled(e.sum))) return null;
  if (d.moreRows !== undefined && (!(rows ?? e) || !Number.isInteger(d.moreRows) || (d.moreRows as number) < 1)) return null;
  const kept = d as SpecKeptData, all = kept.rows && openRows(kept.rows), some = kept.edits && openRows(kept.edits.rows);
  return all === kept.rows && some === kept.edits?.rows ? kept : { ...kept, ...(all ? { rows: all } : {}), ...(some ? { edits: { ...kept.edits!, rows: some } } : {}) };
});

/** A rewind's marker (harness/pi/history-ops `rewindSession`): pi's leaf on reopen, and insights' rewinds. Any body
    reads (insights keeps a marker with neither id; it drops one with no entry id or time). */
export interface RewindData {
  targetId: string;
  fromLeafId: string;
}
export const REWIND = kind<RewindData>("sova-rewind", "branch-list", (d) => {
  const data = isRecord(d) ? d : {};
  return { targetId: typeof data.targetId === "string" ? data.targetId : "", fromLeafId: typeof data.fromLeafId === "string" ? data.fromLeafId : "" };
});

/** A topic batch's delivery (chat-manager `markTopic`). Nothing reads it back (§chat.topics/delivery). */
export interface TopicDeliveredData {
  v: 1;
  targetId: string;
  topic: unknown;
  batch: unknown;
  items: unknown;
}
export const TOPIC_DELIVERED = kind<TopicDeliveredData>("sova-topic-delivered", "write-only", (d) =>
  isRecord(d) && d.v === 1 && filled(d.targetId) ? (d as TopicDeliveredData) : null,
);

/** A command from shell mode that Sova stopped (§chat.shell-mode/lifecycle, /running): written after the
    command's own entry, `targetId`. No `why` (every older marker): its chat's close stopped it, read as
    "Stopped when the chat closed"; `limit`: its output passed SHELL_OUTPUT_MAX_BYTES; `other`: the Stop Command
    entry stopped it, from outside the chat's pages. */
export interface ShellClosedData {
  targetId: string;
  why?: "limit" | "other";
}
export const SHELL_CLOSED = kind<ShellClosedData>("sova-shell-closed", "branch-list", (d) =>
  isRecord(d) && filled(d.targetId) ? { targetId: d.targetId, ...(d.why === "limit" || d.why === "other" ? { why: d.why } : {}) } : null,
);

/** A finished command from shell mode (§chat.shell-mode/card): how long it ran, written after its own entry,
    `targetId`, which pi's record doesn't say (it has the end only). Its row reads "took m:ss" from it. */
export interface ShellRunData {
  targetId: string;
  durationMs: number;
}
export const SHELL_RUN = kind<ShellRunData>("sova-shell-run", "branch-list", (d) =>
  isRecord(d) && filled(d.targetId) && typeof d.durationMs === "number" && Number.isFinite(d.durationMs) && d.durationMs >= 0 ? { targetId: d.targetId, durationMs: d.durationMs } : null,
);

/** The marker an older build wrote into every member of a group it created; read so they keep opening as before. */
export const FANOUT_MEMBER = kind<Record<string, unknown>>("sova-fanout-member", "presence", (d) => (isRecord(d) ? d : null));

/** The session's profile (newest on the branch wins), as `profileOnBranch` checks it. A removal an older
    build had (`links`, RETIRED_REMOVABLE) reads as absent: its copy carries the rest unchanged. */
export const PROFILE = kind<ProfileEntryData>(PROFILE_ENTRY, "newest-on-branch", (d) => {
  const p = d as ProfileEntryData | undefined;
  if (!(p && p.v === 1 && (p.profile === null || (typeof p.profile === "object" && typeof p.profile.id === "string")))) return null;
  const remove: unknown = p.profile?.remove;
  if (!Array.isArray(remove) || !remove.some((r) => RETIRED_REMOVABLE.includes(r))) return p;
  return { ...p, profile: { ...p.profile!, remove: remove.filter((r) => !RETIRED_REMOVABLE.includes(r)) } };
});

/** Which joined profile the chat is on after a mid-chat switch (§chat.profiles/switch): newest on the branch
    wins, written with the switch; hidden, never LLM context. */
export const CHAT_PROFILE = kind<ChatProfileEntryData>(CHAT_PROFILE_ENTRY, "newest-on-branch", (d) => normalizeChatProfile(d));

/** A link member session's marker (§mesh.links/tools), written by its create before anything else
    (`POST /api/sessions` with `link: true`): it fixes the session's link tools for its whole life. */
export const LINK_MEMBER = kind<LinkMemberData>(LINK_MEMBER_ENTRY, "marker", (d) => (isRecord(d) && d.v === 1 ? { v: 1 } : null));

/** The job a chat Sova started for itself was started for, which keeps the user's instructions per model
    out of it: for the ones no marker or profile of their own tells apart, and for a fork of any of Sova's own chats
    ("sova" where its source had no job to name: told by its profile, or by a Transport agent's record). Written with
    its file, before any runtime opens it. A marker: the first record in the file holds for the chat's whole life, a
    reopen and a rewind included. */
export const CHAT_JOBS = ["setup", "verbs", "connect", "public-links", "sova"] as const;
export type ChatJob = (typeof CHAT_JOBS)[number];
export interface ChatJobData {
  v: 1;
  job: ChatJob;
}
export const CHAT_JOB = kind<ChatJobData>("sova-chat-job", "marker", (d) => (isRecord(d) && d.v === 1 && (CHAT_JOBS as readonly unknown[]).includes(d.job) ? { v: 1, job: d.job as ChatJob } : null));

/** What a chat's align mode started with (§chat.alignment-review/flag, §chat.alignment/visuals): adversarial
    review and Visuals as saved at its first start, written with its first message. A marker: the first record
    in the file holds for the chat's whole life, so every later start (a reopen, a server or CLI restart, a
    rewind past it) gets the same flags. */
export interface AlignLaunchData {
  v: 1;
  review: boolean;
  visuals: boolean;
}
export const ALIGN_LAUNCH = kind<AlignLaunchData>("sova-align-launch", "marker", (d) =>
  isRecord(d) && d.v === 1 && typeof d.review === "boolean" && typeof d.visuals === "boolean" ? { v: 1, review: d.review, visuals: d.visuals } : null,
);

/** The session's context files and skills left out (newest on the branch wins), `normalizeLoadout`. */
// Called through, not referenced: session-loadout folds through this registry, so the two modules form a cycle.
export const LOADOUT = kind<LoadoutEntryData>("sova-loadout", "newest-on-branch", (d) => normalizeLoadout(d));

/** A chat's MCP servers, fixed at its first message (§app.mcp/tool-list), `normalizeChatList`. */
export const MCP_LIST = kind<McpChatList>("sova-mcp-list", "newest-on-branch", (d) => normalizeChatList(d));

/** A server's failure in this chat (§app.mcp/in-a-chat). */
export const MCP_NOTE = kind<McpNote>("sova-mcp-note", "branch-list", (d) => (isRecord(d) && filled(d.server) && filled(d.how) ? (d as unknown as McpNote) : null));

/** An item found after a chat's first message that its fixed list doesn't name, so it wasn't loaded
    (asking mode): a transcript line with Approve and Disallow, never sent to the model. */
export interface ApprovalPendingData {
  kind: "context" | "skill";
  /** The file, absolute (a skill's SKILL.md). */
  path: string;
  /** A skill's name; a context file's place below the chat's folder ("sub/AGENTS.md"). */
  name?: string;
}
export const APPROVAL_PENDING = kind<ApprovalPendingData>("sova-approval-pending", "branch-list", (d) =>
  isRecord(d) && (d.kind === "context" || d.kind === "skill") && filled(d.path) && String(d.path).startsWith("/") && (d.name === undefined || filled(d.name))
    ? ({ kind: d.kind, path: d.path, ...(d.name !== undefined ? { name: d.name } : {}) } as ApprovalPendingData)
    : null,
);

/** Beside a user message another session sent, as the transcript's row reads it. */
export const SESSION_SENT = kind<SessionSentData>(SESSION_SENT_ENTRY, "branch-list", (d) =>
  isObject(d) && filled(d.targetId) && typeof d.from?.sessionId === "string" ? (d as SessionSentData) : null,
);

/** Who typed a user message (§app.extensions/senders): written only while an active extension asks for `senders`. */
export const MEMBER_SENT = kind<MemberSentData>(MEMBER_SENT_ENTRY, "branch-list", (d) =>
  isObject(d) && filled(d.targetId) && filled(d.by) ? (d as MemberSentData) : null,
);

/** An Overseer file's marker: an Overseer file holds one (and overseer-state.json names it). */
export const OVERSEER = kind<{ v: 1 }>(OVERSEER_ENTRY, "presence", (d) => (isRecord(d) ? (d as { v: 1 }) : null));

/** Beside a user message the Overseer sent, as the transcript's row reads it. */
export const OVERSEER_SENT = kind<OverseerSentMarkerData>(OVERSEER_SENT_ENTRY, "branch-list", (d) =>
  isObject(d) && filled(d.targetId) ? (d as OverseerSentMarkerData) : null,
);

/** An extension dialog the Overseer answered (one row each). */
export const OVERSEER_DIALOG_ANSWER = kind<OverseerDialogAnswerData>(OVERSEER_DIALOG_ANSWER_ENTRY, "branch-list", (d) =>
  isObject(d) ? (d as OverseerDialogAnswerData) : null,
);

/** An approval for later, from a confirm card's click (read on the branch: a rewind drops it). */
export const GRANT = kind<GrantEntry>(GRANT_ENTRY, "branch-list", (d) => normalizeGrant(d) ?? null);
/** A standing rule, from a click or carried over a /clear (read on the branch). */
export const RULE = kind<RuleEntry>(RULE_ENTRY, "branch-list", (d) => normalizeRule(d) ?? null);
/** A revoke (read over the file, first per id wins: a rewind never brings a revoked one back). */
export const REVOKE = kind<RevokeEntry>(REVOKE_ENTRY, "file-list", (d) => normalizeRevoke(d) ?? null);
/** A grant's or rule's use by a tool, written mid-run (read over the file). */
export const GRANT_USE = kind<UseEntry>(USE_ENTRY, "file-list", (d) => normalizeUse(d) ?? null);

/** A project overseer's marker: its project, read once from the first one in the file (`markerOf`). */
export const PROJECT_OVERSEER = kind<ProjectOverseerMarkerData>(PROJECT_OVERSEER_ENTRY, "marker", (d) => {
  const data = d as { projectId?: unknown } | null | undefined;
  return data && typeof data.projectId === "string" ? { v: 1, projectId: data.projectId } : null;
});

/** A Project Assistant's marker (§app.project-assistant/chat): its org and owner, read from the first one in the file. */
export const PROJECT_ASSISTANT = kind<ProjectAssistantMarkerData>(PROJECT_ASSISTANT_ENTRY, "marker", (d) => {
  const data = d as { orgId?: unknown; personId?: unknown } | null | undefined;
  return data && typeof data.orgId === "string" && typeof data.personId === "string" ? { v: 1, orgId: data.orgId, personId: data.personId } : null;
});

// Baton kinds: each read as the transcript's baton row reads it (shared/baton.ts holds the shapes). The
// statechart's effect kinds also carry `key`, deduped over the file before a write.

export const BATON = kind<BatonMarkerData>(BATON_ENTRY, "presence", (d) => (isObject(d) ? (d as BatonMarkerData) : null));
export const BATON_SENT = kind<BatonSentData>(BATON_SENT_ENTRY, "branch-list", (d) =>
  isObject(d) && filled(d.targetId) && filled(d.by) ? (d as BatonSentData) : null,
);
export const BATON_HANDOFF = kind<BatonHandoffData>(BATON_HANDOFF_ENTRY, "branch-list", (d) =>
  isObject(d) && typeof d.n === "number" ? (d as BatonHandoffData) : null,
);
export const BATON_OFFER = kind<BatonOfferData>(BATON_OFFER_ENTRY, "branch-list", (d) =>
  isObject(d) && typeof d.n === "number" && Array.isArray(d.to) ? (d as BatonOfferData) : null,
);
export const BATON_LEASE = kind<BatonLeaseData>(BATON_LEASE_ENTRY, "branch-list", (d) => (isObject(d) ? (d as BatonLeaseData) : null));
export const BATON_DECISION = kind<BatonDecisionData>(BATON_DECISION_ENTRY, "branch-list", (d) => (isObject(d) ? (d as BatonDecisionData) : null));
export const BATON_DONE = kind<BatonDoneData>(BATON_DONE_ENTRY, "branch-list", (d) => (isObject(d) ? (d as BatonDoneData) : null));
export const BATON_PROPOSAL = kind<BatonProposalData>(BATON_PROPOSAL_ENTRY, "branch-list", (d) => (isObject(d) ? (d as BatonProposalData) : null));
export const BATON_WRAPUP = kind<BatonWrapupData>(BATON_WRAPUP_ENTRY, "branch-list", (d) => (isObject(d) ? (d as BatonWrapupData) : null));

/** A destination-owned, reviewed tour binding; file membership is checked before asset I/O. */
export const TOUR_ATTACHMENT = kind<TourAttachment>(TOUR_ATTACHMENT_ENTRY, "branch-list", d => normalizeTourAttachment(d) ?? null);
/** Active-branch revocation applies before any reader-specific visibility cut. */
export const TOUR_DETACHMENT = kind<TourDetachment>(TOUR_DETACHMENT_ENTRY, "branch-list", d => normalizeTourDetachment(d) ?? null);

/** A design run's mark on the chat's own file: the Setup it started from. The card itself reads the design store. */
export interface DesignRunData {
  v: 1;
  runId: string;
  at: string;
  setup: unknown;
}
export const DESIGN_RUN = kind<DesignRunData>("sova-design-run", "branch-list", (d) => (isRecord(d) && d.v === 1 && filled(d.runId) && filled(d.at) ? (d as DesignRunData) : null));

/** A playbook run's mark on a chat's own file: written at Start. `conducts`: this chat
    conducts the run; otherwise this chat's card started it in the chat named by `chat`. The card itself reads
    the run store (server/playbook-runs/store.ts); the mark keeps the link when the store is gone. */
export interface PlaybookRunMarkerData {
  v: 1;
  runId: string;
  at: string;
  playbook: { source: string; id: string; title: string };
  conducts: boolean;
  chat?: { id: string; path: string };
}
export const PLAYBOOK_RUN = kind<PlaybookRunMarkerData>("sova-playbook-run", "branch-list", (d) =>
  isRecord(d) && d.v === 1 && filled(d.runId) && filled(d.at) && isRecord(d.playbook) && filled(d.playbook.id) && typeof d.conducts === "boolean" && (d.conducts || (isRecord(d.chat) && filled(d.chat.id)))
    ? (d as PlaybookRunMarkerData)
    : null,
);

// ---- Extension-owned shapes (the pi-config core builds and reads the data; Sova routes it) ----------

/** The session's active mode triple (newest usable on the branch), the data `pinEntryFor` builds. A body
    whose `active` this version can't read is skipped, whatever `mode` says (`restoreActive`). */
export interface ModePinData {
  mode?: unknown;
  active: ModeActive;
}
export const MODE = kind<ModePinData>(
  MODE_ENTRY_TYPE,
  "newest-on-branch",
  (d) => {
    if (!isRecord(d)) return null;
    const active = normalizeMode(d.active);
    return active ? { mode: d.mode, active } : null;
  },
  "extension:mode",
);

/** The chat's subagent profile pick (newest usable on the branch), `normalizePick`. */
export const SUBAGENT_PROFILE = kind<PickEntryData>(
  PICK_ENTRY_TYPE,
  "newest-on-branch",
  (d) => {
    const profile = normalizePick(d);
    return profile === undefined ? null : { v: 1, profile };
  },
  "extension:subagents",
);

/** A fork's cache lineage (read over the whole file: a rewind never changes the cache shard). */
export interface ForkCacheData {
  v: 1;
  key: string;
}
export const FORK_CACHE = kind<ForkCacheData>(
  "sova-fork-cache",
  "file-list",
  (d) => (isRecord(d) && d.v === 1 && filled(d.key) ? (d as ForkCacheData) : null),
  "extension:subagents",
);

/** A subagents worker's own session: the marker its child appends (subagents `worker-mark.ts`). Presence only. */
export const WORKER_SESSION = kind<Record<string, unknown>>("subagents-worker-session", "presence", (d) => (isObject(d) ? d : null), "extension:subagents");

/** The session's sandbox state (newest usable on the branch), sandbox's `normalizeActive`. */
export const SANDBOX = kind<SandboxActive>(SANDBOX_ENTRY_TYPE, "newest-on-branch", (d) => normalizeSandbox(d) ?? null, "extension:sandbox");

/** The session's tracked worktrees, a whole snapshot (newest usable on the branch), worktrees' `normalizeActive`. */
export const WORKTREES = kind<WorktreesActive>(WORKTREES_ENTRY_TYPE, "newest-on-branch", (d) => normalizeWorktrees(d) ?? null, "extension:worktrees");

/** The Claude login the session runs on (newest on the branch naming one), as `recordedLogin` reads it. */
export const CLAUDE_LOGIN = kind<ClaudeLoginEntry>(
  CLAUDE_LOGIN_ENTRY,
  "newest-on-branch",
  (d) => (isObject(d) && typeof d.login === "string" ? (d as ClaudeLoginEntry) : null),
  "extension:claude-code",
);

/** An older session's alignment document (mode's `align` tool now keeps it in tool results). Read only. */
export const ALIGN_DOC = kind<{ doc?: unknown }>("align-doc", "branch-list", (d) => (isObject(d) ? (d as { doc?: unknown }) : null), "extension:mode");

/** A chat's memory choice (§chat.memory/choice): its type and view size (KB; absent = the type's own default),
    newest on the branch wins; `on` is read only for the Overseer, which has no mode entry (§chat.memory/overseer). */
export interface MemoryChoiceData {
  v: 1;
  type: "uniichat" | "zoomable";
  size?: number;
  on?: boolean;
}
export const MEMORY = kind<MemoryChoiceData>("sova-memory", "newest-on-branch", (d) => {
  if (!isRecord(d) || d.v !== 1 || (d.type !== "uniichat" && d.type !== "zoomable")) return null;
  const size = typeof d.size === "number" && Number.isInteger(d.size) && d.size >= 8 && d.size <= 512 ? d.size : undefined;
  return { v: 1, type: d.type, ...(size !== undefined ? { size } : {}), ...(typeof d.on === "boolean" ? { on: d.on } : {}) };
});

/** Every registered kind, by type. */
export const STATE_KINDS: ReadonlyMap<string, StateKind<unknown>> = new Map(
  [
    SPEC_HISTORY, SPEC_KEPT, REWIND, TOPIC_DELIVERED, SHELL_CLOSED, SHELL_RUN, FANOUT_MEMBER, PROFILE, CHAT_PROFILE, LOADOUT, MCP_LIST, MCP_NOTE, APPROVAL_PENDING, SESSION_SENT, MEMBER_SENT, OVERSEER, OVERSEER_SENT, OVERSEER_DIALOG_ANSWER,
    GRANT, RULE, REVOKE, GRANT_USE, PROJECT_OVERSEER, PROJECT_ASSISTANT, LINK_MEMBER, CHAT_JOB, ALIGN_LAUNCH,
    BATON, BATON_SENT, BATON_HANDOFF, BATON_OFFER, BATON_LEASE, BATON_DECISION, BATON_DONE, BATON_PROPOSAL, BATON_WRAPUP, TOUR_ATTACHMENT, TOUR_DETACHMENT, DESIGN_RUN, PLAYBOOK_RUN,
    MODE, SUBAGENT_PROFILE, FORK_CACHE, WORKER_SESSION, SANDBOX, WORKTREES, CLAUDE_LOGIN, ALIGN_DOC, MEMORY,
  ].map((k) => [k.type, k as StateKind<unknown>]),
);

/** The baton statechart's effect kinds: the records a write dedupes by `key` before it lands. */
export const BATON_EFFECT_KINDS: readonly StateKind<unknown>[] = [BATON_HANDOFF, BATON_OFFER, BATON_LEASE, BATON_DONE, BATON_PROPOSAL];

/** The registered kind with this type, or undefined. */
export const stateKindOf = (type: string): StateKind<unknown> | undefined => STATE_KINDS.get(type);
