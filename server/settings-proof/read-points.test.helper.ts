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
import { join } from "node:path";
import type { SettingId, StoreId } from "../../shared/settings";
import { alignInForce } from "../align-settings";
import { accountsTabInForce } from "../../src/lib/provider-keys";
import { memoryInForce } from "../memory/settings";
import { batonInForce } from "../baton-settings";
import { meshInForce } from "../mesh/peers";
import { authInForce } from "../harness/pi/sign-in";
import { decisionsInForce } from "../decide-settings";
import { publicLinksInForce } from "../public-links";
import { visitorLoggingInForce } from "../visitor-logging";
import { shareAccountTokenInForce } from "../share/tunnel/account-token";
import { contextApprovalInForce } from "../context-approval-setting";
import { agentCpuInForce } from "../agent-cpu";
import { updatesInForce } from "../updates/state";
import { jevKeyInForce } from "../decide-secret";
import { outreachInForce } from "../outreach/settings";
import { devModeInForce } from "../extension-dev";
import { linkTrustInForce } from "../extension-link-trust";
import { editsInForce } from "../extension-edits";
import { extensionsInForce } from "../extensions";
import { mcpListInForce } from "../mcp/config";
import { modelInstructionsInForce } from "../model-instructions";
import { modelPolicyInForce } from "../model-policy";
import { mcpRowInForce } from "../mcp/store";
import { mcpSignInInForce } from "../mcp/forget-sign-in";
import { mcpSecretInForce } from "../mcp/saved-values";
import { claudeAccountsInForce } from "../../pi-config/extensions/claude-code/accounts.ts";
import { claudePoolInForce } from "../claude-pool/agent";
import { sessionProfilesInForce } from "../profiles-store";
import { defaultProfileInForce } from "../default-profile";
import { voiceSettingsInForce } from "../voice/settings";
import { textSizeInForce, themeInForce, typographyInForce } from "../../src/lib/theme";
import { mergeDefInForce } from "../../shared/project-contract";
import { strategyInForce } from "../merge-queue/strategy";
import { queueSwitchInForce } from "../merge-queue/switch";
import { scanLevelInForce } from "../merge-queue/scan-level";
import { modelsInForce } from "../merge-queue/models";
import { subagentProfilesInForce } from "../../pi-config/extensions/subagents/subagent-profiles.ts";
import { providerLimitsInForce } from "../../pi-config/extensions/provider-limits/gate.ts";
import { overseerInForce, overseerNotesInForce } from "../overseer-store";
import { lineModelsInForce } from "../../pi-config/extensions/topic-outline/config.ts";
import { pushInForce } from "../push-store";
import { sessionTitleInForce } from "../session-titles-settings";
import { webInForce } from "../web-settings";
import { searchInForce } from "../web/local-service";
import { agentRoot, stateRoot } from "../state-root";
import { briefingModeInForce } from "../../pi-config/extensions/subagents/briefing.ts";
import { endReviewInForce } from "../../pi-config/extensions/mode/end-review.ts";
import { keyboardSetsInForce } from "../keybindings";

