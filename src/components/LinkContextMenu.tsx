/**
 * An outside link's own menu, on the links Markdown draws (a message's, a card's, a report's). How it
 * opens, sits and closes is every right-click or hold menu's (ContextMenu.tsx); a Markdown body's door
 * is `linkMenu.door`, keyed by the outside link under the press (`linkKeyOf`), and anything else in
 * the body keeps the browser's menu. One panel for the whole page, mounted the first time a body
 * asks for it (`mountLinkMenu`). The rows are lib/link-menu's; Open Link does what a click does
 * (lib/link-open).
 */
import { createMemo, For } from "solid-js";
import { render } from "solid-js/web";
import { linkMenuRows, linkWords, type LinkRowId } from "../lib/link-menu";
import { isAppWindow, openInThisWindow, openOutsideLink, outsideLinkAt } from "../lib/link-open";
import { copyText } from "../lib/ui-state";
import { createContextMenu } from "./ContextMenu";
import { Icon, type IconName } from "./ui";

/** The link a menu is for: its element (focus goes back there, and the menu closes when it goes away), address and words. */
export interface LinkKey {
  el: HTMLAnchorElement;
  href: string;
  text: string;
}

/** The outside links' menu. */
export const linkMenu = createContextMenu<LinkKey>();

/** A link's words without the screen reader's "(opens in a new tab)". */
const wordsOf = (a: HTMLAnchorElement): string => {
  const copy = a.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll(".visually-hidden")) hidden.remove();
  return linkWords(copy.textContent ?? "");
};

/** The outside link under `target` that belongs to the Markdown body `root` itself (a block drawn inside it has its own door), or null. */
export function linkKeyOf(target: EventTarget | null | undefined, root: HTMLElement): LinkKey | null {
  const link = outsideLinkAt(target);
  if (!link || link.a.closest(".md") !== root) return null;
  return { el: link.a, href: link.href, text: wordsOf(link.a) };
}

const ICONS: Record<LinkRowId, IconName> = { open: "external", profile: "link", copy: "copy", "copy-text": "copy" };

function LinkMenuPanel() {
  return (
    <linkMenu.Panel live={(k) => k.el.isConnected}>
      {(key, api) => {
        const rows = createMemo(() => {
          const k = key();
          return k ? linkMenuRows(k, isAppWindow()) : [];
        });
        const act = (id: LinkRowId) => {
          const k = key();
          if (!k) return;
          if (id === "open") void openOutsideLink(k.href);
          else if (id === "profile") openInThisWindow(k.href);
          else if (id === "copy") void copyText(k.href, "Link copied.");
          else void copyText(k.text, "Link text copied.");
        };
        return (
          <div class="model-menu-list" role="menu" aria-label={`Link to ${key()?.href ?? ""}`}>
            <For each={rows()}>
              {(row) => <api.Item label={row.label} aria={`${row.label}: ${key()?.href ?? ""}`} description={row.description} icon={<Icon name={ICONS[row.id]} small />} onRun={() => act(row.id)} />}
            </For>
          </div>
        );
      }}
    </linkMenu.Panel>
  );
}

let mounted = false;
/** Mounts the page's one link menu panel, once. */
export function mountLinkMenu(): void {
  if (mounted || typeof document === "undefined") return;
  mounted = true;
  const host = document.createElement("div");
  document.body.append(host);
  render(() => <LinkMenuPanel />, host);
}
