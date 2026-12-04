import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { HOLD_MARKER } from "./releases";
import { scratchRoot } from "../test-scratch";

/**
 * Tests only: a stand-in for Sova's repository (`origin`, a plain git repository with numbered
 * release tags and the moving `stable` tag) and checkouts of it, under a scratch root. Local git
 * only: no network, no other program.
 */
export interface Repos {
  root: string;
  origin: string;
  /** The origin as a URL (`file://`), so a shallow clone works. */
  url: string;
  git(dir: string, ...args: string[]): string;
  /** A commit on `dir`'s current branch, touching `file`: its sha. */
  commit(dir: string, message: string, file?: string): string;
  /** An annotated tag (moved when it exists). */
  tag(dir: string, name: string, at?: string): void;
  clone(name: string, opts?: { ref?: string; depth?: number }): string;
}

/**
 * A stand-in for a release's scripts/install.sh: SOVA_KEEP_PREVIOUS and an argument loop like the real one's, with a
 * case for each of `flags` (default: every flag an upgrade passes; leave one out for an older installer).
 */
export function installerScript(flags: string[] = ALL_FLAGS): string {
  return `#!/bin/sh\nkeep_previous=\${SOVA_KEEP_PREVIOUS:-}\nwhile [ $# -gt 0 ]; do\n\tcase "$1" in\n${flags.map((f) => `\t\t${f}) shift ;;\n`).join("")}\t\t*) echo "unknown argument: $1"; exit 1 ;;\n\tesac\ndone\n`;
}

export function makeRepos(prefix = "sova-updates-"): Repos {
  const root = scratchRoot(prefix);
  const git = (dir: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "init.defaultBranch=master", "-c", "advice.detachedHead=false", "-c", "protocol.file.allow=always", ...args], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const origin = join(root, "origin");
  mkdirSync(origin);
  git(origin, "init", "--quiet", "-b", "master");
  let n = 0;
  const commit = (dir: string, message: string, file = "file.txt") => {
    writeFileSync(join(dir, file), `${message} ${++n}\n`);
    git(dir, "add", file);
    git(dir, "commit", "--quiet", "-m", message);
    return git(dir, "rev-parse", "HEAD");
  };
  const tag = (dir: string, name: string, at = "HEAD") => git(dir, "tag", "-f", "-a", name, "-m", name, at) as unknown as void;
  return {
    root,
    origin,
    url: `file://${origin}`,
    git,
    commit,
    tag,
    clone: (name, opts = {}) => {
      const to = join(root, name);
      git(root, "clone", "--quiet", ...(opts.depth ? ["--depth", String(opts.depth)] : []), ...(opts.ref ? ["--branch", opts.ref] : []), `file://${origin}`, to);
      return to;
    },
  };
}

/** Every flag an upgrade may pass install.sh. */
export const ALL_FLAGS = ["--dir", "--bin", "--port", "--service", "--no-service", "--no-extensions", "--no-app-entry"];

/**
 * A stand-in repository with `n` releases v0.1.0 … v0.<n>.0 (and stable at the newest), each with its CHANGELOG.md
 * heading's date (2026-09-<i>); the installers of v0.1.0 … v0.3.0 don't take --no-app-entry; from v0.5.0 on the
 * release knows "A specific release" (HOLD_MARKER).
 */
export function releaseWorld(n = 12, prefix = "updates-releases-"): Repos & { sha: Record<string, string> } {
  const r = makeRepos(prefix);
  const sha: Record<string, string> = {};
  mkdirSync(join(r.origin, "scripts"), { recursive: true });
  mkdirSync(join(r.origin, "server/updates"), { recursive: true });
  for (let i = 1; i <= n; i++) {
    const tag = `v0.${i}.0`;
    writeFileSync(join(r.origin, "scripts/install.sh"), installerScript(i <= 3 ? ALL_FLAGS.filter((f) => f !== "--no-app-entry") : ALL_FLAGS));
    const sections = Array.from({ length: i }, (_, k) => i - k).map((v) => `## v0.${v}.0 — 2026-09-${String(v).padStart(2, "0")}\n\nRelease ${v}.\n`);
    writeFileSync(join(r.origin, "CHANGELOG.md"), `# Changelog\n\n${sections.join("\n")}`);
    writeFileSync(join(r.origin, "server/updates/state.ts"), i >= 5 ? `// ${HOLD_MARKER}\n` : "// old\n");
    r.git(r.origin, "add", "-A");
    sha[tag] = r.commit(r.origin, `release ${tag}`);
    r.tag(r.origin, tag);
  }
  r.tag(r.origin, "stable");
  return { ...r, sha };
}

/** Withdraw `tag` in the stand-in repository, as a release's withdraw does: a `withdrawn/<tag>` marker, the reason its message. */
export const withdraw = (r: Repos, tag: string, why: string): void => void r.git(r.origin, "tag", "-a", `withdrawn/${tag}`, "-m", why, `${tag}^{commit}`);
