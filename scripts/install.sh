#!/usr/bin/env bash
# Install Sova (https://github.com/Naomarik/sova) into a directory of its own, put a `sova`
# launcher on PATH with an app-launcher entry that opens Sova in its own window, link Sova's pi
# extensions into pi's agent directory and, if you want one, install a login service. Safe to
# pipe from curl:
#
#   curl -fsSL https://raw.githubusercontent.com/Naomarik/sova/stable/scripts/install.sh | bash
#
# That installs the newest stable release (the `stable` tag); SOVA_REF picks another tag, branch or
# commit, and a re-run installs the latest of whatever ref it names.
#
# The whole script is one function, main, called on its last line: bash reads all of it before any
# of it runs, so a download cut short runs nothing.
#
# What it needs on the machine already: bash, git, curl, tar, and unzip or python3. No Node, npm or
# pnpm: Sova runs and builds on its own Bun, and builds with its own pnpm. The installer downloads
# the Bun release the repository pins (mise.toml) from Bun's GitHub releases into
# <install dir>/.bun, and the pnpm package.json pins from pnpm's into <install dir>/.pnpm, each
# checked against the sha256 the repository records (scripts/fetch-bun.sh, scripts/fetch-pnpm.sh);
# scripts/own-pnpm.sh runs that pnpm with Bun standing in for node. That keeps both inside the
# install directory, at the versions Sova is tested on, with no version manager and no edit to a
# shell rc file. A mise on the machine is told to ignore the repository's mise.toml in the staging
# and install directories (MISE_IGNORED_CONFIG_PATHS, here and in the launcher), so it doesn't
# refuse them and doesn't download what that file pins; mise's trust list is never changed. It runs
# on macOS's bash 3.2 and BSD tools as well as on Linux.
#
# What it touches, and nothing else:
#   <install dir>          default ~/.local/share/sova — a clone, its node_modules, its dist/ and
#                          the pinned Bun in .bun/bin/bun
#   <bin dir>/sova         default ~/.local/bin/sova — a launcher this script wrote
#   an app-launcher entry that runs `<bin dir>/sova app` (--no-app-entry skips it): on Linux
#                          ${XDG_DATA_HOME:-~/.local/share}/applications/sova.desktop and its icon
#                          .../icons/hicolor/512x512/apps/sova.png, on macOS ~/Applications/Sova.app.
#                          `sova app` keeps its browser profile in ~/.config/sova-browser (Linux) or
#                          ~/Library/Application Support/sova-browser (macOS). On macOS it also
#                          installs Sova in that profile as an app of its own, its title bar hidden
#                          (scripts/mac-app.ts, through `sova app --install`; it records the result
#                          in the profile's sova-app.json), and the browser writes its own launcher
#                          for the app in ~/Applications/<browser> Apps.localized/ (--no-app-entry
#                          skips this too).
#   <agent dir>/extensions/<name>
#                          one symlink per extension in <install dir>/pi-config/extensions, where
#                          <agent dir> is $PI_CODING_AGENT_DIR, else ~/.pi/agent (--no-extensions
#                          skips them). A link there into another copy of Sova (its
#                          pi-config/extensions/<name>) is pointed at this install instead, and
#                          says so; anything else already at one of those paths that is not our
#                          own link is left alone and that extension is skipped.
#   a login service, only if you ask for one (--service, or yes at the prompt): the launchd agent
#                          ~/Library/LaunchAgents/io.github.naomarik.sova.plist on macOS, the
#                          systemd user unit ~/.config/systemd/user/sova.service on Linux
#   a staging directory beside the install dir, removed on the way out
#   Sova's own pnpm store and cache, ${XDG_CACHE_HOME:-~/.cache}/sova/pnpm (macOS:
#   ~/Library/Caches/sova/pnpm), kept for the next upgrade
#
# It writes none of pi's own configuration: no settings.json, models.json, keybindings.json,
# auth.json or sandbox policy. pi-config/install.sh installs a whole personal pi setup and
# replaces the config of a machine that already runs pi, so running it stays your decision.
#
# Re-running is safe, and with the same inputs changes nothing: an install already at the
# requested commit is not rebuilt (--reinstall rebuilds it), and every file above is rewritten
# only when its content would change. The install directory is replaced only when it is a clone
# of this repository with no uncommitted changes; anything else is refused and left alone. The
# build happens in staging and is promoted only after it succeeds, with the previous install kept
# until the promotion is complete and restored if it fails. A service is reloaded only when its
# definition changed, restarted when the code changed, and never started twice.
#
# At a terminal it shows one list of what it adds and asks one yes; every question has a switch, and
# a run with nobody there never waits: what it would ask stays as the default (nothing added, no
# service, nothing started), and when something Sova needs is missing it stops with exit 3 and
# names the switch to add. `curl ... | bash -s -- --yes` says yes to everything recommended.
#
# Switches: --yes · --no-input (ask nothing, even at a terminal) · --system-packages /
# --no-system-packages (add the programs Sova needs, with the administrator password) · --extras
# everyday|none (the everyday helpers: safety sandbox, PDF reader, YouTube transcripts, GitHub's
# tool) · --claude / --no-claude (install Claude Code) · --start / --no-start (start Sova and wait
# until it answers) · --open / --no-open (open it in a window) · --dir <path> install directory · --bin <path> directory for the launcher · --service /
# --no-service the login service · --port <n> the service's port (default 4800) · --no-extensions
# link no pi extensions · --no-app-entry write no app-launcher entry · --reinstall rebuild even when
# the install is already at the requested commit · --plain plain lines, no drawing.
# Exit codes: 0 done · 1 a step failed (the previous install untouched) · 2 a bad switch · 3 an
# answer or a right is missing · 130 stopped (Ctrl-C).
# Env: SOVA_REF (tag, branch or commit to install; a name that is none of them stops the install),
# SOVA_NO_APP_ENTRY=1 (as --no-app-entry), SOVA_REPO (clone source, for testing),
# SOVA_KEEP_PREVIOUS=<path> (move the install this run replaces to <path> instead of deleting it:
# Settings → General's upgrade keeps it until the new version answers, and puts it back otherwise).
set -euo pipefail

