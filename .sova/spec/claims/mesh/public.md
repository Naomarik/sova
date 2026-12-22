# §mesh/public — Public links through a gateway
> Part of the Sova design spec · [overview](../design/overview.md)

People outside the tailnet open hand-off links (`/h/`), owner-page links (`/i/`) and session share
links (`/s/`, §app/session-share), and standalone reviewed tour links (`/t/`, §app.tours/sharing) on a public address. Where they open is one choice per computer (§mesh.public/where-links-open), and while today's route works, links move to a newly set-up address only once it is saved and verified: by
default a Cloudflare Free tunnel Sova runs on this computer, or a Cloudflare tunnel of the user's
account Sova runs from its token (§mesh/tunnel); or this host is the **public gateway**: its share listener
(§app.baton/share-listener) sits on `127.0.0.1` behind a **front** outside Sova that terminates TLS
for one hostname. Any other host can send its links **through** that gateway: it registers the
SHA-256 of each live token with the gateway over the tailnet, and the gateway forwards a request
for one of those hashes to the host's share **ingress**, which admits only its gateway. The host
that minted a token stays the only authority on it; the gateway never sees a token it didn't mint.
For a front the user runs, Sova shows its configuration and checks it; it never writes or runs it. The wire shapes
live in `shared/public-links.ts`, never in `shared/protocol.ts`, so the mesh fingerprint
(§mesh.peers/hello) is unchanged.

## §mesh.public/setting — The Public links setting and where links point

- `<stateRoot>/public-links.json`, mode 0600, written atomically, separate from `peers.json`, so it
  works with the mesh off: `{version: 1, route: "off" | "quick" | "account" | "self" | {via: {nodeId}}, gateway?:
  {publicUrl, front: "vhost" | "caddy" | "funnel" | "cloudflared", sharePort, acceptFrom: "all" |
  <StableID>[], previewUrl?}, account?: {publicUrl, previewUrl?}, ingressPort?, lastKnownUrl?, verifiedAt?,
  offChosenAt?}` (`quick` is Cloudflare Free, `account` Cloudflare Account,
  §mesh.public/where-links-open). The Turn On click (§mesh.tunnel/turn-on) is not a key of it: it
  lives in its own file, `<stateRoot>/public-links-consent.json` (mode 0600, `{consentAt}`), so it
  survives any change of route and an older Sova still reads `public-links.json`. What a missing, older or unreadable file means is
  §mesh.public/free-default. It is parsed
  strictly: an unknown key, a wrong type, a `route: "self"` without a `gateway`, a `route: "account"` without an `account`, a gateway missing
  a key, an `acceptFrom` naming a node twice, or a URL not written as its bare `https` origin (no
  path, query, login or trailing slash, nothing the URL parser would rewrite) rejects the whole
  file, which then reads as unreadable, with a warning once per version of the file that never quotes it.
  `via.nodeId` is the gateway peer's StableID, so renaming the peer changes nothing. The gateway
  block is kept while the route is not `self`, so switching back restores it. The share and
  ingress ports default to 4802.
- `lastKnownUrl` (the via gateway's address as last learnt), `verifiedAt` (the last Verify that
  passed) and `offChosenAt` (when Off was picked, §mesh.public/sharing-off) are written only by the
  server, as is the consent file, written only on the operator's Turn On click. A saved change of the gateway's address, or any route
  but `self`, drops `verifiedAt`: a Verify vouches for one address.
- Main listener only (a request from the peer listener, or carrying `X-Sova-Relayed`, which
  another host's `/peer/<id>/` proxy sets on everything it relays, gets the plain 404; a generic
  reverse proxy in front of the main listener, such as `tailscale serve`, Caddy or nginx, is
  served even though it sets `X-Forwarded-Host`): `GET /api/public-links` → `{file, share, pinnedByEnv, front?, routed?, gateways,
  implicit, broken, consentAt?, sharingOff, tunnel?, account?}` (`implicit`/`broken`: §mesh.public/free-default;
  `consentAt`: when Turn On was clicked, from the consent file; `sharingOff`: whether Off is in force,
  §mesh.public/sharing-off; `tunnel`: the tunnels' states, cloudflared and the broken links,
  §mesh/tunnel; `account`: only whether a token is saved; `candidate`: a setup waiting for its
  Verify, below);
  `PUT /api/public-links` with any of `route`, `gateway`, `ingressPort` and `account` (`{publicUrl,
  previewUrl?}`) (16 KB at most; a gateway may leave out `sharePort` and `acceptFrom` for their
  defaults; a gateway's and an account's `publicUrl` may carry one trailing slash, their
  `previewUrl` one trailing slash and capitals, and an empty `previewUrl` is none; `route: "account"` with no `account` saved or sent is a 400; who may send it:
  §app.access/your-click) → the same answer, or 400 `{error}` naming the problem, with nothing written; `POST
  /api/public-links/verify` → `{ok, status?, error?}` (§mesh.public/front). `front` is the chosen
  front's guide while this host is the gateway, `routed` its routed hosts (§mesh.public/gateway),
  and `gateways` the peers whose hello advertises a gateway (none while the mesh is off).
- **A candidate** (§mesh.public/where-links-open). A PUT to `account` or `self` that waits for its
  Verify writes `<stateRoot>/public-links-candidate.json` instead (mode 0600, written atomically,
  its own file so `public-links.json` still reads on an older Sova): `{version: 1, patch, file,
  savedAt, failure?}`, the PUT's body, the setting it would make, when it was saved, and the last
  Verify that failed (`{reason, at}`); anything else reads as none. The answer is the same as
  before, with `file` and `share` unchanged and `candidate: {route, publicUrl, previewUrl?, front?,
  savedAt, failure?}`. While one waits, `POST /api/public-links/verify` checks the candidate's
  address, not today's; who may send it is then the PUT's door (§app.access/your-click). A pass
  applies the saved body over the setting as it is then, stamps `verifiedAt`, deletes the candidate
  file and rebinds; a failure records its reason and changes nothing else. `DELETE
  /api/public-links/candidate` (main listener, the PUT's door) drops it and its pasted token, stops
  its tunnel if one runs, and answers as GET does. A PUT that sets a route outright drops it too.
- **Binding.** The share listener binds `127.0.0.1:<sharePort>` while this host is the gateway or
  its share tunnel is wanted (§mesh.tunnel/lifetime), and nothing otherwise. `SOVA_SHARE_HOST` and `SOVA_SHARE_PORT` pin the address; with both set it
  binds there whatever the setting says. A saved change rebinds without a restart, releasing the
  old port first; the same address keeps the socket. During a candidate's Verify only, a gateway
  candidate's `sharePort` is bound when nothing else is, and released after. A routed host binds its ingress instead
  (§mesh.public/ingress).
- **The effective address**, first match wins: `SOVA_SHARE_PUBLIC_URL` (an `http` or `https` bare
  origin; any other value is ignored with one warning, and the setting decides); under Free the
  share tunnel's current address, under Account its saved address; this host's own gateway address; the via gateway's address (as its info or ack last stated it, else its hello's,
  else `lastKnownUrl`); the bound address; none. Every `/h/`, `/i/`, `/s/` and reviewed tour `/t/` link is built by one
  helper on that address, or is just the path with none. The answer is a `ShareState`: `state` off,
  configured, verified or unreachable; `source` env, quick, account, setting, gateway or bound; `publicUrl`; `via`
  (the gateway peer's current id); `warning` with its `warningCode` whenever a link may not
  open from outside; and `listener` while the share port won't open (§mesh.public/listener-failure).
- **State and warning.** An address of this host's own is `verified` after a Verify of it passed
  (a bound address only by a Verify in this process), `unreachable` after one failed, else
  `configured` with the `unverified` warning. Through a gateway: `unreachable` when it didn't
  answer; `configured` with `not-accepted` when it answers but doesn't accept this host, or with
  `unconfirmed` before it was asked; `verified` once it answered and accepts. With no address the
  state is `off` with the `off` warning (`broken` for an unreadable setting). Under Free: `verified`
  once the tunnel's address passed its outside check, always with the `quick` warning (the address
  changes when the tunnel starts again); `configured` with `quick-starting` while it starts,
  with `quick-verifying` while it is up with its address but not yet verified from outside (still
  coming online; Free has no Verify, its tunnel checks itself again, §mesh.tunnel/lifetime),
  `quick-turn-on` before Turn On, `quick-setup` while no cloudflared is found; `unreachable` with
  `tunnel-down` while it is down. The warning codes are `off`, `unverified`, `unreachable`,
  `unconfirmed`, `not-accepted`, `sleeps`, `quick`, `quick-starting`, `quick-verifying`,
  `quick-turn-on`, `quick-setup`, `tunnel-down` and `broken`; no server path sets `sleeps` today. Texts:
  §design.copy-deck/public-links, §design.copy-deck/where-links-open.
