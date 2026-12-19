/**
 * The settings a screen draws before its form exists (Kit's FORM_TO_COME, re-exported by src/lib/settings-forms/index.ts
 * from here, the one source), in a module with no form behind it: the find index and a section link read it, and
 * reaching Kit's forms index would put every screen's form in the index's chunk.
 */
export const FORM_TO_COME: Readonly<Record<string, string>> = {
  "profiles.helpers": "Profiles' editor, placed for the spec address; its form comes with the Profiles screen (G3)",
};
