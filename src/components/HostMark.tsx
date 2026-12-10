/**
 * Another host's session names its host on its row: the session list's third line, and the Agents board row's third
 * line before the project. Small mono type; a dot and a word only when that host can't be fully used. A session on
 * this host carries nothing, exactly as before the mesh. Styles: src/mesh.css (`.session-host`), loaded app-wide.
 */
import { Show } from "solid-js";
import { hostLabel, peerInfo, peerUnavailable, readingOf } from "../lib/mesh";
import { rowHostState } from "../lib/mesh-details";
import { useRowTip } from "../lib/row-card-scope";

/** A peer row's host state: the host menu's word and tone, or null for a peer that can be used. */
export const rowHostOf = (host: string) => {
  const reading = readingOf(host);
  return reading ? rowHostState(reading) : null;
};

/** The host's name, with its state's dot and word when it can't be fully used. */
export function HostMark(props: { host: string }) {
  const peer = () => peerInfo(props.host);
  const why = () => (peer() ? peerUnavailable(peer()!) : null);
  const state = () => rowHostOf(props.host);
  const tip = useRowTip();
  return (
    <span
      class="session-host"
      classList={{ "session-host-warn": state()?.tone === "warn", "session-host-error": state()?.tone === "error" }}
      title={tip(why() ?? `On ${hostLabel(props.host)}`)}
      data-testid={readingOf(props.host) ? "session-row-host" : undefined}
      data-host-state={readingOf(props.host) ?? undefined}
    >
      <Show when={state()}>
        <span class="chip-dot" />
      </Show>
      <span class="session-host-name">{hostLabel(props.host)}</span>
      <Show when={state()}>{(s) => <span class="session-host-word">{s().word}</span>}</Show>
    </span>
  );
}

/** The host clause of a peer row's accessible name: the same word as its mark. */
export const hostClause = (host: string) => {
  const state = rowHostOf(host);
  if (!state) return `, on ${hostLabel(host)}`;
  return `, on ${hostLabel(host)}, ${state.word === "down" ? "which can't be reached" : state.word}`;
};