- `pinnedByEnv` lists the `SOVA_SHARE_*` variables that are set (a refused `SOVA_SHARE_PUBLIC_URL`
  isn't; `SOVA_SHARE_PREVIEW_URL` too, §mesh.public/preview-address): they win over the setting, and the panel shows their fields as set by the environment.

## §mesh.public/via-answer — Routing through a gateway answers with it

A `PUT /api/public-links` that routes this host through a gateway waits up to 3 seconds for the
gateway's first answer to its hello and info before it replies. The reply then carries the
gateway's address and state (`verified` when it accepts) rather than `off` with "Turn on public
links". When nothing answers in time, it replies with the state as it stands.

## §mesh.public/where-links-open — Where links open: one choice, in sections

- **One choice for every link from this computer**: hand-off, owner, session share, tour and
  preview links, whoever makes them. It is shown in Settings → Public links (§mesh.public/panel),
  whole, and on every share screen: the Share sheet and the share page's create form
  (§app.session-share/sheet), the Shares page (§app.session-share/shares-page), a tour's share and
  the Previews card (§mesh.public/preview-card), as the current choice on one line with **Change**,
  which opens the same list less Off, which is picked in Settings → Public links only.
- **Its sections, in this order:**
  - **Cloudflare:** **Free**, a Cloudflare Quick Tunnel Sova runs, with no account; its address is
    random and changes when the tunnel starts again; the default (§mesh.public/free-default).
    **Account**, a tunnel in the user's Cloudflare account that Sova runs from its token
    (§mesh.tunnel/account); a Cloudflare tunnel the user runs themself shows here as "You run it".
  - **Tailscale:** **Funnel** (this host is the gateway, behind Tailscale Funnel), and one
    **Through {computer}** per computer whose hello advertises a gateway (a saved one no longer
    advertised keeps its row): links go over Tailscale to that computer, which serves them. Under
    it the note "{computer} serves these with its own web server (Your own domain)."
  - **Your own web server:** this host is the gateway for the user's own domain, served by Caddy or
    nginx on this computer (what the VPS uses).
  - **Off** (§mesh.public/sharing-off).
- Each maps to the setting's route (§mesh.public/setting): Free `quick`; Account `account`, and You
  run it `self` with front `cloudflared`; Funnel `self` with front `funnel`; Your own web server
  `self` with front `vhost` or `caddy`; Through `{via}`; Off `off`.
- **Set up or not.** Each option says whether it is on, ready or needs setup, with its one-line
  hint, as a tag after its name ("· On", "· Ready", "· Needs setup"); Free picked before Turn On
  reads "· Not turned on", and "· On" after. One not set up has its name and hint in the muted ink
  (still readable), its tag in the stronger ink, and stays selectable: picking it opens its setup help (its steps,
  §mesh.public/front, and Set Up With a Chat, §mesh.tunnel/setup-chat), and links keep opening where
  they open now until it is saved (an address of its own also verified, below). Picking a ready option asks
  once, "Applies to every link from this computer.", then saves the route.
- **A new address waits for its Verify.** Your links stay on whatever works now until the new
  address is saved and verified, then every link moves to it. The route works when it is Free with
  its share tunnel up, or any other route whose address reads verified (§mesh.public/setting).
  While it works, saving Cloudflare Account, You run it, Funnel or Your own web server at another
  address (Account: also its same address with a newly pasted token, §mesh.tunnel/account) keeps
  that setup as a **candidate**: the setting is untouched and every link keeps today's address.
  Settings → Public links and every share screen's line then show **Waiting for verification**, with
  **Verify Address** and **Cancel**. Verify checks the candidate's address from outside, and only a
  pass makes it the route and moves every link to it. A failed Verify keeps the route and the
  candidate, and the banner says why. Cancel drops the candidate (and a token pasted for it), and
  nothing else changes. Saving another candidate replaces it. Picking Off, Free or Through switches at
  once and drops a waiting candidate. When nothing works yet (Off, an unreadable setting, an
  unverified address, a Free tunnel not up, a fresh computer), the new route is taken at once, as
  before. Copy: §design.copy-deck/where-links-open.
- Free's row also carries its tunnel's state and address, and Turn On (§mesh.tunnel/turn-on) and
  Download (§mesh.tunnel/cloudflared) while they are needed. Copy:
  §design.copy-deck/where-links-open.

## §mesh.public/free-default — Free whenever no address is set

- Cloudflare Free is the route whenever no address is set: with no `public-links.json`, and with an
  Off saved before this list existed (a `route: "off"` without `offChosenAt`), a deliberate one
  included. The answer then says `implicit: true`, the list shows Free picked, and nothing is
  written until the user saves. Free opens nothing before Turn On (§mesh.tunnel/turn-on). An Off
  picked from the list is honoured (§mesh.public/sharing-off). The `SOVA_SHARE_*` pins still win.
- **An unreadable setting is not "no address".** A file that is there but breaks a parse rule
  (§mesh.public/setting) reads as no route, with `broken: true`: no tunnel ever starts for it, every
  mint carries the `broken` warning, and Settings → Public links and every share screen say so until
  a save replaces it.
- `SOVA_QUICK_TUNNEL=off` makes the default Off rather than Free, and no Free (quick) tunnel ever
  starts (the test runner sets it); an Account tunnel explicitly chosen still runs.
- A `self` or `via` setting is written with none of the new keys, so an older Sova still reads it.

## §mesh.public/sharing-off — Off turns sharing off

- Picking **Off** in the list (a saved `route: "off"` with `offChosenAt`) turns sharing off on this
  computer entirely, not only its public address. While it is off:
  - the page hides every Share button and link button of this computer's own sessions and pages (a
    peer's session keeps its own host's setting): the Sharing section's Share Session and the share
    page's create form (§app.session-share/sheet), the session header's share icon, a message's Share
    action in a chat and in a watched chat, a tour's share, the Previews card's New Preview
    (§mesh.public/preview-card), the baton strip's Get Link, New Link and Send on WhatsApp
    (§app.baton/links), a person page's Copy Link, Get Link and New Link, and the owner card's Get
    Owner Link, Copy Owner Link and Get New Owner Link; and the home page shows no Shares card
    (§chat.transcript/landing-page). Deleting and revoking stay visible;
  - every agent's share command and tool refuses, making nothing, with "Sharing is off on this
    computer. The user can turn it on in Settings → Public links." (code `sharing-off`): a
    preview's start (§app.project-overseer/previews), the services `share` verb
    (§app.project-services/share, which answers `share-denied` with the same sentence) and every
    send that carries a link (§app.outreach/links);
  - in place of the one line with Change, the Shares page, the Previews card and every share
    screen say "Sharing is off." with **Open Settings** (Settings → Public links). Links already
    made stay listed without their Copy buttons: Copy Link and Copy {name}'s Link are hidden (on the
    Shares page an organization link's too, whichever host it lives on), while Delete, Revoke and
    Open stay.
- No tunnel runs while it is off. Settings → Public links still shows the whole list, and picking any
  other option there turns sharing on again.

## §mesh.public/gateway — This host is the gateway

- With `route: "self"`, the share listener serves links minted here and links registered by
  routed hosts (§mesh.public/routing). Its public URL is the setting's, or `SOVA_SHARE_PUBLIC_URL`
  when that pin is valid; the pin never makes a host a gateway by itself. A host on Cloudflare Free
  or Account is no gateway: it never advertises `shareGateway` and takes no routed hosts.
- Only a gateway advertises itself, in its hello, as an optional field outside the fingerprint:
  `shareGateway: {publicUrl}`. That is discovery only. Another host lists it as a choice when the
  peer answers `up`, that host doesn't read it as Update needed (§mesh.compatibility/host-acts), and
  the URL is exactly a bare `https` origin.
- `acceptFrom` is `"all"` or a list of StableIDs. `GET /api/peer/share-gateway/info` tells the
  calling peer `{publicUrl, accepting, seq}` (`seq`: the last snapshot stored for it, null when not
  accepting); a host that is no gateway answers 404 `{error: "not-gateway"}`. Asked with
  `?kinds=1`, the answer adds `kinds`, the link kinds this gateway accepts and routes (`h`, `i`,
  `s`, `x`, `p`, `t`), and asked also with `preview=1` it adds `previewUrl` when a preview address is
  set (§mesh.public/preview-address). Asked with `proto=1` (whatever else is asked), it adds
  `shareProtocol`, this gateway's share protocol number (§mesh.public/share-protocol). Without
  those flags the answer keeps exactly the three keys, since an older routed host parses it
  strictly; a gateway that ignores `proto=1` states no number.
- `routed` (in `GET /api/public-links`, only while this host is the gateway): every host that
  registered links here, then every other host `acceptFrom` lists, each `{nodeId, peer, links, up,
  lastPushAt, accepted}`: its peer id (null when no longer in `peers.json`), its live `h`, `i`
  and `s` rows, whether its hello answers now, when its last snapshot was stored, and whether
  `acceptFrom` accepts it now.

## §mesh.public/front — The front and Verify

