/**
 * The toolkit a drawing at the top of the session list imports as `sova:list-top` (extension
 * contract 25). Bundled into the extension's view module by server/card-views.ts and run only in the
 * sealed box (src/lib/card-box.ts); the page answers its calls for that extension alone
 * (src/lib/list-top-view.ts). Solid is Sova's own copy, shared with the view.
 *
 *   import { listTop, mount } from "sova:list-top";
 *   mount(() => <button onClick={() => listTop.choose("client", "acme")}>{listTop.data<{ n: number }>().n}</button>);
 */
import { createSignal, type JSX } from "solid-js";
import { render } from "solid-js/web";
import { REFUSED, type ViewRefusal } from "../lib/list-top-refusal";

export interface ThemeInfo {
  name: string;
  scheme: "light" | "dark";
}
type Choices = Readonly<Record<string, string>>;
interface Box {
  init: { data: unknown; choices: Choices; theme: ThemeInfo };
  post(m: unknown): void;
  on(fn: (m: unknown) => void): () => void;
}

/** A call Sova refused: `reason` says why. */
export class ListTopError extends Error {
  readonly reason: ViewRefusal;
  constructor(reason: ViewRefusal) {
    super(`${REFUSED}${reason}`);
    this.reason = reason;
  }
}

const box = (globalThis as unknown as { __sovaCardBox?: Box }).__sovaCardBox;
if (!box?.init?.choices) throw new Error("sova:list-top runs only in a drawing at the top of the session list.");

const [data, setData] = createSignal<unknown>(box.init.data);
const [choices, setChoices] = createSignal<Choices>(box.init.choices);
const [theme, setTheme] = createSignal<ThemeInfo>(box.init.theme);

let seq = 0;
const pending = new Map<number, { resolve(): void; reject(e: Error): void }>();

box.on((raw) => {
  const m = raw as { re?: number; ok?: boolean; reason?: ViewRefusal; push?: string; data?: unknown; choices?: Choices; theme?: ThemeInfo };
  if (typeof m?.re === "number") {
    const p = pending.get(m.re);
    pending.delete(m.re);
    if (m.ok) p?.resolve();
    else p?.reject(new ListTopError(m.reason ?? "malformed"));
  } else if (m?.push === "update" && m.choices) {
    setData(() => m.data);
    setChoices(m.choices);
  } else if (m?.push === "theme" && m.theme) setTheme(m.theme);
});

function call(op: string, args: Record<string, unknown>): Promise<void> {
  const id = ++seq;
  return new Promise<void>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    box!.post({ id, call: op, args });
  });
}

/** What the drawing sees and may ask. Every read is a Solid signal. Every call needs a press of the person's in the drawing, one each. */
export const listTop = {
  /** The `data` of the extension's last answer. */
  data: <D = unknown>() => data() as D,
  /** What is chosen now in each of the extension's tabs and menus that are drawn: control id to option id. */
  choices,
  theme,
  /** Choose an option of one of the extension's own controls, as a press on it would. */
  choose: (control: string, option: string) => call("choose", { control, option }),
  /** Run one of the extension's own declared commands. The person is asked the first time. */
  run: (command: string) => call("run", { command }),
  /** Open the extension's own page, at one of its routes. */
  open: (route?: string) => call("open", route === undefined ? {} : { route }),
};

/** Draw the view into its box. */
export function mount(view: () => JSX.Element): void {
  render(view, document.getElementById("root") ?? document.body);
}
