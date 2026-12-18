/**
 * The buttons of today's Settings that do something ("saves: action" in the parity inventory) and sit as a part of a
 * SETTING (`<id>#<part>`, shared/settings/parity.json), not as an action of their own: Save Secret, Clear Override,
 * Use This Model. Each one's route is its setting's to prove, so its binding names it (server/settings-proof: a
 * binding's `parts`); ACTION_PARTS lists them. The same holds for a button that is a step of an action (Resume Move,
 * Cancel Download, Open a PR): PARTS_OF_ACTIONS lists those, for the action's binding to name. A button that only changes the page (Show, Cancel, a filter, a form's
 * draft the footer then saves) is on LOCAL_PARTS instead, each reviewed against the code with why.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { declOf, isAction, isSetting } from "./index";

interface Item {
  kind: string;
  text: string;
  to: string | null;
}
const items = (JSON.parse(readFileSync(join(import.meta.dirname, "parity.json"), "utf8")) as { items: Record<string, Item> }).items;

/** Reviewed: buttons on a setting's or an action's part that change only the page, by item id. */
export const LOCAL_PARTS: Readonly<Record<string, string>> = {
  "ACC-065": "src/components/ProviderKeys.tsx: Show reveals the typed key in its own box for 30 seconds; nothing is sent",
  "MCP-002": "src/components/McpSettings.tsx: Add Server opens the add dialog; its Save is the setting's own save",
  "MCP-021": "src/components/McpAddServer.tsx: Cancel closes the add dialog; nothing is sent",
  "MCP-024": "src/components/McpAddServer.tsx: Close dismisses the result row",
  "MCP-025": "src/components/McpServerRow.tsx: the row's name expands its details",
  "MCP-051": "src/components/McpServerRow.tsx: Edit opens the edit form; its Save is the setting's own save",
  "MCP-059": "src/components/McpServerRow.tsx: Replace opens a blank field; Save Secret sends it",
  "MCP-063": "src/components/McpServerRow.tsx: Cancel closes the replacement field; nothing is sent",
  "EXT-062": "src/components/ExtensionsSettings.tsx: View Log shows the program's log lines, a read",
  "EXT-065": "src/components/ExtensionsSettings.tsx: Restart Sova or Open Updates opens General at Server (a way in); the restart is General's Restart Sova",
  "MQ-021": "src/components/settings/QueueSwitch.tsx: Cancel declines the switch's question; the confirmation's proof declines it",
  "MQ-042": "src/components/settings/MergeQueueLandHow.tsx: Cancel drops the choice held on the page; nothing is sent",
  "MQ-059": "src/components/settings/MergeQueueScan.tsx: Cancel drops the scan choice held on the page; nothing is sent",
  "MQ-068": "src/components/settings/MergeQueueSettings.tsx: Show More and Show Fewer fold the checks list",
  "KEY-009": "src/components/KeyboardSettings.tsx: Dismiss clears the page's notice",
  "KEY-013": "src/components/KeyboardSettings.tsx: Show Them filters the list to the changed defaults",
  "KEY-014": "src/components/KeyboardSettings.tsx: Show All Keys clears the filter",
  "PUB-090": "src/components/PublicLinksSettings.tsx: Copy Step copies a step's text",
  "OUT-012": "src/components/OutreachSettings.tsx: Manage shows a saved sender without making it the default",
  "OUT-013": "src/components/OutreachSettings.tsx: Remove Number drops a number not yet saved from the form",
  "OUT-017": "src/components/OutreachSettings.tsx: Add a Number shows the add form",
  "OUT-021": "src/components/OutreachSettings.tsx: Add Number puts the number in the form's draft; Save Changes saves it (the setting's save)",
  "OUT-022": "src/components/OutreachSettings.tsx: Cancel leaves the add form",
  "OUT-029": "src/components/OutreachSettings.tsx: Remove Number takes the number out of the form's draft; Save Changes saves it (the setting's save)",
  "VOI-075": "src/components/VoiceCalibration.tsx: Done dismisses an unchanged result",
  "VOI-077": "src/components/VoiceCalibration.tsx: a score row opens its clips' comparison, a read",
  // Parts of a button's own steps (an action's part): opening, closing, declining its question, copying, a read.
  "GEN-013": "src/components/ChatsFolderSetting.tsx: Change… opens the folder picker; Move Chats starts the move",
  "GEN-021": "src/components/ChatsFolderSetting.tsx: Choose Another Folder reopens the picker",
  "GEN-041": "src/components/ServerSettings.tsx: Cancel declines the restart's question; the confirmation's proof declines it",
  "GEN-079": "src/components/ChatsFolderSetting.tsx: Cancel closes the move dialog before it starts, or its result after",
  "MOD-024": "src/components/FireworksModels.tsx: Add a key in Accounts opens Accounts on Fireworks (a way in)",
  "MOD-026": "src/components/FireworksModels.tsx: Try Again, shown when Fireworks' last check couldn't be loaded, loads it again (src/lib/fireworks-status.ts refresh: GET /api/settings/models/check/fireworks), a read; Check Now runs the check",
  "MCP-055": "src/components/McpServerRow.tsx: Keep declines the removal's question; the confirmation's proof declines it",
  "EXT-009": "src/components/ExtensionsSettings.tsx: Add Extension opens the folder picker; Review and Add install",
  "EXT-015": "src/components/FolderPicker.tsx: the picker's recent folders and breadcrumbs browse folders, a read",
  "EXT-017": "src/components/ExtensionsSettings.tsx: Choose Another Folder reopens the picker",
  "EXT-020": "src/components/ExtensionsSettings.tsx: Cancel closes the add dialog; nothing is installed",
  "EXT-021": "src/components/ExtensionsSettings.tsx: Review opens the approval; its Add installs",
  "EXT-043": "src/components/ExtensionsSettings.tsx: Cancel closes the approval; nothing is approved",
  "EXT-059": "src/components/ExtensionsSettings.tsx: Review opens the approval; its Approve approves",
  "EXT-071": "src/components/ExtensionsSettings.tsx: Keep declines the removal's question; the confirmation's proof declines it",
  "MQ-004": "src/components/settings/MergeQueueSettings.tsx: Keep Editing stays on the project with its edits held on the page",
  "MQ-005": "src/components/settings/MergeQueueSettings.tsx: Discard and Switch drops the edits held on the page and shows another project",
  "MQ-093": "src/components/settings/MergeQueueSettings.tsx: Discard Changes drops the project edits held on the page",
  "MQ-096": "src/components/settings/MergeQueueSettings.tsx: Cancel returns to the edits; nothing is sent",
  "MQ-103": "src/components/settings/MergeQueueSettings.tsx: the PR or MR link opens the address the save answered with",
  "KEY-016": "src/components/KeyboardSettings.tsx: New Set opens the name field; Create Set makes the set",
  "KEY-021": "src/components/KeyboardSettings.tsx: Cancel closes the name field; nothing is saved",
  "PUB-061": "src/components/OpensAt.tsx: Copy Command copies the install command",
  "OUT-050": "src/components/OutreachSettings.tsx: Cancel declines the blocked reconnect's question",
  "OUT-057": "src/components/SenderLink.tsx: Use a Pairing Code Instead shows the phone number form",
  "OUT-061": "src/components/SenderLink.tsx: Cancel goes back to the QR code",
  "OUT-070": "src/components/SenderLink.tsx: Unlink This Number opens the warning; its Unlink unlinks",
  "OUT-074": "src/components/SenderLink.tsx: Cancel declines the unlink; nothing is sent",
  "VOI-011": "src/components/VoiceSetup.tsx: Show Log and Hide Log fold the setup log",
  "VOI-015": "src/components/VoiceSetup.tsx: Copy Command copies the packages' command",
  "VOI-029": "src/components/VoiceSetup.tsx: Uninstall Voice opens the question; its Uninstall uninstalls",
  "VOI-062": "src/components/VoiceCalibration.tsx: Next Sentence shows the next sentence to read",
  "VOI-064": "src/components/VoiceCalibration.tsx: Skip Sentence moves past a sentence with no clip",
  "VOI-065": "src/components/VoiceCalibration.tsx: Cancel Calibration leaves the recording steps; clips already kept stay",
};