- The front is anything that terminates TLS for the public hostname and forwards it to
  `127.0.0.1:<sharePort>`. For the chosen front Sova generates the steps from the setting: the
  host's web server (an nginx server block with its certificate lines at certbot's paths, a note
  to get that certificate before adding the block, `certbot certonly --nginx -d <host>`, or to use
  another certificate's paths, and a note for any other server), Caddy on this host (a one-time
  `setcap` so it can bind 80 and 443, the Caddyfile, then `caddy run`), Tailscale Funnel (a
  one-time `tailscale set --operator`, then `tailscale funnel --bg --https=443`, with a note that
  it is a preview until Funnel is confirmed to pass visitor addresses and live updates), or a
  Cloudflare Tunnel the user runs (create and route, `config.yml`, run). Under Cloudflare → Account
  the steps are the dashboard's instead (create a tunnel, give it a public hostname to
  `http://127.0.0.1:<sharePort>` and, for previews, a wildcard one, copy its token), and Sova runs
  that tunnel from the token (§mesh.tunnel/account). Their notes: "Sova runs this tunnel from its
  token and keeps it running. Don't also install it as a service on this computer.", and the same
  preview note as the Cloudflare Tunnel guide ("Preview: it isn't confirmed yet that the tunnel's
  X-Forwarded-For ends with each visitor's address. Until it is, every visitor may share one rate
  limit."); with a preview address, two more: Cloudflare's free edge certificate covers one wildcard
  level below the domain, and never add a hostname per preview (Certificate Transparency logs
  publish every issued name). Each step says whether it needs root.
  The nginx and Caddy snippets set `X-Forwarded-For` to the one client address the front saw;
  Funnel sets its own, which its preview note covers. A tunnel's `config.yml` can't set a header,
  so the Cloudflare Tunnel guide carries a preview note instead: it relies on the tunnel's `X-Forwarded-For` ending with the visitor's
  address, which isn't confirmed yet, and until it is, every visitor may share one rate limit.
  Sova never runs these steps and never writes the front's configuration; a setup chat runs them
  only with the user's approval (§mesh.tunnel/setup-chat).
- **Verify** checks the effective address as it is now: it fetches `<address>/api/h/<random
  token>` and passes only on the share app's own answer for an unknown link, 404 with JSON `code:
  "not-found"` and `X-Content-Type-Options: nosniff` (the page shell answers 200 for any token, so
  it can't tell Sova from another server). The address must be `https` with no path, query or
  login, or nothing is fetched; a redirect fails ("the front must forward, not redirect"), and it
  gives up after 8 seconds. With a preview address it also checks a random preview host
  (§mesh.public/preview-address). A pass writes `verifiedAt`; a failure drops it and the address reads
  `unreachable` until a Verify passes. With no address it answers "No public address is set."

## §mesh.public/front-cdn — A web server behind a CDN

- The existing web server's guide also covers a CDN or proxy that terminates TLS for the public
  hostname in front of that server, such as Cloudflare's proxy. The server then listens on the
  port the CDN connects to, not 443 with a certificate of its own. Without more, X-Forwarded-For
  would carry the CDN's address. So the note says to restore the visitor's address first with
  nginx's realip module: `set_real_ip_from` for each of the CDN's published ranges, and
  `real_ip_header` for its client-address header (`CF-Connecting-IP` for Cloudflare). The note also
  says never to forward that header unchecked, because anyone who reaches the server directly can
  set it.
- The Caddy guide carries the same case as a note: behind a CDN, `{remote_host}` is the CDN's
  address, so add a global `servers` block with `trusted_proxies static` and the CDN's published
  ranges and `client_ip_headers` with its client-address header (`CF-Connecting-IP` for
  Cloudflare), and forward `{client_ip}` in place of `{remote_host}`.

## §mesh.public/registry — Which host minted a token

Reviewed expiring standalone tour links use kind `t`. A routed host includes `t` rows only after the exact gateway target advertises `t` support, with the same target/generation binding, rechecks and fallback rules as other negotiated kinds. An older gateway receives no unknown `t` row that could reject the whole snapshot and break hand-off or owner links; a tour mint through an unsupported gateway is explicitly refused. Expiry or revocation withdraws the tour row without changing its edition pin.

- **Push.** A routed host sends its gateway its whole live set as a `RegistrySnapshot`, `PUT
  /api/peer/share-gateway/links` `{v: 1, seq, links: {h, exp, kind: "h" | "i" | "s" | "x" | "p" | "t"}[],
  assets, ingressPort}`: every hand-off, owner and session share link not revoked or expired, as
  the lowercase hex SHA-256 of its token, and the names in its own share build's `assets/`.
  Session links (`s`) go only to a gateway target whose own info listed `s` in `kinds`: an older
  gateway rejects a snapshot with an unknown kind whole, which would block that update and every
  new h and i link in it. The statement binds to that exact target (route generation and peer
  entry): a changed entry or route, an info call the gateway doesn't answer, an info that says it
  is no gateway, or a `bad-snapshot` refusal of a snapshot with `s` rows drops it, and the h/i
  set is sent again at once without them. The gateway coming back up drops nothing: it is asked
  again at once, and the statement in effect (so the preview address too) stays until an answer
  replaces it, which a restarted gateway's info does. It is judged again right before a snapshot
  with `s` rows goes out. Preview links (`p`,
  §mesh.public/preview) follow the same rule with `p`: a gateway that doesn't list it gets no `p`
  row, and a preview mint through it is refused as `gateway-old`. Until the target
  states `s`, a session link mint carries the `gateway-old` warning; when a later info states
  it, the session rows are sent without waiting for a mint. A mint that makes several links
  (one per recipient) is confirmed only when each of its own hashes was sent and accepted; an
  extension of links' expiry is no mint. It sends on every mint and
  revoke, when it starts routed or its route changes, when the gateway comes up, every 60
  seconds while a snapshot is still owed, and, before a share page goes out, when its build's
  asset names differ from those the gateway last accepted (waiting at most 5 seconds). `seq` grows by one per snapshot and is kept in
  `<stateRoot>/share-gateway-outbox.json` (0600) across restarts; the outbox records only that a
  snapshot is owed, and a retry sends the live set as it is then. Past 20,000 links or 512 KB the
  links expiring soonest are left out, with a log line. Every call goes to an address bound to the
  gateway's StableID (a tailnet IP Tailscale lists for that node, or the entry's pinned address in
  address-identity mode), never to a name, and follows no redirect.
- **Validation, all or nothing.** The gateway reads at most 512 KB before parsing. Exactly the
  snapshot's keys; `v` is 1; `seq` a nonnegative safe integer; `ingressPort` 1–65535; at most
  20,000 links and 64 assets; each `h` 64 lowercase hex characters, none twice; `kind` in the enum;
  `exp` in the future and at most 91 days away; asset names match `^[A-Za-z0-9_-][A-Za-z0-9._-]*$`
  with no `..`, none twice. One failure rejects the whole snapshot (`bad-snapshot`), and nothing
  changes.
- **Store.** `<stateRoot>/share-gateway.json` (0600, atomic), keyed by the caller's verified
  StableID, never by anything in the body. A snapshot whose `seq` isn't newer than the stored one
  changes nothing. Otherwise the caller's rows are replaced at once by the accepted ones: a hash
  the gateway minted itself, or one another live host holds, is a collision, dropped and listed; a
  collision never moves a hash. Rows of a peer no longer in `peers.json` or no longer accepted,
  and rows past `exp`, never route, and go at the next commit. A stored file that breaks any rule
  routes nothing and is never overwritten (the push answers 503) until the operator fixes or
  removes it.
- **Ack.** `{ok: true, seq, publicUrl, collisions?}` with the stored `seq` (also for an ignored
  stale snapshot), or `{ok: false, error: "not-gateway" | "not-accepted" | "bad-snapshot"}`.
  Acceptance is judged again after the body arrived.
- **At mint.** A request that mints a link waits at most 3 seconds for the answer to its own
  change. The mint is confirmed only by an ack for a snapshot at least as new as the one that
  carried it, from the gateway still selected, with its hash sent and not among the collisions.
  Otherwise (no answer, a refusal, a collision, the link revoked or left out before the send, the
  route changed) the link is still returned, with the `unconfirmed`, `unreachable` or
  `not-accepted` warning, and the outbox keeps sending. A routed host also asks its gateway's hello
  and info every 60 seconds, so its state doesn't go stale between pushes. A host that isn't routed
  asks nothing and reads nothing for this on a clock, its `public-links.json` included; once a route
  through a gateway among its peers is set (by Settings, by hand or by another program) the
  60-second asks start at once, and they stop when the route is cleared or the gateway leaves its
  peers.

## §mesh.public/ingress — A routed host admits only its gateway

- With `route: {via}` and the gateway listed in `peers.json`, the host binds a share ingress on its
  tailnet addresses (`SOVA_PEER_HOST` when set), never loopback or a wildcard, at `ingressPort`
  (4802 by default). It serves exactly the share listener's paths and sockets, with the same strict edge
  (§app.baton/share-listener), never the gateway's forward-only shapes (§mesh.public/share-protocol), and retries every 15 seconds when it can't bind.
  A route set or cleared in `public-links.json` by hand, or by another program, takes effect about
  100 ms after the write (should Sova lose its watch on the file, it watches it again within 30 s
  and applies a change made meanwhile then); a write of Sova's own that keeps the route changes
  nothing. Not routed, the host reads nothing for the ingress on a clock.
- Every request and upgrade must come from the via gateway: its StableID by Tailscale `whois`, and
  in address-identity mode (§mesh.peers/address-identity) also one of its pinned addresses. Anyone
  else gets 403 with the refused marker. A missing, ambiguous or non-matching identity fails
  closed. In address-identity mode a reassigned address is a residual risk: its new holder can't be
  told apart, so remove or re-pair the peer promptly.
- Every connection it admitted, kept-alive and upgraded ones alike, is judged again on a setting
  change and every 2 seconds; one that no longer passes (the gateway removed or changed, its pins
  changed, its address now ambiguous or unmapped) is closed. Leaving the route unbinds it.

## §mesh.public/routing — The gateway routes by token hash

A `t` row routes only `/t/<token>` and its narrowly scoped `/api/t/<token>/…` presentation and picture reads; an `h` row additionally carries token-scoped bound tour reads within the conversation's visibility (§app.tours/handoffs). Tour picture hops have explicit byte caps and a separate bounded image bucket. Membership, edition pin, expiry and revocation remain the minting host's authority and are checked again after reads. Unknown, cross-kind or guessed assets never become an operator API path. A failed or partial picture hop is not returned as a whole valid image.

- The share edge (allowed paths, the per-address limit, timeouts, the body cap) runs at the gateway
  before any hop. Then: a token this host minted, live or not, is served in-process; else a hash a
  live, accepted host registered for that route's kind is forwarded to that host's ingress; else
  the request is served in-process, which answers 404 for an unknown token's API and socket (the
  page shell answers 200 for any token). An unknown hash is never asked of any host. A request
  that passed only the gateway's forward-only shape (§mesh.public/share-protocol) is forwarded
  the same way, and is never served in-process: for any other token it is the unknown-link 404.
- **Kinds bind routes.** An `h` row serves `/h`, `/api/h` (its photo upload and photo reads
  included, §app.baton/images, and its file upload, §app.baton/files) and `/ws/h`; a hop with a
  body (an upload's included) waits for the origin's answer as long as the edge lets a registered
  link's request take (300 s) plus the header wait, and its body was already capped at the
  gateway's edge at the one ceiling (§mesh.public/share-protocol), since the gateway never knows
  the minting host's own setting; an `i` row serves `/i`, `/api/i`
  (the Project Assistant's chat, its versions and `ask-link` included) and `/ws/i`; an `s` row serves `/s`, `/api/s` (its image route included) and `/ws/s`; a `p` row
  serves only its own preview host, every path and websocket on it (§mesh.public/preview-address);
  an `x` row never routes. A path's kind is its first segment after `/` or `/api/`, and a
  socket's the segment after `/ws/`.
- A hop dials a literal tailnet address verified to belong to the row's StableID (from Tailscale's
  status, at most 5 seconds old, or the pinned address in address-identity mode), never a name, at
  the row's ingress port. Authorization is judged again after each wait and for as long as a hop
  stays open: a hop whose host no longer holds the hash (setting gone, peer removed or not
  accepted, row withdrawn or expired, port or address moved) is closed, checked on every registry
  commit, setting change and each second. One exception: a share socket hop (of any kind) whose own host
  withdrew the row first waits up to 3 s for that host's own close (§mesh.public/withdrawn-hop). A
  hop is tried once; a POST is never retried or replayed. At most 256 HTTP hops and 256 socket hops
  (every share socket together, 4 per link) are open at once.
- A hop's answer passes through without cookies, `x-sova-*`, `Service-Worker-Allowed` or
  `Clear-Site-Data` headers (the share origin is every routed host's) and always with
  `Cache-Control: no-store`, `Referrer-Policy: no-referrer` and `nosniff`. A redirect (a 3xx but
  304) passes only when its `Location` is an `https` address on a preview host under the
  gateway's own preview address (`https://<label>.<zone>/…`, the label well formed,
  §mesh.public/preview-address), as a version opened from the owner page is
  (§app.project-assistant/versions); any other redirect is the offline answer. A `p` hop is the
  exception: its answer (redirects, 502s and cookies included) passes as the minting host sent it,
  minus hop-by-hop and `x-sova-*` headers, with a preview's limits (§mesh.public/preview-limits),
  and its websocket is passed through raw. A hopped `h` photo read is capped at 10 MB while
  streaming, as a session share's image is. The minting host keeps
  its per-token limits, visits and CSP.