# The body is not indented, so the here-documents below keep their text as written.
main() {

repo=${SOVA_REPO:-https://github.com/Naomarik/sova.git}
# RELEASE: the default is `stable`, the one tag that moves: each release points it at its own
# numbered tag (vX.Y.Z), and numbered tags never move. So the installer fetched from any ref, a
# numbered tag's included, installs whatever `stable` points at when it runs; pinning a release
# takes SOVA_REF=vX.Y.Z. Nothing here changes per release (.sova/playbook-config/release/PLAYBOOK.md).
ref=${SOVA_REF:-stable}
dir=${SOVA_DIR:-$HOME/.local/share/sova}
bindir=${SOVA_BIN:-$HOME/.local/bin}
tty=${SOVA_TTY:-/dev/tty}
port=4800
service=ask            # ask | yes | no
extensions=true
app_entry=true
[ "${SOVA_NO_APP_ENTRY:-}" != 1 ] || app_entry=false
reinstall=false
keep_previous=${SOVA_KEEP_PREVIOUS:-}
marker="# sova-launcher v1"
service_marker="sova-service v1"
entry_marker="X-Sova-Launcher=v1"
label=io.github.naomarik.sova

# fail <code> <line>: the line is said on the way out, last, after anything put back (cleanup).
fail_code=0 fail_line=
fail() { fail_code=$1 fail_line=$2; exit "$1"; }
die() { fail 1 "$1"; }
bad() { fail 2 "$1"; }
needs() { fail 3 "$1"; }
# A terminal to talk to: $tty opens, and when it is a device, it is a terminal. /dev/null opens too,
# and an upgrade from Settings hands it over (SOVA_TTY, server/updates/runner.ts): that run has no
# one at a terminal.
has_terminal() {
	(: <"$tty") 2>/dev/null || return 1
	[ ! -c "$tty" ] || (exec <"$tty" && [ -t 0 ]) 2>/dev/null
}
say() { if [ "$look" = sheet ]; then printf '%s\n' "$1" >>"$log_file"; else printf '%s\n' "$1"; fi; }
has() { command -v "$1" >/dev/null 2>&1; }
tilde() { case "$1" in "$HOME"/*) printf '~%s' "${1#"$HOME"}" ;; *) printf '%s' "$1" ;; esac; }
# What the work is at: `step <line> <words>` says what runs now, `item <row id> now|done|failed` how a row of the
# list stands, `tick` that time passes. Plain lines: the line, exactly as an upgrade from Settings reads it.
step() {
	[ -z "$1" ] || say "$1"
	[ "$look" = sheet ] && [ -n "$2" ] || return 0
	stub_work "$2"
	draw_now
}
item() {
	local i=0
	[ "$look" = sheet ] || return 0
	while [ "$i" -lt "${#row_ids[@]}" ]; do [ "${row_ids[i]}" != "$1" ] || marks[i]=$2; i=$((i + 1)); done
	[ "$2" != now ] || since=$SECONDS
	draw_now
}
tick() { [ "$look" = sheet ] && [ "$SECONDS" != "$last_tick" ] || return 0; last_tick=$SECONDS; draw_now; }

# ---- the look: a receipt on a dark sheet, its items ticked off in place ----

# Drawn only where it can be shown whole: stdout a terminal, in front, TERM not dumb, no CI or NO_COLOR, a UTF-8
# locale, 256 colours or more, 60 columns and room for the whole sheet; never with --plain or in an upgrade. Anywhere
# else, and from the moment it stops fitting, plain lines. Drawing goes through draw_now, which can't fail: a drawing
# problem never fails an install. While the sheet is up, what steps say goes to the log, keys typed are neither shown
# nor kept, and the terminal is put back as it was on every way out. The cursor rests on the line under the sheet.
look=plain drawn=false phase=work rows=0 cols=0 colors=0 since=0 last_tick=-1 log_file= step_log= tty_saved=
marks=() sheet=() was=() stub=() tones=()
measure() {
	local size
	size=$(stty size <"$tty" 2>/dev/null) || return 1
	rows=${size% *} cols=${size#* }
	[ "$cols" -ge 60 ] && [ "$rows" -gt 0 ]
}
sheet_able() {
	local probe='✓' front
	! $plain && ! $as_today && [ -t 1 ] && [ "${TERM:-dumb}" != dumb ] && [ -z "${CI:-}${NO_COLOR:-}" ] || return 1
	[ "${#probe}" = 1 ] || return 1
	case "${COLORTERM:-}:${TERM:-}" in
		*truecolor*:* | *24bit*:*) colors=24 ;;
		*:*256color* | *:xterm-kitty | *:xterm-ghostty | *:wezterm) colors=256 ;;
		*) return 1 ;;
	esac
	# In the background, touching the terminal's settings would stop the run: only in front (Linux's /proc, else ps).
	if [ -r "/proc/$$/stat" ]; then
		front=$(cat "/proc/$$/stat") || return 1
		set -- ${front##*) }
		set -- "${3:-}" "${6:-}"
	else
		front=$(ps -o pgid=,tpgid= -p $$ 2>/dev/null) || return 1
		set -- $front
	fi
	[ "${1:-x}" = "${2:-y}" ] && measure
}
sheet_start() {
	sheet_able 2>/dev/null || return 0
	log_file=${XDG_STATE_HOME:-$HOME/.local/state}/sova/install.log
	{ mkdir -p "$(dirname "$log_file")" && (umask 077; : >"$log_file") && chmod 600 "$log_file"; } 2>/dev/null || { log_file=; return 0; }
	tty_saved=$(stty -g <"$tty" 2>/dev/null) || tty_saved=
	keys_off
	reset=$'\033[0m' bold=$'\033[1m'
	if [ "$colors" = 24 ]; then
		paper=$'\033[48;2;52;52;73m' edge=$'\033[38;2;52;52;73m' bright=$'\033[38;2;242;242;246m' muted=$'\033[38;2;184;184;204m'
		accent=$'\033[38;2;188;182;255m' good=$'\033[38;2;104;219;166m' red=$'\033[38;2;255;151;145m'
	else
		paper=$'\033[48;5;237m' edge=$'\033[38;5;237m' bright=$'\033[38;5;255m' muted=$'\033[38;5;251m'
		accent=$'\033[38;5;147m' good=$'\033[38;5;121m' red=$'\033[38;5;210m'
	fi
	base=$reset$paper$bright
	exec 4>&2 2>>"$log_file"
	look=sheet step_log=$log_file
}
# Typed keys: echo off while it works (Ctrl-C still stops it), dropped before a question and at the end.
keys_off() { [ -z "$tty_saved" ] || stty -echo <"$tty" 2>/dev/null || true; }
keys_drop() { [ -z "$tty_saved" ] || { stty -icanon min 0 time 0 <"$tty" && cat <"$tty" >/dev/null; stty icanon <"$tty"; } 2>/dev/null || true; }
keys_back() { [ -z "$tty_saved" ] || { keys_drop; stty "$tty_saved" <"$tty"; } 2>/dev/null || true; tty_saved=; }
give_up() {            # plain lines from here on
	[ "$look" = sheet ] || return 0
	look=plain
	printf '%s\033[?25h\n' "$reset" 2>/dev/null || true
	exec 2>&4 4>&-
	keys_back
}
draw_now() { [ "$look" = sheet ] || return 0; draw 2>/dev/null || give_up; }

# One line of the sheet: pieces, each with its look, padded to the inner width.
put() { line=$line$1$2$base; used=$((used + ${#2})); }
pad() { local b; [ "$1" -le 0 ] || { printf -v b '%*s' "$1" ''; line=$line$b; used=$((used + $1)); }; }
endl() { pad $((inner - used)); sheet[${#sheet[@]}]="$indent$base   $line   $reset"; line= used=0; }
pair() { put "$1" "$2"; pad $((inner - used - ${#4})); put "$3" "$4"; endl; }
# The stub below the fold: what runs now, the question, or the ending. stub_say wraps at spaces.
say_stub() { stub[${#stub[@]}]=$2; tones[${#tones[@]}]=$1; }
stub_say() {
	local rest=$2 part
	while [ "${#rest}" -gt 50 ]; do
		part=${rest:0:51}
		case "$part" in *' '*) part=${part% *} ;; *) part=${rest:0:50} ;; esac
		say_stub "$1" "$part"
		rest=${rest:${#part}} rest=${rest# }
	done
	say_stub "$1" "$rest"
}
stub_work() { stub=() tones=(); say_stub '' ''; stub_say "$bold" "$1"; say_stub '' ''; say_stub "$muted" "Log  $(tilde "$log_file")"; say_stub '' ''; }
# The app icon on the last sheet, 5 rows at the stub's right: a picture where the terminal is known by name to show
# one (Kitty, Ghostty, WezTerm; never asked, never inside tmux or screen), else drawn with quarter blocks (truecolor)
# or the letter's shape (256 colours).
icon=() iconw=12 picture=false
art() {
	[ "$phase" = done ] && [ "$1" -lt "${#icon[@]}" ] || return 0
	pad $((inner - iconw - used))
	line=$line$accent${icon[$1]}$base used=$inner
}
icon_pick() {
	case "${TMUX:-}${STY:-}:${TERM:-}:${TERM_PROGRAM:-}:${KITTY_WINDOW_ID:-}" in
		:*:*:?* | :xterm-kitty:* | :xterm-ghostty:* | :*:ghostty:* | :*:WezTerm:*) picture=true ;;
	esac
	if $picture; then icon=('            ' '            ' '            ' '            ' '            ')
	elif [ "$colors" = 24 ]; then icon=(
		$'\033[38;2;61;58;141;48;2;52;52;73m▗\033[38;2;56;55;103;48;2;69;62;200m▀\033[38;2;62;58;152;48;2;67;60;196m▀\033[38;2;63;58;159;48;2;65;59;191m▀\033[38;2;61;57;155;48;2;63;57;185m▀\033[38;2;60;55;151;48;2;61;55;180m▀\033[38;2;58;54;148;48;2;59;53;174m▀\033[38;2;57;53;144;48;2;57;51;169m▀\033[38;2;56;52;140;48;2;55;50;163m▀\033[38;2;54;51;129;48;2;53;48;158m▀\033[38;2;52;51;92;48;2;51;46;151m▀\033[38;2;51;48;111;48;2;52;52;73m▖'
		$'\033[38;2;56;54;104;48;2;67;60;196m▌\033[38;2;214;211;248;48;2;91;85;201m▝\033[38;2;221;218;250;48;2;220;217;252m▀\033[38;2;87;81;194;48;2;210;207;247m▝\033[38;2;70;64;179;48;2;60;54;176m▖\033[38;2;217;216;238;48;2;69;63;176m▗\033[38;2;228;227;244;48;2;251;251;253m▘\033[38;2;214;211;250;48;2;246;246;251m▗\033[38;2;63;58;163;48;2;173;168;235m▝\033[38;2;48;43;143;48;2;52;46;150m▗\033[38;2;49;44;146;48;2;47;42;139m▀\033[38;2;46;41;138;48;2;50;49;89m▌'
		$'\033[38;2;55;53;104;48;2;62;56;183m▌\033[38;2;62;56;182;48;2;60;54;175m▀\033[38;2;58;52;171;48;2;163;158;227m▖\033[38;2;210;206;251;48;2;199;195;249m▀\033[38;2;60;54;167;48;2;192;189;239m▝\033[38;2;193;191;226;48;2;255;255;255m▘\033[38;2;190;189;220;48;2;255;255;255m▗\033[38;2;53;48;147;48;2;191;188;236m▖\033[38;2;199;195;249;48;2;210;206;251m▀\033[38;2;46;41;137;48;2;159;154;216m▝\033[38;2;44;39;133;48;2;42;37;126m▀\033[38;2;42;37;125;48;2;49;48;87m▌'
		$'\033[38;2;54;52;98;48;2;58;52;170m▌\033[38;2;57;51;169;48;2;55;49;162m▀\033[38;2;57;51;164;48;2;53;47;157m▀\033[38;2;62;57;160;48;2;173;168;235m▖\033[38;2;214;211;250;48;2;246;245;250m▘\033[38;2;226;226;239;48;2;251;251;253m▗\033[38;2;215;215;233;48;2;57;52;143m▘\033[38;2;57;52;142;48;2;44;39;132m▝\033[38;2;69;65;144;48;2;208;205;242m▖\033[38;2;220;217;252;48;2;219;216;246m▀\033[38;2;211;208;239;48;2;69;64;138m▖\033[38;2;37;33;112;48;2;48;47;83m▌'
		$'\033[38;2;53;50;118;48;2;52;52;73m▝\033[38;2;53;47;155;48;2;52;50;90m▀\033[38;2;51;45;150;48;2;50;47;117m▀\033[38;2;49;43;145;48;2;48;45;119m▀\033[38;2;47;42;139;48;2;47;43;115m▀\033[38;2;45;40;134;48;2;46;42;111m▀\033[38;2;43;38;128;48;2;44;41;108m▀\033[38;2;41;36;123;48;2;43;40;104m▀\033[38;2;39;34;117;48;2;41;38;100m▀\033[38;2;37;33;112;48;2;42;39;94m▀\033[38;2;35;31;106;48;2;48;47;80m▀\033[38;2;43;41;89;48;2;52;52;73m▘'
	)
	else iconw=16 icon=(' ▀██▄   ███▄    ' '  ███  █████    ' '   ███▄██▀███   ' '    █████  ███  ' '    ▀███   ▀██▄ ')
	fi
}
# Kitty's picture protocol, in chunks: placed over the blank the sheet keeps for it, and the cursor put back.
show_picture() {
	local data=iVBORw0KGgoAAAANSUhEUgAAAJYAAACWCAMAAAAL34HQAAAAkFBMVEU0NElJQ6jGwflBO7EuKYne2/wrKV99eM0lIW8qJnumotppZLpFP7U5N30xK5EkIGo+O4rOyvrW0/s0L5qzrvM3MqMrJ4I6NKvm5P5CPMMnI3ZHQM2+ufg+OLdEPshFP8u3svdCO75AOrs8NrJBOr49N7M8Nq9BO788NrA9N7Q7Na89N7X////////29f/////th9ZJAAAHP0lEQVR42u3c4VajSBAF4EAwmCYhBBrXGVlldpyzus7J+z/enpjEdHVX3Wp0DPywn+Azt4XqomA2+1pfa7y1Xlf8Wr9nLRZ/QFTNvz08PNyf1re39e/renx8fPznuP4+rJeXl+fn51+/fv78+fT09PTf6/rLXW1brj9gW7d70ieoXtc7ZdWPu4dPVLVt26yHo+7vPls1HLZHXUA1EDa/u5SqbdssdqffX1LVNE3U3m/vLqxqYoKcX17VNGqQqzFUTVNOUqW45mOpYI7teCqw79djquTrxP2oKml7zcdVCdurGlvVlAshwnFVZcn/WGOryjX3Y42uCn+uahKqYHf9mISqzPwr6SRU/s/VTkRVLgnr20RUNMX1VFQ0xepNld+K605X7X5LK41UEdb8/FtdiSyjqnJR9btP4lTljbe1jvlZkVWrCXai6tbmcSqyuZx9VcgpFopqJf9YW2viVO6Ffu3u9lpOUdntKENrkzhVtnBYzv+gkVNU/gdRhtbmcSqHVblXBpQiVCUoQ2ttnIpjvV6qcIry9UrOcLdX2SJKxbAOV1D50nUFr6JXMMMgRUEVso4X9js5xRyotAy9FCVVwHq74aRyiuCOY5QMaYqiymed74NyivVKvg/eyhn2h5XHqDyWc3dGKYqqQs4wPbL6NkJFWaRmkG9AVqwZQIYnVV9EqAiLVjL5lbhWUiUjZ3j1xsojVC7Lq6/uZVYuqGIy7PtEV7GsY9VnRZYVqj4bkeEhRUXFsU61KEqRr0XlArB2WEZXMaxzhVzLKbKqPCrDvk9UVchy6nYjsjq2bgcZdu4qVFXAck8TKEXuNAEyJCyrqnwWPeOAFBkVypCwukRT3VCWd/KSU0yZkxcoAKmqyzUVZfnnwUJOsQhUoHioPZbVVIQVnlJTkWWCU2p8hjRFTuWymLOzqaWVBmfn+AxJiqwqYNETfSGy6sJTDciw63pF5bP8PkMqsozXZwAZduEqsMpjBd2PXGRtve5HPSDDtxQllcNacz2ZlZ7iQYUyTMPVYxVhcZ2iXkvx2B0y4P+QWwVUuSy2fwVSnLv9K1DEsywDVR4r7KqBFHNHBQrALctKG6SiLK7XZ1CKbx0+UMTzqrRAKsJiO5ByivX83HgcmmGaGqRyWXxfFKXYvj/DNK2AimH5/SuzlZb5QIZeijcaK+iq5SJrm5xYu0EXrTBFX7X0WUyvLxVZpxTBjScXWU6KgcpncR1IOUWrZliXnZ5iqPJYbF+00FJM5AzzUt4DVlZRltCt1VIEGSZlAv4oUUVYUg9ZTrFrcQHYlWVp5T9KVLkssbO9wimC4mFfv+AUeVXI4jqQPUwRZNiWJU5RUAUsti8q/8G9mmFZgj9KUvksvlsLUiy0DFGKqaTyWFIPuQc3INCJP1TGIMVCUFGW2NmWr9UdKOLN8Rwh/y8aQUVYcr99Jd9CwIY/HW/iUnRV3x0WesJrRVatZRiZIlFRltxvl1PcqRmWpdFTpCrCAk/DxRS36MZzWuBwXrIqlwWf0RuBBarlc5+hAadNVkVZYHKg+ECGWQbOKayKsNA8w3zohj9nmGUZSLHiVC4LT1mY92a4LxOaLUiRUREWnP3gU9RuPKezs5yi5VQuS5lI6d+V4bECRSkyKsqCczI50w+6BUU87cmAFBkVYeHpnSJUqRmej1yg3cmoXJY2U9QHLC1D5ySYqCl+l1lw0ikfkGEXdNXkdmceqigLz18lAzOkrQ/5SU0aqghLmwqz8RlWQVctkR89VIHq2mGps2p+ijuUYdBVA48eAlXAQhN0yYAMw16fnOI2UPksPNdnIzPccX3RCjxA8lUeS5k2LCIzNGxftJNT9FWUpc1AJu6jXZAh3xeVU6x9FWHpk5nGYcmzRzu+WxuV4nXAipgXLRxWfIanet3oKV5jljDFmkRlmAg9ZPDUdE1VAkucrc0jMryVOttqiteYJU/8FoMzdM/N8iCkoSqWBeaQ26EZkiYDGISsiIpjwenoU4q3cRnSjkwmD0IWRMWw8Mx2cZylA11c0G+XU+yIahOwtEnyg2oblWHQVUMpuqqApc63568sUMQD1XIJUnRVPkufun9NsY/JkOtAyiluXZXHinkXIDZDti+a6CluKGsR+YZCDjPsoGq53MrzmY6KsOLem0is7X+rGUo9ZC3Fg2rjvk8T+TaHQRlWWKWluIlh8e8C5HqGogqlaM4ql1VGvvmSqBkC1RKMlp9VC/Llh8j3ceTHFrtKU32vwAsCLGsx+C0hZSKF79YGdbt7vQoz9DbXmKqN9/2OiajoG3eLiag23muTzTRUm+ArLJNQBa8wN1NQbZiP1kxAxbzv3Yyv2rDf+BldxX7jIJukajYbWbURvgexGFclfs5mPUmVv72moprNykmqXNeUVOccp6U67fupqWazRTlF1T7ICVzb+R9siqr9DhutktF+sezytWgcbJld7IwzULa4yT5B9Se+Szlb/Nn19e3RrzXm+h+ZaZlzzhjU8wAAAABJRU5ErkJggg== chunk='a=T,f=100,c=12,r=5,C=1,q=2,' more
	$picture && [ "$look" = sheet ] || return 0
	printf '\0337\r\033[%dA\033[%dC' $((${#sheet[@]} - stub_at)) $((margin + 3 + inner - 12))
	while [ -n "$data" ]; do
		more=1
		[ "${#data}" -gt 4096 ] || more=0
		printf '\033_G%sm=%d;%s\033\\' "$chunk" "$more" "${data:0:4096}"
		data=${data:4096} chunk=
	done
	printf '\0338'
}
compose() {
	local width=56 i=0 n=${#row_ids[@]} done_n=0 mark hue style value name title teeth fold
	[ "$cols" -lt 70 ] || width=64
	margin=$(((cols - width) / 2))
	[ "$margin" -le 14 ] || margin=14
	printf -v indent '%*s' "$margin" ''
	inner=$((width - 6)) line= used=0 sheet=()
	printf -v teeth '%*s' $((width / 2)) ''
	printf -v fold '%*s' "$inner" ''
	sheet[0]="$indent$edge${teeth// /▟▙}$reset"
	title=$os
	[ "$os" != Darwin ] || title=macOS
	value=$ref
	[ "${#value}" -le 14 ] || value=${value:0:12}…
	pair "$bold" 'Sova  /  Install receipt' "$muted" "$title · $value"
	put "$muted" 'Work with AI coding agents in your browser.'
	endl
	endl
	while [ "$i" -lt "$n" ]; do [ "${marks[i]:-}" != done ] || done_n=$((done_n + 1)); i=$((i + 1)); done
	case "$phase" in
		ask) title='To install' hue=$muted ;;
		work) title=Installing hue=$accent ;;
		done) title=Installed hue=$good ;;
		*) title=Stopped hue=$red ;;
	esac
	pair "$bold" "$title" "$hue" "$done_n of $n"
	i=0
	while [ "$i" -lt "$n" ]; do
		mark=· hue=$muted style=$bright value=${row_values[i]} name=${row_names[i]}
		case "${marks[i]:-}:$phase" in
			now:fail) mark=× hue=$red value=stopped ;;
			now:*) mark=› hue=$accent style=$bold value="$((SECONDS - since))s" ;;
			done:*) mark=✓ hue=$good ;;
			failed:*) mark=× hue=$red value='not all added' ;;
		esac
		[ $((${#name} + ${#value} + 5)) -le "$inner" ] || name=${name:0:$((inner - ${#value} - 6))}…
		put "$hue" "$mark  "
		put "$style" "$name"
		pad $((inner - used - ${#value}))
		case "$mark" in › | ×) put "$hue" "$value" ;; *) put "$muted" "$value" ;; esac
		endl
		i=$((i + 1))
	done
	endl
	sheet[${#sheet[@]}]="$indent  $base $muted${fold// /┄} $reset  "
	stub_at=${#sheet[@]}
	i=0
	while [ "$i" -lt "${#stub[@]}" ]; do put "${tones[i]}" "${stub[i]:0:inner}"; art "$i"; endl; i=$((i + 1)); done
	sheet[${#sheet[@]}]="$indent$edge${teeth// /▜▛}$reset"
}
# The sheet as things are now: only lines that changed are written again, so ticks stay still and nothing flashes.
# A resized window has moved what was drawn: a new sheet goes below. 1: it doesn't fit (any more).
draw() {
	local i=0 out= h=${#was[@]} r=$rows c=$cols
	measure || return 1
	compose
	[ $((${#sheet[@]} + 1)) -le "$rows" ] || return 1
	if $drawn && [ "$r:$c" != "$rows:$cols" ]; then out=$'\r\033[J\n' drawn=false; fi
	if ! $drawn; then
		out="$out"$'\n'
		while [ "$i" -lt "${#sheet[@]}" ]; do out="$out${sheet[i]}"$'\n'; i=$((i + 1)); done
	elif [ "$h" = "${#sheet[@]}" ]; then
		while [ "$i" -lt "$h" ]; do
			[ "${sheet[i]}" = "${was[i]}" ] || out="$out"$'\033['$((h - i))A$'\r'"${sheet[i]}"$'\r\033['$((h - i))B
			i=$((i + 1))
		done
	else
		out=$'\033['"$h"A$'\r\033[J'
		while [ "$i" -lt "${#sheet[@]}" ]; do out="$out${sheet[i]}"$'\n'; i=$((i + 1)); done
	fi
	printf '\033[?25l%s' "$out" || return 1
	drawn=true was=("${sheet[@]}")
}
# The list as the receipt, the question on it; the answer is typed after the question. 1: no sheet for it.
sheet_ask() {
	phase=ask stub=() tones=()
	say_stub '' ''
	[ -z "$add_needed$add_helpers" ] || [ "$(id -u)" = 0 ] || stub_say "$muted" 'Adding programs asks for your administrator password once.'
	say_stub "$bold" 'Install Sova? [Y/n] '
	say_stub '' ''
	draw 2>/dev/null || return 1
	keys_drop
	printf '\0337\033[%dA\r\033[%dC%s\033[?25h' $((${#sheet[@]} - stub_at - ${#stub[@]} + 2)) $((margin + 23)) "$base$accent$bold"
	stty echo <"$tty" 2>/dev/null || true
	read -r answer <"$tty" || answer=__none
	keys_off
	printf '\0338%s' "$reset"
	phase=work
}
# sudo asks in its own words. Right after the yes, nothing has scrolled and the cursor rests under the question's
# sheet: that sheet is cleared and sudo asks where it stood. Without one (--yes, a resized window), the sheet says it
# asks and sudo asks under it. However many lines sudo says (a lecture, a retry), the screen may have scrolled: the
# next sheet is drawn anew below them, never over where the old one was.
sheet_password() {
	local r=$rows c=$cols
	[ "$look" = sheet ] || return 0
	if $drawn && measure && [ "$r:$c" = "$rows:$cols" ]; then
		printf '\033[%dA\r\033[J' "${#was[@]}"
	else
		rows=$r cols=$c       # so draw sees a resize
		stub_work 'Asking for your administrator password'
		draw_now
	fi
	printf '%s\033[?25h' "$reset"
}
after_password() { [ "$look" = sheet ] || return 0; drawn=false; keys_off; }
# The end: the last sheet, then what is worth copying under it.
sheet_done() {
	phase=done stub=() tones=()
	say_stub '' ''
	if $running; then
		say_stub "$bold" 'Sova is running'
		say_stub "$muted" 'Open in your browser:'
		say_stub "$accent$bold"$'\033[4m' "http://127.0.0.1:$port"
	else
		say_stub "$bold" 'Sova is installed'
		say_stub "$muted" 'Start it with:'
		say_stub "$bright" "$(tilde "$launcher")"
	fi
	say_stub '' ''
	icon_pick
	draw_now
	show_picture 2>/dev/null || true
	sheet_leave
}
sheet_fail() {
	phase=fail stub=() tones=()
	say_stub '' ''
	stub_say "$red$bold" "$(printf '%s' "${fail_line:0:1}" | tr '[:lower:]' '[:upper:]')${fail_line:1}"
	say_stub '' ''
	say_stub "$muted" "Log  $(tilde "$log_file")"
	say_stub '' ''
	if draw 2>/dev/null; then sheet_leave; else give_up; printf 'sova install: %s\n' "$fail_line"; fi
	case "$fail_code" in 1 | 3) printf '\nRun it again:\n%s\n' "$(again)" ;; esac
}
sheet_leave() {
	[ "$look" = sheet ] || return 0
	look=plain
	printf '%s\033[?25h' "$reset"
	exec 2>&4 4>&-
	keys_back
}
# again: the command that runs this again, with the switches it was given.
again() { printf 'curl -fsSL https://raw.githubusercontent.com/Naomarik/sova/stable/scripts/install.sh | bash%s' "${given:+ -s --$given}"; }
staging= backup= made_dirs=          # the build's staging, the install moved aside, directories this run created
cleanup() {
	local status=$? d
	trap '' INT TERM HUP
	[ -z "$staging" ] || rm -rf "$staging"
	# A failure leaves no directory behind that this run created (rmdir: only while empty).
	if [ "$status" -ne 0 ] && [ -n "$made_dirs" ]; then
		while IFS= read -r d; do
			[ -z "$d" ] || rmdir "$d" 2>/dev/null || true
		done <<DIRS
$made_dirs
DIRS
	fi
	# A failure after the old install moved aside: put it back before leaving.
	if [ -n "$backup" ] && [ -d "$backup" ] && [ ! -e "$dir" ]; then
		mv "$backup" "$dir"
		say "restored the previous install at $dir"
	fi
	[ "$status" = 0 ] || [ -n "$fail_line" ] || fail_line="a step failed unexpectedly (code $status)"
	if [ "$look" = sheet ]; then
		[ "$status" = 0 ] && sheet_leave || sheet_fail
	elif [ -n "$fail_line" ]; then
		printf 'sova install: %s\n' "$fail_line" >&2
	fi
}
trap cleanup EXIT

given=
for a in "$@"; do given="$given $(printf '%q' "$a")"; done
yes_mode=false no_input=false plain=false sys_answer=ask extras=ask claude=ask start=ask open=ask
while [ $# -gt 0 ]; do
	case "$1" in
		--dir) [ $# -ge 2 ] || bad "--dir needs a path"; dir=$2; shift 2 ;;
		--bin) [ $# -ge 2 ] || bad "--bin needs a path"; bindir=$2; shift 2 ;;
		--port) [ $# -ge 2 ] || bad "--port needs a number"; port=$2; shift 2 ;;
		--yes) yes_mode=true; shift ;;
		--no-input) no_input=true; shift ;;
		--system-packages) sys_answer=yes; shift ;;
		--no-system-packages) sys_answer=no; shift ;;
		--extras)
			case "${2:-}" in everyday | none) extras=$2 ;; *) bad "--extras takes everyday or none" ;; esac
			shift 2 ;;
		--claude) claude=yes; shift ;;
		--no-claude) claude=no; shift ;;
		--start) start=yes; shift ;;
		--no-start) start=no; shift ;;
		--open) open=yes; shift ;;
		--no-open) open=no; shift ;;
		--plain) plain=true; shift ;;
		--service) service=yes; shift ;;
		--no-service) service=no; shift ;;
		--no-extensions) extensions=false; shift ;;
		--no-app-entry) app_entry=false; shift ;;
		--reinstall) reinstall=true; shift ;;
		-h|--help)
			say "usage: install.sh [--yes] [--no-input] [--system-packages | --no-system-packages]"
			say "                  [--extras everyday|none] [--service | --no-service] [--port <n>]"
			say "                  [--dir <install dir>] [--bin <launcher dir>] [--no-extensions]"
			say "                  [--claude | --no-claude] [--start | --no-start] [--open | --no-open]"
			say "                  [--no-app-entry] [--reinstall] [--plain]"
			say "installs Sova into ${dir} and a launcher into ${bindir}/sova"
			exit 0 ;;
		*) bad "unknown argument: $1 (try --help)" ;;
	esac
done
case "$port" in '' | *[!0-9]*) bad "--port needs a number, got '$port'" ;; esac

# An upgrade from Settings (SOVA_KEEP_PREVIOUS), or a run handed /dev/null for a terminal, installs as it
# always has: it asks nothing, uses no administrator rights, adds no program and starts nothing beyond the
# service it restarts. Anyone else at a terminal is shown one list and asked one yes.
as_today=false
{ [ -n "$keep_previous" ] || [ "$tty" = /dev/null ]; } && as_today=true
interactive=false
! $as_today && ! $no_input && has_terminal && interactive=true

# ---- what this computer has. Nothing below this block writes anything. ----

os=$(uname -s)
# What Sova needs to install (git; curl, tar, and unzip or python3 for Bun's and pnpm's downloads), and the
# everyday helpers its chats use: the safety sandbox (bwrap, socat), PDFs, YouTube transcripts, GitHub.
need_missing= helpers_missing=
for cmd in git curl tar; do has "$cmd" || need_missing="$need_missing $cmd"; done
has unzip || has python3 || need_missing="$need_missing unzip"
helpers="pdftotext yt-dlp gh"
[ "$os" != Linux ] || helpers="bwrap socat $helpers"
for cmd in $helpers; do has "$cmd" || helpers_missing="$helpers_missing $cmd"; done
# The package manager, by /etc/os-release's ID, then its ID_LIKE: only the systems checked here.
manager=
if [ "$os" = Linux ] && [ -r /etc/os-release ]; then
	for id in $(. /etc/os-release 2>/dev/null; printf '%s %s' "${ID:-}" "${ID_LIKE:-}"); do
		case "$id" in arch) manager=pacman ;; debian | ubuntu) manager=apt-get ;; fedora) manager=dnf ;; *) continue ;; esac
		has "$manager" || manager=
		break
	done
fi
# package <program>: the package that brings it. named <programs>: what a person calls them.
package() {
	case "$manager:$1" in
		*:bwrap) printf bubblewrap ;;
		apt-get:pdftotext | dnf:pdftotext) printf poppler-utils ;;
		*:pdftotext) printf poppler ;;
		pacman:gh) printf github-cli ;;
		*) printf '%s' "$1" ;;
	esac
}
packages() { local p out=; for p in "$@"; do out="$out $(package "$p")"; done; printf '%s' "${out# }"; }
named() {
	local p out=
	for p in "$@"; do
		case "$p" in
			git) p=Git ;;
			socat) case " $* " in *" bwrap "*) continue ;; esac; p='safety sandbox' ;;
			bwrap) p='safety sandbox' ;;
			pdftotext) p='PDF reader' ;;
			yt-dlp) p='YouTube transcripts' ;;
			gh) p="GitHub's tool" ;;
		esac
		out="$out, $p"
	done
	printf '%s' "${out#, }"
}
if $as_today; then
	[ -z "$need_missing" ] ||
		die "not installed: $(named $need_missing). Install $(packages $need_missing), then run this again; nothing was changed"
fi

case "$dir" in /*) ;; *) dir=$PWD/$dir ;; esac
case "$bindir" in /*) ;; *) bindir=$PWD/$bindir ;; esac
if [ -n "$keep_previous" ]; then
	case "$keep_previous" in /*) ;; *) keep_previous=$PWD/$keep_previous ;; esac
	{ [ -e "$keep_previous" ] || [ -L "$keep_previous" ]; } &&
		die "SOVA_KEEP_PREVIOUS: $keep_previous already exists; nothing was changed"
fi
launcher=$bindir/sova

# pi's agent directory, resolved as pi resolves it: $PI_CODING_AGENT_DIR (a leading ~ expanded),
# else ~/.pi/agent.
agent=${PI_CODING_AGENT_DIR:-}
case "$agent" in
	'') agent=$HOME/.pi/agent ;;
	"~") agent=$HOME ;;
	"~/"*) agent=$HOME/${agent#"~/"} ;;
esac

# An existing install directory is only ours to replace if it is a clone of this repository with
# nothing uncommitted. Untracked files are ignored on purpose: dist/ and node_modules/ are
# git-ignored and always present after an install.
update=false
if [ -e "$dir" ]; then
	[ -d "$dir" ] || die "$dir exists and is not a directory. Move it, or pass --dir <path>."
	git -C "$dir" rev-parse --git-dir >/dev/null 2>&1 ||
		die "$dir exists and is not a git clone. Move it, or pass --dir <path>."
	origin=$(git -C "$dir" remote get-url origin 2>/dev/null || true)
	case "$origin" in
		*[Ss]ova*) ;;
		*) die "$dir is a clone of '${origin:-no origin}', not Sova. Move it, or pass --dir <path>." ;;
	esac
	update=true
fi

# An existing launcher is only ours to replace if we wrote it.
if [ -e "$launcher" ] || [ -L "$launcher" ]; then
	if [ ! -f "$launcher" ] || ! head -n 5 "$launcher" 2>/dev/null | grep -qF "$marker"; then
		die "$launcher exists and was not written by this script. Move it, or pass --bin <path>."
	fi
fi

# The app-launcher entry: a .desktop file and its icon on Linux, an app bundle on macOS. Only
# ours is replaced: a .desktop file or an Info.plist with our marker (and the icon beside our own
# .desktop file).
os=$(uname -s)
entry_kind=none
if $app_entry; then
	case "$os" in
		Linux)
			entry_kind=desktop
			xdg_data=${XDG_DATA_HOME:-$HOME/.local/share}
			entry_file=$xdg_data/applications/sova.desktop
			entry_icon=$xdg_data/icons/hicolor/512x512/apps/sova.png
			entry_ours=false
			if [ -e "$entry_file" ] || [ -L "$entry_file" ]; then
				if [ -f "$entry_file" ] && [ ! -L "$entry_file" ] && grep -qxF "$entry_marker" "$entry_file" 2>/dev/null; then
					entry_ours=true
				else
					die "$entry_file exists and was not written by this script. Move it, or pass --no-app-entry."
				fi
			fi
			if ! $entry_ours && { [ -e "$entry_icon" ] || [ -L "$entry_icon" ]; }; then
				die "$entry_icon exists and was not written by this script. Move it, or pass --no-app-entry."
			fi ;;
		Darwin)
			entry_kind=bundle
			entry_file=$HOME/Applications/Sova.app
			if [ -e "$entry_file" ] || [ -L "$entry_file" ]; then
				if [ -L "$entry_file" ] || [ ! -f "$entry_file/Contents/Info.plist" ] ||
					! grep -qF "<!-- $entry_marker" "$entry_file/Contents/Info.plist" 2>/dev/null; then
					die "$entry_file exists and was not written by this script. Move it, or pass --no-app-entry."
				fi
			fi ;;
	esac
fi

# The login service: launchd on macOS, a systemd user unit on Linux.
service_kind=none
case "$os" in
	Darwin)
		service_kind=launchd
		service_file=$HOME/Library/LaunchAgents/$label.plist ;;
	Linux)
		if command -v systemctl >/dev/null 2>&1; then
			service_kind=systemd
			service_file=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/sova.service
		fi ;;
esac
service_ours=false
if [ "$service_kind" != none ] && { [ -e "$service_file" ] || [ -L "$service_file" ]; }; then
	if [ -f "$service_file" ] && [ ! -L "$service_file" ] && grep -qF "$service_marker" "$service_file" 2>/dev/null; then
		service_ours=true
	fi
fi
if [ "$service" = ask ]; then
	if $service_ours; then
		service=yes        # installed by this script before: keep it, and keep it current
	elif [ "$service_kind" = none ]; then
		service=no
	elif { $interactive || $yes_mode; } && ! $as_today && { [ "$service_kind" = launchd ] || systemctl --user show-environment >/dev/null 2>&1; }; then
		service=yes        # on the list, under the one yes; a systemd with no user manager runs none
	else
		service=no
	fi
fi
if [ "$service" = yes ]; then
	[ "$service_kind" != none ] ||
		die "--service: this machine has neither launchd nor systemctl; run the launcher yourself (pass --no-service)."
	if { [ -e "$service_file" ] || [ -L "$service_file" ]; } && ! $service_ours; then
		die "$service_file exists and was not written by this script. Move it, or pass --no-service."
	fi
fi

# The commit the ref names, asked of the source before anything is written: a tag (its commit) or
# a branch. A name that is neither must look like a commit, checked once cloned; anything else
# stops here, so the default branch is never installed in a ref's place. Then whether to rebuild.
# Asked before the list when git is here, else once the list has added it.
rebuild=true
pick_commit() {
local sha name bad_ref head_now same bun_pin bun_have changes remote_refs
remote_refs=$(git ls-remote "$repo" "refs/tags/$ref^{}" "refs/tags/$ref" "refs/heads/$ref" 2>/dev/null) ||
	die "could not read the tags and branches of $repo (git ls-remote failed); nothing was changed"
want=
while read -r sha name; do
	case "$name" in *'^{}') want=$sha; break ;; esac
	[ -n "$want" ] || want=$sha
done <<EOF
$remote_refs
EOF
if [ -z "$want" ]; then
	case "$ref" in
		*[!0-9a-f]* | '') bad_ref=true ;;
		???????*) bad_ref=false ;;           # a commit, or not: the clone says
		*) bad_ref=true ;;
	esac
	! $bad_ref ||
		die "'$ref' is not a tag or a branch of $repo; nothing was changed. Pass SOVA_REF=<tag, branch or commit>."
fi

# An install already at that commit, with its dependencies and build in place, is not rebuilt.
if $update && ! $reinstall; then
	head_now=$(git -C "$dir" rev-parse HEAD 2>/dev/null || true)
	same=false
	if [ -n "$want" ]; then
		[ "$want" = "$head_now" ] && same=true
	else
		case "$ref" in
			*[!0-9a-f]*) ;;
			???????*) case "$head_now" in "$ref"*) same=true ;; esac ;;
		esac
	fi
	# ... and with the Bun its mise.toml pins in place.
	bun_pin=$(sed -n 's/^[[:space:]]*bun[[:space:]]*=[[:space:]]*"\([^"]*\)".*/\1/p' "$dir/mise.toml" 2>/dev/null | head -n 1)
	bun_have=$("$dir/.bun/bin/bun" --version 2>/dev/null || true)
	if $same && [ -f "$dir/dist/index.html" ] && [ -x "$dir/node_modules/.bin/tsx" ] &&
		[ -n "$bun_pin" ] && [ "$bun_have" = "$bun_pin" ]; then
		rebuild=false
	fi
fi
if $rebuild && $update; then
	changes=$(git -C "$dir" status --porcelain --untracked-files=no 2>/dev/null || true)
	[ -z "$changes" ] ||
		die "$dir has uncommitted changes. Commit, stash or move them, then run this again."
fi
}
picked=false
if has git; then pick_commit; picked=true; fi

# ---- the one list, and the one yes ----

# What this run adds, a row each: <id> <what> <where or why>. The yes at a terminal answers all of it.
row_ids=() row_names=() row_values=()
row() { row_ids+=("$1"); row_names+=("$2"); row_values+=("$3"); }
notes=                 # lines worth knowing at the end
note() { notes="$notes$1
"; }
add_needed= add_helpers=
if ! $as_today; then
	if [ -n "$need_missing" ]; then
		if [ -z "$manager" ]; then
			hint="with your system's package manager"
			[ "$os" != Darwin ] || hint="with Apple's command line tools (xcode-select --install)"
			die "Sova needs $(named $need_missing) to install: add $(packages $need_missing) $hint, then run this again; nothing was changed"
		fi
		[ "$sys_answer" != no ] ||
			die "Sova needs $(named $need_missing), and --no-system-packages says not to add them. Install $(packages $need_missing), then run this again; nothing was changed"
		add_needed=$need_missing
	fi
	if [ -n "$helpers_missing" ]; then
		if [ -n "$manager" ] && [ "$sys_answer" != no ] && [ "$extras" != none ] && { [ "$extras" = everyday ] || $yes_mode || $interactive; }; then
			add_helpers=$helpers_missing
		else
			hint="install $(packages $helpers_missing) yourself"
			[ -z "$manager" ] || [ "$extras" = none ] || hint="run this again with --extras everyday, or $hint"
			note "Not added: $(named $helpers_missing), which chats use; $hint."
		fi
	fi
	if [ -n "$add_needed$add_helpers" ] && [ "$(id -u)" != 0 ] && ! has sudo; then
		[ -z "$add_needed" ] ||
			die "Sova needs $(named $add_needed), and there is no sudo to add them with. As root: $manager install $(packages $add_needed); then run this again; nothing was changed"
		note "Not added: $(named $add_helpers), which chats use: there is no sudo. As root: $manager install $(packages $add_helpers)."
		add_helpers=
	fi
	# Nobody here to say yes: what Sova needs is added only when a switch says so.
	if [ -n "$add_needed" ] && ! $interactive && ! $yes_mode && [ "$sys_answer" != yes ]; then
		needs "Sova needs $(named $add_needed) to install; run again with --yes (or --system-packages) to add $(packages $add_needed) with $manager, or add it yourself first; nothing was changed"
	fi
	[ -z "$add_needed" ] || row system "$(named $add_needed)" 'System programs'
	[ -z "$add_helpers" ] || row helpers "$(named $add_helpers)" 'Everyday helpers'
fi
if $rebuild; then
	row sova 'Sova and its own Bun' "$(tilde "$dir")"
	row packages 'App packages' 'Its own pnpm'
	row build 'Web interface' 'Local build'
fi
if $app_entry; then row launcher 'sova command and app shortcut' "$(tilde "$launcher")"; else row launcher 'sova command' "$(tilde "$launcher")"; fi
! $extensions || row extensions 'pi extension links' "$(tilde "$agent/extensions")"
[ "$service" != yes ] || row service 'Starts at login' "$service_kind"
# Claude Code, from Anthropic's own installer, when none is here: on the list at a terminal, else only on --claude.
claude_here() { has claude || [ -x "$HOME/.local/bin/claude" ]; }
want_claude=false
if ! $as_today && ! claude_here; then
	case "$claude" in
		yes) want_claude=true ;;
		ask)
			if $interactive || $yes_mode; then want_claude=true
			else note "Claude Code isn't installed: run this again with --claude, or see https://claude.com/claude-code"; fi ;;
	esac
fi
! $want_claude || row claude 'Claude Code' 'From Anthropic'
# Start it and wait until it answers, then open it: at a terminal or with --yes; never in an upgrade, which
# restarts only its service and waits for the answer itself.
if $as_today; then start=no open=no; fi
[ "$start" != ask ] || { start=no; ! $interactive && ! $yes_mode || start=yes; }
[ "$open" != ask ] || { open=no; ! $interactive && ! $yes_mode || open=yes; }
[ "$start" = yes ] || open=no
[ "$start" != yes ] || row start 'Local server' "Port $port"

sheet_start
answer=
if $interactive && ! $yes_mode && ! { [ "$look" = sheet ] && sheet_ask 2>/dev/null; }; then
	give_up
	{
		printf '\nSova installs into %s. This run adds:\n' "$(tilde "$dir")"
		i=0
		while [ "$i" -lt "${#row_ids[@]}" ]; do printf '  + %s (%s)\n' "${row_names[i]}" "${row_values[i]}"; i=$((i + 1)); done
		[ -z "$add_needed$add_helpers" ] || [ "$(id -u)" = 0 ] || printf 'Adding programs asks for your administrator password once.\n'
		printf 'Install Sova? [Y/n] '
	} >>"$tty"
	read -r answer <"$tty" || answer=__none
fi
[ "$answer" != __none ] || needs "the question had no answer; nothing was changed"
case "$answer" in '' | [Yy] | [Yy][Ee][Ss]) ;; *) give_up; say "Nothing was changed."; exit 0 ;; esac
phase=work

