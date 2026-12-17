#!/bin/sh
# Install the pnpm that package.json's packageManager pins into <dir>/pnpm, from pnpm's GitHub release, checked
# against its sha256 in scripts/pnpm-release.txt. It is one native program that needs no Node. Sova's own copy, for
# its own install and build (scripts/own-pnpm.sh); nothing else finds it, and the person's pnpm is never touched.
#
#   sh scripts/fetch-pnpm.sh <dir>     # prints <dir>/pnpm on stdout, everything else on stderr
#
# <dir>/version holds the version it installed, written last. A <dir>/pnpm that already answers with the pinned
# version is kept. Linux x64 and arm64 (glibc and musl) and macOS; needs curl, tar and sha256sum or shasum.
# POSIX sh and BSD tools.
set -eu

die() { printf 'fetch-pnpm: %s\n' "$1" >&2; exit 1; }
say() { printf 'fetch-pnpm: %s\n' "$1" >&2; }

[ $# -eq 1 ] && [ -n "$1" ] || die "usage: sh scripts/fetch-pnpm.sh <dir>"
dest=$1
here=$(cd "$(dirname "$0")" && pwd)

version=$(sed -n 's/^[[:space:]]*"packageManager":[[:space:]]*"pnpm@\([0-9][^"+]*\).*/\1/p' "$here/../package.json" | head -n 1)
[ -n "$version" ] || die "no pnpm version pinned in $here/../package.json (packageManager)"

case "$(uname -m)" in
	arm64 | aarch64) arch=arm64 ;;
	x86_64 | amd64) arch=x64 ;;
	*) die "no pnpm build for $(uname -s) on $(uname -m)" ;;
esac
case "$(uname -s)" in
	Darwin)
		target=darwin-$arch
		# A shell that macOS translates on Apple silicon (Rosetta) reads as the arm64 it runs on.
		[ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" != 1 ] || target=darwin-arm64 ;;
	Linux)
		target=linux-$arch
		if [ -f /etc/alpine-release ] || ldd --version 2>&1 | grep -q musl; then target=$target-musl; fi ;;
	*) die "no pnpm build for $(uname -s)" ;;
esac
asset=v$version/pnpm-$target.tar.gz
want=$(awk -v a="$asset" '$2 == a { print $1 }' "$here/pnpm-release.txt")
[ -n "$want" ] || die "no checksum for $asset in scripts/pnpm-release.txt (add that release's lines)"

bin=$dest/pnpm
case "$bin" in /*) ;; *) bin=$PWD/$bin ;; esac
tmp=$(mktemp -d "${TMPDIR:-/tmp}/sova-pnpm.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
# Asked from a folder of its own: in a project it would read that project's settings.
answers() { (cd "$tmp" && "$1" --version 2>/dev/null </dev/null) || true; }

if [ ! -x "$bin" ] || [ "$(answers "$bin")" != "$version" ]; then
	command -v curl >/dev/null 2>&1 || die "curl is not installed"
	url=https://github.com/pnpm/pnpm/releases/download/$asset
	say "downloading $asset"
	# Never waits forever: a connection that stalls for a minute ends, and so does a download after 15 minutes.
	curl -fsSL --retry 3 --connect-timeout 20 --speed-limit 1000 --speed-time 60 --max-time 900 \
		-o "$tmp/pnpm.tar.gz" "$url" </dev/null || die "could not download $url"
	if command -v sha256sum >/dev/null 2>&1; then got=$(sha256sum "$tmp/pnpm.tar.gz"); else got=$(shasum -a 256 "$tmp/pnpm.tar.gz"); fi
	got=${got%% *}
	[ "$got" = "$want" ] || die "sha256 mismatch for $asset: got ${got:-nothing}, want $want"
	mkdir -p "$dest" "$tmp/out"
	tar -xzf "$tmp/pnpm.tar.gz" -C "$tmp/out" || die "could not unpack $asset"
	[ -f "$tmp/out/pnpm" ] || die "$asset holds no pnpm"
	chmod 755 "$tmp/out/pnpm"
	rm -f "$dest/version"
	mv "$tmp/out/pnpm" "$bin.new.$$"
	mv -f "$bin.new.$$" "$bin"
	got=$(answers "$bin")
	if [ "$got" != "$version" ]; then
		rm -f "$bin"
		die "the downloaded pnpm-$target does not run here (pnpm --version said '${got:-nothing}')"
	fi
	say "pnpm $version ($target) in $bin"
fi
printf '%s\n' "$version" >"$dest/version"
printf '%s\n' "$bin"
