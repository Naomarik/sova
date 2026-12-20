// A deliberately broken screen module for item 81's R1 gathering test (src/lib/settings-kit-r1-rules.test.ts): the
// connected view draws nothing, so the parity mark it owes (ALN-006: alignment.eagerness#profiles) and the quote
// inside it are both missing. Its own fault is independent of a stale `unquoted` entry the test passes beside it.
import { TEST_GROUP_DRAWER, TEST_RESET_DRAWER } from "./r1-kit-drawers.test.helper";
export const FAULT_WORDS = { readFailed: "Couldn't read the alignment settings." };
export const FAULT_ROW_DRAWERS = { group: TEST_GROUP_DRAWER, reset: TEST_RESET_DRAWER };

export const FAULT_VIEWS = {
  connected: () => null,
};
