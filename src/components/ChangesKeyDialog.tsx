import { createEffect, createResource, Show, untrack } from "solid-js";
import { loadGitSummary } from "../lib/git-summary";
import { toast } from "../lib/ui-state";
import { ChangesDialog } from "./ChangesViewer";

/**
 * This chat's Changes viewer, opened by its key (Alt+M, commands/app-keys): the folder's uncommitted
 * changes against HEAD, as the Session tab's Review Changes opens them. With none, it says so and
 * draws nothing. Loaded on the key's first use (App's `lazy`).
 */
export default function ChangesKeyDialog(props: { path: string; cwd: string; onClose(): void }) {
  const [git] = createResource(
    () => props.path,
    (p) =>
      loadGitSummary(p).then(
        (g) => g,
        () => null,
      ),
  );
  /** Whether the folder has changes to show: null while it's read. */
  const has = () => {
    const g = git();
    if (git.loading) return null;
    return g?.state === "repo" && g.filesTotal > 0;
  };
  // None to show: say so and close, once the read is in (an effect, never inside the read that draws).
  createEffect(() => {
    if (has() !== false) return;
    const g = untrack(git);
    toast(g?.state === "repo" ? "This chat's folder has no uncommitted changes." : "This chat's folder isn't in a git repository.");
    untrack(() => props.onClose());
  });
  return (
    <Show when={has()}>
      <ChangesDialog scope={{ kind: "dirty", sessionPath: props.path, cwd: props.cwd }} cwd={props.cwd} onClose={() => props.onClose()} />
    </Show>
  );
}
