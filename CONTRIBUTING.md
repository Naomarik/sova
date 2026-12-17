# Development

[← Sova](README.md)

## Before you open a pull request

- Bug reports are preferred over PRs: [open an issue](https://github.com/Naomarik/sova/issues).
- Behaviour or UI/UX changes start as an issue.
- Small, easily validated bug fixes are welcome as PRs.
- For behaviour or UI/UX, a PR that makes Sova extensible enough to cover your need is the kind most
  likely to be accepted.

A PR description is one short sentence, a few bullets and at most two short paragraphs. It names
every LLM model used, and includes screenshots for UI changes if you're willing to upload them.

A PR needs the full run, not just the everyday checks below: `pnpm run typecheck`, `pnpm test:all -- --fresh`
(integration and every slow group included, no earlier passes reused; the browser tests need Chrome)
and `pnpm run build`. The description
also includes a short report of what ran, with passed and failed counts, plus anything skipped or
failing and why.

## Run a checkout

Requires Git, Node.js ≥22.19, pnpm (the version `packageManager` in `package.json` pins) and
Bun (the server and the unit tests run on it; the version `mise.toml` pins). `mise install`
provides Node, pnpm and Bun from `mise.toml`.

```sh
git clone https://github.com/Naomarik/sova.git
cd sova
pnpm install --frozen-lockfile
pnpm run build
pnpm start
```

`pnpm start` runs the server on Bun; Node only on request (`scripts/start-server.sh --node`, see
[Running as a service](docs/running-as-a-service.md)). Open <http://127.0.0.1:4800>. This runs your checkout; the release installer instead installs its
pinned tag. Provider login and network access are covered in [Getting started](docs/getting-started.md).

For frontend development, run `pnpm run dev:server` and `pnpm run dev:web` in separate terminals,
then open <http://localhost:5173>. Vite proxies API and WebSocket requests to port 4800.

**Development uses your real pi data by default.** Set `PI_CODING_AGENT_DIR` to a scratch
agent directory before starting the server if you don't want it using your sessions, credentials,
and extensions. Never commit that directory or copy credentials into test fixtures.

## Checks

```sh
pnpm run typecheck
pnpm test
pnpm run build
```

`pnpm test` runs the unit tests on Bun, one `bun test` process per file, through
`scripts/run-tests.mjs`; verify with it (and `pnpm run dev:hermetic` for a running server), not
with Node. `pnpm run test:node` runs the same files on Node (`tsx --test`) when Node is what you
were asked to check; plain `node --test` does not resolve their extensionless TypeScript imports.
Bun missing makes `pnpm test` exit 2 rather than fall back to Node. The installer is checked by hand,
outside the suite, in bare Linux containers: `bun scripts/install-check/run.mjs` (see its README). Extensions have their own test instructions in [pi-config](pi-config/README.md).

For documentation-only changes, check commands against their implementations, verify relative
links and anchors, review the staged diff for private data, and distinguish shipped features from
plans. Don't run the installer against your real home merely to validate its documentation.

## Code map

| Path | Responsibility |
| --- | --- |
| `server/` | Hono REST API, WebSockets, and embedded pi SDK |
| `src/` | SolidJS frontend, built with Vite |
| `shared/` | Wire contracts and shared validation |
| `public/`, `src/design/` | Static assets and design system |
| `themes/` | Built-in JSON themes |
| `pi-config/` | Optional pi configuration and extensions |
| `scripts/install.sh` | Published-release installer |
| `.sova/spec/` | Product documentation; verify implementation before claiming a feature. Propose changes in a draft ([USAGE](.sova/spec/USAGE.md)) |

Use strict TypeScript and ESM; ask before adding dependencies. Read [AGENTS.md](AGENTS.md) and the guide of each area you touch (its "Areas of work" table) for
architecture, ownership, and session-write safety before changing backend code. Treat live TUI
sessions as read-only: pi's SDK does not provide file locking.

## Live-server safety

Server-graph edits can restart the development server and kill workers spawned by hosted sessions.
Check for active work before editing. The default watcher gates restarts while sessions are busy;
do not force a restart during someone else's work. For backend work, running `pnpm start` without
watch avoids edit-triggered restarts. Frontend HMR does not restart the backend.

## State and extensions

App state is written under `~/.pi/agent/sova/`.

`pi-config/` is a standalone-installable bundle. Keep its installer and documentation
self-contained: its `install.sh` must work on a plain copy of the directory, with no imports from
Sova.

## Releases

A release is a numbered tag, `vX.Y.Z`, on a commit the server actually ran: every check suite
passed on it and `sova-runtime.service` reported it as its `head` (`GET /api/health`) before it
was published. What changed is in [CHANGELOG.md](CHANGELOG.md).

- **Numbered tags never move.** Each is annotated, created once, and never re-pointed or deleted,
  even for a bad release.
- **`stable` is the only tag that moves**, and moving it is the only force-push allowed: always
  `--force-with-lease` on `refs/tags/stable`, naming the value read from GitHub. It points at the
  newest release, and the installer installs it by default, so the published install command
  follows it; `SOVA_REF=vX.Y.Z` pins a release. Rolling back moves `stable` to the previous
  release.
- **One atomic push** carries the release commit to master with `vX.Y.Z` and `stable`; a release
  branch is never landed on its own first. Push refs by name; `--tags`, `--all` and a bare
  `--force` are never used.

An agent cuts a release by following the release playbook,
[.sova/playbook-config/release/PLAYBOOK.md](.sova/playbook-config/release/PLAYBOOK.md): checks, release
commit and notes, then it stops until the maintainer says to publish.
