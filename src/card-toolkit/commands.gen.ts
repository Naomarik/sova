// Generated from shared/commands-catalog.ts by scripts/card-toolkit-types.mjs: never edit by hand.
// shared/card-toolkit-types.test.ts fails when this file and the catalogue drift.

/** Every Sova command a card view can run, by its catalogue id: each, reads included, once the card's owner is trusted. */
export type CommandId =
  | "session.list"
  | "session.get"
  | "session.read"
  | "session.senders.get"
  | "session.create"
  | "session.scratch.create"
  | "session.scratch.delete"
  | "session.scratch.delete-all"
  | "session.title.set"
  | "session.title.reset"
  | "session.tags.set"
  | "session.labels.set"
  | "session.labels.get"
  | "session.archive"
  | "session.unarchive"
  | "session.configure"
  | "session.mode.get"
  | "session.mode.set"
  | "session.profile.switch"
  | "session.profile.switch.cancel"
  | "session.send"
  | "session.fork"
  | "session.draft.get"
  | "session.shell.output"
  | "session.draft.set"
  | "session.sandbox.set"
  | "session.tools.get"
  | "session.time-spent"
  | "session.align.triage"
  | "session.workers.checks"
  | "session.context"
  | "session.context.file"
  | "session.file"
  | "session.folder-approvals.get"
  | "session.folder-approvals.set"
  | "session.approval.set"
  | "session.context.view"
  | "session.group.list"
  | "session.group.create"
  | "session.group.rename"
  | "session.group.delete"
  | "session.group.assign"
  | "session.group.send"
  | "session.insights"
  | "worker.resume"
  | "session.offers.get"
  | "session.offers.show"
  | "session.offers.choose"
  | "session.offers.snooze"
  | "session.offers.unsnooze"
  | "session.card.post"
  | "session.card.get"
  | "session.merge-cards"
  | "session.card.answer"
  | "session.cleanup"
  | "session.title.auto"
  | "session.title.shorten"
  | "session.worktree.summary"
  | "session.worktree.status"
  | "session.worktree.retirement"
  | "session.worktree.remove"
  | "session.worktree.restore"
  | "session.worktree.mark"
  | "session.diff.summary"
  | "session.job.list"
  | "session.job.stop"
  | "session.pairs.list"
  | "session.pairs.unpair"
  | "session.pairs.resume"
  | "project.verb.create"
  | "project.verb.up"
  | "project.verb.down"
  | "project.verb.apply"
  | "project.verb.status"
  | "project.verb.logs"
  | "project.verb.reset"
  | "project.verb.teardown"
  | "project.verb.doctor"
  | "project.verb.conform"
  | "project.verb.test"
  | "project.verb.share"
  | "project.verb.revoke"
  | "project.verb.deploy.check"
  | "project.verb.deploy.plan"
  | "project.verb.deploy.run"
  | "project.verb.deploy.status"
  | "project.verb.deploy.logs"
  | "project.verb.deploy.rollback"
  | "project.verb.deploy.request"
  | "project.verb.merge.status"
  | "project.verb.merge.logs"
  | "project.verb.merge.add"
  | "project.verb.merge.cancel"
  | "project.verb.merge.pause"
  | "project.verb.merge.resume"
  | "project.verb.merge.note"
  | "project.verb.merge.extend"
  | "project.verb.merge.resolve"
  | "project.verb.merge.answer"
  | "project.verb.merge.review"
  | "project.verb.merge.retry"
  | "project.verb.merge.setup"
  | "project.verb.merge.ask"
  | "project.verb.merge.reply"
  | "project.verb.merge.fresh"
  | "project.verb.merge.clear"
  | "project.verb.merge.hold"
  | "project.verb.merge.try"
  | "project.verb.merge.restart"
  | "project.verb.merge.live"
  | "project.verb.merge.test"
  | "project.verb.merge.names"
  | "project.verb.merge.rule"
  | "project.verb.merge.respond"
  | "project.verb.merge.stop-try"
  | "project.verb.merge.events"
  | "project.verb.merge.history"
  | "project.verb.merge.add-set"
  | "project.verb.release.status"
  | "project.verb.release.logs"
  | "project.verb.release.request"
  | "project.verb.release.start"
  | "project.verb.release.step"
  | "project.verb.release.notes"
  | "project.verb.release.continue"
  | "project.verb.release.retry"
  | "project.verb.release.publish"
  | "project.verb.release.abandon"
  | "project.verb.release.withdraw"
  | "project.verb.release.note"
  | "project.services.view"
  | "project.overseer.idea.list"
  | "project.overseer.idea.get"
  | "project.overseer.idea.add"
  | "project.overseer.idea.update"
  | "project.overseer.todo.list"
  | "project.overseer.todo.add"
  | "project.overseer.todo.update"
  | "project.overseer.todo.remove"
  | "project.overseer.todo.reorder"
  | "project.overseer.todo.clear-done"
  | "project.overseer.get"
  | "project.overseer.actions"
  | "project.overseer.memory.get"
  | "project.list"
  | "project.glance"
  | "project.get"
  | "project.create"
  | "project.update"
  | "project.claude-login.get"
  | "project.claude-login.set"
  | "project.skills.get"
  | "project.skills.set"
  | "project.context-files.get"
  | "project.context-files.set"
  | "project.coding.start"
  | "project.setup.get"
  | "project.setup.open"
  | "project.setup.merge"
  | "project.verbs.open"
  | "project.verbs.chat.get"
  | "project.verbs.chat.fresh"
  | "project.icon.get"
  | "project.icon.upload"
  | "project.icon.letters"
  | "project.icon.remove"
  | "project.archive"
  | "project.unarchive"
  | "project.copies.running"
  | "project.preview.off"
  | "project.worktree.list"
  | "project.worktree.merge"
  | "project.worktree.remove"
  | "project.files.list"
  | "project.offers.list"
  | "project.cards.list"
  | "project.settings.get"
  | "project.settings.history"
  | "project.settings.undo"
  | "project.settings.propose.withdraw"
  | "project.overseer.settings.set"
  | "project.costs"
  | "project.merge-queue.settings.get"
  | "project.merge-queue.models.set"
  | "project.merge-queue.settings.save"
  | "project.merge-queue.settings.cancel"
  | "project.merge-queue.switch.set"
  | "project.folder.list"
  | "project.folder.read"
  | "project.merge-queue.update-local-main"
  | "project.merge-queue.discard-branch"
  | "project.merge-queue.dry-run.start"
  | "project.merge-queue.dry-run.stop"
  | "project.merge-queue.fix"
  | "project.merge-queue.fix.new-chat"
  | "project.merge-queue.request.publish"
  | "project.merge-queue.land-how.set"
  | "project.merge-queue.land-how.clear"
  | "project.merge-queue.scan.set"
  | "project.merge-queue.scan.clear"
  | "project.merge-queue.branch-summary.retry"
  | "project.merge-queue.landing-summary"
  | "project.merge-queue.run-logs"
  | "project.merge-queue.run-logs.clean"
  | "project.merge-queue.clean-run"
  | "project.merge-queue.flaky"
  | "project.merge-queue.flaky.fix"
  | "project.merge-queue.history"
  | "project.merge-queue.health"
  | "project.merge-queue.history-summary"
  | "project.merge-queue.events"
  | "project.merge-queue.setup-map"
  | "project.merge-queue.setup-history"
  | "overseer.attention"
  | "overseer.abilities"
  | "overseer.todo.list"
  | "overseer.todo.add"
  | "overseer.todo.update"
  | "overseer.todo.remove"
  | "overseer.todo.reorder"
  | "overseer.todo.clear-done"
  | "overseer.idea.list"
  | "overseer.idea.get"
  | "overseer.idea.update"
  | "overseer.notes.get"
  | "overseer.notes.set"
  | "overseer.get"
  | "overseer.memory.get"
  | "attention.dismiss"
  | "attention.undismiss"
  | "models.list"
  | "extensions.list"
  | "targets.list"
  | "folders.list"
  | "cwds.list"
  | "files.list"
  | "models.favorite"
  | "usage.costs"
  | "usage.performance"
  | "usage.time"
  | "usage.today"
  | "usage.session"
  | "chat.usage"
  | "usage.sessions"
  | "usage.prices"
  | "usage.prices.refresh"
  | "insights.usage"
  | "insights.usage.history"
  | "insights.usage.refresh"
  | "schedule.list"
  | "playbook.list"
  | "playbook.run.open"
  | "playbook.run.list"
  | "playbook.run.get"
  | "playbook.run.edit"
  | "mcp.servers.list"
  | "mcp.server.status"
  | "draft-spec.list"
  | "insights.agents"
  | "insights.worktrees"
  | "insights.session.workers"
  | "insights.session.inbox"
  | "sova.health"
  | "server.restart"
  | "settings.sova.get"
  | "settings.models.get"
  | "settings.models.check.status"
  | "settings.models.check"
  | "settings.provider-limits.get"
  | "settings.align.get"
  | "settings.delegate.get"
  | "settings.spec.get"
  | "settings.team.get"
  | "settings.summarizer.get"
  | "settings.overseer.get"
  | "settings.memory.get"
  | "settings.subagents.get"
  | "settings.align.set"
  | "settings.search.get"
  | "settings.search.set"
  | "settings.search.local.start"
  | "settings.cards.get"
  | "settings.cards.withdraw"
  | "settings.assistant-default.set"
  | "push.test"
  | "audit.list"
  | "org.owner.request.chat"
  | "org.owner.request.done"
  | "org.owner.request.decline"
  | "org.owner.request.noted"
  | "org.project.versions"
  | "org.project.version.rewrite"
  | "org.project.version.automatic"
  | "org.project.version.hide"
  | "org.project.version.show"
  | "org.claude-login.get"
  | "org.claude-login.set"
  | "chat.stop"
  | "chat.compact"
  | "chat.rewind"
  | "chat.regenerate"
  | "chat.queue.remove"
  | "chat.reload-code"
  | "chat.shell.list"
  | "chat.shell.stop"
  | "chat.mode-command"
  | "design.list"
  | "design.page"
  | "design.setup.set"
  | "design.setup.hide"
  | "design.start"
  | "design.message"
  | "design.refine"
  | "design.retry"
  | "design.coordinator.message"
  | "design.stop"
  | "design.remove"
  | "design.restore"
  | "design.history"
  | "design.waiting.remove"
  | "design.coordinator.waiting.remove"
  | "design.delete"
  | "login-reservations.get"
  | "login-reservations.set"
  | "login-reservations.group.set"
  | "login-reservations.group.delete"
  | "login-reservations.login.reserve"
  | "login-reservations.login.unreserve"
  | "transport.preview"
  | "transport.list"
  | "transport.get"
  | "transport.back"
  | "transport.start"
  | "transport.retry"
  | "transport.cancel"
  | "transport.interrupt"
  | "transport.move-back"
  | "transport.host-values"
  | "transport.allow-downloads"
  | "transport.admin-done"
  | "transport.bring-file"
  | "transport.placed-file"
  | "chats-folder.get"
  | "chats-folder.preview"
  | "chats-folder.move"
  | "chats-folder.cancel";

