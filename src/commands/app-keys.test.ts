// Why a chat can't be archived, as the archive key and the command palette (its Archive this session, a session row's
// menu) all say it: one function, commands/app-keys archiveReasonOf.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessionSummary } from "../../shared/protocol";
import { toasts } from "../lib/ui-state";
import { archiveChat, archiveReasonOf } from "./app-keys";

const session = (over: Partial<SessionSummary>): SessionSummary => ({ path: "/s/a.jsonl", title: "A", origin: "web", live: null, ...over }) as SessionSummary;

test("a scratch session says it is never archived, whatever its state; any other says the drop overlay's own reason, or none", () => {
  const never = "A scratch session is never archived. Delete it instead.";
  for (const over of [{}, { busy: true }, { archived: true }, { origin: "external" as const }]) assert.equal(archiveReasonOf(session({ scratch: true, ...over })), never, JSON.stringify(over));
  assert.equal(archiveReasonOf(session({})), null);
  assert.equal(archiveReasonOf(session({ archived: true })), "Already archived.");
  assert.equal(archiveReasonOf(session({ origin: "external" as const })), "Already in the Archive.");
});

test("the archive key on a scratch session says why, and archives nothing", () => {
  archiveChat(session({ scratch: true }), () => assert.fail("nothing is archived"));
  assert.equal(toasts().at(-1)?.text, "A scratch session is never archived. Delete it instead.");
});
