/**
 * R5 layer 1, claude-code: the record's start checks (handoff-claude-code.test.helper.ts says what the record is): the kit's rule, two
 * builds alike with nothing of this run in them, and each obliged follower changing it. The sweep over every other
 * setting is handoff-claude-code.integration.test.ts.
 */
import { handOffTests } from "./handoff.test.helper";
import { CLAUDE_CODE, OPTIONS, SETUP } from "./handoff-claude-code.test.helper";

handOffTests(CLAUDE_CODE, SETUP, OPTIONS, "start");
