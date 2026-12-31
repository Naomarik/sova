/**
 * What a chat may ask for when it starts a reviewer or a review team, checked before anything starts: the draft is in the
 * worker's own work tree, nobody on it can edit, and a team has its last reviewer. Whether the chat's work is under review
 * at all, and the reviewer's seat, are Sova's server's. Node built-ins, no pi imports.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { DELEGATE_PROFILE_INFO, type DelegateProfileId } from "../mode/delegate.ts";
import { specRootOf } from "./agreed-handout.ts";
import type { ReviewDuty } from "./review-brief.ts";
import { NON_EDITING_KINDS } from "./teams.ts";

const DRAFT_NAME = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
/** The folder that holds `draft`, from a worker's own `cwd`; throws why it can't review there. */
export function reviewRoot(cwd: string, draft: string, who: string): string {
	if (!DRAFT_NAME.test(draft)) throw new Error(`review takes the name of a draft, not a path: ${draft}`);
	const root = specRootOf(cwd);
	if (root === undefined || !fs.existsSync(path.join(root, ".sova", "spec", "drafts", draft)))
		throw new Error(`${who} can't review draft ${draft}: it isn't in ${root ?? cwd}. Give the reviewer the cwd of the folder that holds the draft.`);
	return root;
}

/** The built-in tools of one that edits nothing: running commands stays, for the tests. */
export const withoutEditing = (tools: readonly string[]): string[] => tools.filter((t) => !/^(edit|write)$/i.test(t));

/** What a review team's member is started as when the chat names no kind. */
export const REVIEW_KIND: DelegateProfileId = "investigation";
export const canReview = (kind: DelegateProfileId | undefined): boolean => kind === undefined || NON_EDITING_KINDS.includes(kind);

/** A review team's members as named: none of a kind that edits, and at its creation one last reviewer beside at least one other. */
export function checkReviewMembers(members: readonly { role: string; kind?: DelegateProfileId; last?: boolean }[], created: boolean): void {
	const edits = members.find((m) => !canReview(m.kind));
	if (edits) throw new Error(`${edits.role}'s kind ${DELEGATE_PROFILE_INFO[edits.kind!].label} edits, and nobody in a review team does. Leave kind out, or name planning or investigation.`);
	const last = members.filter((m) => m.last === true).length;
	if (last > 1 || (created && last === 0)) throw new Error("A review team has exactly one last reviewer: put last: true on that member.");
	if (created && members.length < 2) throw new Error("A review team needs at least one reviewer beside the last one. For one reviewer alone, start it with agent_spawn and review.");
}

/** The part a new member has in the review; undefined for a monitor, which has none. */
export const reviewDuty = (member: { duty?: "coordinator" | "monitor"; last?: boolean } | undefined): ReviewDuty | undefined =>
	member === undefined ? "alone" : member.duty === "monitor" ? undefined : member.duty === "coordinator" ? "coordinator" : member.last ? "last" : "reviewer";
