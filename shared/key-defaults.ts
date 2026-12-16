/**
 * Sova's default keys: the one place a default is written. Each rebindable row of the key table (src/commands/keys.ts)
 * reads its `defaultChord` here, and the server freezes these into every keyboard set (shared/keyboard-sets.ts
 * `defaults`), so changing one moves nobody's keys: it is what a new set starts with, what Reset puts back, and what an
 * action new to a set takes when its key is free there.
 *
 * One entry per id in src/commands/key-ids.json's `ids`, null for an action with no default key
 * (src/commands/key-ids.test.ts holds the three together; keys.test.ts, that no two defaults clash on either system).
 * Chords are src/lib/key-bindings' grammar, in canonical form.
 *
 * DOM-free and dependency-free: the server and the page both read it.
 */

/**
 * A default key: one chord everywhere, null for none, or one on a Mac and another on every other system (Windows, Linux,
 * the rest). A frozen default can have no key on one of them: an action that arrived when its key was taken there.
 */
export type DefaultChord = string | null | { mac: string | null; other: string | null };

export const KEY_DEFAULTS: Readonly<Record<string, DefaultChord>> = {
  "palette.open": "Mod+K",
  "overseer.open": "Alt+O",
  "settings.open": "Alt+,",
  "session.new": "Alt+N",
  "session.next": "Alt+ArrowDown",
  "session.prev": "Alt+ArrowUp",
  "session.next-quick": null,
  "session.prev-quick": null,
  "go.settings": "Alt+G s",
  "go.projects": "Alt+G p",
  "go.overseer": "Alt+G o",
  "go.usage": "Alt+G u",
  "go.agents": "Alt+G a",
  "nav.back": null,
  "nav.forward": null,
  "go.overview": null,
  "go.orgs": null,
  "go.shares": null,
  "go.mesh": null,
  "sidebar.toggle": "Mod+B",
  "sidebar.search": "/",
  "shortcuts.open": "?",
  "model.picker": "Mod+P",
  "chat.changes": "Alt+M",
  "chat.worktrees": "Alt+W",
  "session.archive": null,
  "session.rename": null,
  "chat.focus": null,
  "chat.hide-tools": null,
  "chat.hide-thinking": null,
  "chat.copy-reply": null,
  "chat.project": null,
  "chat.attach": null,
  "chat.playbooks": null,
  // Alt+D is the address bar in Windows and Linux browsers; Linux's Alt+1–8 switch tabs.
  "details.toggle": { mac: "Alt+D", other: "Alt+Shift+D" },
  "details.tab1": { mac: "Alt+1", other: "Alt+Shift+1" },
  "details.tab2": { mac: "Alt+2", other: "Alt+Shift+2" },
  "details.tab3": { mac: "Alt+3", other: "Alt+Shift+3" },
  "details.tab4": { mac: "Alt+4", other: "Alt+Shift+4" },
  "details.tab5": { mac: "Alt+5", other: "Alt+Shift+5" },
  "details.tab6": { mac: "Alt+6", other: "Alt+Shift+6" },
  "details.tab7": { mac: "Alt+7", other: "Alt+Shift+7" },
  "details.tab8": { mac: "Alt+8", other: "Alt+Shift+8" },
  "settings-tab.general": null,
  "settings-tab.models": null,
  "settings-tab.accounts": null,
  "settings-tab.mcp-servers": null,
  "settings-tab.search": null,
  "settings-tab.extensions": null,
  "settings-tab.alignment": null,
  "settings-tab.profiles": null,
  "settings-tab.overseer": null,
  "settings-tab.notifications": null,
  "settings-tab.decisions": null,
  "settings-tab.summaries": null,
  "settings-tab.memory": null,
  "settings-tab.organizations": null,
  "settings-tab.merge-queue": null,
  "settings-tab.themes": null,
  "settings-tab.keyboard": null,
  "settings-tab.mesh": null,
  "settings-tab.public-links": null,
  "settings-tab.outreach": null,
  "settings-tab.voice": null,
  "settings-tab.experimental": null,
};
