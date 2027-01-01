// Run: pnpm test:int -- server/chat-runtime/trial-review.integration.test.ts. The review tool as Sova's server serves it
// to real chat processes, end to end with the scripted model (the harness: scripts/chat-runtime-trial/trial-test.ts):
// who is offered it, whose call it is, and a reviewer's seat through a successor, a reload, a restart, a crash and a resume;
// a card of differences on record; a report cut by a restart.
import { trialSuite } from "../../scripts/chat-runtime-trial/trial-test";

trialSuite("the review tool in chat processes", [
  ["trv1", "trv1: who may call it, and what is refused before anything starts"],
  ["trv2", "trv2: a review team, its successors, and no tool for its monitor"],
  ["trv3", "trv3: a seat holds through a reload, a restart, a crash and a resume"],
  ["trv4", "trv4: a card of differences, its record, and who is handed which answer"],
  ["trv5", "trv5: a report whose answer the server took with it is saved once"],
  ["trv6", "trv6: that card over time: a changed answer, a second round, a rewound chat, a difference found by mistake"],
  ["trv7", "trv7: with cards off, what a reply asked and what the user answered are on record, tied to that reply"],
  ["trv8", "trv8: a card belongs to one chat at a time, and one only named for reference hands over released answers alone"],
  ["trv9", "trv9: a team started outside the worktrees that hold the agreed lists is told so, and has them once started anew there"],
]);
