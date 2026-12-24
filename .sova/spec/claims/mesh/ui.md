# §mesh/ui — Mesh card, page and settings
> Part of the Sova design spec · [overview](../design/overview.md)

The mesh is part of Sova, not an installable extension, but it looks and navigates like one.

## §mesh.ui/card — The Mesh card

The home page shows a Mesh card in its own section above Extensions, styled like an extension
card, whether or not the mesh is on. It opens `#/mesh`. It is the section's one card and spans the
content width at every size, like the Sessions card (`ul.ext-grid.ext-grid-full`: one column even
where the extension grid has two).

## §mesh.ui/page — The Mesh page

`#/mesh` is a full page: this host and each peer with its status, adding and removing peers
(editing `peers.json`), discovery hints, sync status per category, and setup instructions for a
host with no peers. Every browser address on the page (the front door's own and each host's in the
front door) is a link that opens it in a new tab, with a copy button beside it that confirms
"Address copied". While the mesh is on, each host's line (this host's and every peer's) also names
the Claude login it holds from the pool (§app.claude-logins/pool): "Claude: {email}" ("+N" when it
holds more than one), or "No Claude login"; it opens Settings → Accounts → Claude, and its tooltip lists
what the host holds or says that it borrows a login when it needs Claude.

While the mesh is on, each peer's line also shows its state in the words every screen uses
(§mesh.compatibility/marks). A host that works fully on another build shows no amber: its line just
says it is on another build, with where that build sits against this host's when it can be placed
(§mesh.peers/resync).

While the mesh is on, each peer's line also carries "What {peer} can see here" (§mesh.peers/grants): its
preset, and a list of every capability, each with its switch and what it means in plain words. Sessions
says it can run commands on this machine. Each sync category warns that it can still reach the peer
through another host that shares it. Logins lists each login with its own switch, and says that turning
one off cannot recall a copy already sent. A change is saved at once, except turning Sync logins off (the switch, or a preset without it)
for a peer that holds any of the Claude login pool's logins (in use there, or kept free as the
keeper, §app.claude-logins/pool): that first says inline "{peer} holds {n} Claude login(s). While
Sync logins is off, it/they can't come back to this device." with **Cancel** and **Turn Off Sync
Logins**, the control staying as it was until confirmed. While it is off, the same fact stays in
view, in warning tone: under the switch ("{peer} holds {n} Claude login(s). While this is off,
it/they can't come back to this device.") and on the host's line outside the access panel ("Sync
logins is off for {peer}, so the {n} Claude login(s) it holds can't come back to this device."). A
peer that holds none gets none of this. The page never changes the switch by itself. Beside "What
{peer} can see here", "What this host can see
on {peer}" is read-only, learned from that peer's answers. The add-peer form has the preset choice too,
`presence` unless the user picks more. When `mesh-access.json` can't be read, the page says so, and that
every peer gets hello only until it is fixed.

When `peers.json` doesn't belong here (§mesh.peers/allowlist), the page says why in one line: it was
moved from another folder, copied from another computer, not yet confirmed, or is a copy of a Sova
whose folder still exists on this computer. For the first three it shows **Reconnect Here**, which
moves the record here and turns the mesh on; for a copy whose folder still exists it shows none.

## §mesh.ui/settings — Settings → Mesh

Settings has a Mesh section, in two parts. **This host**: this host's name and the front-door address. **Keep in
sync with peers**: a toggle per sync category (settings, themes,
extensions, logins), and under Logins a "Sync subscriptions to this host" switch that turns API-keys-only
mode on or off (§mesh.sync/api-keys-only). The switch shows only while
the mesh and login sync are on — login sync as set on the form. The section is Save-gated: every
field and switch is staged and written by the dialog's Save Changes, which sends only what changed
(§app.settings-dialog/save-bar). The two typed fields are checked before Save, by the same rule
the server's save applies: the name can't be blank and is at most 80 characters; the front door,
when set, is an http:// or https:// address of a scheme, host and port only. While either fails,
its box is red, its line says why and Save waits ("Mesh: {why}"); a save that reaches the server
anyway is refused in the same words.
These settings live in `peers.json` and are read afresh at every use, a hand edit included. When the
file becomes missing or unusable while Sova runs (not JSON, half-written, a wrong value, or a valid file of
another computer's), Sova keeps the settings of its last good read, with the peer list it holds, until the
mesh reloads, and then the mesh turns off, as before: a damaged file never reads as the defaults (every
sync category on), so a Logins switch turned off stays off and no login is sent. The screen shows those
last good settings too, and a Save over a file that can't be read is refused: "The mesh settings file
can't be read; fix or remove it first." A Save while the file is missing starts from those last good settings (the
name, the four switches, subscriptions and the front door, never the old peers), so what the screen
shows is what is saved and the mesh stays off. A file from another folder holding no peers, on this
computer or one with no machine id, counts as this host's own once Sova notices it (the mesh reloads);
one holding peers, or another computer's file, stays unusable.