# ---- steps: each in a process group of its own, with no keyboard ----

# run_step <command...>: its output to the log when there is one, else to stdout (an upgrade from Settings reads
# it there); its exit status in step_rc. A stop (Ctrl-C, or TERM from Settings' time limit) ends the whole group.
step_pid= step_rc=0 promoted=false
run_step() {
	step_rc=0
	set -m
	if [ -n "$step_log" ]; then ( "$@" ) >>"$step_log" 2>&1 </dev/null 4>&- & else ( "$@" ) </dev/null 4>&- & fi
	step_pid=$!
	set +m
	while kill -0 "$step_pid" 2>/dev/null; do tick; sleep 0.2; done
	wait "$step_pid" || step_rc=$?
	step_pid=
}
quiet() { "$@" >/dev/null; }
stop_step() {
	local pid=$step_pid n=0
	step_pid=
	[ -n "$pid" ] || return 0
	kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
	while kill -0 "$pid" 2>/dev/null && [ "$n" -lt 50 ]; do sleep 0.2; n=$((n + 1)); done
	kill -KILL -- "-$pid" 2>/dev/null || true
}
stopped() {
	trap '' INT TERM HUP
	stop_step
	if $promoted; then fail 130 stopped; else fail 130 "stopped; nothing was changed"; fi
}
trap stopped INT TERM HUP