export const READ_POINTS: ReadPoints = {
  // Every field of the file, with no profile (a chat's profile is the read point's own argument).
  align: { by: "server/align-settings.ts#alignInForce", read: () => alignInForce(null) },
  // Every setting of Settings → Hand-off defaults' file.
  baton: { by: "server/baton-settings.ts#batonInForce", read: () => batonInForce() },
  // Every setting of Sova's settings.json.
  web: { by: "server/web-settings.ts#webInForce", read: () => webInForce() },
  // Settings → Mesh's seven settings, read afresh from peers.json; the peer list stays the mesh runtime's.
  peers: { by: "server/mesh/peers.ts#meshInForce", read: () => meshInForce() },
  // Settings → Search's search-settings.json.
  "search-settings": { by: "server/web/local-service.ts#searchInForce", read: () => searchInForce() },
  // Settings → General's How the coordinator briefs, owned by the subagents extension that reads it when a team is created.
  "team-briefing-mode": { by: "pi-config/extensions/subagents/briefing.ts#briefingModeInForce", read: (): InForceOf<"general.briefing-mode"> => briefingModeInForce(agentRoot()) },
  // Settings → General's End review, owned by the mode extension that the engine and done mark read.
  "end-review": { by: "pi-config/extensions/mode/end-review.ts#endReviewInForce", read: (): InForceOf<"general.end-review"> => endReviewInForce(agentRoot()) },
  // Every setting of decisions.json.
  decisions: { by: "server/decide-settings.ts#decisionsInForce", read: () => decisionsInForce() },
  // Where links open, this host's gateway, the Cloudflare Account and the ingress port: one fresh read of the file.
  "public-links": { by: "server/public-links.ts#publicLinksInForce", read: () => publicLinksInForce() },
  // The Cloudflare Account's connector token: the saved token, read afresh from its own file (a secret; never sent).
  "share-account-token": { by: "server/share/tunnel/account-token.ts#shareAccountTokenInForce", read: () => shareAccountTokenInForce() },
  // The two visitor switches, read whole and afresh.
  "visitor-logging": { by: "server/visitor-logging.ts#visitorLoggingInForce", read: () => visitorLoggingInForce() },
  // Settings → General's context-approval.json.
  "context-approval": { by: "server/context-approval-setting.ts#contextApprovalInForce", read: () => contextApprovalInForce() },
  // Settings → General's agent-cpu.json.
  "agent-cpu": { by: "server/agent-cpu.ts#agentCpuInForce", read: () => agentCpuInForce() },
  // Settings → General's updates.json.
  updates: { by: "server/updates/state.ts#updatesInForce", read: () => updatesInForce() },
  // Default sender, added numbers, labels, accept-from, pause all sending and each organization's sender: one fresh read of the file.
  outreach: { by: "server/outreach/settings.ts#outreachInForce", read: () => outreachInForce() },
  // Settings → Accounts' browser tab preference: this browser's stored part, read from localStorage.
  "browser-accounts-tab": { by: "src/lib/provider-keys.ts#accountsTabInForce", read: () => accountsTabInForce() },
  // Settings → Accounts' API keys: pi auth.json's stored api_key map (a secret; a missing or other-shaped file holds none).
  auth: { by: "server/harness/pi/sign-in.ts#authInForce", read: () => authInForce() },
  // The Jev key: a secret, its value never shown; the read point answers it with the environment's override.
  "decisions-key": { by: "server/decide-secret.ts#jevKeyInForce", read: () => jevKeyInForce() },
  // The installed extensions list: the manifest's entries as written (a missing or malformed manifest holds none).
  extensions: { by: "server/extensions.ts#extensionsInForce", read: () => extensionsInForce() },
  // Link trust: the trusts record as written (a missing or malformed file trusts none).
  "extension-link-trust": { by: "server/extension-link-trust.ts#linkTrustInForce", read: () => linkTrustInForce() },
  // The extensions not let refuse edits: the off record as written (a missing or malformed file switches none off).
  "extension-edits": { by: "server/extension-edits.ts#editsInForce", read: () => editsInForce() },
  // Development mode: the record as written (a missing or malformed file has none in it).
  "extension-dev": { by: "server/extension-dev.ts#devModeInForce", read: () => devModeInForce() },
  // This computer's MCP server list: the mcpServers record of the agent dir's mcp.json.
  "mcp-list": { by: "server/mcp/config.ts#mcpListInForce", read: () => mcpListInForce() },
  // An MCP server's row switches: one row, by its owner and name (a probe's here).
  "mcp-rows": { by: "server/mcp/store.ts#mcpRowInForce", read: () => mcpRowInForce({ kind: "computer" }, "read-point-row") },
  // An MCP server's sign-in: one server at its address, by the row's owner entry (a probe's here).
  "mcp-auth": { by: "server/mcp/forget-sign-in.ts#mcpSignInInForce", read: () => mcpSignInInForce({ name: "read-point-probe", kind: "address", url: "https://read-point.example/" }) },
  // Settings → Accounts' Claude logins registry: the logins list and per-device login order of claude-accounts.json.
  "claude-accounts": { by: "pi-config/extensions/claude-code/accounts.ts#claudeAccountsInForce", read: () => claudeAccountsInForce() as unknown as InForceOf<"accounts.claude-logins" | "accounts.claude-order"> },
  // Settings → Merge Queue's landing override: this computer's choice in the project's queue folder (strategy.json).
  "merge-queue-strategy": { by: "server/merge-queue/strategy.ts#strategyInForce", read: () => strategyInForce(join(stateRoot(), "merge-queue", "read-point-probe")) },
  // Settings → Merge Queue's switch: this computer's on/off in the project's queue folder (switch.json).
  "merge-queue-switch": { by: "server/merge-queue/switch.ts#queueSwitchInForce", read: () => queueSwitchInForce(join(stateRoot(), "merge-queue", "read-point-probe")) },
  // Settings → Merge Queue's scan choice: this computer's level in the project's queue folder (scan.json).
  "merge-queue-scan": { by: "server/merge-queue/scan-level.ts#scanLevelInForce", read: () => scanLevelInForce(join(stateRoot(), "merge-queue", "read-point-probe")) },
  // Settings → Merge Queue's model picks: the review and merge thread models in the project's queue folder (models.json).
  "merge-queue-models": { by: "server/merge-queue/models.ts#modelsInForce", read: () => modelsInForce(join(stateRoot(), "merge-queue", "read-point-probe")) },
  // Settings → Merge Queue's project values: the working .sova/project.json's merge section, parsed whole.
  "merge-def": { by: "shared/project-contract.ts#mergeDefInForce", read: () => mergeDefInForce(process.cwd()) as unknown as InForceOf<"merge-queue.land" | "merge-queue.squash" | "merge-queue.push" | "merge-queue.delete-branches" | "merge-queue.scan" | "merge-queue.checks" | "merge-queue.reuse" | "merge-queue.review"> },
  // Settings → Voice: the active voice model and each device's decoding settings of <voice dir>/settings.json.
  "voice-settings": { by: "server/voice/settings.ts#voiceSettingsInForce", read: () => voiceSettingsInForce() },
  // Settings → Themes' browser stores: each reads localStorage afresh through its declaration (src/lib/theme.ts).
  "browser-theme": { by: "src/lib/theme.ts#themeInForce", read: () => themeInForce() },
  "browser-typography": { by: "src/lib/theme.ts#typographyInForce", read: () => typographyInForce() },
  "browser-text-size": { by: "src/lib/theme.ts#textSizeInForce", read: () => textSizeInForce() },
  // Settings → Profiles' default: the chosen profile id of <state root>/default-profile.json.
  "default-profile": { by: "server/default-profile.ts#defaultProfileInForce", read: () => defaultProfileInForce() as unknown as InForceOf<"profiles.default"> },
  // Settings → Profiles' helper library: the profiles list of <agent dir>/subagent-profiles.json.
  "subagent-profiles": { by: "pi-config/extensions/subagents/subagent-profiles.ts#subagentProfilesInForce", read: () => subagentProfilesInForce() as unknown as InForceOf<"profiles.helpers"> },
  // Settings → Profiles' own profiles: the profiles list of <state root>/session-profiles.json.
  "session-profiles": { by: "server/profiles-store.ts#sessionProfilesInForce", read: () => sessionProfilesInForce() as unknown as InForceOf<"profiles.yours"> },
  // Settings → Accounts' Claude login pool: the keeper, lending order and pooled logins of <state root>/claude-pool.json.
  "claude-pool": { by: "server/claude-pool/agent.ts#claudePoolInForce", read: () => claudePoolInForce() as unknown as InForceOf<"accounts.pool-keeper" | "accounts.pool-order" | "accounts.pool-logins"> },
  // The Models policy: model-policy.json's four lists (model-policy.json's legacy fallback while it is missing).
  "model-policy": { by: "server/model-policy.ts#modelPolicyInForce", read: () => modelPolicyInForce() },
  // The user's instructions per model: model-instructions.json's texts (a missing or damaged file holds none).
  "model-instructions": { by: "server/model-instructions.ts#modelInstructionsInForce", read: () => modelInstructionsInForce() },
  // An MCP server's saved secret: one value of one row, by the row's owner, server and name (a probe's here).
  "mcp-secrets": { by: "server/mcp/saved-values.ts#mcpSecretInForce", read: () => mcpSecretInForce({ kind: "computer" }, "read-point-probe", "VALUE", {}) },
  // The Overseer's settings: each of overseer.json's eighteen settings (a missing or malformed file holds every default).
  overseer: { by: "server/overseer-store.ts#overseerInForce", read: () => overseerInForce() },
  // The Overseer's standing notes: the whole file's text (a missing file is none).
  "overseer-notes": { by: "server/overseer-store.ts#overseerNotesInForce", read: () => overseerNotesInForce() },
  // Phone notifications' settings: each of push.json's settings (a missing or malformed file holds every default).
  push: { by: "server/push-store.ts#pushInForce", read: () => pushInForce() },
  // The Models "At once" limits: the provider-limits extension's gate read point over its file (missing/malformed: the defaults).
  "provider-limits": { by: "pi-config/extensions/provider-limits/gate.ts#providerLimitsInForce", read: () => providerLimitsInForce() as unknown as InForceOf<"models.request-limits"> },
  // The Summary line: the topic-outline extension's own read point over its file (a missing or malformed file holds the defaults).
  "topic-outline": { by: "pi-config/extensions/topic-outline/config.ts#lineModelsInForce", read: () => lineModelsInForce() },
  // Session titles' settings: each of session-titles-settings.json's five settings (a missing or malformed file holds every default).
  "session-titles": { by: "server/session-titles-settings.ts#sessionTitleInForce", read: () => sessionTitleInForce() },
  // Settings → Memory's file: the summarizer primary/fallback, both summary sizes and the new-chats type, read afresh.
  memory: { by: "server/memory/settings.ts#memoryInForce", read: () => memoryInForce() },
  // Settings → Keyboard's sets: keyboard-sets.json's sets with Sova's defaults frozen in (a newer or damaged file holds the defaults).
  "keyboard-sets": { by: "server/keybindings.ts#keyboardSetsInForce", read: () => keyboardSetsInForce() },
};

/** Settings of a registered store its read point doesn't answer yet, each with why. */
export const PENDING_SETTINGS: Partial<Record<SettingId, string>> = {};

/** Why a store that keeps settings has no read point yet: the stores move to one in turn (the settings rebuild's plan). */
const NOT_MOVED = "not moved to one read point yet: its rows still read through settings-readers.test.ts's READERS";
export const PENDING_STORES: Partial<Record<StoreId, string>> = {
  ...Object.fromEntries(
  (
    [
      "browser-recent-count",
      "browser-compress-work", "browser-show-summaries", "browser-row-hover-card", "browser-keyboard-set",
    ] as StoreId[]
  ).map((s) => [s, NOT_MOVED]),
  ),
};
