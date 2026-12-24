/**
 * The id of an extension's tab, in New Session's strip and in the session pane's: `ext:<extension id>`. No built-in
 * tab's id has a colon, so an extension can never take one, whatever it is called. No imports: the page's first load
 * holds it (lib/pane-tabs).
 */
export type ExtTabId = `ext:${string}`;
export const extTabId = (extension: string): ExtTabId => `ext:${extension}`;
export const isExtTabId = (id: string): id is ExtTabId => id.startsWith("ext:");
/** The extension a tab id names. */
export const extOfTabId = (id: ExtTabId): string => id.slice("ext:".length);
