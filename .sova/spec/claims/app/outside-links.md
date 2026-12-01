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
- **Everywhere else**, nothing changes: a phone, another computer, and an ordinary browser tab, on
  this computer too, open an outside link in a new tab of that browser, as today.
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
and hold menus, and opens, sits and closes as they all do (§design/context-menus). In-app links and
outside links elsewhere in the app have none, and keep the browser's own menu.

- **Its rows:**
  - **Open Link**, "In your browser" on its second line, does what a click on the link does
    (§app.outside-links/opening), its fallback included.
  - **Open in Sova's Profile**, "Without your browser's sign-ins" on its second line, opens the
    link in Sova's own browser profile, as a click did before links went to the person's
    browser. Only in Sova's app window on this computer: everywhere else Open Link already opens it
    in that browser, so the row is left out.
  - **Copy Link** copies the address: "Link copied.", or "Couldn't reach the clipboard. Nothing
    was copied."
  - **Copy Link Text** copies the link's text as it reads: "Link text copied.", or the same
    clipboard failure. Left out when the text is the address itself.
- **With a finger or a pen.** Holding a link opens this menu instead of the phone's own link menu,
  which never shows over it; a tap still opens the link.
- **The browser's menu stays.** Shift + right-click, a right-click inside a text selection and the
  Menu key keep the browser's own menu, so selected text can still be copied with it.
