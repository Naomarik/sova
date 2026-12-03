# §app/outside-links — Outside links
> Part of the Sova design spec · [overview](../design/overview.md)

An outside link is a link Sova shows to an address off Sova itself: a link in a message, a card, a
report, an alignment's document or the reading window (§chat/markdown), a remote image's link
(§chat.markdown/images-in-markdown), and every other link to an outside page anywhere in the app (a
pull request, a settings page's help link, a public link). In-app links are not outside links and
are unchanged: a session or group link and a card ref (§app.overseer/links), and Sova's own routes,
open in place as they do today.

Sova's own window keeps a browser profile of its own (§app.installer/app-entry), with none of the
person's sign-ins. So when that window is the page, a link opens in the person's own browser
instead, signed in as they are (§app.outside-links/opening). The person's own click is the only
thing that can ask for that (§app.outside-links/hand-off). A link in a message also has a menu of
its own (§app.outside-links/menu).

## §app.outside-links/opening — Where an outside link opens

- **In Sova's app window on this computer.** That window is the page reached at a loopback address
  (`127.0.0.0/8`, `localhost`, `[::1]`) and shown as anything but a browser tab (any display mode
  but `browser`: the installer's app entry, Sova's installed app on a Mac, or any browser's
  `--app` window or installed web app on this computer). A browser that can't say its display mode
  counts as a tab. A browser tab on this computer shown full screen counts as Sova's app window
  too. There a click on an outside link opens it in the person's
  usual browser, not in Sova's window: Sova's server hands the address to the computer the way the
  desktop opens a link (on Linux, the desktop's default browser; on macOS, the default browser for
  `https`). Sova picks no profile and no window: a Chromium-family browser opens it in a new tab of
  its last-used window. This holds on Linux and on macOS. Every way the page opens a link does
  this: a click, a middle-click, a Ctrl-, Cmd- or Shift-click and Enter on a focused link. An Alt-
  or Option-click stays the browser's own.
- **Everywhere else**, an outside link opens in a new tab of that browser: a phone, another
  computer, and an ordinary browser tab, on this computer too.
- **A link to this computer, from another device.** A this-computer link is one to `localhost`,
  `127.0.0.0/8`, `0.0.0.0`, `[::1]` or `[::]`. On a page that came in through one of this computer's
  own addresses (its Tailscale name or address, or its address on a trusted VPN, Wi-Fi or wired
  network, §app.access/networks), rather than a loopback one, such a link opens where it answers from
  that device, with its port, path, query and fragment kept. For a running copy, or a shared service
  Sova started, that is the address the page came in through once the copy is reachable on that
  network (§app.project-services/reach): its Tailscale name over `https` (a page at Tailscale's
  `100.x` address counts as on Tailscale), or its address on a trusted network over plain `http`;
  until then a link in a message opens as written and its menu offers to make the copy reachable
  (§app.outside-links/menu). For any other this-computer link, the page's host stands in for the
  loopback one, its scheme kept. A link to the Sova the page belongs to (its port) opens at that
  Sova's own address: a route of the page itself in place, another of its paths in a new tab. A
  click, Enter and Open Link all do this; the link's text in the message is never changed. At the
  computer itself (a loopback page), a this-computer link opens as written. Until the page has read
  this computer's networks (once it has loaded and gone idle, again when it comes back into view,
  and each time a link's menu opens), nothing is swapped.
- **A tap on a copy's own link Sova draws.** Running Copies' Open, a port link and a running
  branch's name on Running branches (§app.project-services/services-ui) go to the address that works
  from this device, as above. On another device, while the copy is not yet reachable on the
  network the page came in through, such a link is marked unavailable and a tap opens nothing: a
  toast says "Not reachable from this device yet. Hold or right-click Open to choose a network."
  ("…the port…", "…its name…" for the others). Once the copy is reachable on that network, a
  tap opens it there. A tap never makes a copy reachable; only a row of the link's menu does.
- **Unchanged there:** a chat of another computer on the mesh (its links name that computer's
  loopback, never this one's) and a page reached through a public address open the link as
  written; so do a share page and a copy's own unlock screen.
- **When the hand-off fails.** When the server can't hand the link over (it was refused, no
  browser could be started, no desktop session is reachable from the server, or no answer came
  within 3.5 seconds), the link opens in Sova's window, as Open in Sova's Profile does
  (§app.outside-links/menu), and a toast says "Couldn't reach your browser. Opened in Sova's
  window." A click on an outside link never does nothing.
- **What a link looks like is unchanged.** It keeps its `target="_blank"`, its "(opens in a new
  tab)" text for assistive technology and its `external` glyph (§chat/markdown); only where its
  click lands changes.

## §app.outside-links/hand-off — Only your own click hands a link to your browser

The server opens a link in the person's browser only when Sova's own page on this computer asks,
on the person's click; every other caller is refused, as the acts only the page may take are
(§app.access/your-click), and nothing opens.

