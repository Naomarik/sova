// §chat.worktrees/retirement, the rehearsal's oracle: the world test's part 2 of 3 (the middle stops at each removal).
// What the oracle asserts, and part 1, are in worktree-retire-oracle.test.ts; part 3 is -stops-2.test.ts; the world is
// tests/worktree-retire-oracle.fixture.ts.
import { after, test } from "node:test";
import { disposeWorlds, runWorld } from "./tests/worktree-retire-oracle.fixture";

after(disposeWorlds);

// A hang guard, not a speed check: about a third of the world's ~80 passes of real git (~95 git processes each), so its
// time is the machine's load. run-tests kills a file at 300 s (TEST_FILE_LIMIT_MS).
test("the world, run to quiet, stopped at every removal: nothing lost, everything reported, one group each, the same result (the middle stops)", { timeout: 270_000 }, () => runWorld(2));
