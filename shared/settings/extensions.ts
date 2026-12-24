/**
 * Settings → Extensions: what is installed on this computer, for every project and chat.
 * - The manifest (Sova's extensions.json, `extensions`): each installed extension's entry, and whether it is on
 *   (an entry's `off`). Turning one on or off reaches its page, chips, commands and key at once, and new chats'
 *   cards; open chats keep the cards they started with. Each host keeps its own: the mesh only lists a peer's.
 * - Link trust (extension-link-trust.json): which extensions may add and widen links to other computers with no
 *   dialog, each trust tied to the approval it was given under (approving again turns it off).
 * - Edits (extension-edits.json): which extensions you don't let refuse an agent's edit; letting them is part of approving
 *   one that asks to.
 * - Development mode (extension-dev.json): the extensions whose folder's edits go live without a review, until it is
 *   turned off. While it is on, link trust is off.
 * - Approvals, keys and programs are the loader's own records, changed by the buttons below.
 */
import { action, screen, setting } from "./decl-runtime";

export const EXTENSIONS = screen("extensions", {
  "extensions.installed": setting<unknown[]>({
    id: "extensions.installed",
    kind: "composite",
    label: "Turn on",
    words: ["installed extensions", "extension", "on", "off", "Not Usable", "Waiting for You", "Changed", "Running", "Stopped"],
    // None installed. A manifest that can't be read lists none too.
    default: [],
    ownerParse: true,
    store: "extensions",
    key: "extensions",
    save: "immediate",
    followers: [
      { context: "new-chats", when: "next-new-chat", note: "the cards a chat started after can use; an open chat keeps the ones it started with", by: ["server/transcript-cards.ts"] },
      { context: "open-chats", when: "next-page-read", note: "an earlier card of an extension that's off says it's turned off, and of one that's gone that it's no longer installed: the server answers so at once, an open chat page shows it when it next re-reads its cards (every 20 s while it has any)", by: ["server/transcript-cards-routes.ts"] },
      {
        context: "extensions",
        when: "at-once",
        note: "its page, chips and commands, its key, the calls it makes back, and whether it is asked before an agent's edit and about a finished branch",
        by: ["server/app.ts", "server/extension-keys.ts", "server/commands-routes.ts", "server/extension-sender.ts", "server/extension-description.ts", "server/extension-read-again.ts", "server/edit-ask-live.ts", "server/ready-ask-live.ts", "server/extension-edits.ts"],
      },
      {
        context: "extensions",
        when: "next-request",
        note: "who started a chat and who typed each message: recorded while an active extension's offers name senders, asked of the cached active list on the hot path (never a file read), and the memo follows every whole read of the active list: the key sync reads it whole every 3 s (server/extension-keys.ts SYNC_MS = 3000) while anything is installed or a key is held, at once when an approval moves what is active, and at once when the manifest file changes while idle (nothing installed, no key held); off when nothing is installed",
        by: ["server/session-senders.ts"],
      },
      {
        context: "open-chats",
        when: "at-once",
        note: "the minor modes it brings: every call of their tools, commands and hooks asks the list, in chats and running helpers; their instructions and the tools a chat offers follow from its next turn; each call also asks whether the extension has a program its tool can be given the address of",
        by: ["server/modes/extension-modes.ts", "server/modes/tool-launch.ts"],
      },
      { context: "extensions", when: "at-once", note: "its running check chats stop when it is turned off or removed: the check chats' own watch looks every second while one runs", by: ["server/check-chats-routes.ts"] },
      { context: "overseer", when: "at-once", note: "the extension commands the Overseer may call", by: ["server/overseer-ext-tools.ts", "server/overseer.ts"] },
      {
        context: "mesh",
        when: "at-once",
        note: "linked computers list this computer's extensions (never run them); a link trust holds only while the extension is on as approved",
        by: ["server/sync/extensions.ts", "server/sync/index.ts", "server/mesh/index.ts", "server/extension-link-trust.ts"],
      },
    ],
  }),
  "extensions.link-trust": setting<Record<string, unknown>>({
    id: "extensions.link-trust",
    kind: "composite",
    label: "Let it link computers without asking",
    words: ["link computers", "without asking", "mesh", "full access"],
    // No extension is trusted; one that can't be read trusts none.
    default: {},
    ownerParse: true,
    store: "extension-link-trust",
    key: "trusted",
    save: "immediate",
    followers: [{ context: "mesh", when: "next-proposal", note: "a trusted extension's proposal to add or widen a link needs no dialog; one already waiting keeps its dialog", by: ["server/mesh/index.ts"] }],
  }),
  "extensions.edits": setting<Record<string, unknown>>({
    id: "extensions.edits",
    kind: "composite",
    label: "Let it refuse edits",
    words: ["refuse edits", "agent's edit", "Allow Once", "Refused by"],
    // The extensions switched off; none is: one you approved that asks to refuse edits may.
    default: {},
    ownerParse: true,
    store: "extension-edits",
    key: "off",
    save: "immediate",
    followers: [
      { context: "open-chats", when: "at-once", note: "whether that extension is asked before an agent's edit in any chat, helper or team member; a refusal already in a chat stays", by: ["server/edit-ask-live.ts"] },
    ],
  }),
  "extensions.dev-mode": setting<Record<string, unknown>>({
    id: "extensions.dev-mode",
    kind: "composite",
    label: "Development mode",
    words: ["development", "developer", "edit", "reload", "without approval", "live"],
    // No extension is in it; a file that can't be read has none in it.
    default: {},
    ownerParse: true,
    store: "extension-dev",
    key: "dev",
    save: "immediate",
    followers: [
      {
        context: "extensions",
        when: "at-once",
        note: "an edit to its folder is accepted without a review, new requests included; its program runs the edit only from the next reload, and a tool, command or hook of a mode you had approved waits the moment the edit takes to be accepted",
        by: ["server/extension-loader.ts", "server/modes/extension-modes.ts"],
      },
      { context: "open-chats", when: "next-message", note: "a chat working in its folder has the extension_dev tool, to reload it and read its state and log; without one in the mode no chat has it", by: ["server/extension-dev-tool.ts"] },
      { context: "mesh", when: "at-once", note: "it can't be let to link computers without asking meanwhile", by: ["server/extension-link-trust.ts"] },
    ],
  }),
  "extensions.add": action({
    id: "extensions.add",
    label: "Install and Turn On",
    words: ["Add Extension", "Choose the extension's folder", "Review", "Found an extension"],
    confirm: "Add {title}?",
    confirmBy: { module: "shared/extension-questions.ts", name: "reviewTitle" },
    store: "extensions",
    effects: [{ context: "extensions", when: "at-once", note: "the extension is installed, approved and on: its page, commands, key and program", by: ["server/extension-loader.ts", "server/extension-routes.ts"] }],
  }),
  "extensions.approve": action({
    id: "extensions.approve",
    label: "Approve",
    words: ["Review", "changed", "needs your approval again"],
    confirm: "Approve {title}?",
    confirmBy: { module: "shared/extension-questions.ts", name: "reviewTitle" },
    store: "extensions",
    effects: [{ context: "extensions", when: "at-once", note: "the version reviewed goes live; a link trust given before is turned off", by: ["server/extension-loader.ts"] }],
  }),
  "extensions.choose-folder": action({
    id: "extensions.choose-folder",
    label: "Choose Folder",
    words: ["Folder Not Found", "Use this folder"],
    confirm: "Use this folder for {title}?",
    confirmBy: { module: "shared/extension-questions.ts", name: "reviewTitle" },
    store: "extensions",
    effects: [{ context: "extensions", when: "at-once", note: "the extension runs from the new folder, approved as reviewed", by: ["server/extension-loader.ts"] }],
  }),
  "extensions.program": action({
    id: "extensions.program",
    label: "Start",
    words: ["Restart Program", "program", "Stopped", "Running"],
    effects: [{ context: "extensions", when: "at-once", note: "starts or restarts its program, only while it is what you approved; in development mode the files as they are", by: ["server/extension-loader.ts"] }],
  }),
  "extensions.remove": action({
    id: "extensions.remove",
    label: "Remove",
    words: ["Keep", "Also delete its data"],
    confirm: "Remove {title}? Its program stops and its key stops working. Old cards say it's no longer installed. Your folder stays.",
    confirmBy: { module: "shared/extension-questions.ts", name: "removeQuestion" },
    confirmOptions: [{ key: "delete-data", label: "Also delete its data" }],
    store: "extensions",
    effects: [
      { context: "extensions", when: "at-once", note: "its program stops, its key stops working, its approval and link trust go; its data too when asked", by: ["server/extension-loader.ts"] },
      { context: "open-chats", when: "next-page-read", note: "its old cards say it's no longer installed: the server answers so at once, an open chat page shows it when it next re-reads its cards (every 20 s while it has any)", by: ["server/transcript-cards-routes.ts"] },
    ],
  }),
});
