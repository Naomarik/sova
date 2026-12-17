#!/bin/sh
# Run Sova's own pnpm in this checkout, with Sova's own Bun wherever a script asks for `node`: how an install fetches
# its packages and builds itself on a computer with no Node, npm or pnpm, and with any of them broken. After
# scripts/fetch-bun.sh and scripts/fetch-pnpm.sh put both in .bun and .pnpm (scripts/install.sh):
#
#   sh scripts/own-pnpm.sh install --frozen-lockfile --prod=false
#   sh scripts/own-pnpm.sh run build:install
#
# For this one command and what it starts, `node` and `pnpm` come first on PATH from a folder that is removed
# afterwards. Bun under the name node runs script files only, and with --no-install: a package such a script misses is
# an error, never fetched from the registry unchecked. The person's own pnpm is neither used nor changed. The package
# store, cache and state are Sova's own (${XDG_CACHE_HOME:-~/.cache}/sova/pnpm, on macOS ~/Library/Caches/sova/pnpm),
# kept for the next upgrade; of the person's npm and pnpm settings only what reaches a network is read: proxy
# variables, and the proxy and certificate lines of ~/.npmrc.
set -eu

here=$(cd "$(dirname "$0")/.." && pwd -P)
bun=$here/.bun/bin/bun
pnpm=$here/.pnpm/pnpm
for f in "$bun" "$pnpm"; do
	[ -x "$f" ] || { printf 'own-pnpm: no %s (sh scripts/fetch-bun.sh .bun; sh scripts/fetch-pnpm.sh .pnpm)\n' "$f" >&2; exit 1; }
done

tmp=$(mktemp -d "${TMPDIR:-/tmp}/sova-build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if [ "$(uname -s)" = Darwin ]; then
	own=$HOME/Library/Caches/sova/pnpm
else
	case "${XDG_CACHE_HOME:-}" in /*) own=$XDG_CACHE_HOME/sova/pnpm ;; *) own=$HOME/.cache/sova/pnpm ;; esac
fi
# Kept between upgrades for speed only: where it can't be written, this run uses one that goes away with it.
mkdir -p "$own" 2>/dev/null && [ -w "$own" ] || own=$tmp/pnpm

# The person's npm and pnpm settings: only what reaches a network behind a proxy or its own certificates. A running
# Sova's own (an upgrade from Settings) names its old Bun and runtime: this checkout builds on its own.
for v in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p'); do
	case "$v" in
		[Nn][Pp][Mm]_[Cc][Oo][Nn][Ff][Ii][Gg]_* | [Pp][Nn][Pp][Mm]_[Cc][Oo][Nn][Ff][Ii][Gg]_*)
			case "$(printf '%s' "$v" | tr '[:upper:]' '[:lower:]' | sed 's/^p*npm_config_//')" in
				proxy | http_proxy | https_proxy | noproxy | no_proxy | ca | cafile | strict_ssl) ;;
				userconfig) npmrc=$(eval "printf '%s' \"\$$v\""); unset "$v" ;;
				*) unset "$v" ;;
			esac ;;
		PNPM_HOME | NODE_OPTIONS | NODE_PATH | BUN_OPTIONS | npm_* | SOVA_BUN | SOVA_NODE | SOVA_RUNTIME) unset "$v" ;;
	esac
done
npmrc=${npmrc:-$HOME/.npmrc}
: >"$tmp/npmrc"
[ ! -r "$npmrc" ] ||
	grep -E '^[[:space:]]*(proxy|http-proxy|https-proxy|noproxy|no-proxy|ca|ca\[\]|cafile|strict-ssl)[[:space:]]*=' "$npmrc" >"$tmp/npmrc" || true

mkdir "$tmp/bin"
ln -s "$bun" "$tmp/bin/node"
ln -s "$pnpm" "$tmp/bin/pnpm"
cd "$here"
status=0
env PATH="$tmp/bin:$PATH" BUN_OPTIONS=--no-install npm_config_userconfig="$tmp/npmrc" \
	XDG_CONFIG_HOME="$tmp/config" XDG_DATA_HOME="$own/data" XDG_CACHE_HOME="$own/cache" XDG_STATE_HOME="$own/state" \
	pnpm_config_store_dir="$own/store" pnpm_config_update_notifier=false TMPDIR="$tmp" \
	"$pnpm" "$@" </dev/null || status=$?
exit "$status"
