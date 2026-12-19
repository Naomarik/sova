/**
 * The page's own extension list: this tab's changes refresh it at once, any other page within its poll. Its own module,
 * so the app (which sets the refresh) never loads Settings → Extensions' words (extensions-settings.ts re-exports it).
 */
let refreshList: () => void = () => {};
export const setExtensionListRefresh = (fn: () => void): void => {
  refreshList = fn;
};
export const extensionListChanged = (): void => refreshList();
