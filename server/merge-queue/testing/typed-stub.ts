/**
 * Tests only. A stand-in for the ingest's conversation check (ingest.ts `verify`) for tests about what the queue does
 * with a go-ahead once the chat's conversation bore it out: every record passes as its own step (one user message per
 * record), with the flags it carries standing in for the message's. The check itself is tested on real conversations
 * (typed-word.test.ts, ingest-typed.test.ts).
 */
import type { GoAhead } from "../../../pi-config/extensions/worktrees/landing.ts";
import type { TypedCheck } from "../ingest";

export const passingTypedCheck = async (g: GoAhead): Promise<TypedCheck> => ({
  ok: true,
  step: { kind: "land", branch: g.branch, commit: g.commit, message: `${g.session ?? ""}@${g.at}` },
  word: { withoutSpecs: g.withoutSpecs === true, withoutReview: g.withoutReview === true, ...(g.via ? { via: g.via } : {}) },
});
