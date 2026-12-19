import { onCleanup, onMount, Show } from "solid-js";
import { chatsFolderInfo, folderWarning, moveRunning, refreshChatsFolder } from "../lib/chats-folder";
import { tildePath } from "../lib/format";
import { home } from "../lib/ui-state";
import { Banner } from "./ui";
import "./ChatsFolderSetting.css";

/** Read the folder again every 500 ms while a move runs, else every 30 s (the Settings row and the chat list share it). */
function usePolling(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gone = false;
  const tick = async () => {
    const i = await refreshChatsFolder();
    if (gone) return;
    timer = setTimeout(tick, moveRunning(i?.move) ? 500 : 30_000);
  };
  onMount(() => void tick());
  onCleanup(() => {
    gone = true;
    clearTimeout(timer);
  });
}

/** The chat list's warning when the chats folder is missing or not known (instead of a list that looks empty). */
export function ChatsFolderMissing() {
  usePolling();
  return (
    <Show when={folderWarning(chatsFolderInfo(), (p) => tildePath(p, home()))}>
      {(w) => (
        <div class="transcript-banner">
          <Banner tone="warn" title={w().title} body={w().body} />
        </div>
      )}
    </Show>
  );
}
