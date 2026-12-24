/**
 * What a chat draws that the drawing module leaves out, and why (§app.extensions/drawings): each needs its chat or
 * Sova's server. Every kind in src/vis/registry.ts is drawn. Named in a `vis` fence, one of these shows as its source
 * with its reason. Pure, so tests read it without a browser.
 */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  tour: "a tour plays from its chat, so it isn't drawn on an extension's page",
  lookbook: "a lookbook's designs live in their chat, so they aren't drawn on an extension's page",
};
/** A project's or an extension's own kind, `<owner>.<name>`: its view comes from the chat's snapshot. */
const OWN_KIND = "a project's or an extension's own drawing is drawn only in a chat";

export const leftOut = (word: string): string | null => (Object.hasOwn(LEFT_OUT, word) ? LEFT_OUT[word]! : word.includes(".") ? OWN_KIND : null);