# ---- system programs: one password, then the package manager, asking nothing ----

as_root() { if [ "$(id -u)" = 0 ]; then "$@"; else sudo -n "$@"; fi; }
install_packages() {
	case "$manager" in
		pacman) as_root pacman -S --needed --noconfirm "$@" ;;
		apt-get) as_root env DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends "$@" ;;
		dnf) as_root dnf install -y -q "$@" ;;
	esac
}
if [ -n "$add_needed$add_helpers" ]; then
	if [ "$(id -u)" != 0 ]; then
		if $interactive; then
			if ! sudo -n true 2>/dev/null </dev/null; then        # rights already given: nothing to ask
				sheet_password
				sudo_rc=0
				sudo -p '[sudo] password for %u: ' -v <"$tty" || sudo_rc=$?
				after_password
				[ "$sudo_rc" = 0 ] ||
					needs "sudo gave no administrator rights to add $(named $add_needed $add_helpers); nothing was changed"
			fi
		elif ! sudo -n true 2>/dev/null </dev/null; then
			[ -z "$add_needed" ] ||
				needs "adding $(named $add_needed) needs administrator rights, and sudo wants a password with nobody here to type it; run this at a terminal, or install $(packages $add_needed) first; nothing was changed"
			note "Not added: $(named $add_helpers): sudo wants a password. Add them with: sudo $manager install $(packages $add_helpers)"
			add_helpers=
		fi
	fi
	item system now
	item helpers now
	step "adding system programs with $manager: $(packages $add_needed $add_helpers)" "Adding system programs"
	if [ "$manager" = apt-get ] && [ -n "$add_needed$add_helpers" ]; then
		run_step as_root env DEBIAN_FRONTEND=noninteractive apt-get update -q
		[ "$step_rc" = 0 ] || die "apt-get update failed; nothing was changed"
	fi
	if [ -n "$add_needed" ]; then
		run_step install_packages $(packages $add_needed)
		[ "$step_rc" = 0 ] || die "$manager couldn't install $(packages $add_needed); nothing was changed"
		hash -r
		gone=
		for cmd in $add_needed; do has "$cmd" || gone="$gone $cmd"; done
		[ -z "$gone" ] || die "$(named $gone) still missing after $manager ran; nothing was changed"
		item system done
	fi
	if [ -n "$add_helpers" ]; then
		run_step install_packages $(packages $add_helpers)
		if [ "$step_rc" != 0 ]; then         # one the system doesn't offer: the others, one by one
			for cmd in $add_helpers; do run_step install_packages "$(package "$cmd")"; done
		fi
		hash -r
		gone=
		for cmd in $add_helpers; do has "$cmd" || gone="$gone $cmd"; done
		if [ -z "$gone" ]; then item helpers done; else
			item helpers failed
			note "Couldn't add $(named $gone) ($(packages $gone)) with $manager."
		fi
	fi
