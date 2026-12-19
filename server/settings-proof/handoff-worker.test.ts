/**
 * R5 layer 1, worker: the record's start checks (handoff-worker.test.helper.ts says what the record is): the kit's rule, two
 * builds alike with nothing of this run in them, and each obliged follower changing it. The sweep over every other
 * setting is handoff-worker.integration.test.ts.
 */
import { handOffTests } from "./handoff.test.helper";
import { WORKER, OPTIONS, SETUP } from "./handoff-worker.test.helper";

handOffTests(WORKER, SETUP, OPTIONS, "start");
