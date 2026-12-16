# §app/settings-commands — Settings, models, usage and health as commands

The command catalogue (`shared/commands/other.ts`) lists the looks and safe changes of Settings,
the model picker, the Usage and Agents pages, the server's health, and the lists of schedules,
playbooks and draft specs, so a script runs each one by name. Each entry points at the route the web app already calls, and a call
through it gets exactly the answer the web app's own request gets on the same state, refusals word
for word. The entries are:

- **Pickers:** `targets.list`, `folders.list`, `cwds.list`, `files.list`.
- **Models:** `models.favorite` stars or unstars one model, as the picker's star does.
- **Usage ledger:** `usage.costs`, `usage.performance`, `usage.time` (the Agents page's Time Spent
  tab, §app.insights/time-tab), `usage.today`, `usage.session`, `usage.sessions`, `usage.prices`,
  `usage.prices.refresh`.
- **Insights:** `insights.usage`, `insights.usage.history`, `insights.agents`,
  `insights.worktrees`, `insights.session.workers`, and `insights.usage.refresh`, which asks each
  provider for its usage again, as the sidebar's Refresh does.
- **Schedules, playbooks and draft specs, read:** `schedule.list`, `playbook.list` and
  `draft-spec.list`.
- **Health:** `sova.health`.
- **The server:** `server.restart` restarts Sova, as Settings → General's Restart Sova does,
  answering at once and restarting about 3 seconds later; it takes no params and asks nothing. Only
  the operator's own page may run it (§app.access/your-click): a script, a mesh peer and the Overseer are
  refused
  (§app.updates/restart; `meshNeed` `full`, its route's).
- **Settings, read:** `settings.<doc>.get` for `sova`, `models`,
  `provider-limits`, `align`, `delegate`, `spec`, `team`, `summarizer`, `overseer`, `memory` and
  `subagents`.
- **Settings, written:** `settings.align.set`, sending version 1 with the style and Visuals, and
  `settings.assistant-default.set`, the Project Assistant's default model and thinking, or `null`
  to clear it (§app.project-assistant/models; mesh `admin`).
- **Search:** `settings.search.get` reads Settings → Search's standing (the local service's switch
  and state, the container engine, the sources available and the helper programs found),
  `settings.search.set` turns the local search service on or off, as the tab's switch does, and
  `settings.search.local.start` tries starting it now after it couldn't start, as the tab's Try
  Again does, refused while it is off (§app.web-search/settings; mesh `admin` to change, `sessions`
  to read).
  `settings.delegate.get` and `settings.spec.get` read the legacy files (`mode-delegate.json`,
  `mode-spec.json`) that seed the subagent profile library and are its fallback, not what
  Settings → Profiles shows (that is the library `settings.subagents.get` reads, the one an older Sova's Settings → Subagents shows); nothing on the
  catalogue writes them.
- **Notifications:** `push.test` sends the Send Test notification to every registered device.
- **An organization's Claude login:** `org.claude-login.get` and `org.claude-login.set` (mesh
  `admin`), the login its projects' new chats start on (§app.claude-logins/project-login).

Nothing here grants power or reveals a secret: profile and schedule approval and a schedule's
revoke, a draft spec's approval, signing in and the
Claude logins themselves (Settings → Accounts), the decision key, the model policy's and every
other setting's writes stay off the catalogue. Which login an organization or project starts on
names a login, never its credentials. Which group of computers a login is reserved for
(§app.claude-logins/reserved: `login-reservations.get`, `.set`, `.group.set`, `.group.delete`,
`.login.reserve`, `.login.unreserve`) names a login id, group ids and callers, never a credential, and its read
carries no email, plan or standing. Those four entries and these six are the only paths naming a login.