- A share socket through a hop: the page's handshake is checked first (400 otherwise); the page is
  accepted only after the host's side opened and the route was judged again (404 otherwise). The
  page's messages keep the 1 KB cap before anything is forwarded; the host's messages to the page
  aren't capped by it. The origin's own closes (1000, 4000, 4410) and statuses (404, 410, 429) pass
  through as they are.
- A hashed `/h/assets/<name>` comes from the gateway's own share build first, else from the live
  host whose snapshot listed the name, typed by its extension (js, css, woff2, svg, png; any other
  is never fetched), capped at 5 MB while streaming, and served with
  `Content-Security-Policy: sandbox; default-src 'none'` (a script or SVG opened as a page runs
  nothing on the share origin; loaded by the page, it works as before). When more than one live
  host listed the name, the gateway serves it only once every one of them answered the same bytes
  (SHA-256, each under the 5 MB cap): it keeps the agreed digest per name and set of listers, and
  from then on serves the bytes of the first lister whose answer matches it. Until every lister
  has answered alike, or while their bytes differ (logged with their nodes), the asset is 503. One
  name is typed by its exact name instead: the frame host `vis-frame.html` is `text/html`, passed
  from the first live host that listed it with the frame host's own headers
  (§app.baton/share-listener); any other `.html` name is never fetched.

## §mesh.public/withdrawn-hop — A link its own host withdrew

- The gateway may see a hash leave the registry while its host stays live and accepted, because
  that host's newer snapshot no longer lists it (revoked or expired). Open share socket hops on
  that hash, of every kind (`/ws/h`, `/ws/s`, `/ws/i` and any `/ws/<kind>/<name>`), are then not
  cut at once; each is judged by its own kind, so a live hop whose row stands is never taken for
  a withdrawn one. The gateway stops passing on the page's messages, and waits up to
  3 seconds for the host's own close. That close passes through as it is: after a revoke, 4410
  gone, so the page says the link is no longer active, not that it is reconnecting. Only when no
  close comes in time does the gateway close the page's socket with 4503.
- A hop that loses its route any other way closes at once, as before. Other ways include the
  gateway setting going away, the peer being removed or no longer accepted, or the row moving to
  another port or host.

## §mesh.public/share-protocol — Links from a newer host through an older gateway

The host that made a link decides which of that link's pages open; the gateway only checks that
the address is well formed and that a host registered the link. So a host running newer Sova than
its gateway adds pages, live views and uploads to its links without a gateway update.

- **Two tiers at the gateway's edge.** The strict path list (§app.baton/share-listener) stays the
  only rule on a host's own share listener when it isn't a gateway, on a routed host's ingress
  (§mesh.public/ingress), and at the gateway for its own links and unknown tokens. The gateway
  also passes a forward-only shape: `GET`, `HEAD`, `POST` or `PUT` of `/<kind>/<token>/…` or
  `/api/<kind>/<token>/…`, `kind` one of `h`, `i`, `s`, `t`, with 1 to 8 more segments, each 1 to
  64 of `A-Z a-z 0-9 . _ ~ -` and none made of dots only, judged on the raw target with no `%`
  anywhere. Such a request is forwarded only when a live, accepted host registered the token's
  hash for that kind (§mesh.public/routing); for a token the gateway minted itself or doesn't
  know, it answers the share app's unknown-link 404 (`{error: "This link doesn't open
  anything.", code: "not-found"}`) and never reaches the gateway's own share app. The per-address
  limit, the header stripping and the refusal of odd targets apply to it as to any share request.
