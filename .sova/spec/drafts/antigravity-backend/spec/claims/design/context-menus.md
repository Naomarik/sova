# §design/context-menus — Right-click and hold menus
> Part of the Sova design spec · [overview](overview.md)

Some things on screen have a menu of their own, opened from the thing itself instead of from a
button: a right-click with a mouse, a hold with a finger or a pen. Every such menu in Sova works
the same way, whatever it belongs to. A place's own entry says where its menu is, what heads it
and which rows it holds; everything here holds for it without being said again.

- **Both ways, always.** Every right-click menu also opens with a hold, and every hold menu also
  opens with a right-click. No place has one without the other.
- **The same menu on every screen.** A desktop and a phone get the same menu with the same rows:
  no row is there only for a mouse or only for a finger, and none is left out because of the
  screen. Only its shape follows the width (below).
- **Never the only way.** A menu like this is a shortcut and nothing more. Each of its rows is an
  action Sova already offers somewhere else, and it does exactly what that action does, with the
  same messages. Nothing is reachable only through one of these menus, so a keyboard reaches
  every action they hold through its other doors. The one exception is a link's menu
  (§app.outside-links/menu): Copy Link, Copy Link Text, Open in Sova's Profile and the Open on
  rows with their Copy are offered nowhere else in Sova; a keyboard reaches what the first three do
  through the browser's own menu (the Menu key, Shift+F10), which a link keeps, and Enter on a
  focused link does what Open Link does. Making a copy reachable on a network has no other door:
  so the links to a copy Sova draws itself (Running Copies' Open and port links, a running branch's
  name) take the Menu key and Shift+F10 for Sova's menu instead of the browser's (below).
- **With a mouse.** A right-click opens the menu at the pointer once the button is released,
  never on the press, so the release that ends the click can't close it again. Its corner sits at
  the pointer; near the window's right or bottom edge it opens to the pointer's other side, and
  it always stays at least 8px inside the window. The right-click does nothing else: it never
  opens or selects the thing it was made on.
- **With a finger or a pen.** Hold the thing for about half a second, then let go without
  moving: the menu opens. Sova times the hold itself, so it works on phones that never turn a
  long press into a right-click. Only the finger counts: the page moving by itself under a still
  finger, as a chat does while a reply is still being written, doesn't end the hold. A touch that
  moves does what it would anyway (it scrolls, or drags what can be dragged) and ends the hold, so
  no menu opens; a tap does what a tap does there. The phone's own long-press menu and text
  selection don't show over the thing.
- **The browser's menu stays reachable.** Shift + right-click, the Menu key and Shift+F10 keep
  the browser's own menu, for copying a link and the like. On a link, so does a right-click inside
  a text selection. No key opens Sova's menu, but on the links to a copy Sova draws itself: there
  the Menu key or Shift+F10 opens it under the link (Shift + right-click still gives the browser's).
  Escape then gives focus back to the link.
- **Its shape.** From 768px a menu by the pointer; under 768px a bottom sheet the window's width,
  as Sova's other menus are.
- **One at a time.** Opening one closes any other menu that is open, another place's included. A
  right-click on a second thing while a menu is open closes that one and opens the second's.
- **Closing.** Escape closes it. So does any press that starts outside it, with a finger, a pen
  or a mouse, the moment the press starts rather than when it is let go; the dimmed area around
  a phone's sheet counts as outside. A plain tap or click outside only closes the menu: what was
  under it is not opened, pressed or focused, focus goes back to the thing the menu was opened
  on, and the next tap or click works as usual. A swipe, drag or hold that starts outside closes
  the menu and then carries on as it would have: the list scrolls, a row drags or lifts. A
  right-click on another thing with such a menu closes this one and opens that one's. Scrolling
  with a mouse wheel or a trackpad presses nothing and leaves the menu open. A menu closes by
  itself when what it belongs to leaves the screen.
- **Its rows** are the system's menu rows (§design/menu-rows). Enter or Space runs the focused
  one. A row that can't run is disabled and says why on its second line.
- **Where they are.** On the sidebar's session rows (§app.session-list/row-menu), on outside
  links in rendered markdown, and on the links to a copy on the Running Copies tab and Running
  branches (§app.outside-links/menu).
  Giving another place such a menu is a decision of its own, written in that place's entry and
  added to this list; `src/lib/context-menu-rule.test.ts` fails when a menu like this appears
  anywhere not on its list, or is wired with a right-click and no hold. Extensions add nothing to
  these menus.
