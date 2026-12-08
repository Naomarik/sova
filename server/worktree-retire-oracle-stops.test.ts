// §chat.worktrees/retirement, the rehearsal's oracle: the world test's second half (the remaining stops at each
// removal). What the oracle asserts, and its first half, are in worktree-retire-oracle.test.ts; the world is
// tests/worktree-retire-oracle.fixture.ts.
import { after, test } from "node:test";
import { disposeWorlds, runWorld } from "./tests/worktree-retire-oracle.fixture";

after(disposeWorlds);

// A hang guard, not a speed check: about half of the world's ~80 passes of real git (~95 git processes each), so its
// time is the machine's load. run-tests kills a file at 300 s (TEST_FILE_LIMIT_MS).
test("the world, run to quiet, stopped at every removal: nothing lost, everything reported, one group each, the same result (the remaining stops)", { timeout: 270_000 }, () => runWorld(2));