- **One ceiling for a registered link.** At the gateway, every request for a link a live,
  accepted host registered, whether its address is on the strict list or only forward-only, has
  one fixed limit instead of its page's own: its body may be as large as the largest upload any
  share page allows (the file upload's ceiling, 25 MB plus 64 KB), and it has as long as the
  slowest share upload has (300 seconds) for its body and for the host's answer. So a host that
  raises one of its pages' limits needs no gateway update. The host's ingress judges every request
  against its own strict list and each page's own limits. The gateway's own links, unknown links,
  and every listener that isn't a gateway keep each page's limits. Such a request that no longer
  routes once its body arrived gets the unknown-link 404, never the gateway's own share app. The
  per-address limits are the same for every request.
- **Sockets.** A share socket is `/ws/<kind>` or `/ws/<kind>/<name>` (`name` one segment as
  above) with exactly one `token=`. Its kind comes from its path's first segment. The gateway
  forwards one for a hash a live, accepted host registered for that kind and closes it when the
  link is withdrawn (§mesh.public/withdrawn-hop); for any other token it answers 404. A new live
  view of a link uses `/ws/<kind>/<name>`.
- **The share protocol.** `SHARE_PROTOCOL` in `shared/public-links.ts` is a small whole number,
  outside `shared/protocol.ts`, so changing it never marks a peer skewed (§mesh.peers/hello). It
  is 2: version 1 is every gateway before it, which passes no redirect at all. It goes up only for
  a change an older gateway or host can't follow: the registry's format, the hop's headers, what
  the gateway lets back from a hop, the offline answers, the socket and route shapes above. A
  gateway states its number in its info when asked (§mesh.public/gateway); a routed host keeps
  what its current gateway stated, bound to that exact target as its `kinds` are
  (§mesh.public/registry). A gateway that states no number, or a lower one, is behind: Settings →
  Public links says so (§mesh.public/panel).
- **A test holds the number.** A fingerprint of the share contract (the registry's keys and
  limits, the info and ack keys, the hop's set and stripped headers, the preview header, the
  headers dropped and stamped on a hop's answer, the redirect rule, the socket close codes and
  caps, the offline body and close code, the forward-only and socket shapes, the asset types, the
  token and hash rules) is checked against a recorded value per protocol number. A change to any
  of them fails the test until the number goes up, or the new fingerprint is recorded under the
  same number with the reason it is compatible.

## §mesh.public/offline — A known link whose host is down

A registered hash whose host is down, has no verified address, refuses the gateway, answers 502 or
504 or a redirect other than one to the gateway's own preview address (§mesh.public/routing), or
sends no response headers within 15 seconds (an upload's or a forward-only request's longer wait,
§mesh.public/share-protocol):

| Request | Answer |
|---|---|
| Page shell `/h/<t>`, `/i/<t>`, `/s/<t>`, `/t/<t>` | 503 static page that names no host and repeats no token; `Retry-After: 60`, `no-store`, `no-referrer`, `nosniff`, the share page's CSP |
| `/api/h/…`, `/api/i/…`, `/api/s/…`, `/api/t/…` (tour manifests and picture reads included), POST included | 503 `{error: "offline", retryAfter: 60}`; the body is dropped, never buffered or replayed |
| A share socket upgrade | 503 |
| A live share socket hop whose host goes away | Close 4503 |
| An asset whose source fails | 503 |
| An unknown hash | 404, never asked of any host |
| A preview host (`p`) | As above for its host being down; its own answers are §mesh.public/preview-offline |

A hop that dies after its headers went out is cut, never passed off as a whole answer. The share
page shows "Reconnecting. Your draft is kept." while offline and reconnects, backing off from 5 to
60 seconds; a message refused with 503 stays in the composer with "Not sent. The page is offline;
your message is still here.", never resent on its own. The owner page keeps what it shows and
reads again. Copy: §design.copy-deck/public-links.

## §mesh.public/forwarded-for — The client address

- The gateway's share listener keys its per-address limit on the last `X-Forwarded-For` hop only
  when the connection comes from loopback (its front); from any other address, tailnet included,
  it uses the socket address. A value that isn't an IP literal falls back to the socket address.
  `Forwarded`, `X-Real-IP`, `CF-Connecting-IP`, `True-Client-IP`, `Tailscale-*` and `x-sova-*` are
  never read.
- On every hop the gateway first strips every incoming `Forwarded`, `X-Forwarded-*`, `X-Real-IP`,
  `CF-Connecting-IP`, `True-Client-IP`, `Tailscale-*` and `x-sova-*` header (any case), the
  hop-by-hop headers and every header named in
  `Connection`, then sets exactly one `X-Forwarded-For` (the client address it computed),
  `X-Forwarded-Proto: https` and `X-Forwarded-Host` from its configured public URL, never from the
  incoming `Host`. A preview hop also sets `x-sova-preview: <label>` from the preview host it
  matched; the minting host then sends the app none of these (§mesh.public/preview-proxy), except
  its own `X-Forwarded-For` (that client address) and `X-Forwarded-Proto` when its **Send the
  visitor's address to preview apps** switch is on (§mesh.public/visitor-log).
- A routed host's ingress believes `X-Forwarded-For` only on a connection its gate admitted, and
  only a single value; otherwise it keys on the socket address. No other tailnet device can choose
  its own rate-limit key.

## §mesh.public/panel — Settings → Public links

A Settings tab of its own, **Public links**, after Mesh (§app/settings-dialog). It works with the
mesh off. Copy is §design.copy-deck/public-links.

- **Top to bottom:** the title with the state chip (`Off`, `Not verified` warn, `Verified` success,
  `Unreachable` error, or `Not listening` error while the share port won't open,
  §mesh.public/listener-failure; under Free also `Starting` info, `Not turned on` and `Needs
  cloudflared` warn, `Tunnel down` error; `Can't read setting` error while it is unreadable,
  §mesh.public/free-default), the line, then the **Address** row: the effective address in mono and its
  source (`Set by environment ({var})`, `Cloudflare Free tunnel`, `Cloudflare Account`, `From this
  setting`, `From {gateway}`, `Bound address`), or `None`. For Account and for this
  host as gateway **Verify Address** is in that row too, beside the state chip. Then **Where links open**, the sectioned
  list (§mesh.public/where-links-open), each option with its hint. Then **Visitor logging**, whatever the route: two checkboxes, **Log
  visitors** and **Send the visitor's address to preview apps**, each with its hint
  (§mesh.public/visitor-log). The route's own fields follow.
- **Free:** under **Cloudflare tunnel**, its tunnel's state and address, and Turn On and Download while needed (§mesh/tunnel).
  **Account:** Public address, Preview address (optional) and the token field (§mesh.tunnel/account),
  then the same **Cloudflare tunnel** part.
- **Funnel, Your own web server, You run it** (this host is the gateway): Public address, Preview address (optional, `https://*.<domain>`,
  §mesh.public/preview-address), Front (a list of Your own web server's two: `Your web server`, `Caddy on this host`), Local port, Accept
  links from (a list, `All hosts` or `These hosts`, the second with a switch for every peer; a saved StableID with no
  peer shows as its id), the front's steps under "Set up the front once" (each step's label, a
  `Needs root` chip when it does, `Copy Step`, the text in mono, then the guide's notes; while the
  form's front differs from the saved one: "Save Changes to see the step for this setting."),
  and **Hosts sending links here** (one read-only row per routed host: its
  name, `{n} links`, `Last push {time}` or `Never pushed`, and `Up` / `Down`, or `Not accepted`
  in its place; none: "No other host sends its links here yet.").
- **Through {computer}:** the always-on advice, Ingress port, and, while that gateway is the saved
  route, its `unreachable` or `not-accepted` warning as a warn banner. While the saved route's
  gateway answered its info and is behind (it stated no share protocol number, or a lower one
  than this host's, §mesh.public/share-protocol), a warn banner says it runs an older version of
  public links, with `Resync` for that peer (§mesh.peers/resync), the host menu's button and
  confirm sheet, disabled with the host menu's reason when it can't resync that peer. `GET /api/public-links` carries `gatewayProtocol: {theirs, ours}`
  for it (`theirs` null when the gateway stated none), only on a routed host whose gateway
  answered its info.
- **Saving:** every field and the route are staged and written by the dialog's Save Changes
  (§app.settings-dialog/save-bar), which sends only what changed (the whole gateway block when any
  of its fields did). A field an environment variable pins is read-only with the pinned hint, and
  isn't checked. An address that isn't a bare `https` host, a port outside 1–65535, or a Through
  without a gateway shows its error on the field and holds Save: every wrong field at once, each
  red with its own sentence (the form kit's, §design/forms). The save (`PUT /api/public-links`)
  refuses the same fields in the same sentences, from one table (`shared/public-links-limits.ts`). A failed save shows "Couldn't save
  the public links setting." and keeps the saved setting.
- **Verify** acts on the saved address: it is disabled, saying why beside it, until the gateway
  setting and any new address are saved. A pass shows "Verified {time}. {url} reaches this
  gateway."; a failure an error banner, "Couldn't reach {url}.", with the reason (or "It answered
  {status}").
- The Mesh card (§mesh.ui/card) carries a second chip while a route is on, `Public links: gateway`,
  `Public links: through {gateway}` or `Public links: Cloudflare`, in the state chip's tone.

## §mesh.public/listener-failure — A share port that won't open

- When this host should bind its share listener (it is the gateway, its share tunnel is wanted, or
  `SOVA_SHARE_HOST` and `SOVA_SHARE_PORT` are both set) and can't, the share state carries `listener: {host, port,
  reason}` beside its other fields, which stay as they were: the port is taken, the host doesn't
  allow it, the address isn't one of this host's, `SOVA_SHARE_PORT` isn't a port number (`port` is
  then null), or any other error opening it. `reason` is one sentence naming the cause. A later bind that succeeds, or a setting
  that binds nothing, clears it; the server log still says so either way.
- A `PUT /api/public-links` answers after the rebind it caused settles, so its answer carries the
  bind as it came out.
- In Settings → Public links the state chip reads `Not listening` (error) in place of the others,
  the Mesh card's Public links chip (while a route is on) takes the error tone, and an error banner under the Address row
  says "The share port isn't open." with the reason. Copy: §design.copy-deck/public-links.

## §mesh.public/broken-links — Which sent links broke

- When a tunnel's address changes (a Free tunnel that started again, a Sova start that found its
  tunnel gone, or a running Account tunnel taking a newly saved address, §mesh.tunnel/account), Sova says which sent links no longer open. It judges each live link by when its full
  URL last left Sova: in a mint's answer that carried a public URL, in an outreach send, or by a Copy
  Link click (the page reports those while the route is Free). A link that last left before its
  tunnel's current address began is broken; one copied or sent since is not.
- `GET /api/public-links` carries them (`tunnel.broken: {since, links: [{kind, id, title, kept}]}`).
  The Shares page and an open Share sheet show them in a warn banner, and the Previews card those of
  its preview tunnels. A link whose token is kept gets **Copy New Link** (its link at the new
  address); one whose token isn't kept says **Share again**.
- It comes from the tunnel's own end or the on-demand check (§mesh.tunnel/lifetime), never from a
  poll, and an open page shows it without a reload. Copy: §design.copy-deck/where-links-open.

## §mesh.public/preview — Preview links

- A **preview link** (registry kind `p`) publishes one web app running on a loopback port of the
  host that minted it, at the root of an origin of its own: `<label>.<zone>`, where `<zone>` is
  the preview address (§mesh.public/preview-address) and `<label>` is the link's secret, 52
  lowercase base32 characters (32 random bytes, 256 bits); under Cloudflare Free, its app's own
  tunnel, the label in the link (§mesh.public/preview-tunnels). Every route, redirect, cookie, fetch,
  websocket and deep-link reload of the app works through it as it does on `localhost`, and two
  previews are two separate sites.
- `<stateRoot>/preview-links.json` (0600, written atomically, parsed strictly: a file that breaks a
  rule serves no preview and is never overwritten) keeps, per link, `{id, hash, projectId,
  port, createdAt, expiresAt, revokedAt?, createdBy, siblingOf?, sentTo?}`, where `hash` is the
  SHA-256 of the label and `createdBy` is `operator` or `session:<id>` (the project overseer's
  conversation, §app.project-overseer/previews). A **sibling** (`siblingOf`, `sentTo`) is a person's
  own link to another preview, made when it is sent to them (§app.outreach/links): same project and
  port, expiring with it; its label is never stored in this file, and the send carries its link
  (from that send on the link is also kept for the operator, below).
- **What else a preview has** is kept beside it, in `<stateRoot>/preview-kept.json` (0600, written
  atomically, host-local, never synced or committed), per preview id: its link, its target (`port`,
  or `static` with the folder Sova serves, §mesh.public/preview-serve, or `instance`: a running
  copy's endpoint, with the instance id, the endpoint, the generation it was made at and, for a
  static copy, the serve that must hold the port, §app.project-services/share), the coding session and
  branch it shows, and its purpose, each only when known. A copy's link dials its port as a port
  preview does; a static copy's only while that copy's own serve holds the port. It is read tolerantly: a file that
  can't be read keeps no link and serves no folder, and every preview still opens. The link is a
  secret kept for the operator and the overseers: the overseers' tools give it (the project
  overseer only its own project's), so they can hand it to the operator in a reply; a coding
  session never sees it, and a preview is sent to a person by its id
  (§app.project-overseer/previews). A preview made before this file existed has no kept link, only
  its hash: its link was shown once, when it was made, and is never guessed. A sibling has no entry
  of its own among the previews: it shows its original's target, session and purpose. **Its
  person's link** is kept in the same file but in a map of its own, `siblingLinks` (`{<sibling
  id>: <link>}`), never as a previews entry, so nothing that reads a preview's target ever meets an
  entry without one; it is kept when the send mints it (§app.outreach/links), read with the same
  tolerance and the same link check, and redacted wherever a kept link is. It is dropped when the
  sibling is turned off, expires or is gone (at its turn-off, and by the minute's sweep). A sibling
  sent before links were kept this way has no kept link, and none is guessed.
- **Mint** (`POST /api/previews {projectId, port | folder, sessionId?, purpose?, days?}`,
  main listener only, like the other local acts): exactly one of `port` and `folder`. `port` must
  be an integer 1–65535, not 4800, 4801, 4802 or 4810, and not a port this Sova process binds, its
  settings name (main, peer, share, ingress) or it serves a folder preview on. A `folder` is
  served by Sova itself (§mesh.public/preview-serve) and needs `sessionId`, the coding session of
  the project whose worktree holds it. A port held by a running copy (or a shared service) of a
  project whose definition declares `sensitive` data is refused (`sensitive`: "…whose data is
  derived from production: copies are never shared.", §app.project-services/share). `purpose` is one
  line, at most 200 characters. `days` is 1 by default and at most 30. Refused with a named reason, no
  link made: under Cloudflare Free (and Account with no preview address), where the app's own
  tunnel carries it, `too-many-tunnels`, `quick-turn-on`, `quick-setup` or `tunnel-down`
  (§mesh.public/preview-tunnels); on any other route with no preview address, `no-address` (none set here or on the gateway) or `gateway-old` (the via gateway
  doesn't list kind `p`: "{gateway} needs updating before it can carry preview links."). The
  answer carries the link, and the link is kept. This Mint and Extend below pass only on the
  person's own click in Sova's page (§app.access/your-click): a chat, a script, an extension or the
  Overseer gets the 403 that tells it to send the person to the Previews card, and no link is made
  or moved; another computer, even with the person's click on its page, gets 404, as every preview
  route answers off the main listener. Turn Off stays open to them. The agents' own roads make and extend their previews by
  their own tools, unchanged: the project verbs' `share` (§app.project-services/share) and the
  Project Overseer's previews (§app.project-overseer/previews).
- The app is always dialed at `127.0.0.1:<port>`, then `[::1]:<port>` when nothing listens there,
  and never at any other address.
- **Turn Off** (`POST /api/previews/<id>/off`; the operator's **Delete**, §mesh.public/preview-card) revokes it, for good, and every sibling of it: from then on its origin answers 410,
  and every open HTTP connection and websocket through it is closed at once. The same happens
  when it expires. **Extend** (`POST /api/previews/<id>/extend {days}`) moves its expiry to `days`
  from now (at most 30; a running copy's link at most 7; a sibling's, never past its original's). `GET /api/previews?projectId`
  lists a project's previews (every project's without it) with each one's port, target, expiry,
  state and whether something listens on its port now (`running`; for a folder, whether Sova
  serves it now), its kept link (`url`, null when none is kept, and always null for a sibling),
  purpose, coding session and branch
  (a recorded one, else the one matched by its worktree, §app.project-overseer/previews), with the
  preview address's state; a sibling carries `siblingOf`, `sentTo` and `sentToName`, and, only in
  these two operator lists and only while it is active, its person's kept link as `sentLink`, for
  the Sent to line alone. No other answer carries `sentLink`: not the mint's, nor any project
  overseer, Overseer or links tool's (they read the previews without it), and the lists
  name it on its original's **Sent to** line, or as "sent to {name}" on a row of its own when its
  original isn't listed (§mesh.public/preview-card); a running copy's link also carries its
  `instance` and `endpoint`.
- A routed host sends each live preview's hash as a `p` row (§mesh.public/registry) only to a
  gateway target whose own info listed `p`; its gateway routes the preview host to its ingress
  (§mesh.public/routing).

## §mesh.public/preview-proxy — What the app sees and what the visitor gets

- Toward the app, the minting host sends the request as a browser on this computer would: `Host:
  localhost:<port>`; an `Origin` equal to the preview's public origin becomes
  `http://localhost:<port>`, and so does the origin part of a `Referer` on it. Every
  `Forwarded`, `X-Forwarded-*`, `X-Real-IP`, `CF-*`, `True-Client-IP`, `Tailscale-*` and
  `x-sova-*` header and the hop-by-hop ones are removed, and none is added, except the
  `X-Forwarded-For` and `X-Forwarded-Proto` the host's **Send the visitor's address to preview
  apps** switch adds (§mesh.public/visitor-log). Cookies (less the proxy's own `__Host-sova-pv` and
  `__Host-sova-pk`, §mesh.public/preview-tunnels),
  bodies, methods and the raw path and query pass through as they came.
- Toward the visitor: an absolute `Location` or `Access-Control-Allow-Origin` on
  `http(s)://localhost|127.0.0.1|[::1]:<port>` is rewritten to the public origin (a Free preview's:
  its tunnel's current address); each
  `Set-Cookie` loses only its `Domain=` attribute, so cookies stay on the preview's own host, and
  one naming the proxy's own cookies (`__Host-sova-pv`, `__Host-sova-pk`) is dropped, in every host
  mode;
  `Cache-Control` becomes `private` (a `public` or `s-maxage` is dropped, and `private` is added
  when neither `private` nor `no-store` is there) so no CDN keeps an app response past Turn Off;
  and `Referrer-Policy: same-origin` is added when the app sent none; while the host logs visitors,
  a page load that came without the proxy's `__Host-sova-pv` cookie also gets that cookie
  (§mesh.public/visitor-log). Response bodies are never read or rewritten, and both directions
  stream.
- A websocket upgrade is passed through byte for byte after the same request headers, so its
  subprotocols, extensions and frames (any size) are the app's own.
- An app response carrying any `x-sova-*` header is never passed on (it is a Sova port under
  another number): the visitor gets the 502 not-running answer.

## §mesh.public/preview-limits — A preview's own limits

The share host's limits (§app.baton/share-listener) stay as they are. A preview host has its own:
1,200 requests a minute per client address per preview (429), request bodies streamed with a
25 MB cap (413 before anything is sent when declared larger, else the connection is cut), 60
seconds for the app's response headers (504), and at most 64 HTTP requests and 16 websockets
open per preview and 256 of each across all previews (503). On a Free preview tunnel's host, wrong
or missing keys count per client address, 20 a minute (429), and at most 6 preview tunnels run at
once (§mesh.public/preview-tunnels).

## §mesh.public/preview-offline — What a preview visitor sees

Static answers that name no host, port or token; the app's own CSP is never replaced.

| Case | Answer |
|---|---|
| Nothing listens on the port (both loopbacks refuse) | A navigation: 502 page "This preview isn't running right now. It will open here once the app is started again.", reloading itself every 10 seconds, `Retry-After: 10`, `no-store`. Any other request: 502 text. A websocket: 502 |
| The minting host is down or its hop fails | The offline 503 (§mesh.public/offline) |
| Turned off or expired | 410 "This preview link is no longer active." with `Clear-Site-Data: "cache", "storage"`, `no-store` |
| Unknown label | 404 "This preview link isn't active." (JSON `{error, code: "preview-not-found"}` for a request that isn't a navigation), `no-store`, `nosniff` |

A gateway remembers, in memory, the `p` hashes a live host withdrew from its snapshot until they
would have expired, and answers them 410 too.

## §mesh.public/preview-address — The preview address

- The gateway's setting gains an optional `previewUrl`, written `https://*.<host>`: one wildcard
  label over a host of at least two labels, with no path. `SOVA_SHARE_PREVIEW_URL` pins it (an
  `http` or `https` address of that shape; any other value is ignored with one warning) and
  appears in `pinnedByEnv`. A routed host takes it from its gateway's info, which carries
  `previewUrl` only when asked with `?kinds=1&preview=1` (an older routed host parses the info
  strictly).
- The share listener splits by `Host` before its path allowlist: a `Host` that is exactly a running
  preview tunnel's goes to that tunnel's previews (§mesh.public/preview-tunnels); one that is exactly
  `<label>.<zone>` of the preview address, with a well-formed label, goes to the preview, whose
  raw request target passes byte for byte; any other `Host` keeps the share host's allowlist, so
  `/h/`, `/i/`, `/s/` and `/api/*` are never reached on a preview host and no preview is reached
  on the share host. A routed host's ingress takes the preview only from a `x-sova-preview:
  <label>` header its admitted gateway set after stripping every incoming `x-sova-*`, never from
  the `Host`.
- The front guide, when a preview address is set, adds the wildcard name to the front's server
  (nginx `server_name <share host> *.<zone>;`, a Caddy site for `*.<zone>`, a tunnel ingress rule
  for it) and notes: a one-level wildcard catches every undefined subdomain of the domain, while
  explicit DNS records (like the share host's) still win; a CDN's free certificate covers one
  wildcard level; never issue a certificate per preview name (Certificate Transparency logs
  publish every name, and so every token); update the gateway before adding the wildcard DNS
  record.
- **Verify** also fetches `<scheme>://<random label>.<zone>/` and passes it only on the preview
  404 (`code: "preview-not-found"`, `nosniff`); its result is `preview` beside the share check.

## §mesh.public/preview-tunnels — Preview links on Cloudflare Free

- Under Free (and Account with no preview address), each previewed app gets a tunnel of its own, with its own random address, keyed by its
  port: started when a preview of that port is first made, stopped when no active preview names that
  port (at Turn Off, at expiry by the minute's sweep, at Sova's start). A person's own link (a
  sibling), an owner-bound version and a re-share of the same app ride that app's tunnel, each with
  its own secret. Account with a preview address, and a gateway with one, keep the wildcard address
  (§mesh.public/preview-address).
- **The first visit carries the key.** A tunnel's address (words under `trycloudflare.com`) is no
  secret, so the preview's label stays the secret and moves into the link:
  `https://<tunnel host>/_sova/open/<label>[/<path>]`. That request passes only when the label is an
  active preview of this tunnel's port; it then sets the cookie `__Host-sova-pk` (`Path=/; Secure;
  HttpOnly; SameSite=Lax`, until the preview's expiry) and redirects to `/<path>` (`no-store`,
  `Referrer-Policy: no-referrer`), so the key leaves the address bar and never reaches the app. Every
  other request on that host needs that cookie, judged against the record each time, so Turn Off and
  expiry cut access at once; each page load it lets through renews the cookie to the preview's expiry
  as it is then, so an Extend carries over; without it the visitor gets the unknown-preview 404
  (§mesh.public/preview-offline). `/_sova/` is never passed to the app. Wrong or missing keys count
  per client address, 20 a minute, then 429.
- A request is a preview tunnel's only when its `Host` is exactly a running preview tunnel's host
  (lowercase, an optional `:443`); a share-host request never is.
- **Browser only.** A Free preview needs a browser that keeps the cookie: a script, a webhook or an
  API client can't use one, and an app that streams with server-sent events doesn't work through
  it. The Previews card says so, with Where links open on one line, how many of the 6 run, and its
  tunnels' broken links (§mesh.public/broken-links); Account and own-domain previews work for those.
- **At most 6 at once.** A mint that would start a seventh preview tunnel is refused,
  `too-many-tunnels`, and nothing is made (copy: §design.copy-deck/where-links-open).
- **No tunnel, no preview.** The app's tunnel starts before anything is minted, and the mint waits
  up to 20 seconds for its address. A mint that can't have one is refused, nothing made: before Turn
  On `quick-turn-on`, with no cloudflared `quick-setup`, and a tunnel that didn't come up (or Free
  tunnels switched off by `SOVA_QUICK_TUNNEL=off`) `tunnel-down`, each with that warning's text
  (§app.baton/links).
- A kept link is built on read from its tunnel's current address, so the operator's lists always
  show one that opens; links sent before an address changed are reported
  (§mesh.public/broken-links).

## §mesh.public/preview-card — Previews on the project page

- The project page's **Running Copies** tab has a **Previews** card, under its copies and its
  Recent list (§app.project-services/services-ui): one row per active preview, where a person's own link
  (a sibling, §mesh.public/preview) is not a row of its own but a recipient of its original's row.
  The row's title is its purpose, else "Preview of port {n}" or "Preview of {folder}" ("the
  worktree" for the worktree itself), as plain text. Under it its parts, in three groups, each part
  only when known and a group only when it has one: where it comes from, its coding session's
  title (a link to that session) · its branch in mono, cut to one line with the whole name on
  hover and, on a tap, unfolded in place; what it serves ("app on port {n}" or "static files") ·
  "Matched by the app's folder" when the session was matched now by the listener's worktree rather
  than recorded (§app.project-overseer/previews) · a state chip, `Serving` (success) when the app
  answers on its port or Sova serves its folder, else `Nothing on port {n}` or `Folder not served`
  (warn); and who made it ("Made by you", or "Made by the overseer", a link to that conversation) ·
  "Expires in {time}". A group stays whole and wraps beside the others; below 480px each group
  takes a line of its own. Then, on a line of buttons under the row, **Copy Link** ("Link
  copied.") and **Open** (the preview's address in a new tab) when a link is kept or this page
  just minted it, else, for an original only, the line "Link shown only when it was made."; and at
  the line's right a compact **Delete Preview**, which reads **Delete Preview + {n} Link(s)** when
  it has listed recipients (its tooltip says it deletes the preview and every link sent from it;
  done: "Preview deleted."; a failure: "Couldn't delete it. {reason}"). The card says Delete,
  never Turn Off, because it is for good: the preview is turned off (§mesh.public/preview), every
  link sent from it answers 410 from then on and nothing turns one back on, while the app on its
  port keeps running. So a second click confirms, reading "Delete?", and while it waits a
  line under the buttons says "The link stops working for good. Your app keeps running; make a
  New Preview to share it again." (with recipients: "This link and the {n} sent from it stop
  working for good. …"). When the card lists a single preview and shows New Preview, that Delete
  sits on New Preview's line instead, at its right, with that line under it. The card's line under
  its heading says it shares an app "until you delete it."
- A row with active siblings has a **Sent to** line under its parts: each recipient's name (else "a
  person"; its tooltip says who sent it, "Sent by you" or "Sent by the overseer") with its own
  small **Delete Link** on that person's line (accessible name "Delete {name}'s Link"; tooltip
  "Deletes only {name}'s link."; a second click confirms: it reads "Delete {name}'s
  Link?" and a line under that person's line says "{name}'s link stops working for good."; done:
  "{name}'s link deleted."), which turns off only that person's link, for good. When that person's
  link is kept (`sentLink`, §mesh.public/preview: a send from when links began to be kept), their
  line has a small **Copy {name}'s Link** before the Delete Link (tooltip "Copies only {name}'s
  link. A visit through it counts as theirs."; done: "{name}'s link copied."); with none kept it
  has no Copy button and no line about it. A person's line never has **Open**: the row's Open is
  the original's kept link, so opening the preview from the card never counts as that person's
  visit. A sibling whose original
  is not listed (turned off, expired or gone) keeps a row of its own, with "sent to {name}" in its
  last group, no Copy Link, no Open and no "Link shown only when it was made." line, but the same
  **Copy {name}'s Link** when that person's link is kept; its Delete button
  reads **Delete {name}'s Link** and confirms and reports like a recipient's. Turned-off and
  expired previews are not listed. Below 480px a row drops its own side padding, so its title
  lines up with the card's, its buttons keep their labels' width, and a long title or folder wraps
  instead of widening the page.
- A running copy's link (§app.project-services/share) is a row too. Its title is its purpose, else
  "Preview of a copy's {endpoint}"; what it serves reads "{endpoint} of the copy in slot {n}" (or
  "of the main checkout's copy"), with the copy's branch; its chip is the copy's state as the
  engine's status reads it at each poll, from the endpoint's service: `Running` (success: ready or
  degraded), `Starting` (info) or `Stopped` (warn, anything else). A stopped copy's row offers
  **Start** (none while the project is archived, §app.organizations/archive-copies), the operator's `up` of that copy (its tooltip: "Starts this copy. A visit to its link
  never starts it."; the chip reads Starting until it answers; done: "Copy started.", else
  "Couldn't start the copy. {reason}"). Reading the card never starts anything, and a turned-off
  link's copy is not read.
- Then a **New Preview** button, which opens the form in place: Port, Expires (1, 7 or 30 days),
  an optional Purpose (at most 200 characters, sent only when not blank), the warning "Anyone with
  this link can use the app on port {n} as if they were on this computer, including its logins,
  admin pages and anything it can change.", **Create Preview** and **Cancel** (closes it). A
  refused mint shows its reason on the form; a made one closes it. With no preview address off
  Free the card says so and how to set it, and offers no New Preview. While sharing is off
  (§mesh.public/sharing-off) it offers no New Preview either and says "Sharing is off." with
  **Open Settings** instead, and its rows keep Open and their Delete buttons but show no Copy Link
  and no Copy {name}'s Link. Under Free it adds Where links open, the browser-only note, the cap
  and broken links (§mesh.public/preview-tunnels).
- The Shares page lists this host's live previews the same way, one row per original with the
  project, port, expiry and the card's **Delete Preview** (with its confirm, line and toasts), its
  recipients on a **Sent to** line each with its own **Copy {name}'s Link** when their link is
  kept and **Delete Link** (likewise, and never an Open), and a sibling whose original is not
  listed on a row of its own (with the same Copy when kept). A preview with recorded
  visits (§mesh.public/visitor-log) gets a **Visits** disclosure under its row, and a recipient
  with visits one beside their name.

## §mesh.public/preview-serve — A preview of a folder, served by Sova

- A preview's target may be a **folder** instead of a port: a folder inside the worktree of one of
  the project's coding sessions on this host (§app.project-overseer/coding-worktrees), judged at
  its real path, with no part of it below the worktree starting with a dot. Sova serves it itself
  on `127.0.0.1:<port>`, a free port it picks at the mint and records as the preview's `port`
  (§mesh.public/preview), and the preview dials that port like any other. A visit never starts,
  stops or restarts anything: a port preview shows what a coding session already serves, and
  whoever runs that app starts it again when it stops ("Nothing on port {n}"); a running copy's
  link (§app.project-services/share) shows its copy, which only the operator starts again (Start on
  the Previews card, §mesh.public/preview-card).
- **Files only, inside the folder.** It answers only `GET` and `HEAD` (any other method: 405). The
  path is judged raw and after decoding, segment by segment: a segment that starts with `.` (a
  dot-file or dot-folder, `.git` and `.sova` included, `.` and `..`), an encoded `/` or `\`, a
  backslash or a NUL answers 404; so does a path whose real path (every symlink resolved) is
  outside the folder or passes through such a segment, anything that isn't a regular file, and
  everything while the folder itself is missing. A
  folder is never listed: it serves the folder's `index.html` when there is one (a folder asked
  for without its trailing slash is redirected to it first, so relative links work), else 404.
- **Its answers.** `Content-Type` by the file's extension (the web's page, script, style, data,
  image, font, audio, video, wasm and pdf types; any other `application/octet-stream`),
  `X-Content-Type-Options: nosniff`, `Cache-Control: no-cache` (a 404 `no-store`), no `Server`
  header, and never an `x-sova-*` header. A 404 is plain text, "Not Found", naming no path.
- **While it is active, and only then.** Turn Off closes its listener at once; an expired one's
  closes within a minute. Sova sweeps for expired previews each minute only while there is
  something to sweep (an active preview, a preview's folder serve or a preview tunnel); with none it
  reads nothing for them on a clock, and the sweep starts again once Sova writes or reads its
  previews and finds an active one (a mint, a list). A preview added to `preview-links.json` by
  hand isn't swept until Sova next reads that file. At startup Sova binds each active folder preview again on its recorded
  port; when that port is taken it serves nothing there and logs it (never the link). The preview
  proxy dials a folder preview's port (a person's sibling of it too, §app.outreach/links) only while
  Sova itself serves that folder on it, so another
  program that took the port is never shown: the visitor gets the not-running page
  (§mesh.public/preview-offline).

## §mesh.public/visitor-log — Who opened this host's links, with their address

- **Two host-wide switches, both off by default**, in `<stateRoot>/visitor-logging.json`
  `{version: 1, logVisitors, forwardIp}` (0600, written atomically, host-local, never synced or
  committed). A missing file, or one that isn't exactly that shape, reads as both off. `GET` and
  `PUT /api/visitor-logging {logVisitors, forwardIp}` answer on the main listener only, like the
  public links setting. Settings → Public links shows them as two checkboxes after the route,
  staged and written by Save Changes like its other fields: **Log visitors** ("Records each
  visitor's IP address, browser, language and pages opened on this host's links.") and **Send the
  visitor's address to preview apps** ("Preview apps get X-Forwarded-For."). Off means nothing
  below is written and no address is sent.
- **Log visitors** covers every link this host minted: hand-off (`/h/`), owner (`/i/`), session
  share (`/s/`), tour (`/t/`) and preview links. Each time the visit log records or continues a visit
  (§app.baton/visits), Sova appends a line to `<stateRoot>/visitor-identity.jsonl` (0600,
  host-local, never synced or committed) `{id, at, ip, ua, lang?, referer?, path?}`: `id` the
  visit's id in its visit log, `ip` the client address as the share edge computed it
  (§mesh.public/forwarded-for), `ua` the raw user agent (at most 512 characters), `lang` the
  `Accept-Language`. A `/h/`, `/i/`, `/s/` or `/t/` visit gets one line per address and user agent (each
  run of Sova); a preview visit one line per page load (at most 200 a visit each run), with its
  path (no query) and, when the page came from another site, that `Referer`'s origin only (a path
  can carry someone's token). A host under the preview zone is never another site. Never written there or anywhere: the token, the preview
  label, any hash of either, `Host`, cookies or `Authorization`; a value that would carry the
  preview's own origin is left out. The identity never goes into an org's `visits.jsonl`.
- **Tour links.** A tour link (`/t/`) is recorded only while Log visitors is on. With it off,
  opening one writes neither a visit nor an identity line. With it on, a tour that opened (after
  its link, edition and source chat are checked) records or continues one visit under that link in
  the host's session visit log, and a link previewer's fetch of the page records a preview line as
  `/s/` does. A refused, expired or guessed link writes nothing. A reader's resume link and saved
  place are never written there or joined to a visit.
- **Preview visits.** While Log visitors is on, a page load (a navigation, as the preview's own
  pages judge it) through the minting host's proxy is recorded in
  `<stateRoot>/preview-visits.jsonl` (0600, host-local) by the rules of §app.baton/visits, its
  lines carrying `via: "preview"` and `previewId`. The tab is the proxy's own first-party cookie
  `__Host-sova-pv` (22 base64url characters, `Path=/; Secure; HttpOnly; SameSite=Lax`, no
  expiry), set on a navigation that came without one; the app never sees that cookie, on HTTP or
  a websocket, whatever the switch. A sibling's visits are its own preview id's, so they name the
  person it was sent to.
- **Retention.** At startup and once a day, lines of `visitor-identity.jsonl` and
  `preview-visits.jsonl` older than 120 days are dropped (the file is rewritten atomically).
- **Send the visitor's address to preview apps:** after its strip (§mesh.public/preview-proxy),
  the minting host's proxy sends the app exactly one `X-Forwarded-For: <client address>` and
  `X-Forwarded-Proto: https`, on HTTP and websocket upgrades, never `X-Forwarded-Host`.
- **Who reads it.** Only the operator, on the Shares page (§app.session-share/shares-page): each
  visit there shows its address, browser (the raw user agent on hover), language and, for a
  preview, its pages. It never reaches the project overseer's tools, a peer other than through
  that page's own read, or a model prompt.
