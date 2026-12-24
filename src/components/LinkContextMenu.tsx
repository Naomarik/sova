/**
 * An outside link's own menu, on the links Markdown draws (a message's, a card's, a report's). How it
 * opens, sits and closes is every right-click or hold menu's (ContextMenu.tsx); a Markdown body's door
 * is `linkMenu.door`, keyed by the outside link under the press (`linkKeyOf`), and anything else in
 * the body keeps the browser's menu. One panel for the whole page, mounted the first time a body
 * asks for it (`mountLinkMenu`). The rows are lib/link-menu's; Open Link does what a click does
 * (lib/link-open), at the address that works from this device (lib/link-reach), and so does Copy Link.
 * A link to this computer adds an "Open on" group: one row per other network it is on, each with a Copy
 * beside it. A row for a running copy not yet reachable there opens the server's holding page in a new
 * tab inside the click and asks the server to make it reachable; the holding page moves on once it is.
 * Its Copy makes it reachable first.
 */
import { createEffect, createMemo, For, on, Show } from "solid-js";
import { render } from "solid-js/web";
import { linkMenuRows, linkWords, OPEN_ON_LABEL, type LinkRowId } from "../lib/link-menu";
import { inPeerChat, reachRow, reachWaitHere, refreshLinkNetworks, routeHere, workingHref } from "../lib/link-networks";
import { isAppWindow, openInThisWindow, openOutsideLink, outsideLinkAt } from "../lib/link-open";
import { notReachableHere, unreachableFromPage, type NetworkRow } from "../lib/link-reach";
import { outsideSova } from "../lib/outside-sova";
import { announce, copyText, toast } from "../lib/ui-state";
import { createContextMenu } from "./ContextMenu";
import { Icon, type IconName } from "./ui";
import "./LinkContextMenu.css";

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

/**
 * A link Sova draws itself to a copy's port (a Running Copies Open, a port, a branch's name on Running branches):
 * the anchor carries the address as written on this computer in `data-link-as-written` (its `href` is already the
 * working one), so its menu offers the same rows as that link in a message. Its words are the address: no Copy Link Text.
 */
export function copyLinkKeyOf(target: EventTarget | null | undefined): LinkKey | null {
  const a = target instanceof Element ? target.closest<HTMLAnchorElement>("a[data-link-as-written]") : null;
  const href = a?.dataset.linkAsWritten;
  return a && href ? { el: a, href, text: href } : null;
}

/**
 * What an anchor Sova draws to a copy's port carries (a Running Copies Open, a port, a branch's name):
 * the working address, the address as written for its menu (copyLinkKeyOf), and the menu keys. Where
 * the working address still names this computer while the page is on another device, a tap opens
 * nothing and says why (`what` names the control: "Open", "the port"), and the menu is the way on: a tap
 * never makes a copy reachable, only a menu row does.
 */
export function copyLinkAttrs(asWritten: string, title: string, what: string) {
  const why = notReachableHere(what);
  const href = workingHref(asWritten);
  const dead = unreachableFromPage(href, location.hostname);
  return {
    href,
    "data-link-as-written": asWritten,
    "aria-keyshortcuts": "ContextMenu Shift+F10",
    "aria-disabled": dead ? ("true" as const) : undefined,
    title: dead ? why : title,
    onClick: (e: MouseEvent) => {
      if (!unreachableFromPage(workingHref(asWritten), location.hostname)) return;
      e.preventDefault();
      toast(why);
      announce(why);
    },
  };
}

const ICONS: Record<LinkRowId, IconName> = { open: "external", profile: "link", copy: "copy", "copy-text": "copy" };

/**
 * Copies a row's address, making the copy reachable there first when it isn't yet: the clipboard is
 * written inside the click (a ClipboardItem that waits for the answer, so a phone keeps the gesture),
 * and nothing is copied when it can't be made reachable.
 */
