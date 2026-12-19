/**
 * The registry of read points (shared/settings-kit/read-point.ts `ReadPoints`, rule R3), kept by Process: each store
 * that has moved to one read point, the owner's function (`by`, "path#export") and how the registry calls it. Every
 * other store that keeps a setting waits with a reason, and so does each setting of a registered store that its read
 * point doesn't answer yet. server/settings-proof/read-points.test.ts is the rule: each registered read point answers
 * exactly its store's declared settings but the pending ones, and every store is registered or pending. A secret counts
 * as a setting here: a store that keeps only a secret needs its read point, or a reason to wait, like any other. Each
 * registered store's read-point test (server/settings-proof/read-point-*.test.ts) rewrites its file by hand through
 * read-point.test.helper.ts handEdit, keeping its size and time, so a cache keyed on them is caught.
 *
 * Test-side only: nothing in the product reads this list. `read` calls the owner's export itself, never a copy.
 */
import type { InForceOf, ReadPoints } from "../../shared/settings-kit/read-point";
import type { SettingId, StoreId } from "../../shared/settings";
import { alignInForce } from "../align-settings";
import { webInForce } from "../web-settings";
import { searchInForce } from "../web/local-service";
import { agentRoot } from "../state-root";
import { teamBriefingInForce } from "../../pi-config/extensions/subagents/briefing.ts";
import { alignWorkerCardInForce } from "../../pi-config/extensions/mode/align-worker-card.ts";
import { decisionsInForce } from "../decide-settings";

export const READ_POINTS: ReadPoints = {
  // Every field of the file, with no profile (a chat's profile is the read point's own argument).
  align: { by: "server/align-settings.ts#alignInForce", read: () => alignInForce(null) },
  // Every setting of Sova's settings.json.
  web: { by: "server/web-settings.ts#webInForce", read: () => webInForce() },
  // Settings → Search's search-settings.json.
  "search-settings": { by: "server/web/local-service.ts#searchInForce", read: () => searchInForce() },
  // The two files Settings → Experimental keeps beside the agent dir's root, each owned by the extension that reads it.
  "team-briefing": { by: "pi-config/extensions/subagents/briefing.ts#teamBriefingInForce", read: (): InForceOf<"experimental.team-briefing" | "experimental.briefing-mode"> => teamBriefingInForce(agentRoot()) },
  "align-worker-card": { by: "pi-config/extensions/mode/align-worker-card.ts#alignWorkerCardInForce", read: (): InForceOf<"experimental.plan-to-workers"> => alignWorkerCardInForce(agentRoot()) },
  // Every setting of decisions.json.
  decisions: { by: "server/decide-settings.ts#decisionsInForce", read: () => decisionsInForce() },
};

/** Settings of a registered store its read point doesn't answer yet, each with why. */
export const PENDING_SETTINGS: Partial<Record<SettingId, string>> = {};

/** Why a store that keeps settings has no read point yet: the stores move to one in turn (the settings rebuild's plan). */
const NOT_MOVED = "not moved to one read point yet: its rows still read through settings-readers.test.ts's READERS";
export const PENDING_STORES: Partial<Record<StoreId, string>> = {
  ...Object.fromEntries(
  (
    [
      "baton", "overseer", "overseer-notes", "topic-outline", "session-titles", "push",
      "model-policy", "provider-limits", "memory", "session-profiles", "subagent-profiles", "default-profile", "merge-def",
      "merge-queue-switch", "merge-queue-strategy", "merge-queue-scan", "merge-queue-models", "browser-recent-count",
      "browser-compress-work", "browser-show-summaries", "browser-row-hover-card", "context-approval", "agent-cpu", "updates",
      "claude-accounts", "claude-pool", "browser-accounts-tab", "mcp-list", "mcp-rows", "extensions",
      "extension-link-trust", "peers", "public-links", "visitor-logging", "outreach", "browser-theme", "browser-typography",
      "browser-text-size", "keyboard-sets", "browser-keyboard-set", "voice-settings",
    ] as StoreId[]
  ).map((s) => [s, NOT_MOVED]),
  ),
  // The stores that keep only a secret: never on a screen as a value, so no READERS rows; each still has one owner.
  "share-account-token": "registered by Public links (server/share/tunnel/account-token.ts tokenIn)",
  ...Object.fromEntries(
    (["auth", "decisions-key", "mcp-secrets", "mcp-auth"] as StoreId[]).map((s) => [s, "a secret's store, not moved to one read point yet: its owner reads it, and no row shows the value"]),
  ),
};
