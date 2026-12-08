// Where a test file's throwaway root goes. It is also the file's TMPDIR, and Chromium puts a named Unix
// socket below that (server/tours/browser.ts refuses a socket path over 100 bytes). A Mac's default
// /var/folders/…/T/ is too long once the root is added, so there the root goes under /tmp. Linux and a
// short TMPDIR keep theirs. On macOS the root is also spelled without links (/tmp is /private/tmp, /var is
// /private/var), as Linux's already is, so a test comparing a path it made with one Sova resolved sees one
// spelling. Sova's own path checks still resolve links themselves; their tests make a linked folder on purpose.
import fs from "node:fs";
import path from "node:path";

export const TEST_ROOT_PREFIX = "sova-test-home-";

/** `p` with links resolved, through its deepest existing folder (the rest joined as written). */
function resolvedSpelling(p) {
  const rest = [];
  let cur = path.resolve(p);
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...rest);
    } catch {
      const up = path.dirname(cur);
      if (up === cur) return path.resolve(p);
      rest.unshift(path.basename(cur));
      cur = up;
    }
  }
}

/** The parent of a test file's root, given the runner's temp dir. macOS measures the socket at the
 *  spelling the root will have (links resolved: /tmp/q is /private/tmp/q there). */
export function testRootBase(tmp, platform = process.platform) {
  if (platform !== "darwin") return tmp;
  const socket = path.join(resolvedSpelling(tmp), `${TEST_ROOT_PREFIX}XXXXXX`, ".org.chromium.Chromium.scoped_dir.XXXXXX", "SingletonSocket");
  return Buffer.byteLength(socket) > 100 ? "/tmp" : tmp;
}

/**
 * A test file's root in `base`. macOS: returned with links resolved (realpath), and its group is set to this process's own, since a new directory
 * takes its parent's group there, /tmp's is wheel, and everything below takes the root's. A test (and
 * Sova's handoff socket check, server/mesh/lan-handoff.ts) expects a folder it made to be its own group.
 */
export function makeTestRoot(base, platform = process.platform) {
  const root = fs.mkdtempSync(path.join(base, TEST_ROOT_PREFIX));
  if (platform === "darwin") {
    try {
      fs.chownSync(root, process.getuid(), process.getgid());
    } catch (err) {
      console.error(`run-tests: could not set the group of ${root}: ${err.message}`);
    }
    return fs.realpathSync(root);
  }
  return root;
}
