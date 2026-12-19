/**
 * R5 layer 1, chat: the record's start checks (handoff-chat.test.helper.ts says what the record is): the kit's rule, two
 * builds alike with nothing of this run in them, and each obliged follower changing it. The sweep over every other
 * setting is handoff-chat.integration.test.ts.
 */
import { handOffTests } from "./handoff.test.helper";
import { CHAT, OPTIONS, SETUP } from "./handoff-chat.test.helper";

handOffTests(CHAT, SETUP, OPTIONS, "start");