fi
$picked || pick_commit

# ---- build in staging ----

if $rebuild; then
	parent=$(dirname "$dir")
	d=$parent
	while [ ! -e "$d" ]; do
		made_dirs=${made_dirs:+$made_dirs
}$d
		d=$(dirname "$d")
	done
	mkdir -p "$parent"        # the launcher's directory waits for a successful build
	staging=$(mktemp -d "$parent/.sova-staging.XXXXXX")   # beside the target, so promoting is a rename
	step "staging in $staging" "Getting Sova"
	item sova now

	# Every program below runs on the user's own tools: mise neither refuses these folders' mise.toml
	# nor downloads what it pins. Physical paths, because mise may match on the canonical path. Set
	# as plain assignments first, so a failed cd stops here (set -e) rather than export a wrong path.
	staging_real=$(cd -P "$staging" && pwd -P)
	parent_real=$(cd -P "$parent" && pwd -P)
	export MISE_IGNORED_CONFIG_PATHS="${MISE_IGNORED_CONFIG_PATHS:+$MISE_IGNORED_CONFIG_PATHS:}$staging_real:$parent_real/$(basename "$dir")"

	step "cloning $repo at $ref" "Downloading Sova"
	clone() {
		export GIT_TERMINAL_PROMPT=0      # no keyboard here: a source that wants a login fails instead of waiting
		git clone --quiet --depth 1 --branch "$ref" "$repo" "$staging/sova" 2>/dev/null ||
			git clone --quiet "$repo" "$staging/sova"
	}
	run_step clone
	[ "$step_rc" = 0 ] || die "could not clone $repo; nothing was changed"
	git -C "$staging/sova" -c advice.detachedHead=false checkout --quiet "$ref" 2>/dev/null ||
		die "'$ref' is not a tag, a branch or a commit of $repo; nothing was changed. Pass SOVA_REF=<tag, branch or commit>."

	# Sova builds itself with its own pnpm on its own Bun; a version older than that can't be built here.
	[ -f "$staging/sova/scripts/own-pnpm.sh" ] && [ -f "$staging/sova/scripts/fetch-pnpm.sh" ] ||
		die "'$ref' is older than this installer and can't be built by it; install it with its own scripts/install.sh; nothing was changed"

	# The pinned Bun and pnpm: the previous install's when still the pinned ones (copied, never
	# moved: the previous install stays whole), else downloaded.
	if [ -x "$dir/.bun/bin/bun" ]; then
		mkdir -p "$staging/sova/.bun/bin"
		cp -p "$dir/.bun/bin/bun" "$staging/sova/.bun/bin/bun"
	fi
	if [ -x "$dir/.pnpm/pnpm" ]; then
		mkdir -p "$staging/sova/.pnpm"
		cp -p "$dir/.pnpm/pnpm" "$staging/sova/.pnpm/pnpm"
	fi
	step "" "Downloading Bun"
	run_step quiet sh "$staging/sova/scripts/fetch-bun.sh" "$staging/sova/.bun"
	[ "$step_rc" = 0 ] || die "could not install Bun; nothing was changed"
	item sova done
	item packages now
	step "" "Downloading pnpm"
	run_step quiet sh "$staging/sova/scripts/fetch-pnpm.sh" "$staging/sova/.pnpm"
	[ "$step_rc" = 0 ] || die "could not install pnpm; nothing was changed"

	step "installing dependencies (including dev dependencies: tsx runs the server on Node, sova --node)" "Installing app packages"
	run_step sh "$staging/sova/scripts/own-pnpm.sh" install --frozen-lockfile --prod=false
	[ "$step_rc" = 0 ] || die "pnpm install failed; nothing was changed"
	item packages done

	item build now
	step "building" "Building the web interface"
	run_step sh "$staging/sova/scripts/own-pnpm.sh" run build:install
	[ "$step_rc" = 0 ] || die "the build failed; nothing was changed"
	item build done

	# ---- promote ----

	if $update; then
		backup=$dir.sova-previous.$$
		mv "$dir" "$backup"
	fi
	mv "$staging/sova" "$dir"
	if [ -n "$backup" ]; then
		if [ -n "$keep_previous" ]; then
			mv "$backup" "$keep_previous"
			say "kept the previous install at $keep_previous"
		else
			rm -rf "$backup"
		fi
		backup=
	fi
