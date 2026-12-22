# Getting started

[← Sova](../README.md)

## Install and launch

Sova runs on macOS and Linux (x64 or arm64, glibc or musl). The installer is checked on Arch,
Debian, Ubuntu and Fedora. You need bash and `curl`; no Node.js, npm or pnpm. Sova runs and builds on
its own Bun and pnpm, which the installer downloads into the install directory and checks against
their checksums. Chats find your own `node` first, and on a computer without one a stand-in that
runs Node scripts on Sova's Bun; a version manager's `node` shim with no version set is still found
first and fails in chats, so set a version or remove the shim. Then:

```sh
curl -fsSL https://raw.githubusercontent.com/Naomarik/sova/stable/scripts/install.sh | bash
```

This builds Sova's newest stable release (the `stable` tag) in `~/.local/share/sova`,
creates `~/.local/bin/sova`, and adds **Sova** to your app launcher: on Linux
`~/.local/share/applications/sova.desktop` with its icon in
`~/.local/share/icons/hicolor/512x512/apps/sova.png`, on macOS `~/Applications/Sova.app`
(`--no-app-entry`, or `SOVA_NO_APP_ENTRY=1`, leaves it out). For another tag, branch or commit,
end the command with `| SOVA_REF=<ref> bash`; a ref that doesn't exist stops the installer before
it changes anything.

