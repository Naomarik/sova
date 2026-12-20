/**
 * Settings kit (item 50(b)): the page's needs-write banners, a drawer PageView calls above the sections while a form's
 * read says it needs a write (`form.needsWrite()`, the screen's own reason in its words). One warn banner per such
 * form under `frame:<screen>#needs-write` (title the form label, body the reason); a screen whose page can say it
 * passes NEEDS_WRITE_BANNER_DRAWER as PageView's `rowDrawers.needsWrite`. Own module, not the shared page chunk.
 */
import { For, Show, type JSX } from "solid-js";
import type { NeedsWriteDrawerProps } from "../../../shared/settings-kit";
import { Banner } from "../ui";

export function NeedsWriteBanners(props: NeedsWriteDrawerProps): JSX.Element {
  return (
    <For each={props.forms}>
      {(form) => (
        <Show when={form.needsWrite()}>
          {(reason) => (
            <div data-item={`frame:${props.screen}#needs-write`}>
              <Banner tone="warn" title={form.label} body={reason()} />
            </div>
          )}
        </Show>
      )}
    </For>
  );
}

/** The drawer PageView calls for a page whose form says it needs a write (`rowDrawers.needsWrite`). */
export const NEEDS_WRITE_BANNER_DRAWER = (props: NeedsWriteDrawerProps): unknown => NeedsWriteBanners(props);