else
	mkdir -p "$bindir"
fi
commit=$(git -C "$dir" rev-parse --short HEAD)
promoted=true

# Its installer is downloaded to a file and run with no keyboard; a failure is a line at the end, never the install's.
get_claude() {
	local f rc=0
	f=$(mktemp "${TMPDIR:-/tmp}/claude-install.XXXXXX") || return 1
	curl -fsSL --retry 2 --connect-timeout 20 --max-time 120 -o "$f" https://claude.ai/install.sh && bash "$f" </dev/null || rc=1
	rm -f "$f"
	return "$rc"
}
if $want_claude; then
	item claude now
	step "installing Claude Code (https://claude.ai/install.sh)" "Installing Claude Code"
	run_step get_claude
	if [ "$step_rc" = 0 ] && claude_here; then item claude done; else
		item claude failed
		note "Claude Code didn't install. Anthropic's installer can be run by hand: curl -fsSL https://claude.ai/install.sh | bash"
	fi
fi

# write_file <path> <mode>: stdin becomes <path>, only when it differs, so an unchanged file and
# its directory are not touched at all. Sets `wrote`.
wrote=false
write_file() {
	local path=$1 mode=$2 new
	new=$(cat; printf x)                 # the x keeps trailing newlines through $( )
	new=${new%x}
	if [ -f "$path" ] && [ ! -L "$path" ] && [ "$(cat "$path"; printf x)" = "${new}x" ]; then
		wrote=false
		return 0
	fi
	mkdir -p "$(dirname "$path")"
	printf '%s' "$new" > "$path.new.$$"
	chmod "$mode" "$path.new.$$"
	mv "$path.new.$$" "$path"
	wrote=true
}

