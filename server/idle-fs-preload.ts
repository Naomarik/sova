// Preloaded (BUN_OPTIONS="--preload <this file>") by the standing idle check and scripts/idle-measure.mjs, never by the
// live server: the idle read-out's file-system counter must wrap node:fs before any module links its named imports
// (server/idle-readout.ts installFsCounter).
import { installFsCounter } from "./idle-readout";

installFsCounter();