/** Each command's params, as its catalogue entry declares them. */
export interface CommandParams {
  /** Every session this server lists, with its title, state and marks. (only looks; needs the card's owner trusted) */
  "session.list": Record<string, never>;
  /** One session's summary, listed or not. (only looks; needs the card's owner trusted) */
  "session.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** A session's transcript, its active branch. (only looks; needs the card's owner trusted) */
  "session.read": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Who started a session and who typed each of its messages, as recorded while an extension asks for it. (only looks; needs the card's owner trusted) */
  "session.senders.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** A new empty session in a folder, optionally with a profile and a first message. (changes something; needs the card's owner trusted) */
  "session.create": {
    /** The folder it works in (an existing absolute directory) */
    "cwd": string;
    /** A profile id to start it with */
    "profile"?: string;
    /** Its first message (with a profile) */
    "prompt"?: string;
  };
  /** A new scratch session on this computer, in an empty folder of its own; it is never archived and goes only when you delete it. (changes something; needs the card's owner trusted) */
  "session.scratch.create": {
    /** A profile id to start it with */
    "profile"?: string;
    /** Its first message (with a profile) */
    "prompt"?: string;
  };
  /** Delete one scratch session now, with its folder: no archive first, no undo. Refused while its agent works or a terminal has it open. (changes something; needs the card's owner trusted) */
  "session.scratch.delete": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Delete every scratch session now; each one still working is left and listed with why. (changes something; needs the card's owner trusted) */
  "session.scratch.delete-all": Record<string, never>;
  /** Give a session a title, in Sova only; its file is never written. (changes something; needs the card's owner trusted) */
  "session.title.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** The new title */
    "title": string;
  };
  /** Clear a session's title, so its derived title shows again. (changes something; needs the card's owner trusted) */
  "session.title.reset": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Replace a session's own tags, or clear them with null. (changes something; needs the card's owner trusted) */
  "session.tags.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** The tags, comma-separated */
    "tags": string[] | null;
  };
  /** An extension's own labels on a session, by its key only: merged, null deletes a key. (changes something; needs the card's owner trusted) */
  "session.labels.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** The labels to change: { key: value | null } */
    "labels": unknown;
  };
  /** The labels extensions set on a session, by extension. (only looks; needs the card's owner trusted) */
  "session.labels.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Move a session started in Sova to the archive. (changes something; needs the card's owner trusted) */
  "session.archive": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Bring an archived session back to the top region. (changes something; needs the card's owner trusted) */
  "session.unarchive": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Set one session's model, thinking, mode or minor modes, never the default. (changes something; needs the card's owner trusted) */
  "session.configure": {
    /** The session, by id or by path */
    "session"?: string;
    /** A model ref "provider/model" */
    "model"?: string;
    /** A thinking level */
    "thinking"?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
    /** A mode */
    "mode"?: string;
    /** Minor modes, comma-separated */
    "minor-modes"?: string[];
  };
  /** A held chat's own mode and minor modes. (only looks; needs the card's owner trusted) */
  "session.mode.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Switch a held chat's mode or minor modes, from its next message. (changes something; needs the card's owner trusted) */
  "session.mode.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** A mode */
    "mode"?: string;
    /** Minor modes, comma-separated */
    "minor-modes"?: string[];
  };
  /** Switch a chat's whole Models part (its model, effort and helpers) to a profile; while a reply runs it waits for the reply's end. (changes something; needs the card's owner trusted) */
  "session.profile.switch": {
    /** The session, by id or by path */
    "session"?: string;
    /** A profile's id, or off */
    "profile": string;
  };
  /** Drop a chat's profile switch that waits for its reply to end; nothing changes. (changes something; needs the card's owner trusted) */
  "session.profile.switch.cancel": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Send one message to a session, as its composer does. (changes something; needs the card's owner trusted) */
  "session.send": {
    /** The session, by id or by path */
    "session"?: string;
    /** The message */
    "text": string;
    /** Mid-turn: queued after the turn, or steered into it */
    "delivery"?: "followUp" | "steer";
  };
  /** A new session holding a session's conversation up to one of its entries. (changes something; needs the card's owner trusted) */
  "session.fork": {
    /** The session, by id or by path */
    "session"?: string;
    /** The entry id it forks at */
    "entry": string;
  };
  /** A session's composer draft, as Sova keeps it beside the session. (only looks; needs the card's owner trusted) */
  "session.draft.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** One page of a finished command's whole output (a command from shell mode), about 1 MB, from a byte offset. (only looks; needs the card's owner trusted) */
  "session.shell.output": {
    /** The session, by id or by path */
    "session"?: string;
    /** The command's transcript row id */
    "entry": string;
    /** The byte to start at (the previous page's `next`; default 0) */
    "from"?: number;
  };
  /** Replace a session's composer draft; its file is never written. (changes something; needs the card's owner trusted) */
  "session.draft.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** The draft's text */
    "text": string;
    /** The draft's attachments, an array */
    "attachments"?: unknown;
  };
  /** Set a held chat's sandbox state, through the sandbox extension's own command. (changes something; needs the card's owner trusted) */
  "session.sandbox.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** The sandbox state */
    "state": "off" | "subagents" | "on";
  };
  /** The tools a held chat declares to its model now. (only looks; needs the card's owner trusted) */
  "session.tools.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** How long you have been with a session and how long its agent has worked: your time by activity, by the message it led to, and each alignment's time on screen. (only looks; needs the card's owner trusted) */
  "session.time-spent": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Each open alignment question's stakes as Jev or the configured model guessed them: low risk, or deletes data, costs money or changes architecture. (only looks; needs the card's owner trusted) */
  "session.align.triage": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Whether each worker's newest done report says it ran its tests or checks, as Jev or the configured model guessed it. (only looks; needs the card's owner trusted) */
  "session.workers.checks": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** What pi loads for a session's folder: its context files and skills, with their sizes. (only looks; needs the card's owner trusted) */
  "session.context": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** The text of one context file or skill a session's setup lists; no other file. (only looks; needs the card's owner trusted) */
  "session.context.file": {
    /** The session, by id or by path */
    "session"?: string;
    /** A path the session's setup lists (a context file, SKILL.md, SYSTEM.md or APPEND_SYSTEM.md) */
    "file": string;
  };
  /** The text of one text document (Markdown, plain text, CSV…) this chat's file tools read or wrote, or the user's own message names; no other file. Up to 1 MB, never a place that may hold secrets, and only on the computer the chat is on. (only looks; needs the card's owner trusted) */
  "session.file": {
    /** The session, by id or by path */
    "session"?: string;
    /** The document's path: absolute, ~/…, or relative to the chat's folder, with no .. */
    "file": string;
  };
  /** Every context file and skill a chat in a folder could load, each by its key and Approved, Disallowed or Waiting, kept on this computer, with whether Sova asks first. The folder is a project's (it answers for its project) or one a chat of this computer runs in; any other is a 404. (only looks; needs the card's owner trusted) */
  "session.folder-approvals.get": {
    /** A project's folder or a chat's (absolute) */
    "cwd": string;
  };
  /** Approve or disallow a folder's context files and skills for its new chats, saved at once: files and skills are { <key>: approved | disallowed | waiting }. Approving, or turning a disallowed one back on, is the operator's own page only. (changes something; needs the card's owner trusted) */
  "session.folder-approvals.set": {
    /** The chat's folder (absolute) */
    "cwd": string;
    /** { <context file key>: "approved" | "disallowed" | "waiting" } */
    "files"?: unknown;
    /** { <skill key or name>: "approved" | "disallowed" | "waiting" } */
    "skills"?: unknown;
  };
  /** Approve or disallow one context file or skill of a chat's folder, by its file; an approval also lets a started chat that asks first load it at the agent's next step there. Approving is the operator's own page only. (changes something; needs the card's owner trusted) */
  "session.approval.set": {
    /** The session, by id or by path */
    "session"?: string;
    /** context or skill */
    "kind": "context" | "skill";
    /** The file (absolute; a skill's SKILL.md) */
    "item": string;
    /** approved or disallowed */
    "state": "approved" | "disallowed";
  };
  /** What fills a chat's context window now: its instruction files, mode, rules, skills, tools and conversation, each with an estimated size, and the last reply's total. (only looks; needs the card's owner trusted) */
  "session.context.view": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** The sidebar's session groups and their members. (only looks; needs the card's owner trusted) */
  "session.group.list": Record<string, never>;
  /** Make an empty session group. (changes something; needs the card's owner trusted) */
  "session.group.create": {
    /** The group's name */
    "name": string;
  };
  /** Give a session group a new name. (changes something; needs the card's owner trusted) */
  "session.group.rename": {
    /** The group's id */
    "group": string;
    /** The new name */
    "name": string;
  };
  /** Delete a session group; its sessions stay. (changes something; needs the card's owner trusted) */
  "session.group.delete": {
    /** The group's id */
    "group": string;
  };
  /** Put a session in a group, or take it out with null. (changes something; needs the card's owner trusted) */
  "session.group.assign": {
    /** The session, by id or by path */
    "session"?: string;
    /** The group's id, or null to take it out */
    "group": string | null;
    /** Its label in the group */
    "label"?: string | null;
    /** Where in the group's order it lands */
    "index"?: number;
  };
  /** One message to a group's sessions, all or none. (changes something; needs the card's owner trusted) */
  "session.group.send": {
    /** The group's id */
    "group": string;
    /** The message */
    "text": string;
    /** Only these members (session ids), comma-separated */
    "members"?: string[];
  };
  /** One session's insight, as its pane reads it. (only looks; needs the card's owner trusted) */
  "session.insights": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Resume one restored subagent worker of a held chat, idle. (changes something; needs the card's owner trusted) */
  "worker.resume": {
    /** The session, by id or by path */
    "session"?: string;
    /** The worker's id, like ag_03 */
    "worker": string;
  };
  /** A session's offer cards, open and answered, and the offers it set to Not Now. (only looks; needs the card's owner trusted) */
  "session.offers.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Show one of the project's offers in a session, from another chat (its from). (changes something; needs the card's owner trusted) */
  "session.offers.show": {
    /** The session, by id or by path */
    "session"?: string;
    /** The offer's name in the project's .sova/offers.json */
    "offer": string;
    /** One short sentence under its title */
    "note"?: string;
    /** The session that shows it, by id or path (needed by a button that sends to it) */
    "from"?: string;
    /** For an offer that declares rows: [{label, values}], one per item */
    "rows"?: unknown;
  };
  /** Click one of an open offer card's buttons: send its text, or run its action; on a rows card, one row's, or the all button. (changes something; needs the card's owner trusted) */
  "session.offers.choose": {
    /** The session, by id or by path */
    "session"?: string;
    /** The card, like of_3 */
    "card": string;
    /** The button's number, from 0 (not with all) */
    "button"?: number;
    /** On a rows card: the row, like r_2 */
    "row"?: string;
    /** On a rows card: the all button, with the row ids its confirm named, like ["r_1","r_2"] */
    "all"?: unknown;
  };
  /** Hide an offer for the rest of a session (its open card reads Not now). (changes something; needs the card's owner trusted) */
  "session.offers.snooze": {
    /** The session, by id or by path */
    "session"?: string;
    /** The offer's name */
    "offer": string;
  };
  /** Let a session show an offer it set to Not Now again. (changes something; needs the card's owner trusted) */
  "session.offers.unsnooze": {
    /** The session, by id or by path */
    "session"?: string;
    /** The offer's name */
    "offer": string;
  };
  /** Raise one of a session's transcript card types with its data, or give an open card new data or mark it done (its card). (changes something; needs the card's owner trusted) */
  "session.card.post": {
    /** The session, by id or by path */
    "session"?: string;
    /** The card type, like project.deploy (not with card) */
    "type"?: string;
    /** The card's data, in its type's shape */
    "data"?: unknown;
    /** A follow type's key: the same key raises its next revision */
    "key"?: string;
    /** An open card, like cd_3: new data for it, or done */
    "card"?: string;
    /** With card: mark it done */
    "done"?: boolean;
  };
  /** A session's transcript cards, their data and their answers, and the card types it may raise. (only looks; needs the card's owner trusted) */
  "session.card.get": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** A chat's merge queue cards: one per branch it approved, with each copy's place in the chat. (only looks; needs the card's owner trusted) */
  "session.merge-cards": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Answer an open transcript card as a press on it would: {option}, {button} or {items}. (changes something; needs the card's owner trusted) */
  "session.card.answer": {
    /** The session, by id or by path */
    "session"?: string;
    /** The card, like cd_3 */
    "card": string;
    /** {option: n}, {button: n} or {items: [true|false, …]} */
    "answer": unknown;
  };
  /** Delete session files for good: older than 7 or 30 days, empty husks, or named archived sessions. Live, busy and just-written ones are skipped; --dry-run lists what would go. (changes something; needs the card's owner trusted) */
  "session.cleanup": {
    /** What goes: by age, empty husks, or the named paths */
    "mode": "age" | "husks" | "paths";
    /** With age: 7 or 30 */
    "min-age-days"?: number;
    /** With paths: archived session paths, comma-separated (at most 100) */
    "paths"?: string[];
    /** Only list what would be deleted */
    "dry-run"?: boolean;
    /** delete (the default) or compress: compress the archived ones instead */
    "action"?: "delete" | "compress";
  };
  /** Name sessions with the title model, as Auto-title does; --redo replaces one session's title. (changes something; needs the card's owner trusted) */
  "session.title.auto": {
    /** Session paths, comma-separated */
    "paths": string[];
    /** Only say which would be named */
    "dry-run"?: boolean;
    /** Replace the title, even a typed one (exactly one path) */
    "redo"?: boolean;
  };
  /** Rename this host's sessions whose generated titles are long, with the title model; typed titles are kept. (changes something; needs the card's owner trusted) */
  "session.title.shorten": {
    /** Only say which would be renamed */
    "dry-run"?: boolean;
  };
  /** How many worktrees a session's repository has, how many are held and how many retired. (only looks; needs the card's owner trusted) */
  "session.worktree.summary": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** The status of a session's repository's worktrees. Finished ones retire by themselves. (only looks; needs the card's owner trusted) */
  "session.worktree.status": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** What retirement took and holds in a project: its branches, reasons and how many only wait. (only looks; needs the card's owner trusted) */
  "session.worktree.retirement": {
    /** The project's main checkout */
    "root": string;
    /** 1: every retired branch, not just the newest 20 */
    "all"?: string;
  };
  /** Remove one worktree with nothing left to land, on an install where automatic cleanup is off. Refused everywhere else. (changes something; needs the card's owner trusted) */
  "session.worktree.remove": {
    /** The worktree's folder */
    "path": string;
  };
  /** Put a retired branch back at its last commit and its folder at its old place. (changes something; needs the card's owner trusted) */
  "session.worktree.restore": {
    /** The project's main checkout */
    "root": string;
    /** The worktree's old folder */
    "path": string;
    /** The branch's name */
    "branch": string;
    /** Its recorded last commit */
    "tip": string;
  };
  /** A chat marks its own branch done at its head commit, or takes the mark back, as the worktree tool's done and undone do: only the chat that owns the branch, by its own key. The mark approves nothing; Land stays the user's. (changes something; needs the card's owner trusted) */
  "session.worktree.mark": {
    /** done or undone */
    "action": "done" | "undone";
    /** The worktree's folder */
    "path": string;
    /** The branch's name */
    "branch": string;
    /** The full head commit the chat read */
    "commit": string;
    /** done: what the chat didn't verify, one line */
    "unchecked"?: string;
  };
  /** The files a session's worktree, commit, merge or dirty folder changed, as the changes viewer lists them. (only looks; needs the card's owner trusted) */
  "session.diff.summary": {
    /** What to compare */
    "kind": "dirty" | "worktree" | "commit" | "merge";
    /** The session's path; the folder must be one it knows */
    "session-path": string;
    /** The folder: the worktree, the repository, or the dirty folder */
    "path": string;
    /** With commit or merge: the commit */
    "sha"?: string;
  };
  /** A chat's running background jobs and its workers': what runs, since when, where its output goes. Starts no chat. (only looks; needs the card's owner trusted) */
  "session.job.list": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** Stop one background job: 15 s to finish, then the rest ends. Never starts or wakes the chat. (changes something; needs the card's owner trusted) */
  "session.job.stop": {
    /** The session, by id or by path */
    "session"?: string;
    /** The job, such as j1 */
    "id": string;
    /** A worker's job: that worker's chat id (the job's sessionId) */
    "sessionId"?: string;
  };
  /** The Overseer's pairings in force: each pairing's two chats, their topics, notes each way and pauses; one chat's with a session. (only looks; needs the card's owner trusted) */
  "session.pairs.list": {
    /** Only this chat's pairings, by id or by path */
    "session"?: string;
  };
  /** End a pairing: both of its topics close and the notes waiting on them are dropped. Neither chat is told. (changes something; needs the card's owner trusted) */
  "session.pairs.unpair": {
    /** The pairing id (pr_…) */
    "pairing": string;
  };
  /** Lift a pairing's pause after its note limit: one direction, or both; its note count goes back to 0. (changes something; needs the card's owner trusted) */
  "session.pairs.resume": {
    /** The pairing id (pr_…) */
    "pairing": string;
    /** Only this direction (both when left out) */
    "direction"?: "a_to_b" | "b_to_a";
  };
  /** The project verb create, as the operator (sova-project create). (changes something; needs the card's owner trusted) */
  "project.verb.create": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb up, as the operator (sova-project up). (changes something; needs the card's owner trusted) */
  "project.verb.up": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb down, as the operator (sova-project down). (changes something; needs the card's owner trusted) */
  "project.verb.down": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb apply, as the operator (sova-project apply). (changes something; needs the card's owner trusted) */
  "project.verb.apply": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb status, as the operator (sova-project status). (only looks; needs the card's owner trusted) */
  "project.verb.status": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb logs, as the operator (sova-project logs). (only looks; needs the card's owner trusted) */
  "project.verb.logs": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb reset, as the operator (sova-project reset). (changes something; needs the card's owner trusted) */
  "project.verb.reset": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb teardown, as the operator (sova-project teardown). (changes something; needs the card's owner trusted) */
  "project.verb.teardown": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb doctor, as the operator (sova-project doctor). (only looks; needs the card's owner trusted) */
  "project.verb.doctor": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb conform, as the operator (sova-project conform). (changes something; needs the card's owner trusted) */
  "project.verb.conform": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb test, as the operator (sova-project test). (changes something; needs the card's owner trusted) */
  "project.verb.test": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb share, as the operator (sova-project share). (changes something; needs the card's owner trusted) */
  "project.verb.share": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb revoke, as the operator (sova-project revoke). (changes something; needs the card's owner trusted) */
  "project.verb.revoke": {
    /** The project's root */
    "project"?: string;
    /** An instance id */
    "instance"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A branch name */
    "branch"?: string;
    /** The ref a new branch starts from */
    "from"?: string;
    /** A slot number */
    "slot"?: number;
    /** Service names, comma-separated */
    "services"?: string[];
    /** Restart what runs */
    "restart"?: boolean;
    /** How many log lines */
    "lines"?: number;
    /** Keep the instance's data */
    "keep-data"?: boolean;
    /** Resource names, comma-separated */
    "resources"?: string[];
    /** A git ref */
    "ref"?: string;
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** A service endpoint, service.port */
    "endpoint"?: string;
    /** How many days a share link lasts */
    "days"?: number;
    /** A share link id */
    "link"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
  };
  /** The project verb deploy.check, as the operator (sova-project deploy.check). (only looks; needs the card's owner trusted) */
  "project.verb.deploy.check": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb deploy.plan, as the operator (sova-project deploy.plan). (changes something; needs the card's owner trusted) */
  "project.verb.deploy.plan": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb deploy.run, as the operator (sova-project deploy.run). (changes something; needs the card's owner trusted) */
  "project.verb.deploy.run": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb deploy.status, as the operator (sova-project deploy.status). (only looks; needs the card's owner trusted) */
  "project.verb.deploy.status": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb deploy.logs, as the operator (sova-project deploy.logs). (only looks; needs the card's owner trusted) */
  "project.verb.deploy.logs": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb deploy.rollback, as the operator (sova-project deploy.rollback). (changes something; needs the card's owner trusted) */
  "project.verb.deploy.rollback": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb deploy.request, as the operator (sova-project deploy.request). (changes something; needs the card's owner trusted) */
  "project.verb.deploy.request": {
    /** The project's root */
    "project"?: string;
    /** A deploy target */
    "target"?: string;
    /** A commit */
    "commit"?: string;
    /** A git ref */
    "ref"?: string;
    /** A plan id */
    "plan"?: string;
    /** A deploy id */
    "deploy"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** Why the tests are overridden */
    "override-tests"?: string;
    /** Why a dirty tree is overridden */
    "override-dirty"?: string;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb merge.status, as the operator (sova-project merge.status). (only looks; needs the card's owner trusted) */
  "project.verb.merge.status": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.logs, as the operator (sova-project merge.logs). (only looks; needs the card's owner trusted) */
  "project.verb.merge.logs": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.add (sova-project merge.add): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.add": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.cancel (sova-project merge.cancel): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.cancel": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.pause (sova-project merge.pause): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.pause": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.resume (sova-project merge.resume): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.resume": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.note (sova-project merge.note): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.note": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.extend (sova-project merge.extend): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.extend": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.resolve (sova-project merge.resolve): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.resolve": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.answer (sova-project merge.answer): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.answer": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.review (sova-project merge.review): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.review": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.retry (sova-project merge.retry): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.retry": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.setup (sova-project merge.setup): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.setup": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.ask (sova-project merge.ask): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.ask": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.reply (sova-project merge.reply): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.reply": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.fresh (sova-project merge.fresh): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.fresh": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.clear (sova-project merge.clear): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.clear": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.hold (sova-project merge.hold): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.hold": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.try, as the operator (sova-project merge.try). (changes something; needs the card's owner trusted) */
  "project.verb.merge.try": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.restart (sova-project merge.restart): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.restart": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.live, as the operator (sova-project merge.live). (only looks; needs the card's owner trusted) */
  "project.verb.merge.live": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.test (sova-project merge.test): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.test": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.names (sova-project merge.names): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.names": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.rule (sova-project merge.rule): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.rule": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.respond (sova-project merge.respond): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.respond": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.stop-try (sova-project merge.stop-try): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.stop-try": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.events, as the operator (sova-project merge.events). (only looks; needs the card's owner trusted) */
  "project.verb.merge.events": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.history, as the operator (sova-project merge.history). (only looks; needs the card's owner trusted) */
  "project.verb.merge.history": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb merge.add-set (sova-project merge.add-set): the user's own page, or the merge thread's or branch chat's own call where the verb is theirs; a script is refused. (changes something; needs the card's owner trusted) */
  "project.verb.merge.add-set": {
    /** The project's root */
    "project"?: string;
    /** A branch name */
    "branch"?: string;
    /** A checkout's path */
    "checkout"?: string;
    /** A commit */
    "commit"?: string;
    /** A merge queue entry id */
    "entry"?: string;
    /** A merge run id */
    "run"?: string;
    /** A run step id */
    "step"?: string;
    /** How many log lines */
    "lines"?: number;
    /** merge.events: events older than this seq */
    "before"?: number;
    /** merge.history: the period's start (ISO date) */
    "since"?: string;
    /** merge.history: the period's end (ISO date) */
    "until"?: string;
    /** A note on the entry */
    "note"?: string;
    /** Land without its spec drafts */
    "without-specs"?: boolean;
    /** Land without the review step */
    "without-review"?: boolean;
    /** merge.add: Land in Strict Order (nothing approved after it starts until it lands or you remove it); merge.add-set: Land All in Order (each strict, holding the ones after it) */
    "strict"?: boolean;
    /** merge.add-set: the worktrees to land, comma-separated, in the order they land */
    "checkouts"?: string[];
    /** merge.add-set: the commit each worktree lands at, in the same order (default each head) */
    "commits"?: string[];
    /** The chat the approval was given in */
    "chat"?: string;
    /** merge.add: github-pr | gitlab-mr: open a pull or merge request for this landing (typed "open a PR") */
    "via"?: string;
    /** Check ids, comma-separated */
    "checks"?: string[];
    /** Test selectors, comma-separated */
    "select"?: string[];
    /** Why */
    "why"?: string;
    /** A verdict */
    "verdict"?: string;
    /** Files, comma-separated */
    "files"?: string[];
    /** The target's side, in plain words */
    "ours"?: string;
    /** The branch's side, in plain words */
    "theirs"?: string;
    /** The proposed resolution, in plain words */
    "proposal"?: string;
    /** merge.answer: accept | land-anyway | try-again | land | allow | send-back | ask-thread | check-again; merge.respond: fixed | needs-you | cant */
    "answer"?: string;
    /** Text */
    "text"?: string;
    /** merge.setup: the project's one test command */
    "command"?: string;
    /** merge.setup: its checks, each "Label: command", comma-separated */
    "commands"?: string[];
    /** merge.setup: the project has no automated tests */
    "none"?: boolean;
    /** merge.setup: about how many minutes the tests take */
    "takes-min"?: number;
    /** merge.setup: services that must start first, comma-separated */
    "requires"?: string[];
    /** merge.setup: run the checks on the target in the merge copy, saving nothing */
    "dry-run"?: boolean;
    /** A merge thread question id */
    "ask"?: string;
    /** merge.hold: set | clear; merge.names: discover | add | show, or the user's none (No private names) | allow (the held push's matches) */
    "action"?: string;
    /** A merge queue request id */
    "request"?: string;
    /** merge.respond: the fix changed spec drafts */
    "drafts"?: boolean;
    /** merge.rule: chat-fixes | try-again | check-again | needs-user | checked | beyond */
    "ruling"?: string;
    /** Choices, comma-separated */
    "choices"?: string[];
    /** merge.answer allow / merge.names allow: the scan's matches to mark fine, by key (default every one shown) */
    "matches"?: string[];
  };
  /** The project verb release.status, as the operator (sova-project release.status). (only looks; needs the card's owner trusted) */
  "project.verb.release.status": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.logs, as the operator (sova-project release.logs). (only looks; needs the card's owner trusted) */
  "project.verb.release.logs": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.request, as the operator (sova-project release.request). (changes something; needs the card's owner trusted) */
  "project.verb.release.request": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.start, as the operator (sova-project release.start). (changes something; needs the card's owner trusted) */
  "project.verb.release.start": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.step, as the operator (sova-project release.step). (changes something; needs the card's owner trusted) */
  "project.verb.release.step": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.notes, as the operator (sova-project release.notes). (changes something; needs the card's owner trusted) */
  "project.verb.release.notes": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.continue, as the operator (sova-project release.continue). (changes something; needs the card's owner trusted) */
  "project.verb.release.continue": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.retry, as the operator (sova-project release.retry). (changes something; needs the card's owner trusted) */
  "project.verb.release.retry": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.publish, as the operator (sova-project release.publish). (changes something; needs the card's owner trusted) */
  "project.verb.release.publish": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.abandon, as the operator (sova-project release.abandon). (changes something; needs the card's owner trusted) */
  "project.verb.release.abandon": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.withdraw, as the operator (sova-project release.withdraw). (changes something; needs the card's owner trusted) */
  "project.verb.release.withdraw": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** The project verb release.note, as the operator (sova-project release.note). (changes something; needs the card's owner trusted) */
  "project.verb.release.note": {
    /** The project's root */
    "project"?: string;
    /** A release id */
    "release"?: string;
    /** A release's numbered tag */
    "tag"?: string;
    /** A run step id */
    "step"?: string;
    /** A step's state */
    "state"?: string;
    /** A step's one-line summary */
    "summary"?: string;
    /** A step's detail */
    "detail"?: string;
    /** A step's facts, key=value, comma-separated */
    "facts"?: string[];
    /** Text */
    "text"?: string;
    /** A commit */
    "commit"?: string;
    /** Why */
    "why"?: string;
    /** How many log lines */
    "lines"?: number;
    /** The operator's confirm */
    "confirm"?: boolean;
    /** Dismiss the request */
    "dismiss"?: boolean;
  };
  /** A project's Running Copies tab: its copies, their services and the supervisor. (only looks; needs the card's owner trusted) */
  "project.services.view": {
    /** The project's id */
    "pid": string;
  };
  /** A project overseer's ideas. (only looks; needs the card's owner trusted) */
  "project.overseer.idea.list": {
    /** The project's id */
    "pid": string;
  };
  /** One of a project overseer's ideas, with its text. (only looks; needs the card's owner trusted) */
  "project.overseer.idea.get": {
    /** The project's id */
    "pid": string;
    /** The idea's id (§<project>/<name>) */
    "id": string;
  };
  /** Add an idea to a project overseer's list. (changes something; needs the card's owner trusted) */
  "project.overseer.idea.add": {
    /** The project's id */
    "pid": string;
    /** The idea's title */
    "title": string;
    /** Its id (§<project>/<name>) */
    "id": string;
    /** The idea's text */
    "text"?: string;
    /** Its tags */
    "tags"?: string[];
  };
  /** Change a project idea's title, status, tags, links or text. (changes something; needs the card's owner trusted) */
  "project.overseer.idea.update": {
    /** The project's id */
    "pid": string;
    /** The idea's id (§<project>/<name>) */
    "id": string;
    /** The updatedAt you last read, so a newer edit isn't lost */
    "base"?: string;
    /** The new title */
    "title"?: string;
    /** The new status */
    "status"?: string;
    /** The new tags */
    "tags"?: string[];
    /** The new links */
    "links"?: string[];
    /** The new text */
    "text"?: string;
  };
  /** A project overseer's to-do list. (only looks; needs the card's owner trusted) */
  "project.overseer.todo.list": {
    /** The project's id */
    "pid": string;
  };
  /** Add a to-do to a project overseer's list. (changes something; needs the card's owner trusted) */
  "project.overseer.todo.add": {
    /** The project's id */
    "pid": string;
    /** The to-do */
    "text": string;
    /** An idea it belongs to */
    "idea-id"?: string;
    /** A session it belongs to */
    "session-id"?: string;
  };
  /** Change a project to-do's text, mark it done, or link it. (changes something; needs the card's owner trusted) */
  "project.overseer.todo.update": {
    /** The project's id */
    "pid": string;
    /** The to-do's id */
    "id": string;
    /** The text you last read, so a newer edit isn't lost */
    "base"?: string;
    /** The new text */
    "text"?: string;
    /** Done or not */
    "done"?: boolean;
    /** An idea it belongs to */
    "idea-id"?: string | null;
    /** A session it belongs to */
    "session-id"?: string | null;
  };
  /** Remove one to-do from a project overseer's list. (changes something; needs the card's owner trusted) */
  "project.overseer.todo.remove": {
    /** The project's id */
    "pid": string;
    /** The to-do's id */
    "id": string;
  };
  /** Put a project overseer's to-dos in a new order. (changes something; needs the card's owner trusted) */
  "project.overseer.todo.reorder": {
    /** The project's id */
    "pid": string;
    /** Every to-do's id, in the new order */
    "ids": string[];
  };
  /** Remove every done to-do from a project overseer's list. (changes something; needs the card's owner trusted) */
  "project.overseer.todo.clear-done": {
    /** The project's id */
    "pid": string;
  };
  /** A project overseer: its conversation and history, settings, coding sessions, what it started, and its usage. (only looks; needs the card's owner trusted) */
  "project.overseer.get": {
    /** The project's id */
    "pid": string;
  };
  /** A project overseer's recorded actions, newest first. (only looks; needs the card's owner trusted) */
  "project.overseer.actions": {
    /** The project's id */
    "pid": string;
    /** At most this many (1–500; 50 when left out) */
    "limit"?: number;
  };
  /** A project overseer's memory switch: on or off, its type and size, and its state. (only looks; needs the card's owner trusted) */
  "project.overseer.memory.get": {
    /** The project's id */
    "pid": string;
  };
  /** Every registered project, in an organization or not. (only looks; needs the card's owner trusted) */
  "project.list": Record<string, never>;
  /** Every listed project's runtime figures, as the overview's cards show them: ready to merge, running copies, memory in use, a landing or release moving. (only looks; needs the card's owner trusted) */
  "project.glance": Record<string, never>;
  /** One registered project. (only looks; needs the card's owner trusted) */
  "project.get": {
    /** The project's id */
    "pid": string;
  };
  /** Register a folder as a project, or clone a GitHub repository and register it; on this host only. (changes something; needs the card's owner trusted) */
  "project.create": {
    /** The folder to register */
    "root"?: string;
    /** Clone instead: { repo, parent, folder? } */
    "clone"?: unknown;
  };
  /** Rename a project or move its root. (changes something; needs the card's owner trusted) */
  "project.update": {
    /** The project's id */
    "pid": string;
    /** The new name */
    "name"?: string;
    /** The new root folder */
    "root"?: string;
  };
  /** The Claude login a project's new chats start on, and where it comes from. (only looks; needs the card's owner trusted) */
  "project.claude-login.get": {
    /** The project's id */
    "pid": string;
  };
  /** Choose the Claude login a project's new chats start on: a login id, org (same as its organization) or none (this computer's order). Open chats keep theirs. (changes something; needs the card's owner trusted) */
  "project.claude-login.set": {
    /** The project's id */
    "pid": string;
    /** A login id (default: this computer's own), org, or none */
    "login": string;
  };
  /** Every skill a chat in a project could be offered, each by its key (its place) and Approved, Disallowed or Waiting for this project's new chats (kept on this computer). (only looks; needs the card's owner trusted) */
  "project.skills.get": {
    /** The project's id */
    "pid": string;
  };
  /** Approve or disallow skills for a project's new chats, saved at once: skills is { <skill key or name>: approved | disallowed | waiting }. Disallowed skills start off; chats already started keep theirs. Approving, or turning a disallowed one back on, is the operator's own page only. (changes something; needs the card's owner trusted) */
  "project.skills.set": {
    /** The project's id */
    "pid": string;
    /** { <skill key or name>: "approved" | "disallowed" | "waiting" } */
    "skills": unknown;
  };
  /** Every context file (AGENTS.md, CLAUDE.md and the like) a chat in a project could load, the project's, its folders', those above it and the user's own, each by its key and Approved, Disallowed or Waiting for this project's new chats (kept on this computer). (only looks; needs the card's owner trusted) */
  "project.context-files.get": {
    /** The project's id */
    "pid": string;
  };
  /** Approve or disallow context files for a project's new chats, saved at once: files is { <context file key>: approved | disallowed | waiting }. Disallowed files aren't loaded; chats already started keep theirs. Approving, or turning a disallowed one back on, is the operator's own page only. (changes something; needs the card's owner trusted) */
  "project.context-files.set": {
    /** The project's id */
    "pid": string;
    /** { <context file key>: "approved" | "disallowed" | "waiting" } */
    "files": unknown;
  };
  /** Start a coding chat in a project: in its root (or a folder inside it), on the project's coding model and mode; with worktree later it cuts its own branch once the work has a name. (changes something; needs the card's owner trusted) */
  "project.coding.start": {
    /** The project's id */
    "pid": string;
    /** Names the chat (and, with worktree now, its branch) */
    "title"?: string;
    /** Its model (provider/model); absent: the project's coding model */
    "model"?: string;
    /** Its thinking level */
    "thinking"?: string;
    /** now: cut its worktree at the start; later: start in the root, adopt the first worktree it makes */
    "worktree"?: "now" | "later";
    /** Where it starts: the root, a folder inside it, or one inside its worktrees (default: the root) */
    "cwd"?: string;
  };
  /** A project's Setup chat: its state, the setup its branch proposes with its newest trial, what is set up already, and its earlier setup chats. (only looks; needs the card's owner trusted) */
  "project.setup.get": {
    /** The project's id */
    "pid": string;
  };
  /** Open the project's Setup chat (Change Setup on a project already set up): the one it has, else a new one on its own branch. fresh: Start Fresh, archiving the open one. (changes something; needs the card's owner trusted) */
  "project.setup.open": {
    /** The project's id */
    "pid": string;
    /** Start Fresh: archive the open Setup chat and start a new one */
    "fresh"?: boolean;
    /** Which part the user came from: the chat starts there */
    "from"?: "merge-queue" | "releases" | "deploy" | "settings";
    /** A note for the chat: what to set up or change */
    "why"?: string;
    /** Its model (provider/model); absent: Opus through Claude Code, else gpt-6.3-astra, else gpt-6-astra */
    "model"?: string;
    /** Its thinking level */
    "thinking"?: string;
  };
  /** Merge Branch (or Land, on a project the merge queue serves) on the Setup chat's proposal at the commit shown: on a project the queue serves Land runs a dry run of that head first; Merge Branch refuses a head with no passing dry run. The user's own page only: a chat, an Overseer or a script is refused. (changes something; needs the card's owner trusted) */
  "project.setup.merge": {
    /** The project's id */
    "pid": string;
    /** The proposal's hash as shown */
    "hash": string;
    /** The branch head shown (Land pins it) */
    "commit"?: string;
  };
  /** Open the project's Project verbs chat (Set Up with a Chat, or Change Setup… once set up): the one it has, sending nothing, else a new one on its own branch. Refused, with why, while the project is archived, its folder is elsewhere or missing, or it has no Git. playbook: another verb playbook the project lists runs as its own run. (changes something; needs the card's owner trusted) */
  "project.verbs.open": {
    /** The project's id */
    "pid": string;
    /** A note for a new chat: what to set up or change (an open chat is opened as it is) */
    "why"?: string;
    /** Its model (provider/model); absent: Opus through Claude Code, else gpt-6.3-astra, else gpt-6-astra */
    "model"?: string;
    /** Its thinking level */
    "thinking"?: string;
    /** Another verb playbook's id (default project-verbs) */
    "playbook"?: string;
  };
  /** A project's Project verbs chat as its head reads it: its session, branch, whether it works, its commits beyond the target, its edits not committed, and its earlier chats. (only looks; needs the card's owner trusted) */
  "project.verbs.chat.get": {
    /** The project's id */
    "pid": string;
  };
  /** Start Fresh on the project's Project verbs chat: archive it and start a new one (carrying on its branch and proposal when the branch holds commits). Refused while it works or its worktree has edits not committed. The user's own page only: a chat, an Overseer or a script is refused. (changes something; needs the card's owner trusted) */
  "project.verbs.chat.fresh": {
    /** The project's id */
    "pid": string;
    /** The new chat's model (provider/model) */
    "model"?: string;
    /** Its thinking level */
    "thinking"?: string;
  };
  /** What a project's icon is: an uploaded picture, one found in its folder, or letters (rescans the folder). (only looks; needs the card's owner trusted) */
  "project.icon.get": {
    /** The project's id */
    "pid": string;
  };
  /** Set a project's icon to a picture: a square PNG of 64 to 1024 px, at most 1 MB, base64. Kept on this computer only. (changes something; needs the card's owner trusted) */
  "project.icon.upload": {
    /** The project's id */
    "pid": string;
    /** The picture: a square PNG, base64 */
    "png": string;
  };
  /** Show a project's letters instead of its picture (true), or its picture again (false). (changes something; needs the card's owner trusted) */
  "project.icon.letters": {
    /** The project's id */
    "pid": string;
    /** true: letters; false: the uploaded or found picture */
    "letters": boolean;
  };
  /** Remove a project's uploaded picture: back to the icon found in its folder, or letters. (changes something; needs the card's owner trusted) */
  "project.icon.remove": {
    /** The project's id */
    "pid": string;
  };
  /** Archive a project; refused while anything in it is open. (changes something; needs the card's owner trusted) */
  "project.archive": {
    /** The project's id */
    "pid": string;
  };
  /** Bring an archived project back. (changes something; needs the card's owner trusted) */
  "project.unarchive": {
    /** The project's id */
    "pid": string;
  };
  /** A project's copies that run or wait to restart, as the archive dialog lists them, each with the down that stops it. (only looks; needs the card's owner trusted) */
  "project.copies.running": {
    /** The project's id */
    "pid": string;
  };
  /** Turn a preview link off at once. (changes something; needs the card's owner trusted) */
  "project.preview.off": {
    /** The preview's id */
    "id": string;
  };
  /** A project's coding sessions' worktrees and their branches. (only looks; needs the card's owner trusted) */
  "project.worktree.list": {
    /** The project's id */
    "pid": string;
  };
  /** Merge a coding session's worktree branch into its target. The user's own page only: a chat, an Overseer or a script is refused. (changes something; needs the card's owner trusted) */
  "project.worktree.merge": {
    /** The project's id */
    "pid": string;
    /** The coding session's id */
    "session-id": string;
  };
  /** Remove a coding session's worktree; its branch goes too only when merged. (changes something; needs the card's owner trusted) */
  "project.worktree.remove": {
    /** The project's id */
    "pid": string;
    /** The coding session's id */
    "session-id": string;
  };
  /** The files a project keeps. (only looks; needs the card's owner trusted) */
  "project.files.list": {
    /** The project's id */
    "pid": string;
  };
  /** A project's offers file, read now: each offer, its buttons, run approval and shown/used counts. (only looks; needs the card's owner trusted) */
  "project.offers.list": {
    /** The project's id */
    "pid": string;
  };
  /** A project's card folders on its main checkout, read now: each type, or what is wrong with a broken one, and whether its cards are trusted. (only looks; needs the card's owner trusted) */
  "project.cards.list": {
    /** The project's id */
    "pid": string;
  };
  /** Every setting of a project, Sova-kept and in its files, with its state; the settings cards waiting and the folder's uncommitted settings edits. (only looks; needs the card's owner trusted) */
  "project.settings.get": {
    /** The project's id */
    "pid": string;
  };
  /** A project's settings changes, newest first: what changed, from and to, and who changed it. (only looks; needs the card's owner trusted) */
  "project.settings.history": {
    /** The project's id */
    "pid": string;
  };
  /** Put a Sova-kept setting back (refused when it changed since); undoing a file change makes a new card to apply. (changes something; needs the card's owner trusted) */
  "project.settings.undo": {
    /** The project's id */
    "pid": string;
    /** The history line's id (h…) */
    "id": string;
  };
  /** Dismiss a settings card the project overseer made; on the folder's uncommitted edits (local) it discards them. (changes something; needs the card's owner trusted) */
  "project.settings.propose.withdraw": {
    /** The project's id */
    "pid": string;
    /** The card's id (sc_…), or local */
    "card": string;
    /** local only: the fingerprint the card showed */
    "fingerprint"?: string;
    /** local only: cancel a held Land and keep the edits */
    "cancel-save"?: boolean;
  };
  /** Change a project overseer's settings: Watch, powers, models, limits, pace, the hold, extra instructions. (changes something; needs the card's owner trusted) */
  "project.overseer.settings.set": {
    /** The project's id */
    "pid": string;
    /** Watch: it looks on its own */
    "watch"?: boolean;
    /** Switches: {overseer: {<power>: true|false}, assistant: {…}} */
    "powers"?: unknown;
    /** true lifts the brake */
    "resume"?: boolean;
    /** Limits: {<limit>: <whole number> | null} */
    "caps"?: unknown;
    /** Its model (provider/model), or null for the default */
    "model"?: string | null;
    /** Its thinking level, or null */
    "thinking"?: string | null;
    /** Coding sessions' model, or null for its own */
    "coding-model"?: string | null;
    /** Coding sessions' thinking, or null */
    "coding-thinking"?: string | null;
    /** Gathering sessions' model, or null for its own */
    "gathering-model"?: string | null;
    /** Gathering sessions' thinking, or null */
    "gathering-thinking"?: string | null;
    /** Gathering sessions' abilities, or null for Automatic */
    "gathering-abilities"?: unknown | null;
    /** At most one look every this many minutes (1–1440) */
    "watch-gap-min"?: number;
    /** A look this many seconds after something to see soon (30–3600), or null for Off */
    "soon-look-sec"?: number | null;
    /** The hold in minutes (0–1440; 0: no hold) */
    "hold-min"?: number;
    /** Its extra instructions (blank removes them) */
    "extra-instructions"?: string;
    /** The Project Assistant's models for this project, or null */
    "assistant-models"?: unknown | null;
  };
  /** A project's cost card: the last count at once, or a new one with --fresh 1. (only looks; needs the card's owner trusted) */
  "project.costs": {
    /** The project's id */
    "pid": string;
    /** 1: wait for a new count */
    "fresh"?: "1";
  };
  /** Every setting a project's merge queue uses: from the project's file on the target, this computer, or set by Sova. (only looks; needs the card's owner trusted) */
  "project.merge-queue.settings.get": {
    /** The project's id */
    "project": string;
  };
  /** The review's and the merge thread's model and effort for this project, on this computer; null: Same as new chats. (changes something; needs the card's owner trusted) */
  "project.merge-queue.models.set": {
    /** The project's id */
    "project": string;
    /** {model: "provider/model", thinking?} or null */
    "review"?: unknown | null;
    /** {model: "provider/model", thinking?} or null */
    "thread"?: unknown | null;
  };
  /** Push, review on or off, and each check's time limit, rerun and optional, as one commit on the target; waits while a branch is checking. (changes something; needs the card's owner trusted) */
  "project.merge-queue.settings.save": {
    /** The project's id */
    "project": string;
    /** {push?, review?, checks?: {<id>: {timeoutSec?, rerun?, optional?}}} */
    "changes": unknown;
    /** The commit on the target is confirmed */
    "confirm": boolean;
  };
  /** Cancel a queue settings save that waits for the branch checking now. (changes something; needs the card's owner trusted) */
  "project.merge-queue.settings.cancel": {
    /** The project's id */
    "project": string;
  };
  /** Switch a project's merge queue on or off, on this computer; turning it off with branches in line needs confirm and removes them from the queue. (changes something; needs the card's owner trusted) */
  "project.merge-queue.switch.set": {
    /** The project's id */
    "project": string;
    /** On (true) or off (false) */
    "on": boolean;
    /** Removing the branches in line is confirmed */
    "confirm"?: boolean;
  };
  /** The files of one folder of a project at a commit, or of one of Sova's own folders; read only, never run. (only looks; needs the card's owner trusted) */
  "project.folder.list": {
    /** The folder: {kind: "project", project, ref, dir} or {kind: "builtin", id} */
    "src": unknown;
  };
  /** One file of such a folder, as text: documents to render, scripts shown, never run. (only looks; needs the card's owner trusted) */
  "project.folder.read": {
    /** The folder: {kind: "project", project, ref, dir} or {kind: "builtin", id} */
    "src": unknown;
    /** The file, inside the folder */
    "path": string;
  };
  /** On a project that lands by request: fast-forward this computer's main (and its folder) to origin's; refused, with why, when the folder has uncommitted edits. (changes something; needs the card's owner trusted) */
  "project.merge-queue.update-local-main": {
    /** The project's id */
    "project": string;
  };
  /** A branch you won't land, gone with everything on it: its folder (only the files you saw listed), its branch at the commit you saw, with no backup, and its chat archived. With dryRun: what would go, and why it can't now. Refused while it is in the queue or its chat or a worker is working. (changes something; needs the card's owner trusted) */
  "project.merge-queue.discard-branch": {
    /** The project's id */
    "project": string;
    /** The branch */
    "branch": string;
    /** The branch's tip the row showed (full commit) */
    "commit": string;
    /** List what would go; delete nothing */
    "dryRun"?: boolean;
    /** The dry run's digest: the folder's files go only while they are still that listing */
    "digest"?: string;
  };
  /** Run Dry Run (Run Dry Run Again) on a setup branch's row: a dry run of the merge and release checks the branch adds or changes on its exact commit, in the merge copy; nothing lands and nothing is saved. While the copy is busy it waits its turn. (changes something; needs the card's owner trusted) */
  "project.merge-queue.dry-run.start": {
    /** The project's id */
    "project": string;
    /** The branch */
    "branch": string;
    /** The branch's tip the row showed (full commit) */
    "commit": string;
  };
  /** Stop Dry Run: stops the running dry run (by its run) at once, freeing the merge copy, or takes a waiting one (by its id) out of the wait. Nothing is blamed; the branch needs a new dry run. (changes something; needs the card's owner trusted) */
  "project.merge-queue.dry-run.stop": {
    /** The project's id */
    "project": string;
    /** The running dry run's run (mr_…) */
    "run"?: string;
    /** A waiting dry run's id (tw_…) */
    "waiting"?: string;
  };
  /** Fix on a branch a failure holds up (its dry run or its landing): sends the failure's whole context to the branch's own chat as your message, asking it to explain and propose a fix, then wait for you. Refused while that chat works or is open in a terminal. (changes something; needs the card's owner trusted) */
  "project.merge-queue.fix": {
    /** The project's id */
    "project": string;
    /** The branch */
    "branch": string;
    /** The commit the failure is at (full) */
    "commit": string;
    /** The failed run (mr_…) */
    "run": string;
  };
  /** Fix in New Chat: starts a fresh coding chat with the failure's whole context as its first message, on a new branch from the target for a failure the target shares (or a check broken on it), else on this branch in its worktree. (changes something; needs the card's owner trusted) */
  "project.merge-queue.fix.new-chat": {
    /** The project's id */
    "project": string;
    /** The branch (the target's name for a check broken on it) */
    "branch": string;
    /** The commit the failure is at (full) */
    "commit": string;
    /** The failed run (mr_…) */
    "run": string;
    /** Always true: start a new chat */
    "newChat": boolean;
    /** A check broken on the target: its id */
    "check"?: string;
  };
  /** Publish a checked branch's pull or merge request with the title and description you reviewed: the spec docs commit, the leak scan, the push, then the request. (changes something; needs the card's owner trusted) */
  "project.merge-queue.request.publish": {
    /** The queue entry (mq_…) */
    "id": string;
    /** The request's title */
    "title": string;
    /** The request's description */
    "body": string;
    /** Open it as a draft */
    "draft"?: boolean;
  };
  /** How the project's branches land (merge locally, pull request, merge request, push branch only), on this computer or in the project's file. (changes something; needs the card's owner trusted) */
  "project.merge-queue.land-how.set": {
    /** The project's id */
    "project": string;
    /** "local", "github-pr", "gitlab-mr" or "push-branch" */
    "how": string;
    /** "computer" (this computer only) or "project" (the project's file) */
    "where": string;
  };
  /** Drop this computer's How it lands choice, so the project file's (or Merge locally) applies. (changes something; needs the card's owner trusted) */
  "project.merge-queue.land-how.clear": {
    /** The project's id */
    "project": string;
  };
  /** How much the queue scans before anything is pushed or published (names and secrets, secrets only, or off), on this computer or in the project's file. Only the user's own click on the page passes. (changes something; needs the card's owner trusted) */
  "project.merge-queue.scan.set": {
    /** The project's id */
    "project": string;
    /** "names-and-secrets", "secrets-only" or "off" */
    "level": string;
    /** "computer" (this computer only) or "project" (the project's file) */
    "where": string;
  };
  /** Drop this computer's choice for the private names and secrets scan, so the project file's (or names and secrets) applies. (changes something; needs the card's owner trusted) */
  "project.merge-queue.scan.clear": {
    /** The project's id */
    "project": string;
  };
  /** Write a branch's summary again after it failed, for the same commit; refused for a summary that worked. (changes something; needs the card's owner trusted) */
  "project.merge-queue.branch-summary.retry": {
    /** The project's id */
    "project": string;
    /** The branch */
    "branch": string;
    /** The full commit id the row shows */
    "commit": string;
  };
  /** Every project's merge queue and open release in one quick read: the run checking now, the line, what waits for you, the newest landings and the release's steps. (only looks; needs the card's owner trusted) */
  "project.merge-queue.landing-summary": Record<string, never>;
  /** How much room a project's merge queue run folders take, how many runs are packed, and what Clean Logs would free. (only looks; needs the card's owner trusted) */
  "project.merge-queue.run-logs": {
    /** The project's id */
    "project": string;
  };
  /** Delete the logs of a project's old finished merge runs (past the newest 10; never a run still checking or one an open or sent-back entry names). Each run keeps its record, verdict and steps. Your own page only. (changes something; needs the card's owner trusted) */
  "project.merge-queue.run-logs.clean": {
    /** The project's id */
    "project": string;
    /** Confirm the deletion (needed) */
    "confirm": boolean;
  };
  /** Run from an empty merge copy: no installed packages, build output or setup kept from earlier runs, every check fresh. On the branch checking now, its run starts again clean; on a failed run whose Land still stands, it checks the same commit again, clean; otherwise the next run is clean. Your own page only. (changes something; needs the card's owner trusted) */
  "project.merge-queue.clean-run": {
    /** The project's id */
    "project": string;
    /** The queue entry (mq_…) it is pressed on; absent: the next run */
    "entry"?: string;
  };
  /** Every test that failed in a merge run and then passed on its rerun, across landings: how often, first and last seen, and the runs that saw it. (only looks; needs the card's owner trusted) */
  "project.merge-queue.flaky": {
    /** The project's id */
    "project": string;
  };
  /** Start a new coding chat on a new branch to fix one flaky test, told the test, how often it failed and the runs and logs that saw it. Your own page only. (changes something; needs the card's owner trusted) */
  "project.merge-queue.flaky.fix": {
    /** The project's id */
    "project": string;
    /** The flaky test's key, as Show Flaky Tests gives it */
    "key": string;
  };
  /** A page of the merge queue's history, newest first: each finished branch, how long it took to land, its runs and why it was sent back. `before` the previous page's `next`; `branch` searches by branch. (only looks; needs the card's owner trusted) */
  "project.merge-queue.history": {
    /** The project's id */
    "project": string;
    /** Only branches whose name contains this */
    "branch"?: string;
    /** The previous page's next */
    "before"?: string;
    /** Rows per page (1–100, default 20) */
    "limit"?: number;
  };
  /** The merge queue's health over the last days: time to land, pass rate, the slowest checks, the flakiest tests, the usual reasons branches are sent back, and clean runs. (only looks; needs the card's owner trusted) */
  "project.merge-queue.health": {
    /** The project's id */
    "project": string;
    /** How many days back (1–366, default 30) */
    "days"?: number;
  };
  /** The merge queue counted over a period (default the last 30 days; the Merge Queue tab's readout reads 7): branches landed, which needed more than one Land and what came before each, conflicts by file and how each ended, send-backs and their answers, Land to landed by what it waited on, how long cards waited on you, pauses, restarts and each check's time; every number names its branches and runs. (only looks; needs the card's owner trusted) */
  "project.merge-queue.history-summary": {
    /** The project's id */
    "project": string;
    /** How many days back from until (1–366) */
    "days"?: number;
    /** The period's start, an ISO date or date-time (default 30 days before until) */
    "since"?: string;
    /** The period's end, an ISO date or date-time, not included (default now) */
    "until"?: string;
  };
  /** What happened in the merge queue, newest first, each with its time, who did it and why: approvals, runs started and restarted, steps, sends back and answers, the merge thread's decisions with what it read, pauses, landings and pushes. Narrowed to an entry, a run, a branch, an actor or a kind; pages back with before. (only looks; needs the card's owner trusted) */
  "project.merge-queue.events": {
    /** The project's id */
    "project": string;
    /** One entry's (mq_…) */
    "entry"?: string;
    /** One run's (mr_…) */
    "run"?: string;
    /** One branch's, every entry of it */
    "branch"?: string;
    /** One actor's: user, queue, thread, chat, reviewer or release */
    "by"?: string;
    /** One kind of change (run-restarted, ruled, paused…) */
    "kind"?: string;
    /** Older than this seq (the last one of the page before) */
    "before"?: number;
    /** How many (1–500, default 100) */
    "limit"?: number;
  };
  /** The merge queue's setup as its overview draws it: the checks and which run when (the folder rules), the review, how it lands and pushes, the private names step; beside it the Setup chat's proposal, read live from that chat's working copy, and what changes. (only looks; needs the card's owner trusted) */
  "project.merge-queue.setup-map": {
    /** The project's id */
    "project": string;
  };
  /** Each version of the merge queue's setup on the main branch, newest first: the commit that brought it in, when, and what it changed. (only looks; needs the card's owner trusted) */
  "project.merge-queue.setup-history": {
    /** The project's id */
    "project": string;
    /** How many versions (1–50, default 20) */
    "limit"?: number;
  };
  /** What needs the user now, as the Overseer's digest has it. (only looks; needs the card's owner trusted) */
  "overseer.attention": Record<string, never>;
  /** What the Overseer can do: its built-in abilities, its limits and the commands its extensions offer it. (only looks; needs the card's owner trusted) */
  "overseer.abilities": Record<string, never>;
  /** The Overseer's to-do list. (only looks; needs the card's owner trusted) */
  "overseer.todo.list": Record<string, never>;
  /** Add a to-do to the Overseer's list. (changes something; needs the card's owner trusted) */
  "overseer.todo.add": {
    /** The to-do */
    "text": string;
    /** An idea it belongs to */
    "idea-id"?: string;
    /** A session it belongs to */
    "session-id"?: string;
  };
  /** Change a to-do's text, mark it done, or link it. (changes something; needs the card's owner trusted) */
  "overseer.todo.update": {
    /** The to-do's id */
    "id": string;
    /** The text you last read, so a newer edit isn't lost */
    "base"?: string;
    /** The new text */
    "text"?: string;
    /** Done or not */
    "done"?: boolean;
    /** An idea it belongs to */
    "idea-id"?: string | null;
    /** A session it belongs to */
    "session-id"?: string | null;
  };
  /** Remove one to-do from the Overseer's list. (changes something; needs the card's owner trusted) */
  "overseer.todo.remove": {
    /** The to-do's id */
    "id": string;
  };
  /** Put the Overseer's to-dos in a new order. (changes something; needs the card's owner trusted) */
  "overseer.todo.reorder": {
    /** Every to-do's id, in the new order */
    "ids": string[];
  };
  /** Remove every done to-do from the Overseer's list. (changes something; needs the card's owner trusted) */
  "overseer.todo.clear-done": Record<string, never>;
  /** The Overseer's ideas backlog. (only looks; needs the card's owner trusted) */
  "overseer.idea.list": Record<string, never>;
  /** One idea from the Overseer's backlog, with its text. (only looks; needs the card's owner trusted) */
  "overseer.idea.get": {
    /** The idea's id (§<project>/<name>) */
    "id": string;
  };
  /** Change an idea's title, status, tags, links or text, or rename it. (changes something; needs the card's owner trusted) */
  "overseer.idea.update": {
    /** The idea's id (§<project>/<name>) */
    "id": string;
    /** The updatedAt you last read, so a newer edit isn't lost */
    "base"?: string;
    /** The new title */
    "title"?: string;
    /** The new status */
    "status"?: string;
    /** The new tags */
    "tags"?: string[];
    /** The new links */
    "links"?: string[];
    /** The new text */
    "text"?: string;
    /** A new id to rename it to */
    "new-id"?: string;
  };
  /** The Overseer's standing notes. (only looks; needs the card's owner trusted) */
  "overseer.notes.get": Record<string, never>;
  /** Replace the Overseer's standing notes. (changes something; needs the card's owner trusted) */
  "overseer.notes.set": {
    /** The new notes */
    "text": string;
    /** The notes you last read, so one the Overseer added meanwhile isn't lost */
    "base"?: string;
  };
  /** The Overseer's conversation, its history, its badge and unread count, and whether it is busy. (only looks; needs the card's owner trusted) */
  "overseer.get": Record<string, never>;
  /** The Overseer's memory switch: on or off, its type and size, and its state. (only looks; needs the card's owner trusted) */
  "overseer.memory.get": Record<string, never>;
  /** Take a chat's row out of Needs you and every count until the chat has something new. (changes something; needs the card's owner trusted) */
  "attention.dismiss": {
    /** The session, by id or by path */
    "session"?: string;
    /** The newest waiting item it covers, in ms since the epoch */
    "since": number;
  };
  /** Put a dismissed chat's row back in Needs you, with no new notification. (changes something; needs the card's owner trusted) */
  "attention.undismiss": {
    /** The session, by id or by path */
    "session"?: string;
  };
  /** The models this server can run, with favorites and the policy's verdicts. (only looks; needs the card's owner trusted) */
  "models.list": Record<string, never>;
  /** The installed extensions and whether each backend answers. (only looks; needs the card's owner trusted) */
  "extensions.list": Record<string, never>;
  /** The configured remote targets, each with its reachability. (only looks; needs the card's owner trusted) */
  "targets.list": Record<string, never>;
  /** The subfolders of a folder, for the folder picker; directory names only. (only looks; needs the card's owner trusted) */
  "folders.list": {
    /** The folder (default: your home folder) */
    "path"?: string;
  };
  /** The folders sessions have run in. (only looks; needs the card's owner trusted) */
  "cwds.list": Record<string, never>;
  /** Every non-ignored file under a folder, as the composer's @-mention index. (only looks; needs the card's owner trusted) */
  "files.list": {
    /** The folder */
    "cwd": string;
  };
  /** Star or unstar one model, as the model picker's star does. (changes something; needs the card's owner trusted) */
  "models.favorite": {
    /** The model, as provider/id */
    "ref": string;
    /** Starred or not */
    "favorite": boolean;
  };
  /** Spending over a range, by day, provider and model. (only looks; needs the card's owner trusted) */
  "usage.costs": {
    /** The range, such as 30d */
    "range"?: string;
    /** Only this provider */
    "provider"?: string;
    /** Only this model */
    "model"?: string;
    /** The time zone (default UTC) */
    "tz"?: string;
  };
  /** Measured reply timing over a range. (only looks; needs the card's owner trusted) */
  "usage.performance": {
    /** The range, such as 30d */
    "range"?: string;
    /** Only this provider */
    "provider"?: string;
    /** Only this model */
    "model"?: string;
    /** The time zone (default UTC) */
    "tz"?: string;
  };
  /** Your time beside agent time over a range, by day, project and session. (only looks; needs the card's owner trusted) */
  "usage.time": {
    /** The range, such as 30d */
    "range"?: string;
    /** Only this By project row (its key) */
    "project"?: string;
    /** The time zone (default UTC) */
    "tz"?: string;
  };
  /** Today's spending. (only looks; needs the card's owner trusted) */
  "usage.today": {
    /** The time zone (default UTC) */
    "tz"?: string;
  };
  /** One session's spending, by session id. (only looks; needs the card's owner trusted) */
  "usage.session": {
    /** The session id */
    "sid": string;
  };
  /** One chat's spending and time, split by its conversations: the chat, then each helper. (only looks; needs the card's owner trusted) */
  "chat.usage": {
    /** The chat's id (its session id) */
    "chat": string;
  };
  /** Several sessions' spending, by session id. (only looks; needs the card's owner trusted) */
  "usage.sessions": {
    /** Session ids, comma-separated */
    "sids": string[];
  };
  /** The price list the usage ledger uses. (only looks; needs the card's owner trusted) */
  "usage.prices": Record<string, never>;
  /** Fetch the price list again. (changes something; needs the card's owner trusted) */
  "usage.prices.refresh": Record<string, never>;
  /** Each provider's usage against its limits, as the sidebar shows it. (only looks; needs the card's owner trusted) */
  "insights.usage": Record<string, never>;
  /** One usage chart's recorded readings. (only looks; needs the card's owner trusted) */
  "insights.usage.history": {
    /** The series */
    "series": string;
    /** The window */
    "window": string;
    /** Readings around this time (epoch ms) */
    "at"?: number;
  };
  /** Ask each provider for its usage again, then the readings as the sidebar shows them. (changes something; needs the card's owner trusted) */
  "insights.usage.refresh": Record<string, never>;
  /** Every approved schedule and its state. (only looks; needs the card's owner trusted) */
  "schedule.list": Record<string, never>;
  /** The playbooks Sova ships, yours, and a folder's project ones, with each project schedule's state. (only looks; needs the card's owner trusted) */
  "playbook.list": {
    /** A folder whose project playbooks to list */
    "cwd"?: string;
  };
  /** Open the card of a playbook with a description: a new draft, or the chat's open draft of it. Starts nothing. (changes something; needs the card's owner trusted) */
  "playbook.run.open": {
    /** The playbook: { source: sova | user | project, id } */
    "playbook": unknown;
    /** The folder the run belongs to (default: the chat's) */
    "cwd"?: string;
    /** The chat showing the card, by id or by path */
    "session"?: string;
    /** Words that go with the card */
    "text"?: string;
  };
  /** The playbook cards a chat shows, started from or conducts, newest first, each as the card draws it. (only looks; needs the card's owner trusted) */
  "playbook.run.list": {
    /** The chat, by id or by path */
    "session"?: string;
  };
  /** One playbook run's card: its choices, who runs on which model and why, the steps, and what blocks Start; after Start, the plan it froze. (only looks; needs the card's owner trusted) */
  "playbook.run.get": {
    /** The run's id (pr_…) */
    "run": string;
  };
  /** Change a card before Start: anyone may fill in its choices; the chat showing the card, like the person's page, also sets its members' models and efforts, optional members, notes, optional stops and cycle settings. Names the revision it changes; a stale one is refused. (changes something; needs the card's owner trusted) */
  "playbook.run.edit": {
    /** The run's id (pr_…) */
    "run": string;
    /** The card's revision you are changing */
    "revision": number;
    /** { choices?: { <choice id>: value }, roles?: { <member id>: { pick?: { model, effort? }, on?, note? } }, teams?: { <team id>: { note } }, stops?: { <step id>: boolean }, cycle?: { max?, askEvery?, until? } } */
    "edits": unknown;
  };
  /** This computer's MCP servers: each one's name, where it comes from, its state, tool count, tool names and last Check. Never a secret's value. (only looks; needs the card's owner trusted) */
  "mcp.servers.list": Record<string, never>;
  /** One MCP server's status, by its row id from the list. Never a secret's value. (only looks; needs the card's owner trusted) */
  "mcp.server.status": {
    /** The server's row id */
    "id": string;
  };
  /** The draft specs conversations proposed, in every project or one, waiting for review. (only looks; needs the card's owner trusted) */
  "draft-spec.list": {
    /** Only this project's (its id) */
    "project"?: string;
    /** Only this session's (its id) */
    "session-id"?: string;
  };
  /** The Agents page's workers and teams. (only looks; needs the card's owner trusted) */
  "insights.agents": {
    /** 1 adds each session's output tokens (the board's Tokens/min) */
    "tokens"?: string;
  };
  /** The git worktrees each session touches. (only looks; needs the card's owner trusted) */
  "insights.worktrees": {
    /** Session paths, comma-separated */
    "paths": string[];
  };
  /** The workers a session's pane lists under Show More. (only looks; needs the card's owner trusted) */
  "insights.session.workers": {
    /** The session */
    "session"?: string;
  };
  /** A team member's inbox, read-only: its items, or with an item id that item's whole message. (only looks; needs the card's owner trusted) */
  "insights.session.inbox": {
    /** The session that owns the team */
    "session"?: string;
    /** The team id (team_01) */
    "team": string;
    /** The member's worker id (ag_03) */
    "worker": string;
    /** An item id (i_2a): answer that item's whole message */
    "item"?: string;
  };
  /** What this server runs: its start, its commit and its runtime. (only looks; needs the card's owner trusted) */
  "sova.health": Record<string, never>;
  /** Restart this machine's Sova through the service that runs it, a few seconds after answering. Chats keep running; open tabs reconnect. Refused when no service runs this copy or an upgrade runs. (changes something; needs the card's owner trusted) */
  "server.restart": Record<string, never>;
  /** Sova's own switches, from Alignment and Experimental. (only looks; needs the card's owner trusted) */
  "settings.sova.get": Record<string, never>;
  /** The model policy: which models are disabled. (only looks; needs the card's owner trusted) */
  "settings.models.get": Record<string, never>;
  /** How the server's last check of Ollama Cloud's model list went, and the models it added this week. (only looks; needs the card's owner trusted) */
  "settings.models.check.status": Record<string, never>;
  /** Check Ollama Cloud's model list now, as Settings → Models' Check now does; answers once it is done. (changes something; needs the card's owner trusted) */
  "settings.models.check": Record<string, never>;
  /** How many requests each provider may run at once. (only looks; needs the card's owner trusted) */
  "settings.provider-limits.get": Record<string, never>;
  /** The align mode's writing style and Visuals. (only looks; needs the card's owner trusted) */
  "settings.align.get": Record<string, never>;
  /** Legacy Delegate routing (mode-delegate.json): the profile library's seed and fallback, not what Settings → Profiles shows. (only looks; needs the card's owner trusted) */
  "settings.delegate.get": Record<string, never>;
  /** The legacy spec writer (mode-spec.json): the profile library's seed and fallback, not what Settings → Profiles shows. (only looks; needs the card's owner trusted) */
  "settings.spec.get": Record<string, never>;
  /** The coordinator and monitor every new team gets. (only looks; needs the card's owner trusted) */
  "settings.team.get": Record<string, never>;
  /** Which model writes the sidebar's summary line. (only looks; needs the card's owner trusted) */
  "settings.summarizer.get": Record<string, never>;
  /** The Overseer's model and behaviour. (only looks; needs the card's owner trusted) */
  "settings.overseer.get": Record<string, never>;
  /** The memory mode's settings. (only looks; needs the card's owner trusted) */
  "settings.memory.get": Record<string, never>;
  /** The subagent profile library. (only looks; needs the card's owner trusted) */
  "settings.subagents.get": Record<string, never>;
  /** Save the align mode's Eagerness, writing style and Visuals. (changes something; needs the card's owner trusted) */
  "settings.align.set": {
    /** The writing style */
    "style"?: unknown;
    /** The Visuals */
    "visuals"?: unknown;
    /** The Eagerness: "careful", or omitted for Eager */
    "eagerness"?: unknown;
  };
  /** Settings → Search: the local search service's switch and state (off, building, starting, running, can't start and why), the container engine found, which search sources are available and which helper programs were found. (only looks; needs the card's owner trusted) */
  "settings.search.get": Record<string, never>;
  /** Turn the local search service on (Sova builds its image when missing; it starts at the first search) or off (its container is removed). (changes something; needs the card's owner trusted) */
  "settings.search.set": {
    /** true turns it on, false off */
    "localService": boolean;
  };
  /** Try starting the local search service now, after it couldn't start, without waiting for the next search. Refused while it is off. (changes something; needs the card's owner trusted) */
  "settings.search.local.start": Record<string, never>;
  /** The Sova-wide settings cards a Create chat prepared: waiting, and recently applied or dismissed. (only looks; needs the card's owner trusted) */
  "settings.cards.get": Record<string, never>;
  /** Dismiss a Sova-wide settings card a Create chat prepared. Nothing changes. (changes something; needs the card's owner trusted) */
  "settings.cards.withdraw": {
    /** The card's id (sw_…) */
    "card": string;
  };
  /** Set or clear the model and thinking every organization's Project Assistant uses unless it picks its own. (changes something; needs the card's owner trusted) */
  "settings.assistant-default.set": {
    /** The default: {model: "provider/model", thinking?}, or null to clear it */
    "assistant": unknown;
  };
  /** Send the test notification to every registered device. (changes something; needs the card's owner trusted) */
  "push.test": Record<string, never>;
  /** The record of calls made with the token, newest first: who (a chat's key, or none), the command, the route and its status; never their params. (only looks; needs the card's owner trusted) */
  "audit.list": {
    /** At most this many rows (1 to 1000, default 100) */
    "limit"?: number;
    /** Only this caller's rows (chat:<id>, unattributed or no-key) */
    "caller"?: string;
    /** Only the rows naming this command */
    "command"?: string;
  };
  /** Open a new chat in an owner request's project with the request in it as a note; nothing is sent until you write. (changes something; needs the card's owner trusted) */
  "org.owner.request.chat": {
    /** The organization's id */
    "org-id": string;
    /** The owner request's id (or_…) */
    "request-id": string;
  };
  /** Mark an owner request done. (changes something; needs the card's owner trusted) */
  "org.owner.request.done": {
    /** The organization's id */
    "org-id": string;
    /** The owner request's id (or_…) */
    "request-id": string;
  };
  /** Decline an owner request. (changes something; needs the card's owner trusted) */
  "org.owner.request.decline": {
    /** The organization's id */
    "org-id": string;
    /** The owner request's id (or_…) */
    "request-id": string;
  };
  /** Note an owner request the owner closed while it was being worked on: its Needs you item ends. (changes something; needs the card's owner trusted) */
  "org.owner.request.noted": {
    /** The organization's id */
    "org-id": string;
    /** The owner request's id (or_…) */
    "request-id": string;
  };
  /** The versions of a project on the owner's page, each with its summary as kept (automatic, the team's rewrite, hidden). (only looks; needs the card's owner trusted) */
  "org.project.versions": {
    /** The organization's id */
    "org-id": string;
    /** The project's id */
    "project-id": string;
  };
  /** Replace a version's summary on the owner's page with your own words. (changes something; needs the card's owner trusted) */
  "org.project.version.rewrite": {
    /** The organization's id */
    "org-id": string;
    /** The project's id */
    "project-id": string;
    /** The version's copy (its instance id) */
    "instance": string;
    /** The summary the owner reads */
    "text": string;
  };
  /** Show a version's automatic summary again instead of your rewrite. (changes something; needs the card's owner trusted) */
  "org.project.version.automatic": {
    /** The organization's id */
    "org-id": string;
    /** The project's id */
    "project-id": string;
    /** The version's copy (its instance id) */
    "instance": string;
  };
  /** Hide a version's summary from the owner and their assistant. (changes something; needs the card's owner trusted) */
  "org.project.version.hide": {
    /** The organization's id */
    "org-id": string;
    /** The project's id */
    "project-id": string;
    /** The version's copy (its instance id) */
    "instance": string;
  };
  /** Show a hidden version summary to the owner again. (changes something; needs the card's owner trusted) */
  "org.project.version.show": {
    /** The organization's id */
    "org-id": string;
    /** The project's id */
    "project-id": string;
    /** The version's copy (its instance id) */
    "instance": string;
  };
  /** The Claude login every project of an organization follows unless it picks its own. (only looks; needs the card's owner trusted) */
  "org.claude-login.get": {
    /** The organization's id */
    "org-id": string;
  };
  /** Choose the Claude login an organization's projects follow: a login id (default: this computer's own) or none. Kept on this computer. (changes something; needs the card's owner trusted) */
  "org.claude-login.set": {
    /** The organization's id */
    "org-id": string;
    /** A login id, or none */
    "login": string;
  };
  /** Stop a chat's reply, as its Stop button does, and wait until it has stopped. (changes something; needs the card's owner trusted) */
  "chat.stop": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
  };
  /** Compact a chat's context now, as /compact does, and wait for the outcome. (changes something; needs the card's owner trusted) */
  "chat.compact": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
    /** What the summary should keep */
    "instructions"?: string;
  };
  /** Rewind a chat to just before one of its messages; the answer holds that message's text. (changes something; needs the card's owner trusted) */
  "chat.rewind": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
    /** The user message's transcript row id */
    "entry": string;
  };
  /** Redo the reply an assistant row belongs to, with the chat's current model. (changes something; needs the card's owner trusted) */
  "chat.regenerate": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
    /** The assistant row's transcript id */
    "entry": string;
  };
  /** Remove one still-unsent message from a chat's queue. (changes something; needs the card's owner trusted) */
  "chat.queue.remove": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
    /** The queued message's id */
    "item": string;
  };
  /** Reload a chat on the server's current code, now or at its next quiet moment. (changes something; needs the card's owner trusted) */
  "chat.reload-code": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
  };
  /** The commands running in a chat from shell mode: id, command (none for a `!!` one) and when each started. (only looks; needs the card's owner trusted) */
  "chat.shell.list": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
  };
  /** Stop one command running in a chat from shell mode, as its card's Stop Command does, and wait until it has stopped. (changes something; needs the card's owner trusted) */
  "chat.shell.stop": {
    /** The session, by id or by path */
    "session"?: string;
    /** How long to wait for the outcome, in ms (0 to 300000; default 30000). Past it the answer is `unknown` (exit 5), never a retry */
    "wait"?: number;
    /** The command's run id (from List Commands) */
    "command": string;
  };
  /** Run a command of a project mode that is on in a chat, from the version the chat approved. (changes something; needs the card's owner trusted) */
  "chat.mode-command": {
    /** The session, by id or by path */
    "session"?: string;
    /** The project mode's id */
    "mode": string;
    /** The command's name */
    "name": string;
    /** The command's arguments, a JSON object */
    "args"?: unknown;
  };
  /** A chat's design runs and designs, without their pages. (only looks; needs the card's owner trusted) */
  "design.list": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
  };
  /** A design's finished page as text: the newest, or the version asked for. (only looks; needs the card's owner trusted) */
  "design.page": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
    /** The version number */
    "version"?: number;
  };
  /** Replace a run's Lookbook Setup card before it starts. Takes the whole setup. (changes something; needs the card's owner trusted) */
  "design.setup.set": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design run's id */
    "run": string;
    /** The whole setup: brief, models, directions */
    "setup": unknown;
  };
  /** Hide or show one provider's models on a run's open Setup card. Remembered for later cards; hidden models are unticked. (changes something; needs the card's owner trusted) */
  "design.setup.hide": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design run's id */
    "run": string;
    /** The provider's section id on the card: claude, gpt, zai, deepseek, google, ollama-cloud, ollama, … */
    "section": string;
    /** true hides it, false shows it again */
    "hidden": boolean;
  };
  /** Start a Lookbook run's Creative Director, which writes its Design Brief. The designs start from the brief, by the user's click. (changes something; needs the card's owner trusted) */
  "design.start": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design run's id */
    "run": string;
  };
  /** Send a design's session a message. It waits if the session is busy. (changes something; needs the card's owner trusted) */
  "design.message": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
    /** What to say to the design */
    "text": string;
    /** A key you make: sending again under it delivers nothing twice */
    "key": string;
  };
  /** Hand a design back with what to change: it looks at its page at desktop and phone width and fixes it. (changes something; needs the card's owner trusted) */
  "design.refine": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
    /** What to say to the design */
    "text": string;
    /** A key you make: sending again under it delivers nothing twice */
    "key": string;
    /** Quick prompts to add */
    "quick"?: string[];
  };
  /** Try a failed design again, or start a stopped one again, in a fresh session. (changes something; needs the card's owner trusted) */
  "design.retry": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
  };
  /** Send a chat's Lookbook Creative Director a message. It waits if the Creative Director is busy. (changes something; needs the card's owner trusted) */
  "design.coordinator.message": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** What to say to the Creative Director */
    "text": string;
    /** A key you make: sending again under it delivers nothing twice */
    "key": string;
  };
  /** Stop a design that is queued or being written. What it had written is kept as a still; one stopped mid-change keeps its last version. (changes something; needs the card's owner trusted) */
  "design.stop": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
  };
  /** Set a design aside in its Lookbook's Removed section, stopping it first if it is being written. Nothing is deleted. (changes something; needs the card's owner trusted) */
  "design.remove": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
  };
  /** Put a removed design back where it was, as it was. (changes something; needs the card's owner trusted) */
  "design.restore": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
  };
  /** What a chat's designs were told, in time order: each Full Prompt revision, each Start, every message a design was given and the version it led to, and each stop, removal and restore. Never a page's code. (only looks; needs the card's owner trusted) */
  "design.history": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
  };
  /** Take back a message a design hasn't been handed yet. It is never delivered. One being handed over stays. (changes something; needs the card's owner trusted) */
  "design.waiting.remove": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
    /** The waiting message's key, as design.list gives it */
    "key": string;
  };
  /** Take back a message the Creative Director hasn't been handed yet. It is never delivered. One being handed over stays. (changes something; needs the card's owner trusted) */
  "design.coordinator.waiting.remove": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The waiting message's key, as design.list gives it */
    "key": string;
  };
  /** Remove one design from its chat. (changes something; needs the card's owner trusted) */
  "design.delete": {
    /** The chat the designs belong to, by id or by path */
    "session"?: string;
    /** The design's label (A, B, … AA) */
    "label": string;
  };
  /** Whether logins can be reserved for groups of computers, what a linked computer in no group gets, the texts chats show, the groups (each a label and the callers in it) and which login is reserved for which group. (only looks; needs the card's owner trusted) */
  "login-reservations.get": Record<string, never>;
  /** Turn login reservations on or off, and optionally set what a linked computer in no group gets and replace the texts chats show and the whole list of groups. Off, nobody uses a reserved login until they are on again or it is unreserved. A group dropped from the list leaves its logins reserved and unused until it is listed again or they are unreserved; a caller may be in one group only. (changes something; needs the card's owner trusted) */
  "login-reservations.set": {
    /** Reservations on (true) or off (false) */
    "on": boolean;
    /** What a linked computer in no group gets while on: no Claude login (refuse), or the logins nobody reserved (unreserved). Left out, it stays as it is */
    "unlisted-peers"?: "refuse" | "unreserved";
    /** Optional texts {noLogin, limited, signIn, off}, plain text of at most 200 characters each */
    "texts"?: unknown;
    /** Optional list of groups [{id, label, callers}], replacing the current list */
    "groups"?: unknown;
  };
  /** Add a group of computers, or replace one: its label and the callers in it (peer:<node id>, operator or ext:<id>). A caller may be in one group only. (changes something; needs the card's owner trusted) */
  "login-reservations.group.set": {
    /** The group's id: 1 to 64 letters, digits, dots, dashes or underscores */
    "group": string;
    /** The group's name, at most 80 characters */
    "label": string;
    /** The callers in the group; at most 512 in all groups together */
    "callers": string[];
  };
  /** Remove a group. The logins reserved for it stay reserved and nobody uses them, until a group with the same id is added again, the computer that moved one here takes it back, or they are unreserved. (changes something; needs the card's owner trusted) */
  "login-reservations.group.delete": {
    /** The group's id: 1 to 64 letters, digits, dots, dashes or underscores */
    "group": string;
  };
  /** Reserve a Claude login on this computer for a listed group: only chats its computers start use it. Its project and organization choices go back to No preference. (changes something; needs the card's owner trusted) */
  "login-reservations.login.reserve": {
    /** The login's id (l-…) */
    "login": string;
    /** A listed group's id */
    "group": string;
  };
  /** Make a reserved Claude login on this computer an ordinary one again, usable by everyone here; also one whose group was removed. (changes something; needs the card's owner trusted) */
  "login-reservations.login.unreserve": {
    /** The login's id (l-…) */
    "login": string;
  };
  /** What a transport of a chat would carry and leave, and why it can't start now; with `peer`, that device's answer. (only looks; needs the card's owner trusted) */
  "transport.preview": {
    /** The chat, by its path */
    "session"?: string;
    /** One of your devices, by its peer id */
    "peer"?: string;
  };
  /** This device's transports, a chat's only with `session` (its id). (only looks; needs the card's owner trusted) */
  "transport.list": {
    /** The chat's id */
    "chat"?: string;
  };
  /** One transport: its state, its steps, and what it needs from you. (only looks; needs the card's owner trusted) */
  "transport.get": {
    /** The transport's id (tr_…) */
    "transport": string;
  };
  /** Whether a Moved row can come back: Move Back, Copy Back, or why neither. (only looks; needs the card's owner trusted) */
  "transport.back": {
    /** The transport's id (tr_…) */
    "transport": string;
  };
  /** Only your click on this device's page starts one; anything else is refused and nothing is sent. (changes something; needs the card's owner trusted) */
  "transport.start": {
    /** The chat, by its path */
    "session"?: string;
    /** The device, by its peer id */
    "peer": string;
    /** Move or Copy */
    "mode": "move" | "copy";
    /** The folder on that device */
    "folder": string;
  };
  /** Only your click: continue a transport that needs you from what already arrived. (changes something; needs the card's owner trusted) */
  "transport.retry": {
    /** The transport's id (tr_…) */
    "transport": string;
  };
  /** Only your click: stop a transport and remove what arrived on the other device; the chat carries on here. (changes something; needs the card's owner trusted) */
  "transport.cancel": {
    /** The transport's id (tr_…) */
    "transport": string;
  };
  /** Only your click: stop the helpers a Move waits for, so it goes on. (changes something; needs the card's owner trusted) */
  "transport.interrupt": {
    /** The transport's id (tr_…) */
    "transport": string;
  };
  /** Only your click: bring a Moved chat back here while nothing happened to it there. (changes something; needs the card's owner trusted) */
  "transport.move-back": {
    /** The transport's id (tr_…) */
    "transport": string;
  };
  /** Only your click on this device's page: set the host values an arrived transport's card asks for, in this device's host.json for the project. (changes something; needs the card's owner trusted) */
  "transport.host-values": {
    /** The transport's id (tr_…) */
    "transport": string;
    /** Each asked host value's name and its value */
    "values": unknown;
  };
  /** Only your click on a device's page: let the Transport agent download what its card lists, from exactly the sites listed. (changes something; needs the card's owner trusted) */
  "transport.allow-downloads": {
    /** The transport's id (tr_…) */
    "transport": string;
    /** The download list's id (dl_…), as the card shows it */
    "plan": string;
  };
  /** Only your click on a device's page: tell the Transport agent you ran the command its card shows, which it can't run itself. (changes something; needs the card's owner trusted) */
  "transport.admin-done": {
    /** The transport's id (tr_…) */
    "transport": string;
    /** The command's id (ad_…), as the card shows it */
    "step": string;
  };
  /** Only your click on a device's page: copy the one file the Transport agent's card names from the device the chat came from to the same path in this home, once, never over a file already there. (changes something; needs the card's owner trusted) */
  "transport.bring-file": {
    /** The transport's id (tr_…) */
    "transport": string;
    /** The file's id (of_…), as the card shows it */
    "file": string;
  };
  /** Only your click on a device's page: tell the Transport agent you put the file its card names in place yourself. (changes something; needs the card's owner trusted) */
  "transport.placed-file": {
    /** The transport's id (tr_…) */
    "transport": string;
    /** The file's id (of_…), as the card shows it */
    "file": string;
  };
  /** The folder this computer keeps its chats in, whether a variable sets it, whether it is there, and the latest move. (only looks; needs the card's owner trusted) */
  "chats-folder.get": Record<string, never>;
  /** What moving every chat to a folder would copy (chats, files, size, free space there, a live-sync service it is in), or why it can't. (only looks; needs the card's owner trusted) */
  "chats-folder.preview": {
    /** The folder to move every chat to (a new or empty one; one that holds files gets a sova-chats folder inside it) */
    "folder": string;
  };
  /** Only your click in Settings → General moves your chats; anything else is refused and nothing is moved. (changes something; needs the card's owner trusted) */
  "chats-folder.move": {
    /** The folder to move every chat to (a new or empty one; one that holds files gets a sova-chats folder inside it) */
    "folder": string;
  };
  /** Only your click cancels a move, before it switches to the new folder; your chats stay where they were. (changes something; needs the card's owner trusted) */
  "chats-folder.cancel": Record<string, never>;
}

/** Whether each command only looks or changes something; a view runs either only once its owner is trusted. */
export const COMMAND_EFFECTS: Record<CommandId, "looks" | "changes"> = {
  "session.list": "looks",
  "session.get": "looks",
  "session.read": "looks",
  "session.senders.get": "looks",
  "session.create": "changes",
  "session.scratch.create": "changes",
  "session.scratch.delete": "changes",
  "session.scratch.delete-all": "changes",
  "session.title.set": "changes",
  "session.title.reset": "changes",
  "session.tags.set": "changes",
  "session.labels.set": "changes",
  "session.labels.get": "looks",
  "session.archive": "changes",
  "session.unarchive": "changes",
  "session.configure": "changes",
  "session.mode.get": "looks",
  "session.mode.set": "changes",
  "session.profile.switch": "changes",
  "session.profile.switch.cancel": "changes",
  "session.send": "changes",
  "session.fork": "changes",
  "session.draft.get": "looks",
  "session.shell.output": "looks",
  "session.draft.set": "changes",
  "session.sandbox.set": "changes",
  "session.tools.get": "looks",
  "session.time-spent": "looks",
  "session.align.triage": "looks",
  "session.workers.checks": "looks",
  "session.context": "looks",
  "session.context.file": "looks",
  "session.file": "looks",
  "session.folder-approvals.get": "looks",
  "session.folder-approvals.set": "changes",
  "session.approval.set": "changes",
  "session.context.view": "looks",
  "session.group.list": "looks",
  "session.group.create": "changes",
  "session.group.rename": "changes",
  "session.group.delete": "changes",
  "session.group.assign": "changes",
  "session.group.send": "changes",
  "session.insights": "looks",
  "worker.resume": "changes",
  "session.offers.get": "looks",
  "session.offers.show": "changes",
  "session.offers.choose": "changes",
  "session.offers.snooze": "changes",
  "session.offers.unsnooze": "changes",
  "session.card.post": "changes",
  "session.card.get": "looks",
  "session.merge-cards": "looks",
  "session.card.answer": "changes",
  "session.cleanup": "changes",
  "session.title.auto": "changes",
  "session.title.shorten": "changes",
  "session.worktree.summary": "looks",
  "session.worktree.status": "looks",
  "session.worktree.retirement": "looks",
  "session.worktree.remove": "changes",
  "session.worktree.restore": "changes",
  "session.worktree.mark": "changes",
  "session.diff.summary": "looks",
  "session.job.list": "looks",
  "session.job.stop": "changes",
  "session.pairs.list": "looks",
  "session.pairs.unpair": "changes",
  "session.pairs.resume": "changes",
  "project.verb.create": "changes",
  "project.verb.up": "changes",
  "project.verb.down": "changes",
  "project.verb.apply": "changes",
  "project.verb.status": "looks",
  "project.verb.logs": "looks",
  "project.verb.reset": "changes",
  "project.verb.teardown": "changes",
  "project.verb.doctor": "looks",
  "project.verb.conform": "changes",
  "project.verb.test": "changes",
  "project.verb.share": "changes",
  "project.verb.revoke": "changes",
  "project.verb.deploy.check": "looks",
  "project.verb.deploy.plan": "changes",
  "project.verb.deploy.run": "changes",
  "project.verb.deploy.status": "looks",
  "project.verb.deploy.logs": "looks",
  "project.verb.deploy.rollback": "changes",
  "project.verb.deploy.request": "changes",
  "project.verb.merge.status": "looks",
  "project.verb.merge.logs": "looks",
  "project.verb.merge.add": "changes",
  "project.verb.merge.cancel": "changes",
  "project.verb.merge.pause": "changes",
  "project.verb.merge.resume": "changes",
  "project.verb.merge.note": "changes",
  "project.verb.merge.extend": "changes",
  "project.verb.merge.resolve": "changes",
  "project.verb.merge.answer": "changes",
  "project.verb.merge.review": "changes",
  "project.verb.merge.retry": "changes",
  "project.verb.merge.setup": "changes",
  "project.verb.merge.ask": "changes",
  "project.verb.merge.reply": "changes",
  "project.verb.merge.fresh": "changes",
  "project.verb.merge.clear": "changes",
  "project.verb.merge.hold": "changes",
  "project.verb.merge.try": "changes",
  "project.verb.merge.restart": "changes",
  "project.verb.merge.live": "looks",
  "project.verb.merge.test": "changes",
  "project.verb.merge.names": "changes",
  "project.verb.merge.rule": "changes",
  "project.verb.merge.respond": "changes",
  "project.verb.merge.stop-try": "changes",
  "project.verb.merge.events": "looks",
  "project.verb.merge.history": "looks",
  "project.verb.merge.add-set": "changes",
  "project.verb.release.status": "looks",
  "project.verb.release.logs": "looks",
  "project.verb.release.request": "changes",
  "project.verb.release.start": "changes",
  "project.verb.release.step": "changes",
  "project.verb.release.notes": "changes",
  "project.verb.release.continue": "changes",
  "project.verb.release.retry": "changes",
  "project.verb.release.publish": "changes",
  "project.verb.release.abandon": "changes",
  "project.verb.release.withdraw": "changes",
  "project.verb.release.note": "changes",
  "project.services.view": "looks",
  "project.overseer.idea.list": "looks",
  "project.overseer.idea.get": "looks",
  "project.overseer.idea.add": "changes",
  "project.overseer.idea.update": "changes",
  "project.overseer.todo.list": "looks",
  "project.overseer.todo.add": "changes",
  "project.overseer.todo.update": "changes",
  "project.overseer.todo.remove": "changes",
  "project.overseer.todo.reorder": "changes",
  "project.overseer.todo.clear-done": "changes",
  "project.overseer.get": "looks",
  "project.overseer.actions": "looks",
  "project.overseer.memory.get": "looks",
  "project.list": "looks",
  "project.glance": "looks",
  "project.get": "looks",
  "project.create": "changes",
  "project.update": "changes",
  "project.claude-login.get": "looks",
  "project.claude-login.set": "changes",
  "project.skills.get": "looks",
  "project.skills.set": "changes",
  "project.context-files.get": "looks",
  "project.context-files.set": "changes",
  "project.coding.start": "changes",
  "project.setup.get": "looks",
  "project.setup.open": "changes",
  "project.setup.merge": "changes",
  "project.verbs.open": "changes",
  "project.verbs.chat.get": "looks",
  "project.verbs.chat.fresh": "changes",
  "project.icon.get": "looks",
  "project.icon.upload": "changes",
  "project.icon.letters": "changes",
  "project.icon.remove": "changes",
  "project.archive": "changes",
  "project.unarchive": "changes",
  "project.copies.running": "looks",
  "project.preview.off": "changes",
  "project.worktree.list": "looks",
  "project.worktree.merge": "changes",
  "project.worktree.remove": "changes",
  "project.files.list": "looks",
  "project.offers.list": "looks",
  "project.cards.list": "looks",
  "project.settings.get": "looks",
  "project.settings.history": "looks",
  "project.settings.undo": "changes",
  "project.settings.propose.withdraw": "changes",
  "project.overseer.settings.set": "changes",
  "project.costs": "looks",
  "project.merge-queue.settings.get": "looks",
  "project.merge-queue.models.set": "changes",
  "project.merge-queue.settings.save": "changes",
  "project.merge-queue.settings.cancel": "changes",
  "project.merge-queue.switch.set": "changes",
  "project.folder.list": "looks",
  "project.folder.read": "looks",
  "project.merge-queue.update-local-main": "changes",
  "project.merge-queue.discard-branch": "changes",
  "project.merge-queue.dry-run.start": "changes",
  "project.merge-queue.dry-run.stop": "changes",
  "project.merge-queue.fix": "changes",
  "project.merge-queue.fix.new-chat": "changes",
  "project.merge-queue.request.publish": "changes",
  "project.merge-queue.land-how.set": "changes",
  "project.merge-queue.land-how.clear": "changes",
  "project.merge-queue.scan.set": "changes",
  "project.merge-queue.scan.clear": "changes",
  "project.merge-queue.branch-summary.retry": "changes",
  "project.merge-queue.landing-summary": "looks",
  "project.merge-queue.run-logs": "looks",
  "project.merge-queue.run-logs.clean": "changes",
  "project.merge-queue.clean-run": "changes",
  "project.merge-queue.flaky": "looks",
  "project.merge-queue.flaky.fix": "changes",
  "project.merge-queue.history": "looks",
  "project.merge-queue.health": "looks",
  "project.merge-queue.history-summary": "looks",
  "project.merge-queue.events": "looks",
  "project.merge-queue.setup-map": "looks",
  "project.merge-queue.setup-history": "looks",
  "overseer.attention": "looks",
  "overseer.abilities": "looks",
  "overseer.todo.list": "looks",
  "overseer.todo.add": "changes",
  "overseer.todo.update": "changes",
  "overseer.todo.remove": "changes",
  "overseer.todo.reorder": "changes",
  "overseer.todo.clear-done": "changes",
  "overseer.idea.list": "looks",
  "overseer.idea.get": "looks",
  "overseer.idea.update": "changes",
  "overseer.notes.get": "looks",
  "overseer.notes.set": "changes",
  "overseer.get": "looks",
  "overseer.memory.get": "looks",
  "attention.dismiss": "changes",
  "attention.undismiss": "changes",
  "models.list": "looks",
  "extensions.list": "looks",
  "targets.list": "looks",
  "folders.list": "looks",
  "cwds.list": "looks",
  "files.list": "looks",
  "models.favorite": "changes",
  "usage.costs": "looks",
  "usage.performance": "looks",
  "usage.time": "looks",
  "usage.today": "looks",
  "usage.session": "looks",
  "chat.usage": "looks",
  "usage.sessions": "looks",
  "usage.prices": "looks",
  "usage.prices.refresh": "changes",
  "insights.usage": "looks",
  "insights.usage.history": "looks",
  "insights.usage.refresh": "changes",
  "schedule.list": "looks",
  "playbook.list": "looks",
  "playbook.run.open": "changes",
  "playbook.run.list": "looks",
  "playbook.run.get": "looks",
  "playbook.run.edit": "changes",
  "mcp.servers.list": "looks",
  "mcp.server.status": "looks",
  "draft-spec.list": "looks",
  "insights.agents": "looks",
  "insights.worktrees": "looks",
  "insights.session.workers": "looks",
  "insights.session.inbox": "looks",
  "sova.health": "looks",
  "server.restart": "changes",
  "settings.sova.get": "looks",
  "settings.models.get": "looks",
  "settings.models.check.status": "looks",
  "settings.models.check": "changes",
  "settings.provider-limits.get": "looks",
  "settings.align.get": "looks",
  "settings.delegate.get": "looks",
  "settings.spec.get": "looks",
  "settings.team.get": "looks",
  "settings.summarizer.get": "looks",
  "settings.overseer.get": "looks",
  "settings.memory.get": "looks",
  "settings.subagents.get": "looks",
  "settings.align.set": "changes",
  "settings.search.get": "looks",
  "settings.search.set": "changes",
  "settings.search.local.start": "changes",
  "settings.cards.get": "looks",
  "settings.cards.withdraw": "changes",
  "settings.assistant-default.set": "changes",
  "push.test": "changes",
  "audit.list": "looks",
  "org.owner.request.chat": "changes",
  "org.owner.request.done": "changes",
  "org.owner.request.decline": "changes",
  "org.owner.request.noted": "changes",
  "org.project.versions": "looks",
  "org.project.version.rewrite": "changes",
  "org.project.version.automatic": "changes",
  "org.project.version.hide": "changes",
  "org.project.version.show": "changes",
  "org.claude-login.get": "looks",
  "org.claude-login.set": "changes",
  "chat.stop": "changes",
  "chat.compact": "changes",
  "chat.rewind": "changes",
  "chat.regenerate": "changes",
  "chat.queue.remove": "changes",
  "chat.reload-code": "changes",
  "chat.shell.list": "looks",
  "chat.shell.stop": "changes",
  "chat.mode-command": "changes",
  "design.list": "looks",
  "design.page": "looks",
  "design.setup.set": "changes",
  "design.setup.hide": "changes",
  "design.start": "changes",
  "design.message": "changes",
  "design.refine": "changes",
  "design.retry": "changes",
  "design.coordinator.message": "changes",
  "design.stop": "changes",
  "design.remove": "changes",
  "design.restore": "changes",
  "design.history": "looks",
  "design.waiting.remove": "changes",
  "design.coordinator.waiting.remove": "changes",
  "design.delete": "changes",
  "login-reservations.get": "looks",
  "login-reservations.set": "changes",
  "login-reservations.group.set": "changes",
  "login-reservations.group.delete": "changes",
  "login-reservations.login.reserve": "changes",
  "login-reservations.login.unreserve": "changes",
  "transport.preview": "looks",
  "transport.list": "looks",
  "transport.get": "looks",
  "transport.back": "looks",
  "transport.start": "changes",
  "transport.retry": "changes",
  "transport.cancel": "changes",
  "transport.interrupt": "changes",
  "transport.move-back": "changes",
  "transport.host-values": "changes",
  "transport.allow-downloads": "changes",
  "transport.admin-done": "changes",
  "transport.bring-file": "changes",
  "transport.placed-file": "changes",
  "chats-folder.get": "looks",
  "chats-folder.preview": "looks",
  "chats-folder.move": "changes",
  "chats-folder.cancel": "changes",
};
