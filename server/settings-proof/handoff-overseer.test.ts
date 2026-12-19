/**
 * R5 layer 1, overseer: the record's start checks (handoff-overseer.test.helper.ts says what the record is): the kit's rule, two
 * builds alike with nothing of this run in them, and each obliged follower changing it. The sweep over every other
 * setting is handoff-overseer.integration.test.ts.
 */
import { handOffTests } from "./handoff.test.helper";
import { OVERSEER, OPTIONS, SETUP } from "./handoff-overseer.test.helper";

handOffTests(OVERSEER, SETUP, OPTIONS, "start");