async function copyRow(row: NetworkRow, port: number | undefined): Promise<void> {
  if (!row.reach || port === undefined) return void copyText(row.href, "Link copied.");
  const answer = reachRow(row, port);
  const Item = typeof ClipboardItem === "function" ? ClipboardItem : null;
  try {
    if (Item && navigator.clipboard?.write) {
      const blob = answer.then((a) => {
        if (a.error) throw new Error(a.error);
        return new Blob([row.href], { type: "text/plain" });
      });
      await navigator.clipboard.write([new Item({ "text/plain": blob })]);
    } else {
      const a = await answer;
      if (a.error) throw new Error(a.error);
      await navigator.clipboard.writeText(row.href);
    }
    const { warning } = await answer;
    toast(warning ? `Link copied. ${warning}` : "Link copied.");
  } catch {
    const { error } = await answer;
    const note = error ? `${error} Nothing was copied.` : "Couldn't reach the clipboard. Nothing was copied.";
    toast(note);
    announce(note);
  }
}

function LinkMenuPanel(props: { mount?: Node }) {
  return (
    <linkMenu.Panel mount={props.mount} live={(k) => k.el.isConnected}>
      {(key, api) => {
        // Each open reads the networks again: what they carry may have changed since the page last read them.
        createEffect(on(key, (k) => k && void refreshLinkNetworks()));
        // Read again whenever the networks change: a menu open while they arrive gains its rows.
        const route = createMemo(() => {
          const k = key();
          return k ? routeHere(k.href, inPeerChat(k.el)) : null;
        });
        const rows = createMemo(() => {
          const k = key();
          return k ? linkMenuRows(k, isAppWindow(), outsideSova()) : [];
        });
        // Only Sova's own page may make a copy reachable: elsewhere a row that would have to is left out.
        const openOnRows = createMemo(() => (route()?.rows ?? []).filter((row) => !(row.reach && outsideSova())));
        const act = (id: LinkRowId) => {
          const k = key();
          const to = route()?.open ?? k?.href;
          if (!k || !to) return;
          if (id === "open") void openOutsideLink(to);
          else if (id === "profile") openInThisWindow(to);
          else if (id === "copy") void copyText(to, "Link copied.");
          else void copyText(k.text, "Link text copied.");
        };
        /** A row opens in a new tab inside the click: at once where it is reachable, else at the holding page, then asks for it. */
        const openOn = (row: NetworkRow) => {
          const port = route()?.port;
          if (!row.reach || port === undefined) return void openOutsideLink(row.href);
          void openOutsideLink(reachWaitHere(row, port));
          void reachRow(row, port);
        };
        return (
          <div class="model-menu-list" role="menu" aria-label={`Link to ${key()?.href ?? ""}`}>
            <For each={rows()}>
              {(row) => <api.Item label={row.label} aria={`${row.label}: ${row.id === "copy-text" ? (key()?.href ?? "") : (route()?.open ?? key()?.href ?? "")}`} description={row.description} icon={<Icon name={ICONS[row.id]} small />} onRun={() => act(row.id)} />}
            </For>
            <Show when={openOnRows().length}>
              <div class="popover-sep" role="separator" />
              <div class="popover-label" aria-hidden="true">
                {OPEN_ON_LABEL}
              </div>
              <div class="model-menu-group" role="group" aria-label={OPEN_ON_LABEL}>
                <For each={openOnRows()}>
                  {(row) => (
                    // A sibling of its row, not inside it: a button nested in a menuitem loses its role.
                    <div class="menu-row-side" role="none">
                      <api.Item label={row.label} aria={`${row.label}: ${row.href}`} description={row.description} disabled={row.disabled} icon={<Icon name="external" small />} onRun={() => openOn(row)} />
                      <button
                        type="button"
                        class="button button-ghost button-icon menu-row-side-button"
                        role="menuitem"
                        aria-label={`Copy Link on ${row.label.replace(/^Open on /, "")}`}
                        title={row.reach ? "Copy Link (makes it reachable there first)" : "Copy Link"}
                        disabled={!!row.disabled}
                        onClick={() => {
                          const port = route()?.port;
                          api.run(() => void copyRow(row, port));
                        }}
                      >
                        <Icon name="copy" small />
                      </button>
                    </div>
                  )}
                </For>
              </div>
            </Show>
          </div>
        );
      }}
    </linkMenu.Panel>
  );
}

let mounted = false;
/** Mounts the page's one link menu panel, once: at the end of the body, or wholly inside `into`. */
export function mountLinkMenu(into?: HTMLElement): void {
  if (mounted || typeof document === "undefined") return;
  mounted = true;
  const host = document.createElement("div");
  (into ?? document.body).append(host);
  render(() => <LinkMenuPanel mount={into} />, host);
}
