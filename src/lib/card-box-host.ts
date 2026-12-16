/**
 * The page's half of a sealed box (src/lib/card-box.ts), shared by everything that draws in one: a
 * chat's view card, a drawing kind and the area an extension draws at the top of the session list.
 * It gives the frame its wall, listens to that frame's own shell only, gives back focus the view
 * took on its own, and follows the theme. What a view may ask is its owner's to answer (`onApi`).
 */
import { boxFocusGuard, CARD_BOX_MESSAGE, CARD_SHELL_ATTRS, cardShellDoc, cardViewDoc, fromCardBox } from "./card-box";
import { CARD_VIEW_BASE_CSS } from "./card-box-css";

let shellDocCache: string | null = null;
const shellDoc = () => (shellDocCache ??= cardShellDoc(cardViewDoc(CARD_VIEW_BASE_CSS)));

/** The theme in use, as the box takes it: every token on the page's root, and whether it is light or dark. */
export function themeNow(): { css: string; theme: { name: string; scheme: "light" | "dark" } } {
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const decls: string[] = [];
  for (let i = 0; i < cs.length; i++) {
    const name = cs[i]!;
    if (name.startsWith("--")) decls.push(`${name}:${cs.getPropertyValue(name).trim().replace(/[<>{}]/g, "")}`);
  }
  const scheme = root.dataset.theme === "light" ? "light" : "dark";
  decls.push(`--sova-scheme:${scheme}`);
  return { css: `:root{${decls.join(";")}}`, theme: { name: root.dataset.theme ?? "dark", scheme } };
}

/** The wall's attributes, set before the frame is in the page or has a document. */
export function wallFrame(el: HTMLIFrameElement): void {
  for (const [k, v] of Object.entries(CARD_SHELL_ATTRS)) el.setAttribute(k, v);
}

export interface CardBoxEvents {
  /** The shell is there: a view can be loaded (`load`). */
  onReady(): void;
  onError(message: string): void;
  /** What the view measures; left out, the box keeps the height its owner gives it and the view's is never sent. */
  onHeight?(px: number): void;
  /** The user pressed inside this box (Sova's own scripts in it say so, not the view). */
  onPress?(): void;
  /** The view took the keyboard focus on its own; it is back where it was. */
  onFocusTaken?(): void;
  /** A call of the view's. `active`: the browser saw the user act inside this box in its last few seconds. */
  onApi(msg: unknown, active: boolean): void;
}

export interface CardBoxHost {
  /** Run a view's code in a fresh document; the one before it is dropped. */
  load(code: string, init: unknown): void;
  /** Hand the running view a message: an answer to its call, or a push. */
  send(msg: unknown): void;
  /** Put the keyboard focus in the box. */
  focus(): void;
  dispose(): void;
}

/** Start the box in `shell`, a frame already walled (`wallFrame`) and in the page. */
export function openCardBox(shell: HTMLIFrameElement, on: CardBoxEvents): CardBoxHost {
  const post = (m: Record<string, unknown>) => shell.contentWindow?.postMessage({ [CARD_BOX_MESSAGE]: 1, ...m }, "*");
  const guard = boxFocusGuard(document, shell, (since) => post({ op: "focus?", since }), () => on.onFocusTaken?.());
  const onMessage = (e: MessageEvent) => {
    const m = fromCardBox(e, shell.contentWindow);
    if (!m) return;
    if (m.op === "shell-ready") on.onReady();
    else if (m.op === "height") on.onHeight?.(m.height);
    else if (m.op === "error") on.onError(m.message.split("\n")[0] ?? m.message);
    else if (m.op === "focus") guard.onBoxFocus(m.user);
    else if (m.op === "press") {
      // A key typed while the view held a focus it took on its own is no press of the user's.
      if (m.by === "pointer" || guard.holds()) on.onPress?.();
    }
    else on.onApi(m.msg, m.active === true);
  };
  addEventListener("message", onMessage);
  // The theme changes on the page's root: the box follows at once, with no reload.
  const themeWatch = new MutationObserver(() => {
    const t = themeNow();
    post({ op: "theme", css: t.css });
    post({ op: "api", msg: { push: "theme", theme: t.theme } });
  });
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme", "class"] });
  // Its document only now, with the page listening.
  shell.srcdoc = shellDoc();
  return {
    load: (code, init) => post({ op: "load", css: themeNow().css, init, code, ...(on.onHeight ? {} : { fixed: true }) }),
    send: (msg) => post({ op: "api", msg }),
    focus: () => guard.give(),
    dispose() {
      removeEventListener("message", onMessage);
      themeWatch.disconnect();
      guard.dispose();
    },
  };
}