Run at a terminal, it lists what this run adds and asks once (`Install Sova? [Y/n]`). Missing
programs Sova needs (Git, `unzip`) and the everyday helpers chats use (the safety sandbox, a PDF
reader, YouTube transcripts, GitHub's `gh`) are added with your package manager on Arch, Debian,
Ubuntu and Fedora, after your administrator password, asked once. On a Mac or another system it
names what is missing instead and asks no password. It offers Claude Code too when it isn't
installed. It ends by starting Sova, waiting until it answers, and opening it: the last line is
`Sova is running: http://127.0.0.1:4800`. Every question has a switch (`--yes` answers them all);
see [the install page](https://sova.naomarik.com/docs/install/).

Click **Sova** in your app launcher, or run `sova open` (the same thing): if the server isn't
running, it starts it in the background (through the login service, if you installed one) and
waits for it, then opens <http://127.0.0.1:4800> already unlocked in a window of its own, with no
tabs or address bar. That window is Chrome, Chromium, Brave, Edge or Vivaldi (your default browser
when it is one of them) running with a browser profile kept for Sova alone, in
`~/.config/sova-browser` on Linux or `~/Library/Application Support/sova-browser` on macOS, so it
never mixes with your own browsing. With none of those installed, Sova opens as a tab of your
default browser instead, and the installer says so. A server started this way keeps running after
you close the window; its output is in `~/.pi/agent/sova/app-server.log`. If it hasn't answered
within 20 seconds, you get a notification naming that log, and nothing opens. A browser installed
only as a Flatpak isn't found.

On macOS the installer also installs Sova in that browser profile as an app of its own, so its
window has Sova's icon and name in the Dock and the app switcher, and no browser title bar: Sova
draws a slim band of its own across the top, in its own colours, which holds the window buttons at
the top left and the browser's title-bar toggle and ⋮ menu at the top right, and moves the window
when you drag it (the toggle brings the browser's title bar back). The browser opens and closes once for this.
If Sova's window is open, the installer closes it first when you run it in a terminal; an upgrade
from Settings leaves it open, and `sova open` finishes the job the next time it opens Sova. The
browser keeps its own launcher for the app, `~/Applications/Chrome Apps.localized/sova.app` with
Chrome, which is what the Dock shows; pinned there, it opens Sova without starting the server, so
pin it if you run the login service, and use **Sova** otherwise. If the install fails, Sova opens in
the bare window above, and `sova app --install` tries again.

`--no-app-entry` leaves the app out as well: `sova open` keeps opening the bare window. `sova app
--install` still installs it if you ask.

Only the install command, or an upgrade of this install from Settings, updates the launcher. An
upgrade of a developer checkout from Settings and a `git pull` leave it as it is, so a launcher from
before this feature keeps opening the bare window. That launcher also ignores `sova app --install`:
it opens the bare window and says nothing. Run the install command again to update it.

To run the server in a terminal yourself instead:

```sh
sova
```

On a machine with no browser opener (`open` or `xdg-open`), such as a server over SSH, `sova open`
says so and exits instead; open the page yourself and paste the token from `sova token`.
Sova asks every browser for its token once, at each address it uses; `sova token` prints it, to
paste on the unlock screen of another browser or device. A browser can also be let in with a
pairing code instead of the token — see below. Without the installer's launcher (Sova running from
a source checkout), the token is in `~/.pi/agent/sova/auth-token` (or `sova/auth-token` under the
server's `PI_CODING_AGENT_DIR`), and `pnpm run auth:token` in the checkout prints it.

To bring a phone in, open the app on a browser that is already unlocked and use **Access** on the
home page: it makes a **pairing code** that works once and expires in five minutes, and shows the
link the other device must open — as a QR to scan with its camera, and as text to copy. The QR
points at an address that device can actually reach: your tailnet name, or this computer's address
on a network you trusted in the page's **Networks** card (a VPN such as WireGuard or ZeroTier, or a
private range you type). **QR points at** picks among them. With none, the page says so rather than
offering a link the phone cannot open. The code can be typed or pasted on the other device's unlock
screen, or the link is opened there — either way that device is in, and the install's token never
had to leave the first browser.

If your shell says `sova` is not found, run `~/.local/bin/sova`
directly, or add `~/.local/bin` to your shell's `PATH`. Keep the process running while you use
the app; `Ctrl+C` stops it.

Apart from those system programs, after your yes, the installer uses no `sudo`, installs no
toolchain beyond its own Bun and pnpm, and changes no shell profiles. In `~/.pi/agent` it only links Sova's pi extensions into `extensions/`, one symlink per
extension (`--no-extensions` skips them); it writes no settings, models, auth or keybindings, and
doesn't install the optional pi configuration. The login service is on its list, on by default at
a terminal (`--no-service` leaves it out; see [running as a service](running-as-a-service.md)).
The whole script is one function called on its last line, so a download cut short runs nothing.
You can [inspect the script](https://github.com/Naomarik/sova/blob/stable/scripts/install.sh)
before running it. Its `--dir` and `--bin` flags select different install and launcher
directories, and `--port <n>` the port `sova` (and the service) serves on.

## First-time provider login

Existing pi sessions are readable as soon as Sova starts. Until an AI account works, Home shows a
card that leads you to sign in to Claude or OpenAI, or add an API key, in Settings → Accounts; a
chat's message box waits for it too. If you already use pi, Sova shares its credentials in
`~/.pi/agent/auth.json`. With Node.js installed you can also sign in from pi itself; no global pi installation is required:

```sh
~/.local/share/sova/node_modules/.bin/pi
```

Inside pi, enter `/login` and choose your provider. Then return to Sova and start a session.
For a custom installation, use `<install directory>/node_modules/.bin/pi` instead. A global
`pi` command also works when it uses the same agent directory.

## Terminal and phone access

### Watch your terminal sessions

Sova reads the same session files as pi—there is no import step. The optional
[sessions extension](../pi-config/extensions/sessions/README.md) announces which sessions a
terminal currently owns. Load it in your terminal pi setup for reliable live-presence detection;
see [optional extensions](customization.md#optional-extensions) before installing the full bundle.
Without it, sessions remain listed and readable, but terminal ownership is not reliably identified.

A session owned by a terminal is live and read-only in Sova. Use a web chat for sending,
steering, and rewinding; don't force a session open for chat while another process is writing it.

### Connect from another device

Your phone needs a protected route to the machine running Sova. The default loopback address is
reachable only on that machine—it is not a phone-access setup.

Use an authenticated tunnel or an HTTPS reverse proxy with authentication and WebSocket support.
Keep Sova on loopback when the tunnel or proxy runs on the same host. Protect **all** routes,
including `/api` and `/ws`, and firewall the backend port against direct access.

For a VPN other than Tailscale, trust it on the **Access** page instead of widening `HOST`: Sova
then also listens at this computer's address on that network, accepts only devices inside its
range (private ranges only), and still asks each one for a pairing code once. That address is
plain HTTP, so the phone gets no notifications, app install, or voice input there; trust a Wi-Fi
or wired network only if you control it, since anyone on it can read the traffic.

Setting `HOST=0.0.0.0` exposes the backend on all interfaces. Sova's only protection is its
per-install token (in `~/.pi/agent/sova/auth-token`; deleting it and restarting revokes every
browser), and anyone who has it can read files and run commands with the server user's
permissions. Sova is not a multi-user service.

To send people outside your devices a read-only link to a session, set up
[public links](public-links.md). They use a separate, locked-down port, never Sova's own.

For home-screen installation, use a browser that supports PWAs over HTTPS. The cached app shell
can open offline; transcripts and chat still require the running server. Model requests send
prompts and context to your configured provider, and tools and extensions may contact other services.

## Runtime settings and data

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4800` | HTTP and WebSocket port |
| `HOST` | `127.0.0.1` | Bind address; keep private unless protected as above |
| `PI_CODING_AGENT_DIR` | `~/.pi/agent` | Shared pi credentials, sessions, and extensions |
| `SOVA_SHARE_PUBLIC_URL` | unset | The address every public link is built on, such as `https://share.example.com`; wins over Settings → Public links |
| `SOVA_SHARE_HOST` | unset (`127.0.0.1` for a gateway) | Address the share port binds; with both it and `SOVA_SHARE_PORT` set, Sova binds there even with Public links off |
| `SOVA_SHARE_PORT` | unset (`4802` for a gateway) | Port the share listener binds |

For example, `PORT=4801 sova` changes the port. The `SOVA_SHARE_*` variables are for
[public links](public-links.md#pin-it-with-environment-variables); leave them unset to use Settings → Public links.

Sova keeps its app state under `~/.pi/agent/sova/`, including groups, archive metadata, drafts,
attachments, and themes. Each chat's process also reads and writes pi sessions; model policy and
remote-target configuration live in the shared agent directory. Back up that directory before
experimenting with configuration. Never commit credentials, transcripts, or personal targets.

## Reinstall or remove

Running the install command again updates to the newest stable release (or the latest of the
`SOVA_REF` you set; `SOVA_REF=v0.23.1` stays on that release). An install already at that commit isn't rebuilt;
`--reinstall` rebuilds it anyway. Pass the same options again: without `--port`, a re-run goes back
to 4800. The installer stages the build before replacing the installation and refuses tracked
local changes. Don't store your own files in the install directory: untracked files do not prevent
replacement.

To remove the default installation, first stop and remove the login service if you installed one.
On Linux:

```sh
systemctl --user disable --now sova.service
rm ~/.config/systemd/user/sova.service && systemctl --user daemon-reload
```

If Linux has no systemd user manager running (a container, say), the `systemctl --user` lines
fail with "Failed to connect to bus"; the `rm` still removes the unit, which is all there is to
remove.

On macOS:

```sh
launchctl bootout gui/$(id -u)/io.github.naomarik.sova
rm ~/Library/LaunchAgents/io.github.naomarik.sova.plist
```

Then remove the extension links (they point into the install; use your `$PI_CODING_AGENT_DIR` in
place of `~/.pi/agent` if you set one), the install, and the launcher:

```sh
find ~/.pi/agent/extensions -maxdepth 1 -lname "$HOME/.local/share/sova/*" -delete
rm -rf ~/.local/share/sova ~/.local/bin/sova
```

Then the app entry and the browser profile its window uses. On Linux:

```sh
rm -f ~/.local/share/applications/sova.desktop ~/.local/share/icons/hicolor/512x512/apps/sova.png
rm -rf ~/.config/sova-browser
```

On macOS:

```sh
rm -rf ~/Applications/Sova.app ~/Applications/Chrome\ Apps.localized/sova.app ~/Library/Application\ Support/sova-browser
```

(With another browser, its launcher for the app is in the `… Apps.localized` folder named after it.)

This leaves your pi sessions and credentials, and Sova's state under `~/.pi/agent/sova/`, intact.
Sova's own pnpm store stays too, for a later install; remove it with `rm -rf ~/.cache/sova/pnpm`
(on macOS `~/Library/Caches/sova/pnpm`).

For running a source checkout instead, see [Development](../CONTRIBUTING.md).
