// A chat's own project, from its head: the project page's link, on the host that holds the chat.
import { Show } from "solid-js";
import type { SessionSummary } from "../../shared/protocol";
import { projectHrefOn } from "../lib/projects-route";
import { Icon } from "./ui";

/**
 * The head's project button: the compass icon and the project's name, opening its page on the first tab, whatever
 * folder of it (root, worktree) the chat runs in. `host`: the peer holding the chat (`hostOf(path)`), null for this one.
 * Nothing for a chat in no project. At folded width the name hides; the label and tooltip keep it.
 */
export function HeadProjectLink(props: { project: SessionSummary["project"]; host: string | null }) {
  return (
    <Show when={props.project}>
      {(p) => (
        <a class="button button-ghost session-head-project" href={projectHrefOn(props.host, p().projectId)} aria-label={`Open the ${p().projectName} page`} title={`Open the ${p().projectName} page`}>
          <Icon name="compass" />
          <bdi class="session-head-project-name">{p().projectName}</bdi>
        </a>
      )}
    </Show>
  );
}