# launchd and systemd start services without the login shell's PATH, and neither does a desktop
# start `sova app` with one: give them the directories the tools were found in, then the usual ones.
service_path=
add_path() {
	[ -n "$1" ] || return 0
	case ":$service_path:" in *":$1:"*) return 0 ;; esac
	service_path=${service_path:+$service_path:}$1
}
for cmd in node git pnpm claude; do
	found=$(command -v "$cmd" 2>/dev/null || true)
	case "$found" in /*) add_path "$(dirname "$found")" ;; esac
done
add_path "$HOME/.local/bin"
mise_shims=${MISE_DATA_DIR:-$HOME/.local/share/mise}/shims
[ -d "$mise_shims" ] && add_path "$mise_shims"
for d in /opt/homebrew/bin /usr/local/bin /usr/bin /bin /usr/sbin /sbin; do add_path "$d"; done

item launcher now
step "" "Adding the sova command and app shortcut"
# The launcher: the install's paths and port first, then a body that takes them as they are.
{
cat <<LAUNCHER
#!/usr/bin/env bash
$marker
# Runs the built Sova server from its install directory, on the Bun in its .bun/ (SOVA_BUN names
# another), on PORT, else the port it was installed with. HOST is read by the server.
#   sova --node  run the server on Node instead (SOVA_RUNTIME=node does the same)
#   sova token   print this install's access token (the server mints it at its first start)
#   sova app     open the app, unlocked by the token in the URL's fragment, in a bare window of a
#                Chromium-family browser with a profile of its own (a tab of the default browser
#                when there is none), starting the server first when nothing answers on the port.
#                What the app-launcher entry runs. \`sova app --print-browser\` names the browser.
#                On macOS it opens Sova's installed app instead when there is one (scripts/mac-app.ts).
#   sova app --install   macOS: install Sova as an app of its own in that browser's Sova profile,
#                even when the install passed --no-app-entry (which only stops it happening unasked)
#   sova open    the same as sova app
set -euo pipefail
dir=$(printf '%q' "$dir")
self=$(printf '%q' "$launcher")
install_port=$port
app_auto=$app_entry
tool_path=$(printf '%q' "$service_path")
agent=\${PI_CODING_AGENT_DIR:-$(printf '%q' "$agent")}
LAUNCHER
cat <<'LAUNCHER'
case "$agent" in "~") agent=$HOME ;; "~/"*) agent=$HOME/${agent#"~/"} ;; esac
port=${PORT:-$install_port}
os=$(uname)
token() {
	local f="$agent/sova/auth-token"
	[ -r "$f" ] || { echo "sova: no token at $f yet; start sova once and it mints one" >&2; exit 1; }
	cat "$f"
}
healthy() {            # the server answers its health check on the port
	if command -v curl >/dev/null 2>&1; then
		curl -fsS -m 2 -o /dev/null "http://127.0.0.1:$port/api/health" 2>/dev/null
	else
		( exec 3<>"/dev/tcp/127.0.0.1/$port" &&
			printf 'GET /api/health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n' >&3 &&
			head -n 1 <&3 | grep -q ' 200' ) 2>/dev/null
	fi
}
notify() {             # on stderr, and as a desktop notification where there is one
	echo "sova: $1" >&2
	if [ "$os" = Darwin ]; then
		command -v osascript >/dev/null 2>&1 &&
			osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Sova"' -e 'end run' "$1" >/dev/null 2>&1 || true
	else
		command -v notify-send >/dev/null 2>&1 && notify-send -a Sova Sova "$1" >/dev/null 2>&1 || true
	fi
}
start_server() {       # through the installer's login service when there is one, else in the background
	local unit="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/sova.service"
	local plist="$HOME/Library/LaunchAgents/io.github.naomarik.sova.plist" domain
	pid=
	if [ "$port" = "$install_port" ]; then
		if [ "$os" = Darwin ] && grep -qF 'sova-service v1' "$plist" 2>/dev/null; then
			log=~/Library/Logs/sova.log
			domain=gui/$(id -u)
			launchctl kickstart "$domain/io.github.naomarik.sova" >/dev/null 2>&1 && return 0
			launchctl bootstrap "$domain" "$plist" >/dev/null 2>&1 && return 0
		elif [ "$os" = Linux ] && grep -qF 'sova-service v1' "$unit" 2>/dev/null; then
			log="journalctl --user -u sova.service"
			systemctl --user start sova.service >/dev/null 2>&1 && return 0
		fi
	fi
	mkdir -p "$agent/sova"
	log=$agent/sova/app-server.log
	echo "sova: starting the server on port $port (output: $log)" >&2
	PATH=$PATH:$tool_path nohup "$self" >"$log" 2>&1 </dev/null &
	pid=$!
}
wait_up() {            # up to SOVA_APP_WAIT (20) seconds; a background server that exits stops it
	local i=0 limit=$(( ${SOVA_APP_WAIT:-20} * 2 ))
	while [ "$i" -lt "$limit" ]; do
		healthy && return 0
		if [ -n "$pid" ] && ! kill -0 "$pid" 2>/dev/null; then
			notify "the Sova server exited before it answered on port $port; see $log"
			exit 1
		fi
		sleep 0.5
		i=$((i + 1))
	done
	healthy && return 0
	notify "Sova did not answer on port $port within ${SOVA_APP_WAIT:-20} s; see $log"
	exit 1
}
pick_browser() {       # a Chromium-family browser's executable, or nothing
	local id= d exe name want= app
	if [ "$os" = Darwin ]; then
		# The default https handler, when it is one of them.
		if command -v defaults >/dev/null 2>&1; then
			id=$(defaults read ~/Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure LSHandlers 2>/dev/null |
				awk '/\{/ { d++ }
					/LSHandlerRoleAll = / && d == 1 { v = $3; gsub(/[";]/, "", v); role = v }
					/LSHandlerURLScheme = https;/ && d == 1 { https = 1 }
					/\}/ { if (d == 1) { if (https && role != "") { print role; exit } role = ""; https = 0 } d-- }' |
				tr 'A-Z' 'a-z' || true)
		fi
		case "$id" in
			com.google.chrome) want="Google Chrome" ;;
			org.chromium.chromium) want=Chromium ;;
			com.brave.browser) want="Brave Browser" ;;
			com.microsoft.edgemac) want="Microsoft Edge" ;;
			com.vivaldi.vivaldi) want=Vivaldi ;;
			net.imput.helium) want=Helium ;;
		esac
		for name in ${want:+"$want"} "Google Chrome" Chromium "Brave Browser" "Microsoft Edge" Vivaldi Helium; do
			# SOVA_APP_SYSTEM_APPS: for a test only, so it never finds (or starts) the Mac's own apps.
			for d in "${SOVA_APP_SYSTEM_APPS:-/Applications}" "$HOME/Applications"; do
				app="$d/$name.app"
				[ -d "$app" ] || continue
				exe=$(defaults read "$app/Contents/Info" CFBundleExecutable 2>/dev/null || true)
				[ -n "$exe" ] || exe=$name
				[ -x "$app/Contents/MacOS/$exe" ] && { printf '%s\n' "$app/Contents/MacOS/$exe"; return 0; }
			done
		done
		return 1
	fi
	# The default browser, when it is one of them, run as its .desktop file says.
	id=$(xdg-settings get default-web-browser 2>/dev/null || true)
	case "$id" in
		google-chrome* | chromium* | brave* | microsoft-edge* | vivaldi* | helium*)
			for d in "${XDG_DATA_HOME:-$HOME/.local/share}/applications" "$HOME/.nix-profile/share/applications" \
				/usr/local/share/applications /usr/share/applications; do
				[ -f "$d/$id" ] || continue
				exe=$(sed -n 's/^Exec=\([^ ]*\).*/\1/p' "$d/$id" | head -n 1)
				exe=$(command -v "$exe" 2>/dev/null || true)
				[ -z "$exe" ] || { printf '%s\n' "$exe"; return 0; }
				break
			done ;;
	esac
	for name in google-chrome-stable google-chrome chromium chromium-browser brave brave-browser microsoft-edge vivaldi; do
		exe=$(command -v "$name" 2>/dev/null || true)
		[ -z "$exe" ] || { printf '%s\n' "$exe"; return 0; }
	done
	return 1
}
mac_app() {            # the install's macOS app helper, on the install's Bun
	"${SOVA_BUN:-$dir/.bun/bin/bun}" "$dir/scripts/mac-app.ts" "$@"
}
mac_profile="$HOME/Library/Application Support/sova-browser"
install_app() {        # sova app --install [--auto] [--close-running]: macOS only
	local browser started= rc
	[ "$os" = Darwin ] || { echo "sova: sova app --install is for macOS" >&2; exit 2; }
	[ -f "$dir/scripts/mac-app.ts" ] || { echo "sova: this install has no scripts/mac-app.ts" >&2; exit 1; }
	browser=$(pick_browser) || { echo "sova: no Chrome, Chromium, Brave, Edge, Vivaldi or Helium to install Sova in" >&2; exit 1; }
	mkdir -p "$mac_profile"
	chmod 700 "$mac_profile"
	# Already installed, or nothing to do this run: said, and nothing started.
	set +e
	mac_app check --browser "$browser" --profile "$mac_profile" --port "$port" "$@"
	rc=$?
	set -e
	case "$rc" in 0 | 3) exit "$rc" ;; esac
	if ! healthy; then
		start_server
		wait_up
		started=$pid       # a server started in the background for this alone stops again below
	fi
	set +e
	mac_app install --browser "$browser" --profile "$mac_profile" --port "$port" --token-file "$agent/sova/auth-token" "$@"
	rc=$?
	set -e
	[ -z "$started" ] || kill "$started" 2>/dev/null || true
	exit "$rc"
}
open_app() {
	local tok url browser profile no_install=
	if ! healthy; then
		start_server
		wait_up
	fi
	tok=$(token)
	url="http://127.0.0.1:$port/#t=$tok"
	if browser=$(pick_browser); then
		if [ "$os" = Darwin ]; then
			profile=$mac_profile
			mkdir -p "$profile"
			chmod 700 "$profile"
			# Sova's installed app when there is one (installed now if nothing was ever tried and
			# the browser is closed, unless the install opted out with --no-app-entry); else, status
			# 10 or any failure, the bare window below.
			"$app_auto" || no_install=--no-install
			if [ -f "$dir/scripts/mac-app.ts" ] &&
				mac_app open --browser "$browser" --profile "$profile" --port "$port" --url "$url" \
					--token-file "$agent/sova/auth-token" $no_install >/dev/null 2>&1 </dev/null; then
				exit 0
			fi
		else
			profile="${XDG_CONFIG_HOME:-$HOME/.config}/sova-browser"
			mkdir -p "$profile"
			# A new profile: the system title bar (bare under a tiling compositor), no first-run page.
			if [ ! -e "$profile/Default/Preferences" ]; then
				mkdir -p "$profile/Default"
				printf '{"browser":{"custom_chrome_frame":false}}\n' > "$profile/Default/Preferences"
				: > "$profile/First Run"
			fi
		fi
		chmod 700 "$profile"
		# macOS holds a program's starter responsible for its mic use, so the window's browser starts
		# through macOS's launcher and its mic permission is its own (scripts/mac-app.ts, launchApp).
		# Outside a bundle, or when open fails: the direct start.
		if [ "$os" = Darwin ]; then
			case "$browser" in
				*.app/Contents/MacOS/*)
					open -n -a "${browser%/Contents/MacOS/*}" --args --app="$url" --user-data-dir="$profile" \
						--no-first-run --no-default-browser-check >/dev/null 2>&1 </dev/null && exit 0 ;;
			esac
		fi
		nohup "$browser" --app="$url" --user-data-dir="$profile" --no-first-run --no-default-browser-check \
			>/dev/null 2>&1 </dev/null &
		exit 0
	fi
	if command -v open >/dev/null 2>&1 && [ "$os" = Darwin ]; then exec open "$url"; fi
	if command -v xdg-open >/dev/null 2>&1; then exec xdg-open "$url" >/dev/null 2>&1; fi
	echo "sova: no browser opener (open, xdg-open); paste the token from 'sova token' into the page" >&2
	exit 1
}
case "${1:-}" in
	token) token; exit 0 ;;
	app | open)
		case "${2:-}" in
			--print-browser) pick_browser; exit 0 ;;
			--install) shift 2; install_app "$@" ;;
		esac
		open_app ;;
esac
export SOVA_BUN=${SOVA_BUN:-$dir/.bun/bin/bun}
export PORT=$port
# The server finds the install it runs from through its launcher (Settings → General's updates).
export SOVA_LAUNCHER=$self
# This install runs on your own tools: a mise shim neither refuses its mise.toml nor follows the pin.
export MISE_IGNORED_CONFIG_PATHS="${MISE_IGNORED_CONFIG_PATHS:+$MISE_IGNORED_CONFIG_PATHS:}$(cd -P "$dir" && pwd -P)"
exec "$dir/scripts/start-server.sh" "$@"
LAUNCHER
} | write_file "$launcher" 755

# ---- the app-launcher entry: runs `sova app` ----

# copy_file <src> <dst>: <dst> becomes a copy of <src>, only when it differs. Sets `wrote`.
copy_file() {
	if [ -f "$2" ] && [ ! -L "$2" ] && cmp -s "$1" "$2"; then wrote=false; return 0; fi
	mkdir -p "$(dirname "$2")"
	cp "$1" "$2.new.$$"
	chmod 644 "$2.new.$$"
	mv "$2.new.$$" "$2"
	wrote=true
}
icon_src=$dir/public/icons/pwa-512.png
entry_note=
case "$entry_kind" in
	desktop)
		# Exec quoting, then the .desktop string escape: \ " ` $ escaped, % doubled, quoted.
		dq() {
			local s=$1
			s=${s//\\/\\\\}; s=${s//\"/\\\"}; s=${s//\`/\\\`}; s=${s//\$/\\\$}; s=${s//%/%%}; s=${s//\\/\\\\}
			printf '"%s"' "$s"
		}
		write_file "$entry_file" 644 <<DESKTOP
# Written by Sova's install.sh; re-running it keeps this file current.
[Desktop Entry]
Type=Application
Name=Sova
Comment=The web app for the pi coding agent, in a window of its own
Exec=$(dq "$launcher") app
Icon=sova
Terminal=false
StartupNotify=true
Categories=Development;
$entry_marker
DESKTOP
		entry_changed=$wrote
		if [ -f "$icon_src" ]; then
			copy_file "$icon_src" "$entry_icon"
			$wrote && entry_changed=true
		fi
		if $entry_changed; then
			command -v update-desktop-database >/dev/null 2>&1 &&
				{ update-desktop-database -q "$xdg_data/applications" >/dev/null 2>&1 || true; }
			command -v gtk-update-icon-cache >/dev/null 2>&1 && [ -d "$xdg_data/icons/hicolor" ] &&
				{ gtk-update-icon-cache -q -t -f "$xdg_data/icons/hicolor" >/dev/null 2>&1 || true; }
		fi
		entry_note="$entry_file" ;;
	bundle)
		xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
		write_file "$entry_file/Contents/Info.plist" 644 <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- $entry_marker: written by Sova's install.sh; re-running it keeps this bundle current. -->
<plist version="1.0">
<dict>
	<key>CFBundleName</key><string>Sova</string>
	<key>CFBundleDisplayName</key><string>Sova</string>
	<key>CFBundleIdentifier</key><string>io.github.naomarik.sova.app</string>
	<key>CFBundleExecutable</key><string>sova-app</string>
	<key>CFBundleIconFile</key><string>sova</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
	<key>CFBundleShortVersionString</key><string>1.0</string>
	<!-- The window is the browser's: no Dock icon of its own while sova app starts it. -->
	<key>LSUIElement</key><true/>
	<!-- The executable is a script: without this macOS starts it, and the browser it execs, under Rosetta. -->
	<key>LSArchitecturePriority</key><array><string>arm64</string></array>
</dict>
</plist>
PLIST
		entry_changed=$wrote
		write_file "$entry_file/Contents/MacOS/sova-app" 755 <<APP
#!/bin/bash
# Written by Sova's install.sh: opens Sova in its own window (sova app).
exec $(printf '%q' "$launcher") app
APP
		$wrote && entry_changed=true
		# The icon, built from the install's PNG when that changed (kept as Resources/sova.png).
		res=$entry_file/Contents/Resources
		if [ -f "$icon_src" ] && command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1 &&
			! { [ -f "$res/sova.icns" ] && cmp -s "$icon_src" "$res/sova.png"; }; then
			iconset=$(mktemp -d "${TMPDIR:-/tmp}/sova-icon.XXXXXX")
			mkdir "$iconset/sova.iconset"
			icon_ok=true
			for size in 16 32 128 256 512; do
				sips -z "$size" "$size" "$icon_src" --out "$iconset/sova.iconset/icon_${size}x${size}.png" >/dev/null 2>&1 || icon_ok=false
				double=$((size * 2))
				sips -z "$double" "$double" "$icon_src" --out "$iconset/sova.iconset/icon_${size}x${size}@2x.png" >/dev/null 2>&1 || icon_ok=false
			done
			if $icon_ok && iconutil -c icns -o "$iconset/sova.icns" "$iconset/sova.iconset" >/dev/null 2>&1; then
				copy_file "$iconset/sova.icns" "$res/sova.icns"
				copy_file "$icon_src" "$res/sova.png"
				entry_changed=true
			else
				say "could not build Sova.app's icon (sips, iconutil); it has none"
			fi
			rm -rf "$iconset"
		fi
		lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
		if $entry_changed && [ -x "$lsregister" ]; then "$lsregister" -f "$entry_file" >/dev/null 2>&1 || true; fi
		entry_note="$entry_file" ;;
esac
# The browser `sova app` would use; none means a tab of the default browser.
app_browser=
case "$os" in Linux | Darwin) app_browser=$("$launcher" app --print-browser 2>/dev/null || true) ;; esac

item launcher done

# ---- pi extensions: one link per extension, into the installed clone ----

linked=0
skipped=
# Whether a link's target is <root>/pi-config/extensions/<name> inside another copy of Sova (a checkout,
# an older install): package.json names it sova and it has the personal pi-config/install.sh.
other_sova_copy() { # <link target> <name>
	local t=$1 r
	case "$t" in /*) ;; *) t=$ext_dst/$t ;; esac
	t=${t%/}
	case "$t" in */pi-config/extensions/"$2") ;; *) return 1 ;; esac
	r=${t%/pi-config/extensions/"$2"}
	[ -n "$r" ] && [ "$r" != "$dir" ] && [ -f "$r/pi-config/install.sh" ] && [ -f "$r/package.json" ] &&
		grep -Eq '^[[:space:]]*"name"[[:space:]]*:[[:space:]]*"sova"' "$r/package.json"
}
# The pi-config folders that are no pi extension: mode (the texts and rules Sova's own modes read from this copy)
# and state-file and process-facts (modules the extensions import: atomic file writes, what Sova reads about running
# processes), as pi-config/install.sh's not_linked says.
not_linked=" mode state-file process-facts "
if $extensions; then
	item extensions now
	step "" "Linking pi extensions"
	ext_src=$dir/pi-config/extensions
	ext_dst=$agent/extensions
	mkdir -p "$ext_dst"
	for src in "$ext_src"/*; do
		[ -e "$src" ] || continue
		name=$(basename "$src")
		# A folder that is no pi extension (not_linked): never linked, and a link into another Sova copy's (the mode
		# folder was an extension there once) is removed.
		case "$not_linked" in *" $name "*)
			if [ -L "$ext_dst/$name" ] && other_sova_copy "$(readlink "$ext_dst/$name")" "$name"; then
				rm -f "$ext_dst/$name"
				say "removed $ext_dst/$name (links to another Sova copy; $name is no pi extension in this version)"
			fi
			continue ;;
		esac
		if [ ! -d "$src" ]; then
			case "$name" in *.ts) ;; *) continue ;; esac
		fi
		dst=$ext_dst/$name
		if [ -L "$dst" ]; then
			current=$(readlink "$dst")
			[ "$current" = "$src" ] && continue
			case "$current" in
				"$ext_src"/*) rm -f "$dst" ;;
				*)
					if other_sova_copy "$current" "$name"; then
						rm -f "$dst"
						say "relinked $dst (was $current, another Sova copy)"
					else
						skipped="$skipped $name"; say "kept $dst (links to $current, not to this install); skipped the $name extension"; continue
					fi ;;
			esac
		elif [ -e "$dst" ]; then
			skipped="$skipped $name"
			say "kept $dst (not a link this script made); skipped the $name extension"
			continue
		fi
		ln -s "$src" "$dst"
		linked=$((linked + 1))
	done
	# A link to an extension this version removed (extension-toggle, the old /extensions command), into
	# another Sova copy that still has it: removed, never relinked.
	for name in extension-toggle; do
		if [ -L "$ext_dst/$name" ] && other_sova_copy "$(readlink "$ext_dst/$name")" "$name"; then
			rm -f "$ext_dst/$name"
			say "removed $ext_dst/$name (links to another Sova copy; this version has no $name extension)"
		fi
	done
	# Our links to extensions this version no longer has, and to a folder that is no pi extension (mode was once).
	for dst in "$ext_dst"/* "$ext_dst"/.[!.]*; do
		[ -L "$dst" ] || continue
		current=$(readlink "$dst")
		case "$current" in
			"$ext_src"/mode | "$ext_src"/state-file | "$ext_src"/process-facts) rm -f "$dst"; say "removed $dst (${current##*/} is no pi extension in this version)" ;;
			"$ext_src"/*) [ -e "$dst" ] || { rm -f "$dst"; say "removed $dst (gone from this version)"; } ;;
		esac
	done
fi

item extensions done

# ---- the login service ----

service_note= service_runs=false
port_busy() {          # something accepts on the port: curl's 7 is "couldn't connect"
	local rc=0
	curl -s -m 2 -o /dev/null "http://127.0.0.1:$port/" </dev/null 2>/dev/null || rc=$?
	[ "$rc" -ne 7 ]
}
if [ "$service" = yes ]; then

	if [ "$service_kind" = launchd ]; then
		xml() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g'; }
		agent_env=
		if [ -n "${PI_CODING_AGENT_DIR:-}" ]; then
			agent_env="		<key>PI_CODING_AGENT_DIR</key><string>$(xml "$agent")</string>"
		fi
		mkdir -p "$HOME/Library/Logs"
		write_file "$service_file" 644 <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<!-- $service_marker: written by Sova's install.sh; re-running it keeps this file current. -->
<plist version="1.0">
<dict>
	<key>Label</key><string>$label</string>
	<key>ProgramArguments</key>
	<array><string>$(xml "$launcher")</string></array>
	<key>EnvironmentVariables</key>
	<dict>
		<key>PORT</key><string>$port</string>
		<key>PATH</key><string>$(xml "$service_path")</string>
		<key>LANG</key><string>en_US.UTF-8</string>
$agent_env
	</dict>
	<key>WorkingDirectory</key><string>$(xml "$HOME")</string>
	<key>RunAtLoad</key><true/>
	<key>KeepAlive</key><true/>
	<key>ThrottleInterval</key><integer>2</integer>
	<!-- A stop drains hosted runtimes and their workers; 60 s is launchd's cap for an agent. -->
	<key>ExitTimeOut</key><integer>60</integer>
	<key>ProcessType</key><string>Interactive</string>
	<key>StandardOutPath</key><string>$(xml "$HOME/Library/Logs/sova.log")</string>
	<key>StandardErrorPath</key><string>$(xml "$HOME/Library/Logs/sova.log")</string>
</dict>
</plist>
PLIST
		domain=gui/$(id -u)
		launchctl print "$domain" >/dev/null 2>&1 || domain=user/$(id -u)
		loaded() { launchctl print "$domain/$label" >/dev/null 2>&1; }
		bootstrap() {
			local i
			for i in 1 2 3 4 5; do
				launchctl bootstrap "$domain" "$service_file" 2>/dev/null && return 0
				sleep 1
			done
			launchctl bootstrap "$domain" "$service_file"
		}
		if loaded; then
			if $wrote; then
				launchctl bootout "$domain/$label" 2>/dev/null || true
				for i in 1 2 3 4 5 6 7 8 9 10; do loaded || break; sleep 1; done
				bootstrap
				service_note="updated and reloaded the launchd agent $label"; service_runs=true
			elif $rebuild; then
				launchctl kickstart -k "$domain/$label"
				service_note="restarted the launchd agent $label on the new build"; service_runs=true
			else
				service_note="the launchd agent $label is unchanged and running"; service_runs=true
			fi
		elif port_busy; then
			service_note="installed the launchd agent $label but did not start it: something already listens on port $port (a sova started by hand?). Stop it, then: launchctl bootstrap $domain '$service_file'"
		else
			bootstrap
			service_note="started the launchd agent $label (logs: ~/Library/Logs/sova.log)"; service_runs=true
		fi
	else
		sd() {       # systemd's quoting: backslash and double quote escaped, % and $ doubled
			local s=$1
			s=${s//\\/\\\\}; s=${s//\"/\\\"}; s=${s//%/%%}; s=${s//\$/\$\$}
			printf '"%s"' "$s"
		}
		agent_env=
		if [ -n "${PI_CODING_AGENT_DIR:-}" ]; then agent_env="Environment=$(sd "PI_CODING_AGENT_DIR=$agent")"; fi
		write_file "$service_file" 644 <<UNIT
# $service_marker: written by Sova's install.sh; re-running it keeps this file current.
[Unit]
Description=Sova, the web app for the pi coding agent

[Service]
Type=simple
ExecStart=$(sd "$launcher")
Environment=PORT=$port
Environment=$(sd "PATH=$service_path")
$agent_env
WorkingDirectory=%h
# As docs/running-as-a-service.md: a stop you ask for stays stopped, any other exit restarts it,
# and a stop drains hosted runtimes and their workers before it exits.
Restart=always
RestartSec=2
TimeoutStopSec=90

[Install]
WantedBy=default.target
UNIT
		if ! systemctl --user show-environment >/dev/null 2>&1; then
			service_note="wrote $service_file, but there is no systemd user manager to load it (no login session?); start it with: systemctl --user enable --now sova.service"
		else
			$wrote && systemctl --user daemon-reload
			systemctl --user is-enabled --quiet sova.service 2>/dev/null || systemctl --user enable --quiet sova.service
			if systemctl --user is-active --quiet sova.service; then
				if $wrote || $rebuild; then
					systemctl --user restart sova.service
					service_note="restarted sova.service"; service_runs=true
				else
					service_note="sova.service is unchanged and running"; service_runs=true
				fi
			elif port_busy; then
				service_note="installed sova.service but did not start it: something already listens on port $port (a sova started by hand?). Stop it, then: systemctl --user start sova.service"
			else
				systemctl --user start sova.service
				service_note="started sova.service (logs: journalctl --user -u sova.service; it stops at logout unless lingering is on: loginctl enable-linger)"; service_runs=true
			fi
		fi
	fi
fi

[ "$service" != yes ] || { if $service_runs; then item service done; else item service failed; fi; }

# ---- macOS: Sova as an app of its own, in the app entry's browser (scripts/mac-app.ts) ----

# After the service: the install needs the server answering on the port (`sova app --install`
# starts one in the background for itself when nothing answers, and stops it again). The browser
# on Sova's profile has to be closed for it: a run with a terminal closes Sova's window, one
# without (an upgrade from Settings, which runs in that window) skips it, and `sova app` finishes
# it later. Any failure leaves the bare --app window as it was.
app_install_note=
if [ "$entry_kind" = bundle ] && [ -n "$app_browser" ] && [ -f "$dir/scripts/mac-app.ts" ]; then
	close_flag=
	if has_terminal; then close_flag=--close-running; fi
	set +e
	app_install_out=$("$launcher" app --install --auto $close_flag 2>&1 </dev/null)
	app_install_status=$?
	set -e
	[ -z "$app_install_out" ] || say "$app_install_out"
	case "$app_install_status" in
		0) app_install_note="Sova is an app of its own, with its own icon in the Dock and the app switcher" ;;
		3) app_install_note="not installed as an app this run (see above)" ;;
		*) app_install_note="couldn't install Sova as an app; 'Sova' opens it in a bare browser window instead (sova app --install tries again)" ;;
	esac
fi

# ---- start, wait until this commit answers, open ----

health_head() { curl -fsS -m 2 "http://127.0.0.1:$port/api/health" 2>/dev/null </dev/null | sed -n 's/.*"head":"\([0-9a-f]*\)".*/\1/p'; }
running=false
if [ "$start" = yes ]; then
	item start now
	step "" "Starting Sova"
	full=$(git -C "$dir" rev-parse HEAD)
	server_log=$agent/sova/app-server.log
	[ "$service_kind" != systemd ] || ! $service_runs || server_log="journalctl --user -u sova.service"
	[ "$service_kind" != launchd ] || ! $service_runs || server_log=~/Library/Logs/sova.log
	busy=false
	if ! $service_runs && port_busy; then
		busy=true
		[ "$(health_head)" = "$full" ] ||
			note "Something already answers on port $port (a Sova started earlier?): stop it, then start this one with: $launcher"
	elif ! $service_runs; then
		# The launcher's own way to start in the background, in a process group of its own: no Ctrl-C here reaches it.
		mkdir -p "$agent/sova"
		set -m
		PATH=$PATH:$service_path nohup "$launcher" >"$agent/sova/app-server.log" 2>&1 </dev/null 4>&- &
		set +m
	fi
	until=$((SECONDS + 30))
	while [ "$SECONDS" -lt "$until" ]; do
		[ "$(health_head)" != "$full" ] || { running=true; break; }
		! $busy || break
		tick
		sleep 0.5
	done
	if $running; then item start done; elif ! $busy; then
		item start failed
		die "Sova is installed, but it didn't answer on port $port within 30 seconds; see $server_log"
	fi
