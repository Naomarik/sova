# §mesh/remote-sessions — Sessions on other hosts
> Part of the Sova design spec · [overview](../design/overview.md)

A session is driven only by the host whose disk holds its file. The page you are on reaches another
host's sessions through the host that served it.

## §mesh.remote-sessions/proxy — Through the serving host

`/peer/<id>/api/…` and `/peer/<id>/ws/…` on the serving host forward to peer `<id>`'s listener with
the same path and query, so every session route works for a peer's session unchanged, but one: the text
of a chat's own document (§chat.transcript/gallery-open-file) opens only on the computer the chat is on,
and is refused here before anything is asked of the peer. WebSocket
close codes arrive exactly as the peer sent them. A peer that can't be reached is reported as
unreachable (an HTTP error before upgrade, or a close that the client retries), never as a code the
client treats as final. A peer that takes the connection but sends no answer within 30 seconds is
reported as timed out; an answer that has started is never cut off. A peer this host doesn't grant
`full` (§mesh.peers/grants) learns nothing of this host or the browser from a forwarded request,
except the version numbers a page states (§mesh.compatibility/every-send-states-a-version), which
pass through unchanged on every grant.

A peer's REST answer reaches the browser on this host's origin, so it comes back hardened, whatever
the peer's grant and whether it is a tailnet peer or a dial-out pairing (§mesh/lan): only the headers
a page needs (content type, length, disposition and encoding, caching, the date, `Vary` and
`X-Sova-Mesh`; never a cookie, redirect target, CORS grant, service-worker scope, preload or cache
wipe), with `Content-Security-Policy: sandbox; default-src 'none'` and
`X-Content-Type-Options: nosniff`. Only JSON, plain text and raster images (PNG, JPEG, GIF, WebP,
AVIF, BMP) keep their type; any other body (HTML, SVG, XML, script, PDF, multipart, or none named)
comes only as an `application/octet-stream` download, under the peer's own `attachment` file name
when it gave one. A 401 or 407 from the peer reaches the browser as 502, so the page never takes a
peer's answer for its own lock-out. WebSocket frames are not changed.

## §mesh.remote-sessions/list — One list across hosts

While the mesh is on, the session list shows every host's sessions together. Which host a row
belongs to is stamped by the serving host from where it fetched it, never taken from the peer's
answer. A host that is down (not answering; a host on another version answers and is not down)
keeps its last known rows, but the list leaves them out everywhere, in every region, count and
search hit, unless the host filter names that host (§mesh.remote-sessions/host-filter): there they
show, marked down, and can't be opened until it returns. Once it answers again its rows are back
everywhere with the next list. A host on another version keeps its rows everywhere, whatever its
state (§mesh.compatibility/states): each carries that state (§mesh.remote-sessions/row-host-state),
and one in Update needed can't be opened. A host that withholds its sessions from this host (it answers `denied`,
§mesh.peers/grants) keeps no rows, and the list filtered to it says "Hidden by {host}". The existing
session list route is unchanged. The Agents board lists the same rows under the same rules
(§app.insights/team-cards): every connected host's sessions, a down host's only while the host
filter names it, a hiding host's never.

## §mesh.remote-sessions/row-host-state — A peer row's host word names its state

A peer session's row carries its host's mark on its facts line, after the owner's mark and
before the rest (§app.session-list/content-rules, "Row line 3"): the host's name in small mono;
when that host can't be fully used from here, a dot before the name and a word after it name its
state in the host menu's words
(§mesh.remote-sessions/host-filter): "read only", "display may be wrong", "update needed" and
"hidden" in amber, "down" and "refused" in red. An up host that keeps its sessions from this host
says "hidden" in amber. A host that works fully, on whatever build, shows no dot and no word. The name gives way (ellipsis) before the word. The hover title is the
sentence saying what that state costs. The row's accessible name says the same word after
the host (", on {host}, read only"); only a down host says ", which can't be reached". An Agents
board row of another host's carries the same mark, name, dot, word and accessible words, at the
start of its where line (§app.insights/team-cards).

## §mesh.remote-sessions/host-picker — New session: Host

While the mesh is on, New Session has a **Host** choice above Project | This Computer | Remote: where the
agent runs and the conversation is stored. It defaults to the host serving the page, labelled by
name. Only that host and hosts that work fully (§mesh.compatibility/states) can be chosen: any other
host, whether down, refusing, Read only, Display may be wrong, Update needed or hiding its sessions
from this one, is disabled, with its state's word and the reason. Choosing a host re-scopes folders, recent
folders, targets and models to that host; the folder and target chosen on each host are kept for it,
so coming back finds them and one host's never shows on another. Remote keeps meaning where the tools run. Project
(§app/new-session-dialog) is offered only while the Host is the host serving the page: choosing
another host drops the tab, and moves the dialog to This Computer when Project was shown. An
extension's tab that names a host (this computer's own id included) sets the Host to it when chosen and holds it there, the field
disabled, until another tab is chosen, and one of Sova's own tabs then gives back the Host it replaced
unless one was picked by hand meanwhile (§app.new-session-dialog/extension-tab); while any other tab is
chosen, an extension's tab stays in the strip whichever Host is picked.
With another host chosen, the Folder field, Recent folders and the folder picker's breadcrumbs
write that host's paths with **that host's own home** as `~`, asked of that host when it is chosen;
until it answers, or when it can't, they show those paths in full, never shortened with this
computer's home. Everywhere else (the session list's headings among them) `~` stays this computer's
home (§design/copy-deck), and the Remote tab's target paths are never shortened.

## §mesh.remote-sessions/routing — Addresses

A peer session's address carries its host (`#/s/<path>?host=<id>`; a local session's address is unchanged), so a reload or a shared link opens
it on the right host. Paths stay each host's own.

