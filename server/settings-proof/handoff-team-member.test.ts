/**
 * R5 layer 1, team-member: the record's start checks (handoff-team-member.test.helper.ts says what the record is): the kit's rule, two
 * builds alike with nothing of this run in them, and each obliged follower changing it. The sweep over every other
 * setting is handoff-team-member.integration.test.ts.
 */
import { handOffTests } from "./handoff.test.helper";
import { TEAM_MEMBER, OPTIONS, SETUP } from "./handoff-team-member.test.helper";

handOffTests(TEAM_MEMBER, SETUP, OPTIONS, "start");
