// Run: pnpm test:int -- server/chat-runtime/trial-lost-sends.integration.test.ts.
// §chat.transcript/instant-open "a chat whose link drops", end to end over a real chat process (the harness:
// scripts/chat-runtime-trial/trial-test.ts): a send the chat took whose acknowledgement the dropped link lost is sent
// again after the relink, acknowledged again and run once; one whose chat stays unreachable past the relink wait
// comes back saying it may have arrived, and the chat holds it once.
import { trialSuite } from "../../scripts/chat-runtime-trial/trial-test";

trialSuite("a send across a dropped link", [["tlost", "tlost: sent again after a relink and run once; handed back past the wait, held once"]]);
