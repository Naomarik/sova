#!/bin/sh
# Start the Sova server on Bun, or on Node when asked for.
#
#   scripts/start-server.sh                 # what a service unit's ExecStart runs: bun
#   scripts/start-server.sh --node          # node (the server then sees SOVA_RUNTIME=node)
#   SOVA_RUNTIME=node scripts/start-server.sh
#
# Node only on --node (first argument) or SOVA_RUNTIME=node; anything else is Bun, and then no node
# runs, so one that is missing or broken (a version manager's shim with no version set) can't stop a
# start. Bun is $SOVA_BUN (only it, when set), else this checkout's own .bun/bin/bun, else the first
# bun on PATH that runs, else `mise which bun`. Bun missing is an error (exit 1), never Node. That Bun
# runs server/runtime-choice.ts, which holds the rule, before it runs the server. SOVA_NODE names the
# node a start on Node uses. The server replaces this shell (exec), so a service manager's main pid is
# the server's.
set -eu

cd "$(dirname "$0")/.."

if [ "${1:-}" = --node ]; then
  shift
  SOVA_RUNTIME=node
  export SOVA_RUNTIME
fi

# The choice without its surrounding blanks, as runtime-choice.ts reads it (-f: no file names from it).
wanted=$(set -f; echo ${SOVA_RUNTIME:-})
if [ "$wanted" = node ]; then
  exec "${SOVA_NODE:-node}" --import tsx server/index.ts "$@"
fi

# Looking for a Bun never waits long on a program that doesn't answer (where there is a timeout: not on macOS).
limited() { if command -v timeout >/dev/null 2>&1; then timeout 5 "$@"; else "$@"; fi; }
runs() { [ -f "$1" ] && [ -x "$1" ] && limited "$1" --version >/dev/null 2>&1 </dev/null; }

find_bun() {
  if runs .bun/bin/bun; then
    printf '%s\n' "$PWD/.bun/bin/bun"
    return 0
  fi
  old_ifs=$IFS
  IFS=:
  set -f
  for d in ${PATH:-}; do
    if [ -n "$d" ] && runs "$d/bun"; then
      printf '%s\n' "$d/bun"
      return 0
    fi
  done
  set +f
  IFS=$old_ifs
  found=$(limited mise which bun 2>/dev/null </dev/null) || return 1
  runs "$found" || return 1
  printf '%s\n' "$found"
}

no_bun() {
  echo "[runtime] bun not found: $1; install it (mise install) or ask for node with SOVA_RUNTIME=node or --node" >&2
  exit 1
}

if [ -n "${SOVA_BUN:-}" ]; then
  bun_bin=$SOVA_BUN
  { [ -f "$bun_bin" ] && [ -x "$bun_bin" ]; } || no_bun "SOVA_BUN=$bun_bin is not an executable file"
else
  bun_bin=$(find_bun) || no_bun "no bun in .bun/bin, none on PATH that runs, and \`mise which bun\` found none"
fi

# --no-install: with a package missing from this checkout the server fails; Bun would download one and run it.
# exec, so the server is this process: a service manager and the updater know it by its pid.
SOVA_BUN=$bun_bin "$bun_bin" --no-install server/runtime-choice.ts launch >/dev/null || {
  echo "[runtime] $bun_bin doesn't run (its start check ended with an error); install Sova again, or name another Bun with SOVA_BUN" >&2
  exit 1
}
exec "$bun_bin" --no-install server/index.ts "$@"