- **Refused:** a chat (its tools, its terminal, its scripts), a script holding the token, an
  extension, the Overseer, and a linked computer: the request is never relayed through another
  computer's `/peer/<id>/` proxy, and a page on another computer never opens a browser here. The
  request also has to come from this computer: over a loopback connection with no proxy
  in between, from Sova's own page at a loopback address, never from a frame inside it.
- **Only web addresses.** Only an absolute `http:` or `https:` address is handed over; anything
  else is refused. The address, as the browser reads it, goes to the browser as one argument,
  never through a shell.
- **It says whether it worked.** A browser that couldn't be started, an exit that failed or a
  missing desktop session answers as a failure, never as success, so the page falls back
  (§app.outside-links/opening); the server's log keeps the exit code and the last line of error
  output, with the link's host and never the rest of its address. A launch the desktop accepted
  (an exit of 0, or a program still running after 2 seconds) counts as opened: it can't tell
  whether the tab appeared.
- It is no catalogue command: `sova run` has no entry for it (the commands inventory classes the
  route as page plumbing).
- This is a heuristic, with the limits of §app.access/click-limits: a program on this computer
  posing as the page can still pass.

## §app.outside-links/menu — A link's menu: right-click or hold

An outside link in text Sova renders as markdown (§chat/markdown: messages, cards, reports,
alignment documents, the reading window, remote image links) has a menu of its own, opened from the
link: a right-click with a mouse, a hold with a finger or a pen. It is one of Sova's right-click
and hold menus, and opens, sits and closes as they all do (§design/context-menus). So do the links
to a copy Sova draws itself: Running Copies' Open and port links, and a running branch's name on
Running branches (§app.project-services/services-ui); there the Menu key and Shift+F10 open this
menu too, under the link, and Escape gives focus back to the link. Other in-app links and outside
links elsewhere in the app have none, and keep the browser's own menu.

- **Its rows:**
  - **Open Link**, "In your browser" on its second line, does what a click on the link does
    (§app.outside-links/opening), its fallback included.
  - **Open in Sova's Profile**, "Without your browser's sign-ins" on its second line, opens the
    link in Sova's own browser profile, as a click did before links went to the person's
    browser. Only in Sova's app window on this computer: everywhere else Open Link already opens it
    in that browser, so the row is left out.
  - **Copy Link** copies the address Open Link opens (for a this-computer link, the one that
    works from this device, §app.outside-links/opening): "Link copied.", or "Couldn't reach the
    clipboard. Nothing was copied."
  - **Copy Link Text** copies the link's text as it reads: "Link text copied.", or the same
    clipboard failure. Left out when the text is the address itself (as on a copy's link Sova
    draws). It always gives the link's exact words, so the menu has no row for the address as
    written.
- **Open on, for a this-computer link.** Under those rows, a group headed "Open on" lists one row
  per network this computer is on now: **Open on Tailscale** (its secure `ts.net` name, over `https`
  for a copy) while Tailscale is up on this computer, then **Open on {network}** for each trusted
  network Sova listens on, VPNs before Wi-Fi and wired, named as the Access page names it
  (§app.access/networks; its address there, over `http`). Each row has a **Copy** button beside it
  that copies the row's address. A network that is down or not trusted is not listed; for a running
  copy no row names Tailscale's `100.x` address. The network the page came in through keeps its row
  until that network carries the copy; then Open Link already opens there, and the row is left out.
  A link to the Sova the page is in, a link elsewhere, and a link in a chat of another computer on
  the mesh have no such group; a page reached through a public address has it.
  - **For a copy** (a port of a copy or shared service Sova started), each row's second line names
    the copy and service ("feat/x · web"). Where the copy is already reachable, the row opens it
    there and Copy copies it. Where it isn't yet, choosing the row makes it reachable on that network
    first (§app.project-services/reach): the row opens a new tab at once, inside the click, on the
    holding page, and then asks for it; its Copy asks first and copies only once the address works
    ("Link copied.", with the copy's own warning when it may refuse the name), else says why and
    "Nothing was copied.". A row that can't is disabled and says why on its second line: "This copy
    is stopped. Start it first.", the production refusal, "Tailscale isn't connected on this
    computer.", or that Tailscale's HTTPS certificates are off and where to turn them on. Tailscale's
    own refusal of the entry (with what to allow) comes when the row is chosen.
  - **For any other this-computer link**, the rows open the link at that network's address, its
    scheme kept, and say "Not a running copy: opens only if it listens on this network."; nothing is
    made reachable.
- **With a finger or a pen.** Holding a link opens this menu instead of the phone's own link menu,
  which never shows over it, also in a message whose reply is still being written. The hold
  doesn't select the link's words and doesn't lift or drag the link. A finger that moves still
  scrolls, and opens no menu; a tap still does what a tap does (§app.outside-links/opening).
  With a mouse nothing of this changes: a link still drags, and its words still select.
- **The browser's menu stays.** On a link in text, Shift + right-click, a right-click inside a text
  selection and the Menu key keep the browser's own menu, so selected text can still be copied with
  it.
