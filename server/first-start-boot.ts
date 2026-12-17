// Imported by server/index.ts before the rest of the server loads: whoever starts Sova here for the first time is told
// from someone who used it before (server/first-start.ts) while nothing of this start is on disk yet.
import { decideNewUser } from "./first-start";

decideNewUser();
