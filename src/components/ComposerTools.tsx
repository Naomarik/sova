import { createUniqueId } from "solid-js";
import { PaneScopeProvider } from "../lib/pane-scope";
import { AttachmentPicker, type AttachControl } from "./ComposerAttachments";
import { ComposerMenu } from "./ComposerMenu";
import { VoiceButton, type VoiceControl } from "./VoiceInput";

/** The main composer's mic and plus, in its order, for a message box that isn't a chat's own: the plus holds
    Attach images alone. First in the box's `.composer-row`. */
export function ComposerTools(props: { voice: VoiceControl; attach: AttachControl; path: string; onRefocus(): void }) {
  // Its own ids: the chat's composer behind this box has the same menu.
  const id = createUniqueId();
  return (
    <PaneScopeProvider value={{ id, label: () => null }}>
      <VoiceButton voice={props.voice} />
      <ComposerMenu attachOnly disabled={false} path={props.path} reason={null} onAttach={() => props.attach.pick()} onRefocus={() => props.onRefocus()} />
      <AttachmentPicker attach={props.attach} />
    </PaneScopeProvider>
  );
}