## §mesh.remote-sessions/host-scope — A peer session's pane uses its host

Everything a peer session's pane reads or changes comes from and goes to that session's host: its
models (the ones that host can run, with its own keys, favorites and model policy), its modes and
mode default, its folder index for file mentions, its attachments and image previews, and, for a
hand-off session, its baton strip: Get Link, Delete Link, Take Back, Close Session, Hand On, an
offer and its withdrawal, Extend, Retry Wrap-Up, an invitee's link, and approving or declining a
person it proposed all go to that host (the session's id names it there). Settings →
Models still edits only the host serving the page. With a Host chosen in New Session, the folder
picker lists that host's folders.

## §mesh.remote-sessions/host-filter — Filter the list by host

While the mesh is on and more than one host is known, the session pane's foot starts with a host
row, directly above the usage row: it names the current choice (`All hosts`, or a host with its
state dot), with `N/M connected` at its right end at every width (hosts answering now, this host
included, out of all hosts; a host on another version answers and counts, and so does one that hides
from this host; one that refused this host doesn't). On a phone the foot's rows live in the sheet its bar opens
(§app.insights/sidebar-foot-phone), this one first, drawn exactly as here. The whole row is one target: a click anywhere on it opens the host
menu (upward when there is no room below; a bottom sheet on a narrow screen), and the click itself
changes no filter. The collapsed pane has no host item. The menu lists `All hosts` and then each
host by name with its dot, whose tone and word follow the host's state: working fully is a green
dot and no word; Read only, Display may be wrong and Update needed an amber dot and that state's word
(§mesh.compatibility/marks); not answering a red dot and
"down"; refusing this host a red dot and "refused"; hiding everything from this host
(§mesh.peers/grants) an amber dot and "hidden". A host on another build, in any state and a host
that works fully included, also says, under its name, where its build sits against this host's, and
one that is behind has `Resync` beside it (§mesh.peers/resync). Exactly one is chosen.
`All hosts` is the default and shows every host's sessions but a down host's; a host shows only
that host's sessions, and a down host its last known ones (§mesh.remote-sessions/list).
It narrows together with the text filter, and the choice is remembered across reloads; a remembered
host that is no longer known reads as `All hosts`. The menu ends with `Mesh details…`. With the
mesh off, or only one host known, nothing is shown. The choice is one for the session list and the
Agents board (§app.insights/team-cards): it narrows both, and the board's bar carries the same
menu, at every width, a phone's and a collapsed pane's included; a pick in either place shows in
the other at once.

## §mesh.remote-sessions/org-pages — An organization on a peer

An organization attached on a peer has pages on every host's page, as its sessions do. The sidebar's
Organizations region heads such an org with a link that carries the org's host
(`#/orgs/<id>?host=<peer>`, the host of its sessions' rows), and its projects' names with links that carry it
(`#/projects/<pid>?host=<peer>`), and so do the org page's own links: its
tabs, its projects, the project overseer, its people and their pages
(`#/projects/<pid>?host=<peer>`, `#/orgs/<id>/people/<pid>?host=<peer>`), so a reload
or a shared link opens it on the right host. A standalone project on a peer is the same: its
sidebar heading and its page carry `?host=<peer>`, and its reads and acts (`/api/projects/…`) go
to that host. Every read and change such a page makes — the org, its
people, projects, decisions, conflicts, the project overseer and its settings, ideas, to-dos and
worktrees, the models its session pickers offer, starting a hand-off session, a person's links and
preview, Commit Now and the remote — goes to that host through `/peer/<id>/api/…`, which answers
exactly as it answers its own page. Where such a page names a host, it names that one: a project
paused by an attach reads "Paused on <peer>" and "This organization was attached on <peer>
…", the daily limits "Resets at midnight on <peer>.", and a decision whose session isn't there says
it isn't on <peer>. A local org's addresses and
words are unchanged. `#/orgs` still lists this host's orgs only.

## §mesh.remote-sessions/never-cached — A peer's answers are never cached

The page's service worker leaves everything under `/peer/` to the network, as it does `/api/` and
`/ws`: a peer's API reads, its sockets and anything else there are neither answered from the
worker's cache nor stored in it, so every read shows what the peer says now (a second New Link
shows the new link, a strip re-read after an action shows its result). A browser whose worker
stored peer answers under an earlier version drops that whole cache when the new worker activates.
The share pages (`/h/`, `/i/`) are served only by the share listener, on its own origin, which this
worker never controls.

## §mesh.remote-sessions/head-host — A peer session's head names its host

A peer session's head starts its meta line with the host, `<peer> · <folder> · …` (marked as
§mesh.remote-sessions/head-host-state says), titled "This session lives on <peer>". When the line is too narrow (a 390px phone), the folder gives way first:
the host keeps its whole name unless that name alone is longer than half the line.

Labels an extension on this computer shows on sessions (§app.extensions/shown-labels) take a line of
their own under that meta line, never a place on it, so the host and the folder stay where they are:
each value after its name, one line, cut with an ellipsis on a narrow screen, the whole text on hover.
The same line shows for a local session and a peer's; a session that carries none has no such line.

## §mesh.remote-sessions/head-host-state — The head's host carries its live state

A peer session's host, in the single-session head and in a workspace pane's head, is a small dot
and the host's name in ink, without "on". The dot takes the host filter's tone from the mesh state
(working fully green, on whatever build; Read only, Display may be wrong, Update needed or hidden
amber; down or refused red). No state word shows; the hover title and accessible name carry it:
"This session lives on <peer> · up", or the sentence saying what the state costs. While the mesh state or the peer is unknown, the host is today's plain muted label with
no dot. A pane's head keeps the mark after the name, and the name gives way before it. A local
session shows no host.
