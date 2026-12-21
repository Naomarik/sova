/** Which lazy Accounts modules have been evaluated in this process (test hook for the user-action imports). */
const loaded = new Set<string>();
export const noteLoaded = (name: string): void => {
  loaded.add(name);
};
export const loadedNames = (): string[] => [...loaded];
