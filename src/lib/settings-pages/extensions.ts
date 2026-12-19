import type { Page } from "../../../shared/settings-kit";

/**
 * Settings → Extensions' page (shared/settings-kit/page.ts), as its brief places the 71 inventory items
 * (settings-parallel/briefs/extensions.md): the inline add flow above the list, the installed extension cards with
 * the count line (addition J-121), the On Other Computers list, and the empty state. The screen has three sections
 * whose addresses are append-only: add-extension, installed, other-computers.
 *
 * Every setting is a composite drawn by the screen's own editors (gate G3): "Turn on {title}" is a part of
 * extensions.installed, "Let {title} link computers without asking" a part of extensions.link-trust. The add flow and
 * the review panel sit over the screen's actions (extensions.add, extensions.approve, extensions.choose-folder,
 * extensions.program, extensions.remove), drawn by the screen's own views under their part marks. The when-line prints
 * nothing for now (ruling 8); "Installed extensions" and "On Other Computers" keep today's words (ruling 2).
 */
export const PAGE = {
  screen: "extensions",
  intro: "On this computer, for every project and chat. Install only what you trust.",
  sections: [
    {
      id: "add-extension",
      items: [
        // The review panel's primary buttons are drawn inside the add view; the page's button items place their
        // declarations in this section for the find box (the screen binds them hidden, so no second button draws).
        { button: "extensions.add" },
        { button: "extensions.approve" },
        {
          view: "add",
          parts: [
            "extensions.add#start",
            "extensions.add#confirm",
            "extensions.add#folder",
            "extensions.add#folder-keys",
            "extensions.add#folder-loading",
            "extensions.add#folder-nav",
            "extensions.add#folder-nav-keys",
            "extensions.add#another-folder",
            "extensions.add#found",
            "extensions.add#not-usable",
            "extensions.add#cancel",
            "extensions.add#review",
            "extensions.add#review-failed",
            "extensions.approve#confirm",
            "extensions.approve#changed",
            "extensions.approve#review-keys",
            "extensions.approve#description",
            "extensions.approve#folder",
            "extensions.approve#runs",
            "extensions.approve#page",
            "extensions.approve#key",
            "extensions.approve#cards",
            "extensions.approve#drawings",
            "extensions.approve#commands",
            "extensions.approve#overseer",
            "extensions.approve#places",
            "extensions.approve#chats",
            "extensions.approve#records",
            "extensions.approve#rules",
            "extensions.approve#left-out",
            "extensions.approve#no-service-manager",
            "extensions.approve#failed",
            "extensions.approve#cancel",
            "extensions.choose-folder#confirm",
          ],
        },
      ],
    },
    {
      id: "installed",
      title: "Installed extensions",
      items: [
        {
          view: "installed-top",
          parts: ["extensions.installed#when-it-applies", "extensions.installed#other-computer", "frame:extensions#empty"],
        },
        { editor: "installed", settings: ["extensions.installed", "extensions.link-trust"], actions: ["extensions.choose-folder", "extensions.program", "extensions.remove"] },
      ],
    },
    {
      id: "other-computers",
      items: [{ view: "other-computers", parts: ["extensions.installed#other-computers"] }],
    },
  ],
} as const satisfies Page<"extensions">;
