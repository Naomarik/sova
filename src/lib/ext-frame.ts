/**
 * Where an extension's page is and when its frame last loaded, whatever draws or refreshes the frame: a refresh keeps the
 * page's place, and a frame drawn again (its page was off, or not there) opens at that place too, never at the first one.
 */
import { createSignal, type Accessor } from "solid-js";
import { extFrameSrc } from "./ext-route";

/** What this needs of the iframe (a test's own has just these). */
export interface FrameEl {
  src: string;
  contentWindow: { location: { reload(): void } } | null;
}

export interface ExtFrame {
  /** The extension's own route now, as far as it has told us (null: its home). */
  sub: Accessor<string | null>;
  setSub(sub: string | null): void;
  /** The URL a new frame, a new tab or a refresh that can't reach the frame opens. */
  src(): string;
  /** A new frame is drawn, its document loading from `src()`. */
  attach(el: FrameEl): void;
  /** Load the document again. The frame's own address, its place in the hash, stays. */
  refresh(): void;
  /** When the document last started loading, on `now`'s clock. */
  loadedAt(): number;
}

export function createExtFrame(id: string, first: string | null, now: () => number = () => performance.now()): ExtFrame {
  const [sub, setSub] = createSignal(first);
  const src = () => extFrameSrc(id, sub());
  let frame: FrameEl | undefined;
  let loadedAt = -Infinity;
  return {
    sub,
    setSub,
    src,
    attach(el) {
      frame = el;
      loadedAt = now();
    },
    refresh() {
      loadedAt = now();
      try {
        frame?.contentWindow?.location.reload();
      } catch {
        // It navigated away from Sova's origin: back to its page.
        if (frame) frame.src = src();
      }
    },
    loadedAt: () => loadedAt,
  };
}
