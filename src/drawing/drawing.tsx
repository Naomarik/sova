/**
 * Sova's text and drawings for an extension's own page (§app.extensions/drawings): the whole interface of
 * `/design/drawing.js`. It mounts the chat's own `<Markdown>` component, so whatever changes how a chat's reply is
 * drawn changes this with the next build; nothing here draws anything itself. The build emits it as one file with its
 * CSS beside it (scripts/drawing-module.ts), and the server serves the two at fixed addresses (server/app.ts).
 *
 * An extension's page outlives a Sova update, so a call never changes meaning under a version: a change a page must
 * follow raises DRAWING.
 */
import { createEffect, createSignal } from "solid-js";
import { render } from "solid-js/web";
import { mountLinkMenu } from "../components/LinkContextMenu";
import { Markdown } from "../components/Markdown";
import { PageRegions } from "../components/PageRegions";
import { refreshLinkNetworks } from "../lib/link-networks";
import { installOutsideLinkClicks } from "../lib/link-open";
import { isThisComputerHost } from "../lib/link-reach";
import type { OutsideSova } from "../lib/markdown";
import { setOutsideSova } from "../lib/outside-sova";
import { announcement, lightbox, toasts } from "../lib/ui-state";
import { leftOut } from "./left-out";
import "./drawing.css";

/** The version of this interface. */
export const DRAWING = 1;

export interface Drawn {
  /** Draws `text` in place of what is there; a drawing that didn't change keeps its state. */
  update(text: string): void;
  /** Empties the element and lets go of everything drawn in it. */
  destroy(): void;
}

setOutsideSova();

const OUTSIDE: OutsideSova = { app: "/", leftOut };

/** What each element shows now: drawing into it again replaces that. */
const shown = new WeakMap<Element, Drawn>();

/** The page's one region of Sova's: the toast stack, the status region, the image viewer and the link menu the drawings
    speak through. Out of the page's flow, and no stacking context, so it takes no room and a toast sits above the page. */
let region: HTMLElement | undefined;

/**
 * Makes the region at the first drawing, and puts it back at the end of the body whenever the page has taken it out
 * (it emptied or replaced its body): before each drawing, each press on one, and each thing it is to show.
 */
function placeRegion() {
  if (region?.isConnected) return;
  if (region) {
    // Taken out while it was open, the viewer keeps saying so and could never be shown again.
    region.querySelector("dialog[open]")?.removeAttribute("open");
    document.body.append(region);
    return;
  }
  const host = document.createElement("div");
  // Inline, over whatever the page's own rules say of a `body > div`.
  host.style.cssText = "position:absolute;top:0;left:0;width:0;height:0;margin:0;padding:0;border:0";
  document.body.append(host);
  region = host;
  render(() => {
    // Ahead of the viewer's own effect, which shows it: a picture can arrive after the page changed.
    createEffect(() => {
      toasts();
      announcement();
      lightbox();
      placeRegion();
    });
    return <PageRegions mount={host} />;
  }, host);
  mountLinkMenu(host);
  // On another device, a link to this computer opens where it answers from there, as in a chat.
  if (!isThisComputerHost(location.hostname)) void refreshLinkNetworks();
}

/** Empties an element the page gave us; the region stays when that element is the body itself. */
const empty = (element: Element) => {
  for (const node of [...element.childNodes]) if (node !== region) node.remove();
};

const asText = (text: unknown) => (typeof text === "string" ? text : text == null ? "" : String(text));

/** Draws Markdown, `vis` drawings included, into `element` as a chat draws a reply. */
export function drawMarkdown(element: Element, text: string): Drawn {
  if (!(element instanceof Element)) throw new TypeError("drawMarkdown needs an element to draw into.");
  shown.get(element)?.destroy();
  empty(element);
  let dispose: (() => void) | undefined;
  let set: ((text: string) => void) | undefined;
  let gone = false;
  const clear = () => {
    const d = dispose;
    dispose = set = undefined;
    try {
      d?.();
    } finally {
      empty(element);
    }
  };
  /** Never a throw into the extension's page: text that can't be drawn at all is shown as it was written. */
  const plain = (source: string, error: unknown) => {
    console.error("[sova drawing] couldn't draw this text, so its source is shown:", error);
    try {
      clear();
    } catch {
      /* what was half drawn is gone from the element either way */
    }
    const pre = document.createElement("pre");
    pre.className = "vis-source";
    pre.textContent = source;
    element.append(pre);
  };
  const draw = (source: string) => {
    try {
      if (set) {
        placeRegion();
        return set(source);
      }
      empty(element);
      placeRegion();
      const [current, setCurrent] = createSignal(source);
      const root = document.createElement("div");
      root.className = "sova-drawing";
      installOutsideLinkClicks(root);
      for (const type of ["pointerdown", "keydown", "click"]) root.addEventListener(type, placeRegion, true);
      element.insertBefore(root, region?.parentNode === element ? region : null);
      dispose = render(() => <Markdown text={current()} outside={OUTSIDE} />, root);
      set = setCurrent;
    } catch (error) {
      plain(source, error);
    }
  };
  const drawn: Drawn = {
    update(next) {
      if (!gone) draw(asText(next));
    },
    destroy() {
      if (gone) return;
      gone = true;
      if (shown.get(element) === drawn) shown.delete(element);
      try {
        clear();
      } catch (error) {
        console.error("[sova drawing]", error);
      }
    },
  };
  shown.set(element, drawn);
  draw(asText(text));
  return drawn;
}
