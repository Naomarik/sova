// Run: pnpm test:int -- server/chat-runtime/trial-review.integration.test.ts. The review tool as Sova's server serves it
// to real chat processes, end to end with the scripted model (the harness: scripts/chat-runtime-trial/trial-test.ts):
// who is offered it, whose call it is, and a reviewer's seat through a successor, a reload, a restart, a crash and a resume.
import { trialSuite } from "../../scripts/chat-runtime-trial/trial-test";

trialSuite("the review tool in chat processes", [
  ["trv1", "trv1: who may call it, and what is refused before anything starts"],
  ["trv2", "trv2: a review team, its successors, and no tool for its monitor"],
  ["trv3", "trv3: a seat holds through a reload, a restart, a crash and a resume"],
]);
