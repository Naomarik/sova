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
import { PROFILES_ACTIONS, PROFILES_BINDINGS, PROFILES_LIBRARY_ACTIONS } from "./bindings/profiles.test.helper";
import { SUMMARIES_BINDINGS } from "./bindings/summaries.test.helper";
import { SEARCH_BINDINGS } from "./bindings/search.test.helper";
import { EXTENSIONS_BINDINGS } from "./bindings/extensions.test.helper";
import { ACCOUNTS_BINDINGS } from "./bindings/accounts.test.helper";
import { MESH_BINDINGS } from "./bindings/mesh.test.helper";
import { PUBLIC_LINKS_BINDINGS } from "./bindings/public-links.test.helper";
import { THEMES_BINDINGS } from "./bindings/themes.test.helper";
import { KEYBOARD_BINDINGS } from "./bindings/keyboard.test.helper";
import { VOICE_BINDINGS } from "./bindings/voice.test.helper";
import { OUTREACH_BINDINGS } from "./bindings/outreach.test.helper";
import { OUTREACH_ACTIONS } from "./bindings/outreach.test.helper";
import { MERGE_QUEUE_ACTIONS, MERGE_QUEUE_BINDINGS } from "./bindings/merge-queue.test.helper";

type Table = { [K in SettingId as (typeof SETTINGS)[K] extends Fact ? never : K]: Bound };

const pending = (why: string) => ({ pending: why });

