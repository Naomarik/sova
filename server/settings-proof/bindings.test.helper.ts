/**
 * The server's binding of every declared setting (shared/settings/index.ts) to its proof: a table over
 * every declaration id but the read-only facts, so a new declaration with no row fails the type check.
 * A row is a binding (settings-proof/bindings/<screen>.test.helper.ts) or `pending` with why; the
 * pending rows are counted by settings-proof/bindings.test.ts against a baseline that only shrinks.
 * Buttons (actions) are proven by their effect, refusal and confirmation, and wait here as pending until
 * their proof lands. Test code only: never shipped to the page.
 */
import type { Fact, SettingId, SETTINGS } from "../../shared/settings";
import type { Bound } from "./engine.test.helper";
import { DECISIONS_BINDINGS } from "./bindings/decisions.test.helper";
import { ORGANIZATIONS_BINDINGS } from "./bindings/organizations.test.helper";
import { OVERSEER_BINDINGS } from "./bindings/overseer.test.helper";

type Table = { [K in SettingId as (typeof SETTINGS)[K] extends Fact ? never : K]: Bound };

const pending = (why: string) => ({ pending: why });

export const SERVER_BINDINGS: Table = {
  ...ORGANIZATIONS_BINDINGS,
  ...DECISIONS_BINDINGS,
  ...OVERSEER_BINDINGS,
  "decisions.jev-key": pending("a secret file, not JSON: its proof saves through PUT /api/settings/decisions/key"),
  "decisions.remove-key": pending("a button: effect, refusal and confirmation"),
  "decisions.save-key": pending("a button: effect (stored, the chain asks Jev) and refusal (a key Jev rejects isn't stored)"),
  "decisions.test": pending("a button: effect, refusal and confirmation"),
  "decisions.attention": pending("the attention pass: next"),
  "decisions.reconcile": pending("reconcile's enabled(): next"),
  "decisions.never-send-tui": pending("maySend through the attention pass: next"),
  "decisions.exclusions": pending("maySend through the attention pass: next"),
  "overseer.organization-changes": pending("the Overseer's settings: next"),
  "overseer.gatherings-started": pending("the Overseer's settings: next"),
  "overseer.extension-commands": pending("the Overseer's settings: next"),
  "overseer.quick-actions": pending("the Overseer's settings: next"),
  "overseer.memory": pending("the Overseer's settings: next"),
  "summaries.line-models": pending("Summaries: next"),
  "summaries.titles-on": pending("Summaries: next"),
  "summaries.titles-interval": pending("Summaries: next"),
  "summaries.titles-quiet": pending("Summaries: next"),
  "summaries.titles-primary": pending("Summaries: next"),
  "summaries.titles-fallback": pending("Summaries: next"),
  "summaries.shorten-titles": pending("a button: its effect and refusal"),
  "alignment.eagerness": pending("Alignment: next"),
  "alignment.style": pending("Alignment: next"),
  "alignment.visuals": pending("Alignment: next"),
  "alignment.review": pending("Alignment: next"),
  "experimental.antigravity": pending("Experimental: next"),
  "experimental.team-briefing": pending("Experimental: next"),
  "experimental.briefing-mode": pending("Experimental: next"),
  "experimental.plan-to-workers": pending("Experimental: next"),
  "notifications.enabled": pending("Notifications: next"),
  "notifications.contact": pending("Notifications: next"),
  "notifications.needs-input": pending("Notifications: next"),
  "notifications.open-questions": pending("Notifications: next"),
  "notifications.error": pending("Notifications: next"),
  "notifications.baton": pending("Notifications: next"),
  "notifications.worker-error": pending("Notifications: next"),
  "notifications.playbook-review": pending("Notifications: next"),
  "notifications.whatsapp-down": pending("Notifications: next"),
  "notifications.owner-outage": pending("Notifications: next"),
  "notifications.quiet-hours": pending("Notifications: next"),
  "notifications.enable-device": pending("a button: its effect and refusal"),
  "notifications.disable-device": pending("a button: its effect and refusal"),
  "notifications.remove-device": pending("a button: its effect and refusal"),
  "notifications.send-test": pending("a button: its effect and refusal"),
  "models.providers-off": pending("Models: next"),
  "models.models-off": pending("Models: next"),
  "models.subagent-providers-off": pending("Models: next"),
  "models.subagent-models-off": pending("Models: next"),
  "models.request-limits": pending("Models: next"),
  "models.check-ollama": pending("a button: its effect and refusal"),
  "models.check-fireworks": pending("a button: its effect and refusal"),
  "profiles.yours": pending("Profiles: a chat started on a profile, and the places that list or start one: next"),
  "profiles.helpers": pending("Profiles: a worker's, a team's and an open chat's helpers: next"),
  "profiles.default": pending("Profiles: a new chat with no profile named, and a project's coding session: next"),
  "profiles.hide": pending("a button: its effect and refusal"),
  "profiles.approve": pending("a button: its effect and refusal"),
  "profiles.restore-library": pending("a button: its effect and refusal"),
  "merge-queue.on": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.land": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.land-here": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.squash": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.push": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.delete-branches": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.scan": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.scan-here": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.checks": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.reuse": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.review": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.review-model": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.thread-model": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.save-project": pending("a button: its effect and refusal"),
  "merge-queue.setup-chat": pending("a button: its effect and refusal"),
  "memory.summarizer": pending("the summarizer a chat's and an overseer's ChatMemory calls: next"),
  "memory.fallback": pending("the summarizer a chat's and an overseer's ChatMemory calls: next"),
  "memory.size-uniichat": pending("a chat's and an overseer's memory choice: next"),
  "memory.size-zoomable": pending("a chat's and an overseer's memory choice: next"),
  "memory.new-chats-type": pending("a new chat's memory choice with no record of its own: next"),
};
