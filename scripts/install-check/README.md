# Install check (by hand, outside the test suite)

Installs one commit of Sova on bare Linux systems in containers, the way a person does, and checks what it leaves
running. It is not part of `pnpm test`: run it by hand before a release or after a change to `scripts/install.sh`.

```sh
bun scripts/install-check/run.mjs                                   # every system, every case, HEAD
bun scripts/install-check/run.mjs --system debian --case 2,3        # some of them
bun scripts/install-check/run.mjs --ref <commit> --out <dir>        # another commit; logs in <dir>
bun scripts/install-check/run.mjs --dry                             # say what would run, run nothing
bun scripts/install-check/run.mjs clean                             # remove what this made, by exact name
```

It needs git, Bun, a container engine and the network (Bun, pnpm and the system packages are downloaded for real);
never administrator rights. Engine: `SOVA_INSTALL_ENGINE`, else Docker when `docker version` answers, else Podman.

**Bare** means the distribution's own image (Arch, Debian, Ubuntu, Fedora; pinned by digest) plus a person with a
password, sudo, curl and CA certificates. Nothing else. The source is a bare repository made from the commit under test
(tags `stable` = that commit, and `v0.22.1`), mounted read-only at `/src` with the commit's `scripts/install.sh`; each
container trusts that one folder in `/etc/gitconfig` (it belongs to another user in there). The command is the published
one, `curl -fsSL <script> | bash`, with `SOVA_REPO=file:///src/sova.git`.

**Cases**

1. By hand at a terminal of 80 columns (a real pseudo-terminal): it answers `y` to the question and the password to sudo.
2. Unattended (`--yes --no-open`, no terminal), with sudo that asks no password.
3. Unattended with something missing and no switch: it must end with status 3 and name the switch.
4. Arch only: the released v0.22.1, installed by its own script (Node, npm, git and unzip are added to that container,
   which v0.22.1 needs), started, then upgraded as Settings does (`POST /api/updates/check`, `/api/updates/apply`); it
   passes when `/api/health` reports the commit under test.

After 1 and 2: `/api/health` reports the commit, the page is served, Sova's first start read a new user
(`mode-first.json`, after `sova app` ran too) with nothing in the agent dir then beyond `settings.json`,
`sova/app-server.log` and `sova/auth-token` (`server/first-start.ts` tells a new user by these files), the account-setup
answer says no account works, and `node --version` answers from a chat's PATH (after an empty scratch chat started).

**Results**: `<out>/summary.md` (one row per system and case: `pass`, `FAIL`, or `BROKEN RUN` for the harness's own
trouble) and one log per case with the whole terminal. Every wait has a limit; a container is removed when its case ends.

**Not shown here**: the sandbox confining anything (containers share this computer's kernel; they show it installed),
a login service (no systemd in the containers), macOS, a desktop browser, a real model login, arm64.
