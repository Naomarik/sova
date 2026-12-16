/**
 * The page's rules for the area an extension draws itself at the top of the session list (the `view`
 * control, src/lib/list-top.ts), run in the sealed box (src/lib/card-box.ts). What the drawing sends
 * is a stranger's: each message is checked here against what is drawn now for its own extension, and
 * can only choose one of its options, run one of its declared commands or open its own page. The
 * page knows whose frame it is, so no message names an extension. Pure: ListTopView wires it.
 *
 * A call is `{id, call, args}`; its answer `{re: id, ok: true}` or `{re: id, ok: false, reason}`.
 */
import { extHref } from "./ext-route";
import { cardBoxSupported } from "./card-box";
import { isTopRoute, type TopPlace } from "./list-top";
import type { ViewRefusal } from "./list-top-refusal";

export type ViewAct = { do: "choose"; control: string; option: string } | { do: "run"; command: string } | { do: "open"; href: string };

/** An area with no drawing, by its extension's title. */
export const drawingFailed = (title: string): string => `${title}'s drawing couldn't be shown.`;

/** Whether this browser can hold the box (Chromium): elsewhere no area is drawn and the other controls stand alone. */
export const listTopViewSupported = (): boolean => cardBoxSupported(globalThis.HTMLIFrameElement?.prototype);

const exactly = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).every((k) => keys.includes(k));
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** One message of the drawing's → what it asks, the reason it can't, or null when there is nothing to answer. */
export function readViewCall(raw: unknown, place: Pick<TopPlace, "id" | "lines" | "commands">): { id: number; act: ViewAct } | { id: number; reason: ViewRefusal } | null {
  if (!isPlain(raw) || !Number.isSafeInteger(raw.id)) return null;
  const id = raw.id as number;
  const no = (reason: ViewRefusal) => ({ id, reason });
  const args = raw.args;
  if (!exactly(raw, ["id", "call", "args"]) || !isPlain(args)) return no("malformed");
  switch (raw.call) {
    case "choose": {
      const { control, option } = args;
      if (!exactly(args, ["control", "option"]) || typeof control !== "string" || typeof option !== "string") return no("malformed");
      for (const line of place.lines)
        for (const c of line) {
          if ((c.kind !== "tabs" && c.kind !== "menu") || c.id !== control) continue;
          const o = c.options.find((x) => x.id === option);
          if (!o) return no("unknown");
          return o.refused ? no("labels") : { id, act: { do: "choose", control, option } };
        }
      return no("unknown");
    }
    case "run": {
      const { command } = args;
      if (!exactly(args, ["command"]) || typeof command !== "string") return no("malformed");
      return place.commands.includes(command) ? { id, act: { do: "run", command } } : no("unknown");
    }
    case "open": {
      const { route } = args;
      if (!exactly(args, ["route"]) || (route !== undefined && !isTopRoute(route))) return no("malformed");
      return { id, act: { do: "open", href: extHref(place.id, (route as string | undefined) || null) } };
    }
    default:
      return no("malformed");
  }
}

/** The drawing the person's last press was in, while that press is unused; null once they pressed anywhere else. */
let pressedIn: object | null = null;

/**
 * One press buys one action. A press in a drawing counts until it is used, until the person presses
 * anywhere else in the page (Show All, a tab, another extension's drawing), or until the browser no
 * longer says they acted in the box (`active`, its last 5 s).
 */
export function createPressGate() {
  const me = {};
  return {
    pressed: () => void (pressedIn = me),
    elsewhere: () => void (pressedIn = null),
    /** Use the press up, if there is one. */
    take(active: boolean): boolean {
      const ok = pressedIn === me && active;
      if (ok) pressedIn = null;
      return ok;
    },
  };
}

/** Messages taken at once, and then a second. */
export const VIEW_CALLS_BURST = 30;
export const VIEW_CALLS_PER_S = 10;
/** Messages over that, with no pause long enough to earn the whole burst back, after which the box is taken away. */
export const VIEW_CALLS_STOP = 300;

/** Takes a drawing's messages at a bounded rate: "ok", "over" (refused), or "stop" (a flood). */
export function createCallLimit(now: () => number = () => performance.now()) {
  let left = VIEW_CALLS_BURST;
  let at = now();
  let over = 0;
  return (): "ok" | "over" | "stop" => {
    const t = now();
    left = Math.min(VIEW_CALLS_BURST, left + ((t - at) / 1000) * VIEW_CALLS_PER_S);
    at = t;
    if (left >= VIEW_CALLS_BURST) over = 0;
    if (left >= 1) {
      left -= 1;
      return "ok";
    }
    return ++over >= VIEW_CALLS_STOP ? "stop" : "over";
  };
}

/** A drawing that takes the keyboard focus this often in VIEW_FOCUS_MS is taken away: what the person types must land where they type it. */
export const VIEW_FOCUS_STOP = 3;
export const VIEW_FOCUS_MS = 10_000;

/** Two presses this close on a command are one double click: it runs once. */
export const VIEW_RUN_AGAIN_MS = 500;

/** The areas drawn share a quarter of the window, whatever height each asked for. */
export const viewHeightCss = (height: number, areas: number): string => `min(${height}px, ${25 / Math.max(1, areas)}vh)`;
