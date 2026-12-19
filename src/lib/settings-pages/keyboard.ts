import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Keyboard's page (shared/settings-kit/page.ts; tab id `keyboard`), as its brief places the 42 inventory
 * items (settings-parallel/briefs/keyboard.md): Keyboard set, Find an action, Reset all keys — the 22nd screen, in
 * Personal settings after Themes, with J's look (no J panel: plan f3). Everything saves at once; there is no footer
 * form. The pick (`keyboard.set`) is a bespoke editor (a kit Select over the field binding until Kit 142's
 * runtime-choice select row); the key rows (`keyboard.sets`) are a bespoke G3 editor over one `form.part` per action;
 * the set actions and notices, and Reset all keys with its confirm and Undo, are the screen's views. Labels, choices
 * and stores are the declarations'; hints, notices, prompts and confirm sentences are today's wording
 * (src/components/KeyboardSettings.tsx and src/lib/keyboard-edits.ts).
 *
 * Known gaps, tied to Kit 142: the runtime-choice select row (KEY-003), keyboard.sets#no-key and
 * keyboard.reset-all#undo parts, templated part labels for Reset / Take It From, the judged key confirm raised by
 * KeyRecorderRow, and a focusable disabled ButtonRow for Delete Set's last-set state. When-lines print nothing (ruling 8).
 */
export const PAGE = {
  screen: "keyboard",
  intro:
    "Your keys for Sova's actions. Click a key to change it. Esc, Tab and the arrows in dialogs and lists stay as they are. Alt keys go by where the key sits on a US keyboard, so on another layout the letter on the key can differ.",
  sections: [
    {
      id: "keyboard-set",
      title: "Keyboard set",
      items: [
        { editor: "keyboard-set", settings: ["keyboard.set"] },
        {
          view: "set-notices",
          parts: [
            "keyboard.sets#newer",
            "keyboard.sets#damaged",
            "keyboard.sets#stale",
            "keyboard.sets#dismiss-notice",
            "keyboard.dismiss-moved#notice",
            "keyboard.sets#show-moved",
            "keyboard.sets#show-all",
          ],
          actions: ["keyboard.dismiss-moved"],
        },
        {
          view: "set-actions",
          parts: [
            "keyboard.new-set#start",
            "keyboard.rename-set#cluster",
            "keyboard.delete-set#confirm",
            "keyboard.new-set#form",
            "keyboard.new-set#input",
            "keyboard.new-set#cancel",
            "keyboard.sets#failed",
          ],
          actions: ["keyboard.new-set", "keyboard.rename-set", "keyboard.delete-set"],
        },
      ],
    },
    {
      id: "find-action",
      title: "Find an action",
      items: [{ editor: "key-rows", settings: ["keyboard.sets"] }],
    },
    {
      id: "reset-all-keys",
      title: "Reset all keys",
      items: [{ view: "reset-all", parts: ["keyboard.reset-all#foot", "keyboard.reset-all#confirm", "keyboard.reset-all#undo"], actions: ["keyboard.reset-all"] }],
    },
  ],
} as const satisfies Page<"keyboard">;