/** Whether an item is a button that does something, mapped to a part of a declared setting. */
export const isActionPart = (item: Item | undefined): boolean => {
  if (!item || item.kind !== "button" || !/saves: action; kept: /.test(item.text) || !item.to?.includes("#") || /^(frame|way|retired):/.test(item.to)) return false;
  const d = declOf(item.to.split("#")[0]!);
  return !!d && isSetting(d);
};

/** Whether an item is a button that does something, mapped to a part of a declared action (one of its steps). */
export const isPartOfAction = (item: Item | undefined): boolean => {
  if (!item || item.kind !== "button" || !/saves: action; kept: /.test(item.text) || !item.to?.includes("#") || /^(frame|way|retired):/.test(item.to)) return false;
  const d = declOf(item.to.split("#")[0]!);
  return !!d && isAction(d);
};

/** Each action part a button that does something holds ("<id>#<part>"), but those reviewed as local. */
export const PARTS_OF_ACTIONS: readonly string[] = [
  ...new Set(
    Object.entries(items)
      .filter(([id, i]) => isPartOfAction(i) && !LOCAL_PARTS[id])
      .map(([, i]) => i.to!),
  ),
];

/** Each setting part a button that does something holds ("<id>#<part>"), but those reviewed as local. */
export const ACTION_PARTS: readonly string[] = [
  ...new Set(
    Object.entries(items)
      .filter(([id, i]) => isActionPart(i) && !LOCAL_PARTS[id])
      .map(([, i]) => i.to!),
  ),
];
