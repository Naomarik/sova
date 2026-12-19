// The Settings kit's hand-off record contract (shared/settings-kit/read-point.ts `HandOff`). The type checker holds
// it: each @ts-expect-error line below is a case it must refuse, so `pnpm run typecheck` fails if it stops refusing one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HANDOFF_KINDS, type HandOff } from "../../shared/settings-kit";

const ok: HandOff<{ review: boolean }> = {
  kind: "chat",
  by: "server/chat-manager.ts#launchRecord",
  contexts: ["new-chats"],
  carries: ["server/chat-manager.ts"],
  base: { "alignment.review": true },
  build: async () => ({ review: true }),
};

export const REFUSED: HandOff[] = [
  // @ts-expect-error it names the modules it carries followers through
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], build: async () => null },
  // @ts-expect-error at least one
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: [], build: async () => null },
  // @ts-expect-error base values are declared settings'
  { kind: "chat", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: ["server/chat-manager.ts"], base: { "alignment.nope": true }, build: async () => null },
  // @ts-expect-error a kind of hand-off that isn't listed
  { kind: "browser", by: "server/chat-manager.ts#launchRecord", contexts: ["new-chats"], carries: ["server/chat-manager.ts"], build: async () => null },
];
// @ts-expect-error a record is plain JSON: a Date would compare by more than its bytes
export const NOT_JSON: HandOff<{ at: Date }> = { ...ok, build: async () => ({ at: new Date() }) };

test("the hand-off kinds are the five separate processes, in order", () => {
  assert.deepEqual([...HANDOFF_KINDS], ["chat", "worker", "team-member", "claude-code", "overseer"]);
});