export const SERVER_BINDINGS: Table = {
  ...ORGANIZATIONS_BINDINGS,
  ...DECISIONS_BINDINGS,
  ...OVERSEER_BINDINGS,
  ...SUMMARIES_BINDINGS,
  ...PROFILES_BINDINGS,
  ...PROFILES_ACTIONS,
  ...PROFILES_LIBRARY_ACTIONS,
  ...SEARCH_BINDINGS,
  ...EXTENSIONS_BINDINGS,
  ...ACCOUNTS_BINDINGS,
  ...MESH_BINDINGS,
  ...PUBLIC_LINKS_BINDINGS,
  ...THEMES_BINDINGS,
  ...KEYBOARD_BINDINGS,
  ...MERGE_QUEUE_BINDINGS,
  ...VOICE_BINDINGS,
  ...OUTREACH_BINDINGS,
  ...OUTREACH_ACTIONS,
  ...MERGE_QUEUE_ACTIONS,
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
  "merge-queue.land": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.land-here": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.checks": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.reuse": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "merge-queue.review": pending("Merge Queue: the queue's next run, landing, review or cleanup: next"),
  "general.recent-count": pending("General: next"),
  "general.compress-work": pending("General: next"),
  "general.summary-line": pending("General: next"),
  "general.hover-details": pending("General: next"),
  "general.chat-homes": pending("General: next"),
  "general.context-approval": pending("General: next"),
  "general.agent-cpu": pending("General: next"),
  "general.update-source": pending("General: next"),
  "general.auto-check": pending("General: next"),
  "general.auto-upgrade": pending("General: next"),
  "general.move-chats": pending("a button: its effect and refusal"),
  "general.restart": pending("a button: its effect and refusal"),
  "general.upgrade": pending("a button: its effect and refusal"),
  "general.check-now": pending("a button: its effect and refusal"),
  "memory.summarizer": pending("the summarizer a chat's and an overseer's ChatMemory calls: next"),
  "memory.fallback": pending("the summarizer a chat's and an overseer's ChatMemory calls: next"),
  "memory.size-uniichat": pending("a chat's and an overseer's memory choice: next"),
  "memory.size-zoomable": pending("a chat's and an overseer's memory choice: next"),
  "memory.new-chats-type": pending("a new chat's memory choice with no record of its own: next"),
  "accounts.claude-logins": pending("Accounts: a Claude process's login, and each view of which login runs: next"),
  "accounts.claude-order": pending("Accounts: a Claude process's login, and each view of which login runs: next"),
  "accounts.pool-keeper": pending("Accounts: the pool agent's keeper and lending: next"),
  "accounts.pool-order": pending("Accounts: the pool agent's keeper and lending: next"),
  "accounts.pool-logins": pending("Accounts: the pool agent's keeper and lending: next"),
  "accounts.add-login": pending("a button: its effect and refusal"),
  "accounts.sign-in-again": pending("a button: its effect and refusal"),
  "accounts.clear-login": pending("a button: its effect and refusal"),
  "accounts.remove-login": pending("a button: its effect and refusal"),
  "accounts.return-login": pending("a button: its effect and refusal"),
  "accounts.take-back": pending("a button: its effect and refusal"),
  "accounts.test-key": pending("a button: its effect and refusal"),
  "accounts.openai-sign-in": pending("a button: its effect and refusal"),
  "accounts.openai-sign-out": pending("a button: its effect and refusal"),
  "accounts.antigravity-check": pending("a button: its effect and refusal"),
  "mcp-servers.servers": pending("MCP Servers: a chat's list at its first message, and a server's start: next"),
  "mcp-servers.new-chats": pending("MCP Servers: a chat's list at its first message: next"),
  "mcp-servers.tools": pending("MCP Servers: a chat's list at its first message: next"),
  "mcp-servers.secrets": pending("a secret file per value: its proof saves through the row's secret route"),
  "mcp-servers.sign-ins": pending("a secret in pi's mcp-auth.json: its proof signs in through the row's sign-in routes"),
  "mcp-servers.add-server": pending("a button: its effect and refusal"),
  "mcp-servers.edit-server": pending("a button: its effect and refusal"),
  "mcp-servers.remove-server": pending("a button: its effect and refusal"),
  "mcp-servers.approve": pending("a button: its effect and refusal"),
  "mcp-servers.check": pending("a button: its effect and refusal"),
  "mcp-servers.remove-secret": pending("a button: its effect and refusal"),
  "extensions.link-trust": pending("Extensions: a link proposal from a trusted extension: next"),
  "extensions.program": pending("a button: its effect and refusal"),
  "mesh.sync-settings": pending("Mesh: a sync category's documents with peers: next"),
  "mesh.sync-themes": pending("Mesh: a sync category's documents with peers: next"),
  "mesh.sync-extensions": pending("Mesh: a sync category's documents with peers: next"),
  "mesh.sync-logins": pending("Mesh: a sync category's documents with peers: next"),
  "mesh.subscriptions": pending("Mesh: which logins this host sends and takes: next"),
  "mesh.front-door": pending("Mesh: the front door's configuration: next"),
  "public-links.route": pending("Public links: a link's address and what carries it: next"),
  "public-links.gateway": pending("Public links: a link's address and what carries it: next"),
  "public-links.account": pending("Public links: a link's address and what carries it: next"),
  "public-links.ingress-port": pending("Public links: a link's address and what carries it: next"),
  "public-links.account-token": pending("a secret file: its proof saves through PUT /api/public-links/account-token"),
  "public-links.forward-ip": pending("Public links: the preview proxy's forwarded address: next"),
  "public-links.turn-on": pending("a button: its effect and refusal"),
  "public-links.download": pending("a button: its effect and refusal"),
  "public-links.remove-token": pending("a button: its effect and refusal"),
  "public-links.setup-chat": pending("a button: its effect and refusal"),
  "public-links.verify": pending("a button: its effect and refusal"),
  "public-links.resync": pending("a button: its effect and refusal"),
  "themes.theme-fonts": pending("a button: its effect and refusal"),
  "themes.refresh": pending("a button: its effect and refusal"),
  "keyboard.new-set": pending("a button: its effect and refusal"),
  "keyboard.rename-set": pending("a button: its effect and refusal"),
  "keyboard.delete-set": pending("a button: effect, refusal and confirmation"),
  "keyboard.reset-all": pending("a button: effect, refusal and confirmation"),
  "keyboard.dismiss-moved": pending("a button: its effect and refusal"),
  "voice.setup": pending("a button: its effect and refusal"),
  "voice.cancel-setup": pending("a button: its effect and refusal"),
  "voice.repair": pending("a button: its effect and refusal"),
  "voice.uninstall": pending("a button: effect, refusal and confirmation"),
  "voice.download-model": pending("a button: its effect and refusal"),
};
