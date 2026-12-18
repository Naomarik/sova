/**
 * The buttons of today's Settings that do something ("saves: action" in the parity inventory) and sit as a part of a
 * SETTING (`<id>#<part>`, shared/settings/parity.json), not as an action of their own: Save Secret, Clear Override,
 * Use This Model. Each one's route is its setting's to prove, so its binding names it (server/settings-proof: a
 * binding's `parts`); ACTION_PARTS lists them. A button that only changes the page (Show, Cancel, a filter, a form's
 * draft the footer then saves) is on LOCAL_PARTS instead, each reviewed against the code with why.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { declOf, isSetting } from "./index";

interface Item {
  kind: string;
  text: string;
  to: string | null;
}
const items = (JSON.parse(readFileSync(join(import.meta.dirname, "parity.json"), "utf8")) as { items: Record<string, Item> }).items;

/** Reviewed: buttons on a setting's part that change only the page, by item id. */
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
};

/** Whether an item is a button that does something, mapped to a part of a declared setting. */
export const isActionPart = (item: Item | undefined): boolean => {
  if (!item || item.kind !== "button" || !/saves: action; kept: /.test(item.text) || !item.to?.includes("#") || /^(frame|way|retired):/.test(item.to)) return false;
  const d = declOf(item.to.split("#")[0]!);
  return !!d && isSetting(d);
};

/** Each setting part a button that does something holds ("<id>#<part>"), but those reviewed as local. */
export const ACTION_PARTS: readonly string[] = [
  ...new Set(
    Object.entries(items)
      .filter(([id, i]) => isActionPart(i) && !LOCAL_PARTS[id])
      .map(([, i]) => i.to!),
  ),
];
