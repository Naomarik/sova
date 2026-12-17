# §app/installer — The one-shot installer

`scripts/install.sh` installs Sova on a Mac or a Linux machine in one run, safe to pipe from curl.
It needs bash, git, curl, tar, and unzip or python3, and no Node.js, npm or pnpm: the Bun the
server runs on and the pnpm that installs and builds it are its own, downloaded into the install
directory (§app.installer/bun). Run by hand, it checks the computer once, shows one list of what
this run adds ("Sova installs into <dir>. This run adds:", a row each: the system programs Sova
needs, the everyday helpers, Sova and its own Bun, its own pnpm, the local build, the `sova` command
and app shortcut, the pi extension links, the login service where there is one, Claude Code when
it isn't there, the local server's port) and asks one question, "Install Sova? [Y/n]": Enter or
yes takes the whole list, anything else ends with "Nothing was changed." and exit 0. The
administrator password is asked for at most once (`sudo -v`), only when it adds system programs
and isn't root ("Adding programs asks for your administrator password once." under the list).

- **System programs.** Sova needs git, curl, tar and unzip (unzip only when neither unzip nor
  python3 is there); the everyday helpers are the safety sandbox (`bwrap` and `socat`, Linux
  only), a PDF reader (`pdftotext`), YouTube transcripts (`yt-dlp`) and GitHub's tool (`gh`).
  They are added with the system's own package manager on Arch, Debian, Ubuntu and Fedora and
  the systems built on them, found from `/etc/os-release`'s `ID`, then its `ID_LIKE`: `pacman -S
  --needed --noconfirm` (never `-y`), `apt-get update` then `apt-get install -y
  --no-install-recommends` with `DEBIAN_FRONTEND=noninteractive`, or `dnf install -y`, each with
  `sudo -n` after the one password, and by root itself. A helper the system doesn't offer is
  skipped and named in a closing line ("Couldn't add … with <manager>."); it never fails the
  install.
- **A Mac, or another system.** Nothing is installed and no password is asked. A program Sova
  needs that is missing stops the run (exit 1), naming how to add it ("Sova needs Git to install:
  add git with Apple's command line tools (xcode-select --install), then run this again; nothing
  was changed", elsewhere "with your system's package manager"); missing helpers are a closing
  line ("Not added: PDF reader, …, which chats use; install poppler yt-dlp gh yourself.").

Every question has a switch, and a run by script never waits (§app.installer/switches); how a run
looks, and when it prints plain lines, is §app.installer/look. It
clones the requested ref (§app.installer/ref) into an install directory of its own (default `~/.local/share/sova`),
installs its dependencies and builds it in a staging directory beside it, whose path its output
names (`staging in <path>`), promotes the build only
after it succeeded (the previous install kept until then, and restored on failure; with
`SOVA_KEEP_PREVIOUS=<path>` the replaced install is moved to that path instead of deleted, which is
how an upgrade from Settings keeps it until the new version answers, §app.updates/upgrade), and writes a
`sova` launcher (default `~/.local/bin/sova`). The launcher runs the server on that Bun (`sova
--node` runs it on Node instead), on `PORT` when set, else the install's port (`--port`, default
`4800`, the port its closing message names), and tells the server its own path in
`SOVA_LAUNCHER` (§app.updates/running), except `sova token`,
which prints the install's access token, and `sova app` (or `sova open`), which opens the app
already unlocked in a window of its own, starting the server first when it is not running
(§app.access/callers); its closing message says both. Beside the launcher it writes an entry in
the desktop's app launcher that runs `sova app`, and on macOS installs Sova in that window's
browser as an app of its own, with its own Dock icon and no browser title bar (§app.installer/mac-app). An install directory
that is not a clean clone of Sova, or a launcher or app entry this script did not write, is
refused and left alone.

When it is done it starts Sova, waits until it answers, and opens it (§app.installer/service). It
ends, after the lines that say what it installed, with how to begin: "To chat from the page you
need an AI account that works: add one in Settings → Accounts (the page leads you there)." (§app.claude-logins/setup-card),
a closing line each for what it left out (helpers not added, Claude Code, a busy port), and, in
plain lines, last "Sova is running: http://127.0.0.1:<port>" when it started Sova and Sova answered
(with the receipt drawn, its last sheet says so, and the last line is the log's path). A failure ends
with one line on stderr, `sova install: <what failed>; nothing was changed`. An upgrade from
Settings (§app.updates/upgrade) runs the same script and stays as it was (§app.installer/switches).

Beyond that it links Sova's pi extensions into the agent directory (§app.installer/pi-extensions),
offers Claude Code (§app.installer/claude-code-provider), and a login service
(§app.installer/service). Re-running it with the same inputs changes nothing
(§app.installer/idempotent). It runs on the bash and the BSD tools a stock macOS ships
(§app.installer/portable).

## §app.installer/switches — A switch for every question, and runs that never wait

The installer runs one of three ways: **by hand** (at a terminal), with the one list and the one
question (§app/installer); **by script** (no terminal, or `--no-input`); or as **an upgrade from
Settings**. Every question has a switch that answers it:

| Switch | What it does |
| --- | --- |
| `--yes` | yes to everything recommended: needed programs, everyday helpers, Claude Code, the service (where usable), start, open |
| `--no-input` | ask nothing, even at a terminal (a by-script run) |
| `--system-packages` / `--no-system-packages` | add the programs Sova needs with the administrator password / never (the helpers are added at a terminal, with `--yes` or with `--extras everyday`, unless `--extras none` or `--no-system-packages`) |
| `--extras everyday\|none` | the everyday helpers: add them / never |
| `--claude` / `--no-claude` | install Claude Code with Anthropic's installer / never |
| `--service` / `--no-service` | the login service (§app.installer/service); default yes at a terminal |
| `--start` / `--no-start` | start Sova and wait until it answers |
| `--open` / `--no-open` | open it in a window (needs a display) |
| `--plain` | plain lines, no drawing (§app.installer/look) |

`--port`, `--dir`, `--bin`, `--no-extensions`, `--no-app-entry`, `--reinstall` and the environment
(`SOVA_REF`, `SOVA_REPO`, `SOVA_TTY`, `SOVA_KEEP_PREVIOUS`, `SOVA_DIR`, `SOVA_BIN`,
`SOVA_NO_APP_ENTRY`) are as they were. The new switches have no variable of their own: a script
passes them as `curl … | bash -s -- --yes`.

- **By script, never waiting.** What it would ask keeps its default: nothing added, no Claude
  Code, no service, nothing started (the text then says `run: sova`). When something Sova needs is
  missing and no switch said to add it, it stops before changing anything, exit 3, its last line
  naming the switch: "sova install: Sova needs Git, unzip to install; run again with --yes (or
  --system-packages) to add git unzip with apt-get, or add it yourself first; nothing was changed".
  Adding programs where sudo would want a password with nobody to type it stops the same way
  ("…sudo wants a password with nobody here to type it; run this at a terminal, or install git
  first; nothing was changed").
- **An upgrade from Settings** (`SOVA_KEEP_PREVIOUS` set, or `SOVA_TTY=/dev/null`) stays as it was:
  it asks nothing, calls no sudo, adds no program, installs no Claude Code, draws nothing, starts
  nothing beyond the service restart it always did, and prints the same plain lines (`installing
  dependencies …`, `building`) that the upgrade reads (§app.updates/upgrade).
- **Exit codes.** 0 done (declining the question at a terminal included, "Nothing was changed."); 1
  a step failed (the previous install untouched, or put back); 2 a bad switch ("sova install:
  unknown argument: --x (try --help)", "--extras takes everyday or none", "--port needs a number,
  got 'x'"); 3 an answer or a right is missing (a wrong password at a terminal included: "sova
  install: sudo gave no administrator rights to add …; nothing was changed"); 130 stopped by Ctrl-C
  or TERM ("sova install: stopped; nothing was changed", or "stopped" once Sova was put in place).

## §app.installer/look — The receipt, and plain lines where it can't be drawn

Run by hand where it can be shown whole, the installer draws a receipt: a dark sheet with torn
edges, headed "Sova  /  Install receipt" with the system and the ref, listing what this run adds
(the one list, §app/installer) with a status ("To install", "Installing", "Installed" or
"Stopped") and a counter ("<done> of <all>"). The question is asked on the sheet. As the work
runs, each item's dot turns into a tick where it stands (the running one shows its seconds, one
that failed a cross), and only the lines that changed are written again. Below the fold the sheet
says what runs now and where the log is, and at the end "Sova is running", "Open in your browser:"
and the address (or "Sova is installed" with the command that starts it), with the app icon
beside it. The icon is a picture in Kitty, Ghostty and WezTerm, recognised by name without asking
the terminal anything and never inside tmux or screen; elsewhere it is drawn with coloured quarter
blocks (truecolor) or the letter's shape (256 colours). A failure ends the sheet with its line in
red and the log's path, then "Run it again:" and the command with the same switches.

- **It holds up.** Right after the yes the question's sheet is cleared and sudo asks for the
  password where it stood, in its own words (a lecture, its retries); the working sheet is then
  drawn once below and ticks in place. Nothing is cleared or asked when no password is needed
  (run as root, rights already given, nothing to add). Without the question on screen (`--yes`,
  a resized window) the sheet says "Asking for your administrator password", sudo asks under it,
  and the next sheet is drawn anew below. Keys typed while it works are neither shown nor kept (Ctrl-C still stops
  it), and the terminal is put back as it was on every way out. A resized window gets a new sheet
  below.
- **Plain lines** instead, with nothing drawn, with `--plain`, in an upgrade from Settings, and
  whenever stdout is not a terminal, `TERM` is unset or `dumb`, `CI` or `NO_COLOR` is set, the
  locale isn't UTF-8, the terminal shows fewer than 256 colours, has fewer than 60 columns or too
  few rows for the whole sheet, or the installer runs in the background. Then each step's output
  goes to stdout as it did before, with no log file, so the upgrade job keeps reading its progress
  lines.
- **Drawing never fails an install.** A sheet that stops fitting, or a write that fails, switches
  to plain lines for the rest of the run.
- **The log.** With the receipt drawn, each step's output, what the installer says on stderr and
  the whole plain closing text go to `~/.local/state/sova/install.log` (under `$XDG_STATE_HOME` when set; mode 600, written
  anew each run), which the sheet names.
- **Ctrl-C or TERM** stops the running step's whole process group, removes the staging directory,
  puts the previous install back and exits 130 ("stopped; nothing was changed", or "stopped" once
  Sova was put in place).

## §app.installer/pi-extensions — Sova's pi extensions, installed by default

Every extension in the installed clone's `pi-config/extensions/` — each directory, and each
single-file `*.ts` extension — is linked into `<agent dir>/extensions/` under its own name, by
default. The agent dir is `$PI_CODING_AGENT_DIR` when set (a leading `~` expanded), else
`~/.pi/agent`. `--no-extensions` skips this step.

- **Links, not copies.** Each entry is a symlink to `<install dir>/pi-config/extensions/<name>`.
  An update replaces the install directory under the same path, so the links follow it with no
  relinking, and the pi terminal loads the extensions of the Sova that is installed. Sova's own
  chats load them from their own copy whatever the links say (§app.chat-processes/code-generations).
- **A link into another Sova is repointed.** A target that is a symlink into this install
  directory's `pi-config/extensions/` is ours. A symlink into another copy of Sova (a folder
  `<other>/pi-config/extensions/<name>` where `<other>` is a Sova tree: its `package.json` is named
  `sova` and it has `pi-config/install.sh`), an older install or a developer checkout, is left
  over from before: the installer points it at this install instead and names it, with the old
  target, so it is easy to undo ("relinked <link> (was <old target>, another Sova copy)").
- **Nothing that is not Sova's is replaced.** Anything else at a target path — a regular file, a
  directory, or a symlink to anywhere that is not a Sova tree (for example a pi-config folder the
  user linked by hand) — is kept as it is, and the installer names it and says that extension was
  skipped.
- **Ours, and gone upstream.** A symlink of ours whose target no longer exists (an extension the
  new version removed) is removed.
- **No `mode` link.** `pi-config/extensions/mode/` holds the texts, settings and modules Sova's own
  modes use, not a pi extension (§chat.mode-menu/terminal), so it is never linked. A `mode` link
  left by an earlier install, into this install or into another copy of Sova, is removed on every
  run and named ("removed <link> (mode is no pi extension in this version)", the other copy's
  saying it links to another Sova copy); anything else there is left as it is. The same holds for
  `state-file` (`pi-config/extensions/state-file/`, the atomic-save module the extensions import as
  a sibling, §app.server-runtime/state-files) and `process-facts`
  (`pi-config/extensions/process-facts/`, the module the server and the Claude Code extension read
  running processes' facts through): never linked, and a link of ours to one is removed and named
  ("removed <link> (state-file is no pi extension in this version)", and the same for process-facts).
  `pi-config/install.sh` links no `mode` either: its full run and `--links` remove a `mode` link
  into its own folder, and `--check` changes nothing and fails on one ("stale link, mode is not an
  extension: <link>"). It links no `state-file` or `process-facts` either: its link into its own
  folder is removed the same way ("removed <link> (state-file is not an extension)", and the same for
  process-facts) and `--check` fails on one ("stale link, state-file is not an extension: <link>"). A hermetic test
  server's agent dir links only what pi would load, so it has
  no `mode` link, and one left from before is removed as stale.
- **No `/extensions`.** Sova ships no extension-toggle extension (the old `/extensions` command):
  switching pi's extensions on and off is pi's own `pi config`. A link of ours to it, whose target
  is gone, is removed as above; one into another copy of Sova that still has it is removed too,
  never relinked, and named ("removed <link> (links to another Sova copy; this version has no
  extension-toggle extension)"); anything else there is left as it is. `pi-config/install.sh`'s full
  run and `--links` remove an `extension-toggle` link into its own folder ("removed <link>
  (extension-toggle was removed)"), and `--check` changes nothing and fails on one ("stale link,
  extension-toggle was removed: <link>").
- **No personal configuration.** It writes no `settings.json`, `models.json`,
  `keybindings.json`, `vision-delegate.json`, `auth.json` or sandbox policy, and links no
  `pi-sessions` command. `pi-config/install.sh`, which does install a whole personal setup,
  stays a separate, deliberate step.

## §app.installer/claude-code-provider — Claude Code, offered in the list

Sova always offers the Claude Code CLI's models (`claude-code-cli/*`); there is no switch to turn
on (§app.claude-code-provider/always-on), so the installer writes no `<agent dir>/sova/settings.json`
for it, and an existing one is never changed. A fresh install lists Claude Code models once the
`claude` CLI is installed and logged in. When no `claude` is on `PATH` or in `~/.local/bin`, the
installer's list offers Claude Code ("Claude Code (From Anthropic)"): with a yes, `--claude` or
`--yes`, once Sova is in place, it downloads Anthropic's own installer
(`https://claude.ai/install.sh`) to a file and runs it with no keyboard. An upgrade from Settings
never installs it. A run by script without `--claude` or `--yes` ends with "Claude Code isn't
installed: run this again with --claude, or see https://claude.com/claude-code". When the install
fails, the run still succeeds, with the closing line "Claude Code didn't install. Anthropic's
installer can be run by hand: curl -fsSL https://claude.ai/install.sh | bash". When extensions are
installed and no `claude` is there at the end, the installer also says the models need it. Signing
in is then Settings → Accounts (§app.claude-logins/setup-card).

## §app.installer/service — A login service, started and waited for

The installer offers to run Sova as a per-user service that starts at login and restarts when it
exits: a launchd agent on macOS (`~/Library/LaunchAgents/io.github.naomarik.sova.plist`), a
systemd user unit on Linux (`~/.config/systemd/user/sova.service`, or under
`$XDG_CONFIG_HOME`). Neither needs sudo.

- **Asking.** `--service` installs it and `--no-service` does not, without asking. With neither,
  it asks in its list on the terminal (`/dev/tty`, so a curl pipe can still answer), defaulting
  to yes. With no terminal it installs none and says how to add one. A service this script installed before
  is kept and updated without asking, unless `--no-service` is given, which leaves it untouched.
- **Restarts and stops.** Both restart it whenever it exits (systemd `Restart=always`,
  `RestartSec=2`; launchd `KeepAlive`, `ThrottleInterval` 2), and a stop you ask for stays
  stopped. A stop gives the server time to finish its own work, and leaves running chats and
  their workers alone (§app.chat-processes/survives-restart): `TimeoutStopSec=90` on systemd,
  `ExitTimeOut` 60 on launchd (its cap for an agent). The
  launchd agent also runs as `ProcessType` `Interactive`, with `LANG=en_US.UTF-8`. These match
  the hand-written definitions in docs/running-as-a-service.md, except that neither runs
  `pi-config/install.sh --links` before the start: the installer links the extensions itself on
  every update (§app.installer/pi-extensions).
- **Environment.** The service runs the launcher with `PORT` (`--port`, default `4800`) and a
  `PATH` of its own, because launchd and systemd start services without the login shell's: the
  directories the installer found `node`, `git`, `pnpm` and `claude` in, `~/.local/bin`, mise's
  shims when present, Homebrew's `/opt/homebrew/bin` and `/usr/local/bin`, and the system
  directories. `PI_CODING_AGENT_DIR` is passed on when it was set. On macOS its output goes to
  `~/Library/Logs/sova.log`; on Linux, to the journal.
- **Started and waited for.** At the end the installer starts Sova (by script only with `--start`
  or `--yes`; otherwise its text says `run: sova`): through the service when there is one, else the
  launcher's own background start (output in `<agent dir>/sova/app-server.log`). It waits up to 30
  seconds for `GET /api/health` to report the installed commit; with no answer it exits 1: "Sova is
  installed, but it didn't answer on port <port> within 30 seconds; see <log>" (the journal,
  `~/Library/Logs/sova.log` or `app-server.log`). When something else already answers on the port
  it doesn't wait, and a closing line says "Something already answers on port <port> (a Sova
  started earlier?): stop it, then start this one with: <launcher>". Then, when there is a display
  (`DISPLAY` or `WAYLAND_DISPLAY`, or macOS), it opens Sova with `sova app` (`--no-open` doesn't),
  never waiting for the browser.
- **Not ours.** A file at the service path that this script did not write is refused before
  anything is installed, and left alone.
- **One instance.** Before starting a service that is not running, the installer checks the
  port; when something already listens there (for example a `sova` started by hand), it installs
  the definition, does not start it, and says so.
- **No service manager.** Where there is neither launchd nor `systemctl` (a Linux without systemd,
  a container), it asks nothing and installs none, and its closing message says only how to run
  `sova`, without the hint to re-run with `--service`; `--service` there stops the install before
  anything is written: "--service: this machine has neither launchd nor systemctl; run the launcher
  yourself (pass --no-service)."
- **No user manager.** Where `systemctl` exists but no systemd user manager answers (`systemctl
  --user show-environment` fails: no login session, say), a service it was told to install, or that
  it installed before, is written but neither enabled nor started, and the closing message says so
  with the command to start it: "service: wrote <unit path>, but there is no systemd user manager to
  load it (no login session?); start it with: systemctl --user enable --now sova.service".

## §app.installer/app-entry — An app-launcher entry that opens Sova in its own window

On Linux and macOS, every run writes, along with the `sova` launcher, an entry in the desktop's
app launcher named **Sova**, with Sova's icon, that runs `<bin dir>/sova app`: Sova opens in a
bare app window of a Chromium-family browser — no tabs, no address bar, no toolbar — already
unlocked. `--no-app-entry`
(or `SOVA_NO_APP_ENTRY=1` in the installer's environment) writes none and leaves an existing one
as it is.

- **Linux.** `${XDG_DATA_HOME:-~/.local/share}/applications/sova.desktop` (`Exec=<bin dir>/sova
  app`, `Icon=sova`, `Terminal=false`), and the install's 512px icon (`public/icons/pwa-512.png`)
  at `.../icons/hicolor/512x512/apps/sova.png`. `update-desktop-database` and
  `gtk-update-icon-cache` run after a change only when they are installed.
- **macOS.** `~/Applications/Sova.app`, a bundle (`io.github.naomarik.sova.app`) whose executable
  runs `<bin dir>/sova app`, with an icon built from the same PNG by `sips` and `iconutil` (no icon
  when either is missing). It shows no Dock icon of its own: the window it opens is the installed
  app's (below), or the browser's when that isn't installed. Its
  executable is a script, which macOS would start under Rosetta, and the browser with it; the
  bundle puts Apple silicon (`arm64`) first (`LSArchitecturePriority`), so both run natively. Sova
  supports Apple silicon Macs only: Intel Macs are not supported. Nothing refuses one, though: the
  installer runs there and fetches Bun's x64 build (§app.installer/bun), untested.
- **macOS: Sova as an app of its own.** On macOS the installer also installs Sova in that
  browser's Sova profile as an installed web app with its own Dock icon and no browser title bar,
  and `sova app` opens it when it is there (§app.installer/mac-app). `--no-app-entry` skips it too.
- **Ours, or refused.** The `.desktop` file and the bundle's `Info.plist` carry a marker. A file
  at either path that this script did not write, or any file at the icon's path while no
  `.desktop` of ours is there, is refused before anything is installed, named, and left alone, with a
  pointer to `--no-app-entry`. Ours is rewritten only when its content would change
  (§app.installer/idempotent).
- **The browser.** `sova app` picks, on Linux, the default browser (`xdg-settings get
  default-web-browser`) when it is Chrome, Chromium, Brave, Edge, Vivaldi or Helium, run as its
  `.desktop` file's `Exec` names it; else the first of `google-chrome-stable`, `google-chrome`,
  `chromium`, `chromium-browser`, `brave`, `brave-browser`, `microsoft-edge` and `vivaldi` on
  `PATH`. On macOS it picks the default https handler when it is one of Google Chrome, Chromium,
  Brave Browser, Microsoft Edge, Vivaldi or Helium, else the first of those found in
  `/Applications` or `~/Applications`. It opens
  `--app=http://127.0.0.1:<port>/#t=<token>` with `--no-first-run --no-default-browser-check`
  and no debugging port, and returns while the window stays open. On macOS it opens Sova's installed app
  instead when there is one for that port (§app.installer/mac-app).
- **Started through macOS's launcher.** On macOS the window's browser is started by `open -n -a
  <the browser's bundle> --args <those arguments>`, never as a child of the launcher: macOS holds
  whatever process starts a program responsible for its microphone use, and a browser started by
  Sova's Bun is refused the mic without a prompt, so `getUserMedia` never answers. Started through
  macOS's launcher, the permission is the browser's own. When `open` fails, or the browser isn't
  inside a `.app` bundle, the executable is started directly, as on Linux. `open` says the launch
  was accepted, not that the window appeared.
- **A profile of its own.** The browser runs with `--user-data-dir` set to a folder reserved for
  Sova — `${XDG_CONFIG_HOME:-~/.config}/sova-browser` on Linux, `~/Library/Application
  Support/sova-browser` on macOS — so it never shares the person's browsing profile, and the
  window opens as its own app even while that browser is already running. On Linux a new profile
  is seeded to use the system title bar (`custom_chrome_frame` off) and to skip the first-run page.
  Outside links leave that profile: a click on one in Sova's window opens it in the person's own
  browser, signed in as they are (§app.outside-links/opening); only a link's Open in Sova's
  Profile opens one here.
- **No such browser.** With none of them installed, `sova app` opens the same unlocked URL as a
  tab in the default browser (`open` on macOS, `xdg-open`), and the installer's closing message
  says an app window needs Chrome, Chromium, Brave, Edge or Vivaldi — only when none is found.
  Browsers installed only as a Flatpak are not found.
- **Starting the server.** When nothing answers `GET /api/health` on the port, `sova app` starts
  the server before opening the window: through the login service when the installer's is
  installed and the port is the install's (`systemctl --user start sova.service`; `launchctl
  kickstart` of the agent, or `launchctl bootstrap` when it is not loaded), else — or when that
  command fails — the launcher itself in the background, with its output in
  `<agent dir>/sova/app-server.log` and the directories the installer found its tools in added to
  its `PATH`. It waits up to 20 seconds for the health check to answer, then reads the token
  (which a first start mints) and opens the window. A server it started keeps running after the window closes. When it does
  not answer in time, or the background server exits first, it says so with where its output is —
  a desktop notification (`notify-send` on Linux, `osascript` on macOS) as well as on stderr — and
  exits nonzero, opening nothing.
- **Removing it.** Deleting the entry (`sova.desktop` and the icon, or `Sova.app`) and the
  profile folder removes everything it added, with, on macOS, the browser's launcher for the app
  (`~/Applications/Chrome Apps.localized/sova.app` for Chrome); the uninstall steps in the docs
  list them.

## §app.installer/mac-app — Sova as an app of its own on macOS

When `sova app` has a browser (§app.installer/app-entry), the installer also
installs Sova in that browser's Sova profile as an installed web app, from the page's manifest
(§app.shell/installable), with no step for the person. Its window has Sova's own icon and name in
the Dock and the app switcher, and no browser title bar: Sova's own title band runs across the
top, holding the window's buttons (the traffic lights) at the top left and the browser's small
cluster at the top right, its title-bar toggle and ⋮ menu (§app.shell/window-controls-overlay). The installer runs
`sova app --install --auto` (by hand, `sova app --install`), which:
- makes sure the server answers on the port first, as `sova app` does, and stops again a server
  it started in the background for this alone;
- starts the browser on the Sova profile with a DevTools pipe (`--remote-debugging-pipe`, never a
  debugging port), opens the unlock link once in that profile so the app starts unlocked
  (§app.access/unlock), installs the app whose manifest id is `http://127.0.0.1:<port>/`, sets it
  to open in a window of its own (an install over DevTools would open it as a tab), and closes
  the browser, waiting for it to exit;
- with the browser closed, turns the app's "hide title bar" setting on in the profile's web-app
  store (one record appended to the store's log), after copying the store aside; if reading the
  store back doesn't show the setting, the copy is put back. A store not in the shape it knows is
  left as it is: the window then has the browser's title bar and its one-click toggle, and the
  installer says so;
- records the result in `<profile>/sova-app.json`.

The app's identity follows the port: an install on another port is another app. **The
browser on that profile has to be closed for this.** When it is running (a Sova window is
open), a run that has a terminal closes it first and says so; one that doesn't (an upgrade from
Settings, which runs inside that window and hands the installer `/dev/null` as its terminal, which
doesn't count as one) leaves it open, skips the step and says so, and `sova
app` completes it the next time it opens Sova while that browser is closed. **Re-running** finds
it installed for the port and does nothing: the browser isn't started or closed. **A failure**
changes nothing else: the installer says which step failed, `sova app` keeps opening the bare
window (§app.installer/app-entry), and it doesn't try again on its own (re-running the installer does). **An app the
person removes** from the browser stays removed: `sova app` then opens the bare window,
and neither it nor a later installer run puts the app back; `sova app --install` does.

**`--no-app-entry` opts out of the app.** The installer's step doesn't run, and `sova app` never
installs it either: with nothing installed it opens the bare window. `sova app --install`, asked for
by name, still installs it, as it puts back a removed app, and an app installed that way is what
`sova app` then opens.

**Only a run of the installer replaces the launcher.** That is a run by hand, or an upgrade from
Settings of an installed copy (§app.updates/upgrade). An upgrade of a developer copy and a `git pull`
run no installer, so a launcher written before this step keeps opening the bare window; such a
launcher doesn't know `sova app --install` either: it opens the bare window and exits 0, without
saying so.

**Opening it.** When Sova is installed as an app for the port in the profile, `sova app` opens
that app instead of the bare window: the same
browser and profile with `--app-id=<the app's id>` and the unlock link as the app's launch
URL (`--app-launch-url-for-shortcuts-menu-item`), still with no debugging port, started through
macOS's launcher (`open -n -a`) as the bare window is, so the mic permission is the browser's own
(§app.installer/app-entry). A browser already running on the profile takes the launch over, and
keeps whatever mic standing it was started with. The install's own start of the browser, over its
DevTools pipe, stays a child of the installer: it needs the pipe, closes when it is done, and never
takes the mic. The browser keeps
its own launcher for the app, `~/Applications/<browser> Apps.localized/sova.app` (Chrome: "Chrome
Apps"), which is what the Dock shows while it runs; pinned and opened from the Dock, it opens
the app without starting the server, which `Sova.app` does. Opened either way, the window is
unlocked even when the profile has lost its cookie (expired after its year, or cleared): its
navigation comes from this machine, so the server lets it in and gives it the cookie again
(§app.access/gate).

## §app.installer/idempotent — Re-running changes nothing

Running the installer again with the same inputs leaves the machine as it was.

- **Same commit, no rebuild.** When the install directory already holds the commit the ref
  resolves to, with its build and dependencies in place, it is not cloned, installed or built
  again. `--reinstall` rebuilds anyway.
- **Files rewritten only when they differ.** The launcher, the app entry and its icon, the
  extension links and the service definition are written only when their content would change.
- **The service reloads only on a change.** A service whose definition is unchanged and running
  is left running; a changed definition is updated in place and reloaded; a code update restarts
  it. A second instance is never started.
- **The macOS app, once.** An app already installed for the port is found and left alone: the
  browser isn't started or closed. A run whose app install was skipped or failed tries it again
  (§app.installer/mac-app).

## §app.installer/ref — The ref it installs

The installer installs `SOVA_REF` when set: a tag, a branch or a commit of the repository. Unset,
it installs the `stable` tag, so the published command
`curl -fsSL https://raw.githubusercontent.com/Naomarik/sova/stable/scripts/install.sh | bash`
installs the newest stable release. `stable` is the one tag that moves: each release points it at
its own numbered tag (`vX.Y.Z`), and numbered tags never move. A re-run installs the commit
`stable` points at then: the newer release once it moves forward, and the older one again when it
is moved back, each rebuilt from a fresh clone. The default is the same in every commit, so the
installer fetched from a numbered tag, or from any branch, also installs whatever `stable` points
at; installing or staying on one release takes `SOVA_REF=vX.Y.Z`, and a re-run with a branch
named updates to that branch's latest commit.

- **Checked before anything is written.** A name that is neither a tag nor a branch of the
  repository, and is not a commit (seven or more hex digits), stops the install before anything
  is written, with a message that names the ref and says to pass `SOVA_REF` (a tag, a branch
  or a commit). A hex name that turns out not to be a commit of the clone stops it before
  anything is promoted, with "nothing was changed", and leaves nothing behind: the staging
  directory goes, and so does every directory the run created for it (such as `~/.local/share`
  on a fresh machine). The launcher's directory is created only once the build succeeded. Any
  other failure before promotion cleans up the same way (pnpm's own store and cache aside, once
  pnpm ran). The default branch is never installed in a
  ref's place.
- **A repository it cannot reach** stops the install the same way, saying so.
- **A ref older than the installer** (one whose tree has no `scripts/own-pnpm.sh` and
  `scripts/fetch-pnpm.sh`, so it can't be built without Node) stops it before anything is promoted:
  "'<ref>' is older than this installer and can't be built by it; install it with its own
  scripts/install.sh; nothing was changed". Such a release installs with the script of its own tag.
- **The closing message names what it installed:** "installed <ref> (<short commit>) in <install
  dir>", or "<install dir> is already at <ref> (<short commit>); nothing to rebuild".

## §app.installer/version-managers — Tools behind a version manager

A tool on `PATH` may be a version manager's shim, and the repository's `mise.toml` pins tools for
developers. An installed copy runs on its own Bun and pnpm (§app.installer/bun) and on the user's
other tools, whatever that pin says:

- **mise leaves Sova's folders alone.** Before it runs anything in the clone, the installer adds the
  staging directory and the install directory to `MISE_IGNORED_CONFIG_PATHS` for the programs it
  runs, as physical paths, after any value already set. The launcher adds the install directory the
  same way when it starts the server. So mise doesn't refuse a shim because it never approved
  Sova's `mise.toml`, and doesn't download what that file pins: a shim runs the version the user's
  own mise configuration names. Neither ever asks mise to trust a folder, so mise's trust list stays
  as it was.
- **Developer copies keep the pin.** This belongs to the installer and the launcher it writes, not
  to `scripts/start-server.sh`, so a checkout started any other way still follows `mise.toml`.

## §app.installer/portable — Stock macOS tools

The installer and the launcher it writes run on macOS's bash 3.2 and BSD userland as well as on
Linux: no GNU-only flags (`sed -i`, `readlink -f`, `stat -c`, `date -d`, `setsid`) and no bash 4
features. Its whole body is one function, called on its last line, so bash has read the whole
script before any of it runs: a curl pipe cut short runs nothing, and an early failure leaves no
unread input behind for curl to complain about.

## §app.installer/bun — The server's Bun, inside the install directory

The installer downloads the Bun release the cloned ref's `mise.toml` pins (`bun = "x.y.z"`) from
Bun's GitHub releases into `<install dir>/.bun/bin/bun`, through the clone's `scripts/fetch-bun.sh`,
and checks it against the sha256 the clone's `scripts/bun-release.txt` records for that build.
The build is chosen like Bun's own installer chooses it: macOS arm64 (also from an x64 shell under
Rosetta) or x64 (an Intel Mac, which installs but is not supported, §app.installer/app-entry), Linux x64 or aarch64, the musl build on a musl libc, the Android build in Termux,
and the `-baseline` build on an x64 CPU without AVX2. A checksum that does not match, a ref that
records no checksum for its pinned build, a machine with no such build, or a download that does
not run there stops the install before anything is promoted, with "could not install Bun; nothing
was changed". A rebuild keeps the previous install's Bun when it is still the pinned version
instead of downloading it again, and an install whose Bun is missing or not the pinned version is
rebuilt even at the same commit.

- **Its own pnpm beside it.** The installer also downloads the pnpm release `package.json`'s
  `packageManager` pins (one native program that needs no Node) from pnpm's GitHub releases into
  `<install dir>/.pnpm/pnpm`, through the clone's `scripts/fetch-pnpm.sh`, checked against the
  sha256 `scripts/pnpm-release.txt` records, and installs and builds Sova with it through
  `scripts/own-pnpm.sh`: for that command `node` is this Bun (with `--no-install`), the package
  store and cache are Sova's own (`~/.cache/sova/pnpm`, on macOS `~/Library/Caches/sova/pnpm`),
  and of the person's npm and pnpm settings only proxies and certificates are read. The person's
  own Node and pnpm are neither used nor changed. A pnpm that can't be fetched or checked stops the
  install before anything is promoted, as for Bun.
- **The launcher.** `sova` sets `SOVA_BUN` to that Bun unless the caller set one, has mise ignore
  the install directory's `mise.toml` (§app.installer/version-managers), and runs the
  clone's `scripts/start-server.sh` with its arguments, so the server runs on Bun
  (§app.server-runtime/choice). `sova --node`, or `SOVA_RUNTIME=node` in its environment, runs it
  on Node instead, with no chats or workers.
- **Why a download.** Bun lives and goes with the install directory, at the version Sova is
  tested on, with no version manager installed and no shell rc file edited.
- Its closing message names the runtime: "runtime: Bun x.y.z in <install dir>/.bun (sova --node
  runs it on Node instead)".
