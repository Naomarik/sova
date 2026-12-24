# §app/access — Reaching the app

Sova's main listener serves one person on one machine, and it proves that with a per-install
token rather than with the address it was reached on: a request is answered only when it carries
the token (or is that machine's own browser opening the app, §app.access/gate), names a host this
app is reachable at, and comes from a caller that is not another site acting on the person's
behalf.

It listens on `127.0.0.1:4800`, loopback only, unless the server is started with `HOST` or `PORT`
set (`HOST=0.0.0.0` exposes it on every address of the machine on purpose; `PORT=0` takes any free
port). The installed `sova` launcher passes both through to the server, and with no `PORT` set it starts
the server on the port it was installed with (`--port`, default `4800`). Beside that, it listens on
the same port at this machine's address on each network the person trusted on the Access page, for
the devices on that network alone (§app.access/networks). The public side of
Sova — the share listener and preview links — is not this claim: it keeps its own tokens and its
own edge (§mesh.public, §app.baton/share-listener).

## §app.access/token — One per-install token

One secret per install, at `<agent dir>/sova/auth-token`: 32 random bytes in base64url at mode
0600, minted on the first start that finds no such file, and never rewritten or rotated while it
exists. Creation is exclusive: two starts racing on one agent dir end up with the one token that
landed first. A file that holds no valid token is never replaced: startup logs the problem once
and keeps serving the static shell; token checks fail closed with a 401 whose error and hint say
`<file> does not hold a Sova token: delete it and restart to mint a new one`. HTTP, unlock and
WebSocket refusals carry that same recovery message. The damaged state is held until restart.
A valid token is compared with a constant-time equality; a request either carries it or is refused. It is never
written to a log, a reply, a session file or a commit message, and no surface ever prints it
except `sova token`, which exists to be read by its owner.

- **Revocation.** Deleting the file revokes every browser at once: the next start mints a new
  token, and every cookie and header carrying the old one stops being answered.
- **A pinned token.** `SOVA_TOKEN`, when set at start, is the token instead of the file's; it is
  read once and taken out of the server's environment, so nothing the server starts inherits it.
- **What it is not.** There is no account, no password, no per-device secret and no expiry. A
  caller that has the token has everything the person has, which is why it travels nowhere else
  (§app.access/callers).

## §app.access/gate — What the gate answers, and what it never asks

The main listener answers a request when it presents the token as either this install's cookie
or an `x-sova-token: <token>` header, or an installed extension's own key in that header
(§app.extensions/backend-key; never as a cookie, and `403` on `/api/auth/*`), or, on that one extension's `/ext/<id>/api/…`
alone and never for a socket, the pass a mode's tool holds for one call (§app.extensions/tool-address), and refuses it
otherwise with `401`. The cookie is named
per install, `sova_token_<8 hex>`, so two Sovas on one host name (the live one beside a hermetic
one: cookies ignore ports) never overwrite each other's; it is `HttpOnly`, `SameSite=Strict`,
`Path=/`, kept a year, and `Secure` when the app was reached over https. A request carrying
several cookies of that name is answered if any of them is the token, so a page that plants a
second one cannot lock the person out. No other carrier counts: an `Authorization` bearer is not
the token. The `401` is JSON that tells the reader to reload, so a tab left open across the change
finds its way to the unlock screen (§app.access/unlock); a damaged token file instead names the
problem and the delete-and-restart recovery (§app.access/token).

Independently of the token, and even when it is right, it refuses with `403`:

- a **host** that is not one this app is reachable at, judged from the real `Host` header alone
  (never a forwarded one): `127.0.0.1`, `localhost` or `[::1]` on any port, this machine's own
  hostname, any MagicDNS name (`*.ts.net`, which only Tailscale resolves — so `tailscale serve`
  reaches the app even while the mesh is off and its own name unknown), the front door's and the
  serve URL's names, every address of this machine while the server is bound to all of them (`0.0.0.0`),
  this machine's address on each trusted network Sova is listening at (§app.access/networks), and
  any name listed in `SOVA_ALLOWED_HOSTS`. A domain name that merely resolves here is refused.
- a **cross-site request**: an `Origin` that is not one of the app's own, or, with no such
  `Origin`, a `Sec-Fetch-Site` of `same-site` or `cross-site`. The app's own origins are matched
  exactly — scheme, host and port, never the host alone: `127.0.0.1`, `localhost` and `[::1]` on
  this server's port, this machine's hostname on it (and each of its addresses while bound to all
  of them), the mesh's own MagicDNS name on any port, a `*.ts.net` page whose origin is exactly
  `https://` and the real `Host` (name and port; another tailnet's page is another site), the front
  door, this host's and each peer's serve URL, the exact `http://<address>:<port>` of each trusted
  network's listener while it is open, and any origin listed in `SOVA_ALLOWED_ORIGINS`. This, not the cookie, is what refuses
  a page on another port of the same machine — the browser counts it as the same site and sends it
  the cookie — and what stops a page the person visits, or a rebound hostname, from acting for
  them; a page behind the front door, whose proxy names this host in `Host`, passes by its own
  origin. Only when the real Host is `127.0.0.1`, `localhost` or `[::1]` on this process's port,
  an `X-Forwarded-Host` whose name passes the same host allowlist admits an HTTPS origin with
  the same ts.net hostname, case-insensitive and with trailing dots stripped, regardless of
  either port (including a forwarded host with no port). A ts.net name resolves to this node
  alone, so any port on it is still this app, as with the mesh-known MagicDNS name. This exception
  never admits HTTP or another hostname; direct Host matches and all other origin comparisons
  stay as before. An absent, malformed or unallowed forwarded host changes nothing. The real-Host allowlist is always checked first and the token is still required;
  a different real Host never gains this fallback. A browser page cannot forge the header on a
  simple cross-origin request: no-cors drops non-safelisted headers and Sova never approves a
  CORS preflight.

Sova makes no demand on a body's content type: the token and the two rules above are the gate.

**A trusted network's listener also judges the source.** On the listener Sova opens at a trusted
network's address (§app.access/networks), a connection whose own address is outside every trusted
range is closed at accept, before any page, and the same check runs again on each request and each
socket upgrade, so a range no longer trusted is cut off on connections already open. The source is
the connection's own remote address alone, never an `X-Forwarded-*` or other header. A connection
that passes is then gated exactly as above: token, host rule and cross-site rule.

**Sign-in always applies on a trusted network.** While Sova listens on any trusted network it counts
as reachable from elsewhere, and the token is asked for on every listener: `SOVA_AUTH=off` never
applies to a trusted network's listener, nor to the loopback one while a trusted listener is open.

Never asked for the token, and reachable exactly as before: a call with no socket at all (the
Overseer's own dispatch, schedules, decide loops, tests through `app.request`), and a call on the
peer listener, which is already answered by Tailscale identity (§mesh.peers/listener) — a peer
presents no token and keeps every route it had. Open to a browser without the token, behind the
host rule: the app's static shell and assets (a `GET` or `HEAD` outside `/api`, `/ext`, `/peer`,
`/explain`, `/design` and `/ws`; a link from another site may open the shell as a page, which then
shows the unlock screen, and reach nothing else that way), `GET /api/health`,
because it is how a front and a doctor ask which build runs, and `POST /api/auth/unlock`; nothing
that reads or changes state is open beside them. One read is open by a link instead: a design's page being written
(`GET /api/design/live-page/<token>`, §chat.design-mode/streaming) loads in a sandboxed frame that has
no origin and sends no cookie, so the random token in its path is its only credential. Sova's page
gets one for one design version; it lasts 5 minutes, opens only that page as it is written, and is
refused when changed, shortened or past its time. The host rule still holds for it. Everything else on the listener, a route family
added later included, is gated by default. A path is judged as the router will route it, never
by its raw spelling: decoded once, with repeated slashes collapsed and letter case ignored, so
`/%61pi/…`, `/API/…` or `//api/…` is `/api` and needs the token. A spelling that can't be judged
that way (an encoded `.`, `/` or `\`, a bad escape, or a `%` still left after decoding) is never
the shell and needs the token too. `SOVA_AUTH=off` stops asking for the token, for a test
rig, and only while the server is bound to loopback and listens on no trusted network; the host and
cross-site rules hold anyway.

**A browser on this machine is not asked.** Opening the app's own address on the machine Sova runs
on just works: a request that carries **no proxy header at all** (nothing from a front, a relay or
`tailscale serve`), arrives on this process's own port, and is the browser's own **navigation** to
it — `Sec-Fetch-Mode: navigate` with `Sec-Fetch-Site` either `same-origin` (a link inside the app)
**or `none`** (a typed address or a bookmark, which is how a person usually arrives) — headers a
script cannot set, is answered and given the cookie instead of the unlock screen. Every other caller keeps the rules
above unchanged: a request carrying proxy headers (which is how the tailnet reaches this listener,
through loopback), a cross-site request, a page on another port of this host, a foreign Host, and
any caller that sets no fetch metadata at all still needs the token, and so does every browser on a
trusted network, its own navigation included. The rule is a convenience for the person at the
keyboard, never a licence for the network. A guided-tour recorder is not that
person (§app.tours/sites): every request it makes carries `X-Sova-Tour-Recorder: 1`, and silent
local sign-in, unlock, /api/auth/token and pairing all refuse a request carrying it; a recorder
signs in to its own managed test copy only by a cookie Sova sets for that exact address. A request carrying the header, whatever its value, also has every method but GET and HEAD refused,
and so is its upgrade to any live connection other than `/ws/watch` (the chat socket `/ws/chat`
included), each logged as one fixed line. A recording of a test
copy also carries an HTTP-only recorder marker cookie for that copy's origin, because browsers send
no added headers on a live-connection handshake. The copy treats the marker exactly as it treats
the recorder header: no silent sign-in, token, pairing or unlock, no write, and no live connection
other than `/ws/watch`. `/ws/watch` ignores
every client frame anyway.

Every answer on the main listener, a refusal and the static shell included, carries
`X-Sova-Server: sova`, which a preview link refuses to pass on, so no preview can front a Sova
port (§mesh.public/preview). A request forwarded to a peer (`/peer/<id>/…`) carries none of this
host's credentials — no cookie, no `x-sova-token`, no `Authorization`, no chat's key in
`x-sova-caller` (§app.command-audit/keys) — and a peer's answer can
set no cookie here.

The **sockets** are checked the same way and for the same reasons: every upgrade on the main
listener — `/ws/chat`, `/ws/watch`, an extension's socket and a peer's — requires the token and
passes the host and cross-site rules before it is dispatched, since neither CORS nor `SameSite`
gates a WebSocket on its own. The peer listener's own upgrades are not asked. The gate's refusal
never reveals the token: an unauthenticated caller learns whether it lacks the token, or that
the install's token file is damaged and needs deletion and a restart.

## §app.access/unlock — The first visit, and the way back in

A browser with no token is shown an unlock screen instead of the app: a heading, a one-line
explanation, a **choice of what is being pasted** — a pairing code or the install's token — a field
and an `Unlock` button. It accepts either, and from then on that browser is never asked again. Every
sentence on that screen has to be true on a machine with **no `sova` command installed**: it names
the pairing code first, the token FILE as the fallback, and the installer's commands only as the
alternative for someone who has that launcher.

- **The link.** `sova open` (and any URL a person copies from it) carries the token in the URL's
  **fragment** — `#t=<token>` — which a browser never sends to the server. The page posts it once
  to `POST /api/auth/unlock`, which sets the cookie and answers; the fragment is then cleared
  from the address bar, and the app is held back until the answer arrives. Unlocking changes
  nothing but the cookie. A token the server refuses leaves the unlock screen showing why.
- **A code.** A device that is already unlocked can mint a short-lived, single-use pairing code
  (§app.access/devices); the new device opens the same screen with `#c=<code>` in the fragment and
  the same route exchanges it for that device's cookie, so the install's token itself never leaves
  the browser that already had it. It is **typed on that screen** as readily as it is opened as a
  link: the form's choice of what is being pasted is what keeps the two secrets apart, since a
  minted token and a minted code are the same shape and neither can be told from the other by
  looking. The screen says where a code comes from, for a person who has only the device in hand.
- **Any state, no storm.** The screen replaces the app whenever the server refuses the browser —
  any request answered `401`, or a socket whose upgrade is refused (which stops reconnecting
  instead of retrying into the refusal). A refusal that asks for a reload reloads the page once,
  so a tab older than the server picks up the current app; a second one shows the unlock screen,
  never another reload. The screen itself makes no request until `Unlock` is pressed, and a
  page unlocked from it reloads so every view starts with the cookie.
- **The way back.** Losing the cookie — a new browser, a private window, the phone — costs one
  paste, never a reset. What the screen names is reachable on the machine Sova runs on: the token
  file, `<agent dir>/sova/auth-token`, read there (mode 0600). `sova token` and `sova open` are
  named only as the alternative for a person who installed through the installer's launcher — never
  as the only way, because a checkout has no such command.
- **One address at a time.** Unlocking one address of this Sova does not unlock another: the cookie
  is scoped to the host it was set for, so `127.0.0.1`, `localhost`, a tailnet name and a trusted
  network's address each need their own unlock, while two ports of one host share one. The screen
  says so, and the pairing code
  is the way across — a code is not bound to the address that minted it and works at any address
  this server allows, which is why the access page names the address to open and not merely a link.
- **The phone.** A device reaching the app through `tailscale serve`, or at this machine's address
  on a trusted network (§app.access/networks), gets in with a pairing code read off a browser that
  is already unlocked, or with the token its owner copies to it; its host name or that address
  counts as reachable by the rule above. A trusted network never lets a device in without one.
- **Its copy.** Heading "Unlock Sova"; "This browser hasn't been let into this Sova yet."; "A pairing
  code is the way in: on any browser that's already in, open Access to make a code, then open this
  address with `#c=<code>` after it, or paste the code here." The choice, legend **What are you
  pasting?**, is two radios, starting on the token (the recovery path that always works): **Pairing
  code** ("Made in Access on a browser that's already in. Works once, for 5 minutes.") and **Access
  token** ("This install's long-lived credential, from its token file."). The field is labelled by
  the choice and masked; its hint is, for a code, "Paste it whole, exactly as Access shows it.", and
  for the token, the token file's path (`~/.pi/agent/sova/auth-token`, or `sova/auth-token` under the
  server's `PI_CODING_AGENT_DIR`) with `sova token` and `sova open` as the launcher's alternative.
  **Unlock** is disabled while the field is empty or a try is under way; a refusal shows its reason
  under the field. The foot: "Unlocking covers this address only: `127.0.0.1`, `localhost`, a
  tailnet name and a trusted network's address each need their own, while two ports of one host
  share one."

## §app.access/callers — Everything that is not a browser

Every caller keeps working with no new step for the person:

- **A held session's extension tools** that call this server back over loopback get the token
  from the runtime they run in, through the `sova-link-token` flag beside `sova-link` (handed in
  process, never on a command line or in an environment); they send it as `x-sova-token`. A
  runtime without the flag sends none, as before.
- **Extension UIs** served at `/ext` are the same origin as the app and ride the same cookie.
- **Extension backends** never see it: a request proxied to one loses every `sova_token_*`
  cookie, `x-sova-token`, a chat's key in `x-sova-caller`, the Overseer's sender mark
  `x-sova-overseer` and its card header `x-sova-overseer-card`, a card's own marks `x-sova-card-sender` and
  `x-sova-card-run`, any `x-sova-asker` it came with (§app.extensions/asker), and an `Authorization` that carries
  the token, while its other cookies and headers (an extension's own `Authorization` included,
  unless it carries an extension's key) pass through. A backend that calls this server back sends
  its own key (§app.extensions/backend-key), and every such call is recorded as its extension's;
  reading the token itself, from `SOVA_TOKEN` if started with it or from the token file, still
  works as before.
- **Scripts and documented commands** that talk to the main listener send `x-sova-token`, read
  from `SOVA_TOKEN`, else the target's own token file (`scripts/sova-token.mjs` for Node scripts, which
  `pnpm run auth:token` runs from the checkout, and `$(sova token)` in the docs' curl lines for a
  host that installed the launcher; the command line `scripts/sova.mjs`, §app.commands/cli, sends it
  the same way on its requests and on its `/ws/watch` upgrade); a rig that starts its own servers pins one token for
  them with `SOVA_TOKEN`, or reads each server's file. From a chat Sova runs, the same helper also
  sends the chat's key in `x-sova-caller`, beside the token and never instead of it: the key only
  says which chat called (§app.command-audit/attribution), so once login reservations are set up
  a session or copy made with it belongs to whoever started that chat, or to no one once that chat's
  process has ended (§app.claude-logins/reserved-chats), and a request carrying it can't approve
  a project mode's hooks (§chat.mode-menu/project-mode-hooks) or give any approval of
  §app.access/your-click.
- **`sova token` and `sova open`** are the installed launcher's: `token` prints the token from the
  agent dir (`$PI_CODING_AGENT_DIR`, else the one the install used), and before the server ever
  minted a token says to start it once and exits nonzero; it never starts the server. `open` is
  `sova app`, what the app entry runs (§app.installer/app-entry): it starts the server when nothing
  answers on the port, then opens `http://127.0.0.1:<PORT, else the install's port>/#t=<token>` in
  a bare app window of a Chromium-family browser (on macOS, Sova's installed app of its own when
  there is one, §app.installer/mac-app), or as a tab of the default browser when there is
  none. Plain `sova` serves on that same port. With neither such a browser nor a browser opener
  (`open` on macOS, `xdg-open`), `open` says to paste the token from `sova token` into the page
  and exits nonzero.
- **A local development server** that proxies to the app presents its own page as the app: it
  forwards the cookie, names the app's own host, and replaces an `Origin` naming the dev server
  itself (a loopback name, as the browser addressed it) with the app's, on requests and socket
  upgrades alike. Any other `Origin` (a page on another local port) goes through untouched and is
  refused like any cross-site caller.
- **`dev:hermetic`** mints its own token in its own agent dir (when the server has not yet) and
  prints the unlock URL for its first visit, `http://127.0.0.1:<SOVA_PORT, else 4810>/#t=<token>`.
  Building a hermetic agent dir without asking for that URL (a deploy, a test rig) never prints
  the token. A test rig may set `SOVA_AUTH=off` to disable the gate or `SOVA_TOKEN=<token>` to
  pin a known one; neither is honoured by the installed service unless the person sets it.
- **Another host** is never given this token: a request proxied to a peer, or from one, carries
  no cookie from this side.

## §app.access/your-click — What only your own click passes

Twenty-eight approvals are listed here. All but one pass only on what Sova takes for the person's own click
in its page on this machine; the other, choosing where links open, is a narrower door that a
script holding the operator token passes too (**Where links open**, below). Both hold but for what
the Overseer keeps, a schedule and a session share on another computer (§app.access/other-roads). Each one lets
something act later without asking, so the ordinary roads of a chat, a script (but at that narrower
door) or another computer are refused. This stops a chat following its instructions,
not a program on this computer posing as your browser (§app.access/click-limits). This holds in
every chat.

| Approval | Request | Where you click |
|---|---|---|
| A project's run buttons | `POST /api/projects/:pid/offers/approve` | **Approve Run Buttons** on the project page's Offers list |
| A profile's powers | `POST /api/profiles/approve` | **Approve** in Settings → Profiles or on the profile picker |
| A schedule | `POST /api/schedules/approve` | **Approve** in the Playbooks dialog or the Overseer's Approvals & Schedules |
| Turning on a Project Overseer power | `PATCH /api/projects/:pid/overseer`, by `powers` or `autonomy` | The power's switch on the project page's Settings tab |
| Lowering a chat's sandbox | `POST /api/sandbox` | The Sandbox rows in that chat's composer |
| Approving a project tool | `POST /api/mode` with `projectModes` and `approve` | **Approve and Turn On** in that chat's mode menu |
| Trusting a project's or an extension's cards | `POST /api/session-cards/trust` with `on: true` | **Trust {name}'s Cards** on one of its cards |
| Letting an extension's drawing at the top of the session list run its own actions | `POST /api/session-cards/trust` with `on: true`, for that drawing | **Allow** under the drawing (§app.extensions/list-top-view) |
| Trusting a network | `POST /api/auth/networks/trust`, for a listed network or a typed range | **Trust Network** in the confirmation that a network's **Trust…** or **Trust Range…** opens on the Access page's Networks card (§app.access/networks) |
| Restarting Sova | `POST /api/updates/restart`, or Apply of Sova's own checkout (`POST /api/project-services/apply`, `POST /api/projects/:pid/services/apply`) | **Restart Sova** in Settings → General (the Running Copies tab offers no Apply) |
| Updating Sova | `POST /api/updates/check`, `POST /api/updates/apply`, `PUT /api/updates/settings` | Settings → General |
| How much CPU agents may use | `PUT /api/settings/agent-cpu` | **Limit agents' CPU** and its cores in Settings → General (§app.load-priority/ceiling) |
| Moving your chats to another folder | `POST /api/chats-folder/move`, `POST /api/chats-folder/move/cancel` | **Move Chats**, **Resume Move** and **Cancel Move** under the Chats folder in Settings → General (§app.chat-homes/chats-folder) |
| Opening public links to the internet | `POST /api/public-links/turn-on`, `POST /api/public-links/cloudflared/download`, `PUT` and `DELETE /api/public-links/account-token` | **Turn On** and **Download** in Settings → Public links or a share screen's prompt, and the Account token's save and remove there (§mesh.tunnel/turn-on, §mesh.tunnel/cloudflared, §mesh.tunnel/account) |
| Sharing a session by public link | `POST /api/session-shares` (create), `POST /api/session-shares/:id/recipients` (add a person or Anyone with the link), `/recipients/:rid/relink`, `/update` (push a newer snapshot to it), `/extend`, and editing a share (`PATCH /api/session-shares/:id`: its title, Follow live on or off, Save Slice, its start) | **Create Links** on the share page, and the Share sheet's add, relink, update, Extend and edits, opened from the Sharing section at the bottom of that chat's Session tab or the Shares page (§app.session-share/link, §app.session-share/sheet) |
| Making or extending a preview link | `POST /api/previews` and `POST /api/previews/:id/extend` | **New Preview** and Extend on the project page's Previews card (§mesh.public/preview, §mesh.public/preview-card) |
| Starting a setup chat for public links | `POST /api/public-links/setup-chat` | **Set Up With a Chat** in an option's setup help in Settings → Public links (§mesh.tunnel/setup-chat) |
| Choosing where links open (a narrower door) | `PUT /api/public-links`, `DELETE /api/public-links/candidate`, and `POST /api/public-links/verify` while a new address waits for its Verify | The **Where links open** list and its fields in Settings → Public links, and **Verify Address** and **Cancel** on its Waiting for verification banner (§mesh.public/setting, §mesh.public/where-links-open) |
| Adding or changing an extension | `POST /api/extensions/inspect`, `/install`, `/:id/approve`, `/:id/folder`, `/:id/on`, `/:id/off`, `/:id/program`, `DELETE /api/extensions/:id` | Settings → Extensions |
| Letting an edit through that an extension refused, and an extension's say over edits | `POST /api/extensions/edit-refusals/:id/allow`; `POST /api/extensions/:id/edits`, on or off | **Allow Once** on the refused edit in the chat; **Let {name} refuse edits** on its row in Settings → Extensions (§app.extensions/edit-refused) |
| Letting an extension link computers without asking | `POST /api/extensions/:id/link-trust`, on or off | **Let {name} link computers without asking** on its row (§mesh.lan/proposal-trust) |
| Turning an extension's development mode on or off | `POST /api/extensions/:id/dev`, or with `/install`, `/:id/approve` | **Development mode** on its row or review (§app.extensions/dev-mode) |
| A design run's brief | `POST /api/design/runs/:run/brief/start`, and `/brief/edit`, `/brief/answers`, `/brief/conflict`, `/brief/link`, `/brief/image` and `/brief/not-this-screen` | **Start**, **Edit**, **Go With Recommendations** or **Send Answers**, **Keep My Prompt** or **Rewrite It**, a link's use, an image's Use tick, and **Not This Screen**, on the Lookbook's brief (§chat.design-mode/brief-start, §chat.design-mode/brief-layers, §chat.design-mode/brief-questions, §chat.design-mode/link-modes, §chat.design-mode/brief-images) |
| Answering a Lookbook Creative Director's question | `POST /api/design/coordinator/answer`, and a message to it or to a design that carries images (`POST /api/design/coordinator/message`, `POST /api/design/:label/message`) | The question on the Creative Director's card: starting or stopping a copy, opening a site, a sign-in or more than 12 designs in a turn; and images attached in its box or a design's (§chat.design-mode/project-reach, §chat.design-mode/sites, §chat.design-mode/own-images) |
| A chat's design images | `POST /api/design/assets/own`, `POST /api/design/assets/signed-in-consent`, `PATCH /api/design/images/:name`, `POST /api/design/images/:name/describe` | Bringing your own image in, the yes to capturing a signed-in page, an image's kind or note, and **Describe Again**, on the Lookbook card (§chat.design-mode/own-images, §chat.design-mode/link-sign-in, §chat.design-mode/brief-images) |
| A playbook run's Start, and its defaults | `POST /api/playbook-runs/:run/start`, `/defaults` | **Start**, **Save as My Defaults** on its card (§chat.playbooks/start) |
| Linking a computer an extension proposed, or giving it more access | `POST /api/mesh/proposals/:id/confirm` and `/decline` | **Link Computer**, **Give Access** or **Decline** in Sova's own dialog (§mesh.lan/proposal-dialog) |
| Landing a branch, answering the merge queue, and taking a branch off it | every merge verb on the user's route but the reads and `merge.try` (`merge.add`, `merge.answer`, `merge.cancel`, pause, resume, Start Fresh, clear, setup, and the merge thread's `merge.restart`, `merge.test` and `merge.names`…: `POST /api/project-services/merge.*` and the queue's own routes), the Overseer's coding-worktree Merge (`POST /api/projects/:pid/overseer/worktrees/merge`) and Merge Branch on a proposed run (`POST /api/projects/:pid/runtime/merge`) | **Land**, **Land All** and **Land All in Order** (a chat's Worktrees modal and session pane), a decision's answers (Accept, Land Anyway, Try Again, Land) and **Remove from Queue** or **Cancel**, on the branch's card, its Worktrees rows, the Merge Queue tab or the landing bar; or the person's own words in the branch's chat ("land it", §chat.worktrees/land-own-word, and an answer sent from its message box, §chat.merge-queue/decision); **Merge Branch** on the project page's coding worktree rows and on a proposed run |

- **Who is refused.** A request with the Overseer's sender mark, a chat's key, the token in a header
  (a script, a terminal, a tool), an extension's key, a mesh peer, or a request with no mark
  at all, such as a transcript card's or an offer's button: 403, and nothing changes, but for the
  exceptions above. The page has to
  show itself, by the install's cookie on the main listener, so a new caller is refused until it is
  shown to be the page. This is the test a project mode's hooks already pass
  (§chat.mode-menu/project-mode-hooks). A mesh peer is known only by the peer listener. The relay
  header proves nothing on the main listener: a request carrying it is judged by what else it shows,
  so a chat's key with it is a chat: its card click is refused, its turns aren't attended.
- **Where links open.** `PUT /api/public-links` is refused by caller classification only, and so
  are Cancel of a new address waiting for its Verify and that Verify, whose pass moves every link
  (§mesh.public/setting); a Verify with nothing waiting is no approval. The
  Overseer's sender mark, a chat's key, an extension's key and a mesh peer get the 403 above, while
  a script holding the operator token in a header passes, as the headless-gateway `curl` in
  `docs/public-links.md` and the mesh lab do. Its **Turn On** (`POST /api/public-links/turn-on`) stays a
  strict your-click door, so a script can choose a route but opens no Free tunnel before the
  person's click (§mesh.tunnel/turn-on).
- **Each refusal says where to click,** in the words of §design.copy-deck/your-click, for a chat to pass on.
- **Only the widening closes.** Turning a power Off, raising a sandbox, turning a mode off, turning
  on a mode at a version already approved, and turning a card owner's trust off stay open to whoever
  could do them, but for what an extension's key is refused (§app.extensions/not-you). So
  `session.sandbox.set` and `project.overseer.settings.set` stay commands, and answer a lowering or
  a power turned On with this refusal (§app.commands/catalogue). Extensions are the exception: Turn
  Off, Remove and turning off **Let {name} link computers without asking** or development mode stay at the page too, as every change to an MCP server does
  (§app.mcp/reads), so a misled chat can't quietly turn one off, and so does tightening the
  agents' CPU ceiling, or it could slow every agent. **Stop Trusting** a
  network only narrows, so it stays open to whoever can reach that local-only route
  (§app.access/networks). Turning a public link off stays open to chats too: revoking a
  session share's recipient, Stop sharing, and a preview's Turn Off. The agents' own preview
  roads are not these doors and are unchanged: the project verbs' `share` (§app.project-services/share)
  and the Project Overseer's previews (§app.project-overseer/previews).
- **What still passes.** **Apply and Approve** on a Settings change card is your click
  (§app.project-overseer/settings). A rewind or regenerate in the page past a raise still lowers the
  sandbox (§chat.sandbox/toggle). A fork opens at its fork point's sandbox state, so from an Off
  point it opens Off; it lowers no existing chat. The Overseer's lowering of a sandbox runs only in
  a turn your click on a card opened, by its exact-click test (§app.overseer/tools).
- **The merge queue's.** A user's Land stands until its branch lands and lets the merge thread and
  the branch's chat land its checked fixes without asking (§app.merge-queue/standing-approval), so
  only the person approves, answers and removes. These acts, and the answer sent with a held note,
  pass only from the person's page, by its cookie, or a proven click from another of their computers
  (§app.access/other-roads); the token in a header (a script, a terminal, a chat's shell), any
  caller key, blank included, a card's command and an in-process call are refused. The refusal names
  the card or row to click. A card's commands (a view's code, or a button press that runs a
  command): reads still work. The limit:
  a chat with its sandbox off can still pass as the person (§app.access/click-limits).

## §app.access/other-roads — The same act by another road, and what passes elsewhere

The approvals of §app.access/your-click hold whatever road a request takes; these are the other
roads, and the written exceptions.

- **The same act by another road.** A `/sandbox` that lowers, sent through `POST /api/sessions/prompt`
  (`session.send`, or the Overseer's `sova_send`), `POST /api/chat/frames`, a `/ws/chat` socket that
  isn't the page, or any `chat.send` the server makes, and not typed in the page's composer, is refused
  the same way. So is a click on an Overseer's or a project overseer's card sent by a script, a chat or an
  extension, by a socket or `POST /api/chat/frames`: it opens a turn that may act on what the card names,
  and it never reaches the chat. A rewind or regenerate that would lower the sandbox, because it goes back past a
  raise, is refused to anything but the page, a linked computer included, and the chat doesn't move: it answers
  `rewind_refused` or `regenerate_refused`, reason `cancelled`, not a 403 body. One that lowers nothing still runs.
  A prompt, steer or regenerate from a script's or a chat's
  socket, `POST /api/chat/frames` or `POST /api/chat/action` still runs, but no turn it
  opens is yours, in the queue and through a compaction hold too (§app.overseer/tools). An extension's key sends none of them
  that way at all (§app.extensions/not-you). The page's socket and a linked computer's are unchanged, and
  so is the Overseer's own message into a project overseer. A running chat
  picks this up at its next reload.
- **How big a message may be, by every road.** One message into a chat may carry at most 16 MiB
  (§chat.composer/message-limit), whoever sends it. A `/ws/chat` socket, the page's, a script's
  or a chat's, and one reached from a linked computer that dialled in (§mesh/lan), takes a message
  of exactly that size; the first message over it ends the socket, and nothing it carried from
  then on reaches the chat. The close is 1009.
  `POST /api/chat/frames`, `POST /api/chat/action`, `POST /api/sessions` (a first message),
  `POST /api/sessions/prompt` and `POST /api/session-groups/:id/prompt` answer a body over the limit
  plus 64 KiB of room for the request around the message with 413 "That message is too big to send
  (over 16 MB)." and send nothing. The cap is per request: a `POST /api/chat/frames` batch whose
  frames together pass it is refused whole, none of them run (a page's hand-over as it closes is
  at most about 60 KB, §chat.transcript/send-while-starting). `PUT /api/sessions/draft` takes a
  draft of any size, so a kept draft always saves. A read-only view's socket (`/ws/watch`: a
  watched transcript, the session feed, the LLM feed), on this computer or reached through a
  linked one, takes only tiny messages from its client: 4 KiB is read, and one over it closes the
  socket with 1009. A message over a socket's cap is logged once and never stops the server. A chat
  message that isn't JSON is answered "That message wasn't valid JSON, so it did nothing.", and JSON
  that isn't an object with a string `type` (`null`, an array, a number) "That message wasn't a chat
  frame (a JSON object with a type), so it did nothing." (`code: "internal"`); either changes
  nothing: the session list isn't rebuilt for it and the chat never sees it. A message of a kind
  Sova doesn't know still passes to the chat as before.
- **Restarting and updating Sova.** This holds for every chat, and only for this server's own checkout:
  another project's adopted unit is unchanged. One written exception: Sova's own merge thread restarts
  Sova after landings that change its server code, by its project playbook's instruction
  (§chat.merge-queue/sova-restart). It goes through its own merge verb, `merge.restart`, from its
  own tool, never these doors, which still refuse it. It holds for your own terminal too: the road there is raw
  `systemctl`, or **Restart Sova** in the page. `server.restart` stays a command, and answers this refusal
  for anything but the page (§app.commands/catalogue). Refused Apply is the verb's own answer: 409
  `forbidden`, with no `yourClick`.
- **What the Overseer keeps.** None of this takes away anything the Overseer can do today. Project
  tool approval is closed to every caller but your page and the Overseer: the Overseer turning a
  project mode on still counts as the approval of that mode's tools and commands, never its hooks
  (§app.overseer/tools), with no limit to versions already approved, and in a turn you started it can
  still turn a Project Overseer power On (§app.overseer/org-project-overseers).
- **Another computer.** A schedule on another of your computers can be approved from this page, a chat
  that computer holds can be shared from it (a new share, a person or Anyone added, a relink, Update,
  Extend and an edit of the share, §app.session-share/link), a card there answered (§chat.transcript-cards/answering), and an
  Apply of that computer's own Sova pressed here, with proof of your click carried across the link between the computers. This computer mints the proof
  only for its own page's click, one time, for that computer and that exact request. It lasts 60 seconds,
  kept in memory, and the first check spends it: the other computer asks over the peer link
  (`POST /api/peer/click-proof`, need `hello`). Any caller on another computer whose proof fails or is
  missing gets the door's own refusal, a schedule's and a share's saying to try again: a fresh click gets a
  fresh proof. A card's answer is refused so only when its proof fails; with none it is a script's, not yours. Turning a share's link off needs no proof. A preview link is this computer's own page's alone:
  another computer's request to make or extend one answers 404.
  Anything else that belongs to another of your computers is approved on that computer's own page: a
  click here reaches it as a mesh peer, and is refused like one. The refusal says so.

## §app.access/click-limits — What the click test can't tell apart

The approvals of §app.access/your-click stop the ordinary roads. These are the limits: what they
can't tell from the person's own click or word.

- **Another chat's message.** A chat can't tell another chat's OK from the person's: a message sent
  to it reads the same. So an OK a chat waits for in its transcript, such as Create's on a file
  (§chat.create-mode/computer-files), is an instruction, not one of these doors.
- **Raw commands.** The server can't stop raw `systemctl`, `launchctl` or `kill`: a chat whose tools
  reach them can restart or stop Sova without any door. `down`, `reset` and `teardown` of a self
  checkout that isn't adopted also stay open to a token script with `--confirm`.
- **The merge queue's acts.** A program that deliberately sends the token as the page's cookie,
  which a chat with its sandbox off can do by reading the token file (a chat with its sandbox on
  can't read it, §chat.sandbox/what-on-enforces), passes as the person's page
  for Land, answers, Remove from Queue and the other landing acts: the page's cookie is the
  install's token. Leaving out its caller key no longer passes. Only the sandbox closes that.
- **A chat's release refusal** stops a chat using its normal caller key, not one that leaves it out:
  Sova can't tell a program posing as your terminal from you.
- **`worktree land`.** The queue counts the go-ahead record the tool writes (`<state
  root>/landing.json`, §chat.worktrees/landing-answers) only when the named chat's saved
  conversation shows the tool's answer for that branch and commit after a message the user typed
  (§app.merge-queue/typed-check), so a record a chat or program writes itself is refused. Two roads
  still pass, for a chat with its sandbox off: a program holding the token can send a message that
  reads as the person's own newest one, which the chat then records as typed; and a program that
  rewrites a chat's saved conversation can fake both the message and the tool's answer. That is the
  same class as sending the page's cookie; only the sandbox closes both.
- **A click through a linked computer.** A card's click relayed by a linked computer still passes,
  so a page on another computer keeps working, and it can't be told from a script going through that
  computer. This applies only to computers you've linked. The proof above covers only the single
  request it was minted for: a schedule's approval or one of the session share acts listed there
  (§app.access/other-roads).
- **An installed extension's page.** An extension's page passes as your click, by the same origin
  and cookie: its script can reach every door above without you, so installing one is a trust
  decision. The badge on what it sends guards against accidents and stops none of this
  (§app.extensions/page-badge). At the extension door and at Link Computer alone, a request whose
  `Referer` is a page under `/ext/` is refused too (§app.extensions/loader, §mesh.lan/proposal-dialog), and
  Link Computer's button acts only on a click the browser marks as the person's. That too stops an accident, not a hostile
  page, which can leave the `Referer` off.
- **How strong this is.** The approvals stop a chat following its instructions. They don't stop a
  program on this computer deliberately posing as your browser. Telling your page from a program is
  a heuristic: a local request made to look like a browser's navigation gets the install's cookie
  from Sova, with no token and no file read, and that cookie is what the page shows. The same local
  route passes every door above, since a door can't tell that cookie from the page's; a lab applied
  a settings card with it. A chat whose own tools aren't sandboxed, the default state, can reach it.
  A chat with its sandbox On at full enforcement can't, because its network doesn't reach Sova's
  port (§chat.sandbox/what-on-enforces). Under partial enforcement, its reasons say what isn't
  enforced. The refusal stops the ordinary road and gives the chat the words to send you to the
  page; it does not stop a chat determined to imitate the page.

## §app.access/devices — Bring a device in with a code

A person who can already use the app can bring a second device in without ever seeing the install's
token: an already-unlocked browser mints a **pairing code**, and the new device trades it for its
own cookie. The code is a secret in its own right and is treated as one.

- **Minting.** `POST /api/auth/pair` mints a code: 32 random bytes in base64url, valid for five
  minutes and usable exactly once. Codes live in `<state root>/auth-codes.json`, written at 0600
  like every other store, and an unreadable store lists none of them rather than guessing.
- **Exchanging.** The code is typed on the unlock screen's pairing-code field, or presented in the
  fragment of the unlock URL (`#c=<code>`, which a browser never sends to the server) and posted
  once to `POST /api/auth/unlock` — the same route a token uses. A good code sets the cookie and is
  consumed; a bad, spent or expired one is refused
  with the same 401 a bad token gets, and a spent code is never accepted twice.
- **Every address a device can use.** The answer names each of them, as its own link: the origin
  the minting page is served from, the tailnet's own HTTPS address — this host's serve URL when
  it has one, else `https://<its MagicDNS name>:8443` — with its port, and, for each trusted network
  Sova is listening at (§app.access/networks), `http://<this machine's address on it>:<port>`. That
  plain http address on a trusted network is the one bare IP address offered beside loopback: an IP
  address is named only while it is a trusted network's open listener, and the tailnet one is never
  http. A code is exchanged at whichever of those origins the other
  device opens, so one code serves every link; an address this server cannot know is simply absent,
  and a page with no reachable-from-elsewhere link says so rather than offering a loopback one to a
  phone that cannot open it.
- **The phone's way in is the address it can reach.** The page renders one address another device
  can reach as a **QR** the phone scans, drawn in the page itself from a vendored encoder (no
  external service, no image request), with a copy control beside every address. The QR carries a
  live single-use code, so the page keeps saying the link is private.
- **What the QR points at.** After a code is made, a **QR points at** picker lists the addresses
  reachable from another device: Tailscale (its HTTPS address, when known), every trusted network
  Sova is listening at, and the address the page is open at when another device can reach it.
  Picking one redraws the QR for it; the code is the same, and it works at every one. The browser
  remembers the last pick and starts on it the next time it is offered, else on the first, with
  Tailscale leading. Under a QR at a plain http address the page says what the phone misses there:
  notifications, installing Sova as an app, voice input and some Copy buttons; under a trusted
  network's, also that it opens only on a device connected to that same network, so a privacy VPN
  such as Mullvad, which doesn't connect your own devices to each other, won't do.
- **Who may mint.** Only a browser the gate already trusts: the route is behind the gate like every
  other, and it is **local-only** — a call carrying `c.env.meshPeer` (the peer listener) or a
  relayed one is refused, so a paired peer cannot mint itself the owner's credential.
- **Where it is reached.** The app's own home surface carries the control, which opens the access
  page; that page shows the code, the exact URL to open on the other device, and a copy control.
  It is the only entry point — Settings has no access tab. Nothing here is written to a log, and
  the code and the token never appear in a session file or a tool result.
- **Its copy.** The Overview's **Access** action ("Get a code to unlock Sova on another browser,
  another address, or your other device.") opens `#/access`: **Back to Overview**, heading
  **Access**, then "Let another browser or device into this Sova — a different browser or address
  on this machine, or your phone — with a one-use code. You never see or share this install's access
  token." The **Bring a device in** card explains the code ("The code expires in 5 minutes and works
  once. …") and has **Make a Code** (while minting **Making Code…**, then **Make Another Code**),
  with a status line: "No code made yet. Make one when your other device is ready.", "Making a code
  for your other device…", "Your code is ready. Keep the code and link private." or "The code
  couldn't be made. Try making a code again." A made code shows:
  - the **QR points at** picker and the QR of the picked link, when a link is reachable from
    another device (not loopback), with "Scan with your phone's camera. Keep this QR and its link
    private." ("This link is too long for an easy-to-scan QR. Copy the link to your other device
    instead." when it won't fit), and under a plain http QR the notes above; with no such link, "No address here can
    be opened from another device. Open Sova at its tailnet address, or trust a network under
    Networks, then make another code.";
  - the **Pairing code** field, read-only, and a countdown ("4:59 left"; then "This code has
    expired. Make another code.");
  - one read-only field per link, labelled **Phone · Tailscale** (the tailnet HTTPS address),
    **Phone · {network}** (a trusted network's address, named as the Networks list names it),
    **This address** (the page's own origin) or **This machine only** (the page's origin when it is
    `localhost`), each with **Copy Link** ("Link copied." / "The link wasn't copied. Select it and
    copy it yourself."), disabled once the code expired.
  The **If the code path isn't working** section warns that the token is a long-lived credential
  and that a screenshot shares it, and offers **Reveal Install Token** (**Revealing Token…**), which
  shows it in an **Install token** field; a failure says to try again or read the token file on the
  machine Sova runs on.
- **The token, in full, only where it is needed.** The same page may show the install's token
  behind a second, deliberate step — for the case where the exchange route itself is what is broken
  — and never by default.

## §app.access/networks — The networks another device may connect from

Out of the box the main listener answers this machine alone (§app/access), and a phone reaches it
through Tailscale, whose `tailscale serve` carries it to loopback over HTTPS. Any other network is
opened only by the person trusting it on the Access page, one network or range at a time. Trusting a
network lets its devices connect; it never signs them in: each still pairs once with a code
(§app.access/devices), and the gate asks for the token there as everywhere (§app.access/gate).

- **The list.** The Access page's **Networks** card ("Where other devices may reach this Sova")
  lists Tailscale first, as its HTTPS address set up through Tailscale. Then each VPN this machine
  has up: named where Sova can tell — Tailscale (Headscale looks the same), WireGuard, ZeroTier,
  NetBird, Nebula — else plain **VPN**, with its interface name, this machine's address on it and the
  range it covers, each marked **Trusted** or **Not trusted**. Below the VPNs come this machine's
  Wi-Fi and wired networks, each marked as not a VPN. Docker, virtual-machine and bridge networks,
  loopback, link-local addresses and interfaces that are down are never listed. A VPN whose address
  has no range of its own is listed with the range its routes cover, or as "range unknown: add it
  below" when none can be read. Sova finds all of this from the operating system's own interface
  tables and routes, and Tailscale's own local API when it answers, on Linux and macOS, with nothing
  installed and no other VPN program asked. It looks again when a page asks and its last look is
  over 5 s old (waiting up to 1 s), and every 30 s while a range is trusted.
- **Trusting one.** **Trust…** on a listed network, or **Trust Range…** after typing one in **Add a
  range** (such as `10.224.0.0/22`), opens a confirmation naming the range, how many addresses it
  holds and what a device there may then do: reach this Sova's unlock screen and pair with a code.
  Only its **Trust Network** trusts it; cancelling changes nothing.
- **Private ranges only.** A range must lie inside 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16,
  100.64.0.0/10 (the shared range Tailscale, Headscale and NetBird use) or fd00::/8 (IPv6
  unique-local). One that reaches any public address, `0.0.0.0/0` or `8.8.8.0/24` alike, is refused
  outright with the reason, and so is one that isn't a range; nothing is trusted. The confirmation
  warns when the range is wider than the network it sits on, or sits on none of this machine's
  networks; above 65,536 addresses it shows the count, and **Trust Network** stays off until the range is
  typed again exactly.
- **Wi-Fi and wired.** Trusting a network marked not a VPN shows a stronger warning: traffic there is
  plain HTTP, readable by anyone on that network, including the sign-in, which never expires; trust
  only a network you control, such as home, never a café's or an office's.
- **What trusted does.** Sova then also listens at this machine's address on that network, on its
  own port, and answers there only connections whose own address is inside a trusted range; any
  other connection is cut off before it sees any page (§app.access/gate). A browser there is never
  signed in without a pairing code or the token, and once in it is an ordinary browser of this Sova:
  like a phone through `tailscale serve`, it counts as local, so it may make a code itself. With
  `HOST=0.0.0.0` Sova already answers on every network, token required; the card says so instead of
  offering per-network switches.
- **A running copy on a trusted network.** Only on the person's own choice in a link's menu, Sova
  also listens at its address on a trusted network on a running copy's port, and passes connections
  to that copy (§app.project-services/reach). That listener admits only sources in the network's
  trusted ranges and asks for this Sova's sign-in. It closes a moment after the copy stops, and at
  once, with Sova's own listener there, on Stop Trusting or when the network goes down; a change of
  the network's ranges applies to it at once too.
- **Until Stop Trusting.** Trust is kept in `<state root>/trusted-networks.json` (mode 0600; a hand
  edit applies within about 100 ms, also when its folder didn't exist yet; should Sova lose its watch
  on the file, it watches it again within 30 s and applies an edit made meanwhile then) and lasts
  across restarts until **Stop Trusting**. It follows the network: while its VPN is down Sova does
  not listen there and the row reads **Trusted · waiting** with why, and when it comes back Sova
  listens again on its own, retrying a listener it couldn't open every 15 seconds.
- **Stop Trusting** needs no confirmation and closes every open connection from that network at once,
  live sockets included; its devices are then cut off like any other. It signs nobody out: a
  device's sign-in lasts until the install's token is reset (§app.access/token), and works again if
  the network is trusted again.
- **Who may.** Trusting, `POST /api/auth/networks/trust` with the range (and, above 65,536
  addresses, the range typed again), passes only on the person's own click in the page
  (§app.access/your-click); a chat, a script, a tool, an extension, a mesh peer and the Overseer are
  refused with where to click (§design.copy-deck/your-click), and nothing changes. It re-checks the
  range itself, so a refused range or a missing retype is refused there too, and with `HOST=0.0.0.0`
  it answers that there is nothing to trust per network. Stop Trusting, `POST
  /api/auth/networks/untrust`, only narrows, so any local caller holding the token may do it. The
  list, `GET /api/auth/networks`, and the check of a range before its confirmation, `POST
  /api/auth/networks/check`, only read. All four are local-only, never a mesh peer's or a relayed
  call, and refuse a guided-tour recorder.
- **What Sova can't see.** It can't tell whether a phone can really reach it through a listed
  network: a privacy VPN connects to the internet, not to your other devices. A firewall on this
  machine (macOS's incoming-connections prompt, a Linux firewall) may still block the phone; the
  card says what to check.
