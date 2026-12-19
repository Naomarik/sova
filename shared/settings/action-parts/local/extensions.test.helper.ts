// Reviewed: buttons on this screen's settings' or actions' parts that change only the page, by item id.
export const LOCAL_PARTS: Readonly<Record<string, string>> = {
  "EXT-062": "src/components/ExtensionsSettings.tsx: View Log shows the program's log lines, a read",
  "EXT-065": "src/components/ExtensionsSettings.tsx: Restart Sova or Open Updates opens General at Server (a way in); the restart is General's Restart Sova",
  "EXT-009": "src/components/ExtensionsSettings.tsx: Add Extension opens the folder picker; Review and Add install",
  "EXT-015": "src/components/FolderPicker.tsx: the picker's recent folders and breadcrumbs browse folders, a read",
  "EXT-017": "src/components/ExtensionsSettings.tsx: Choose Another Folder reopens the picker",
  "EXT-020": "src/components/ExtensionsSettings.tsx: Cancel closes the add dialog; nothing is installed",
  "EXT-021": "src/components/ExtensionsSettings.tsx: Review opens the approval; its Add installs",
  "EXT-043": "src/components/ExtensionsSettings.tsx: Cancel closes the approval; nothing is approved",
  "EXT-059": "src/components/ExtensionsSettings.tsx: Review opens the approval; its Approve approves",
  "EXT-071": "src/components/ExtensionsSettings.tsx: Keep declines the removal's question; the confirmation's proof declines it",
};