fi
# Never waited for: without a Chromium-family browser it ends in xdg-open, which may stay until the window closes.
if $running && [ "$open" = yes ] && { [ "$os" = Darwin ] || [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; }; then
	set -m
	"$launcher" app >/dev/null 2>&1 </dev/null 4>&- &
	set +m
fi

say ""
if $rebuild; then
	say "installed $ref ($commit) in $dir"
else
	say "$dir is already at $ref ($commit); nothing to rebuild"
fi
say "launcher: $launcher"
if [ -n "$entry_note" ]; then
	say "app entry: $entry_note — 'Sova' in your app launcher opens it in its own window (sova app)"
fi
[ -z "$app_install_note" ] || say "app: $app_install_note"
if [ -z "$app_browser" ] && { [ "$os" = Linux ] || [ "$os" = Darwin ]; }; then
	say "an app window needs Chrome, Chromium, Brave, Edge or Vivaldi; until one is installed, the app"
	say "entry and 'sova open' open Sova in a tab of your default browser"
fi
say "runtime: Bun $("$dir/.bun/bin/bun" --version 2>/dev/null || echo '?') in $dir/.bun (sova --node runs it on Node instead)"
if $extensions; then
	say "pi extensions: linked from $dir/pi-config/extensions into $agent/extensions${skipped:+ (skipped:$skipped)}"
	claude_here ||
		say "Claude Code's models need the claude CLI on PATH, logged in: https://claude.com/claude-code"
fi
if [ -n "$service_note" ]; then
	say "service: $service_note"
else
	if ! $running; then
		case ":$PATH:" in
			*:"$bindir":*) say "run: sova" ;;
			*) say "$bindir is not on your PATH; run: $launcher" ;;
		esac
	fi
	[ "$service_kind" = none ] || say "to run it as a login service instead, run this again with --service"
fi
say ""
say "It serves http://127.0.0.1:$port — loopback only, and it asks every browser for this install's"
say "token once: 'sova open' (what the app entry runs) opens the app already unlocked, starting the"
say "server first when it is not running, and 'sova token' prints the token to paste on another"
say "device. Set PORT to move the port. The token is all that stands between the"
say "network and an app that can read your files and run commands as you, so think twice before"
say "setting HOST=0.0.0.0."
say ""
say "It reads the agent directory the pi TUI does: $agent"
say "Sessions already on the machine are listed and readable straight away. To chat from the page"
say "you need an AI account that works: add one in Settings → Accounts (the page leads you there)."
say "A session open in a TUI is shown live and read-only."
[ "$look" != sheet ] || sheet_done
[ -z "$notes" ] || printf '\n%s' "$notes"
if [ -n "$log_file" ]; then printf '\nLog: %s\n' "$(tilde "$log_file")"
elif $running; then printf '\nSova is running: http://127.0.0.1:%s\n' "$port"; fi
}

main "$@"
