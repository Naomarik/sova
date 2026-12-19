/**
 * R5 layer 1, overseer: the sweep (handoff-overseer.test.helper.ts says what the record is). Every non-secret setting the record
 * isn't obliged to follow, and no carried module follows later, is saved at each value its proof tries and a record
 * built after each: one that changes it is an undeclared consumer, one nothing could write fails. In the integration
 * tier for its length alone (a record per value of each setting); it starts no process and opens no socket.
 */
import { handOffTests } from "./handoff.test.helper";
import { OVERSEER, OPTIONS, SETUP } from "./handoff-overseer.test.helper";

handOffTests(OVERSEER, SETUP, OPTIONS, "sweep");
