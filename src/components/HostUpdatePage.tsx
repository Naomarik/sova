import { hostLabel } from "../lib/mesh";
import { updateNeededWords } from "../lib/mesh-compat";

/** In a session's place on a host in Update needed: a whole page, or one workspace pane's body.
    Its own file, so the screen is fetched on demand (the notices beside it stay in the chat's load). */
export function HostUpdatePage(props: { host: string }) {
  const words = () => updateNeededWords(hostLabel(props.host));
  return (
    <div class="center-fill" data-testid="host-update-page">
      <div class="empty">
        <p class="empty-title">{words().title}</p>
        <p class="empty-body">{words().body}</p>
        <a class="button empty-action" href="#/mesh">
          See Hosts
        </a>
      </div>
    </div>
  );
}
