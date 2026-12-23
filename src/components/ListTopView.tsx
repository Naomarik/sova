import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show, untrack } from "solid-js";
import { getDrawingRuns, getListTopView, setDrawingRuns } from "../lib/api";
import { onExtensionReloaded } from "../lib/extension-reloads";
import { openCardBox, themeNow, wallFrame, type CardBoxHost } from "../lib/card-box-host";
import type { TopPlace } from "../lib/list-top";
import { REFUSED, type ViewRefusal } from "../lib/list-top-refusal";
import { createCallLimit, createPressGate, drawingFailed, listTopViewSupported, readViewCall, VIEW_FOCUS_MS, VIEW_FOCUS_STOP, VIEW_RUN_AGAIN_MS, viewHeightCss, type ViewAct } from "../lib/list-top-view";
import { toast } from "../lib/ui-state";
// The box's own rule (`.card-view-box`), then this area's.
import "../data-cards.css";
import "../list-top-view.css";

export interface ListTopViewProps {
  /** The extension's place, with its `view`. */
  place: TopPlace;
  /** How many areas are drawn now: they share a quarter of the window. */
  areas: number;
  /** The ready-made controls' own choose, for this extension. */
  choose(control: string, option: string): boolean;
  /** The ready-made button's own run: its question, its waiting and its words. */
  run(command: string): Promise<{ ok: boolean; reason?: "busy" | "declined" }>;
}

/** Why there is no drawing: it failed, Sova stopped it, or its code waits for approval. */
type Down = "failed" | "stopped" | "changed";

/**
 * The area an extension draws itself at the top of the session list, in the sealed box a card's view
 * runs in (src/lib/card-box.ts): told its answer's `data`, its own current choices and the theme,
 * and nothing about sessions. What it sends is checked by src/lib/list-top-view.ts. Its height is
 * its answer's, so it never moves the list by itself, and Sova's line about what the filter hides is
 * the pane's, outside this frame.
 *
 * The frame is there only while the page is looked at and the code is what you approved: away, it is
 * gone with all it was running, and back, it starts anew from the same data and choices.
 */
export default function ListTopView(props: ListTopViewProps) {
  const [down, setDown] = createSignal<Down | null>(null);
  const [attempt, setAttempt] = createSignal(0);
  const [looked, setLooked] = createSignal(!document.hidden);
  const onLook = () => setLooked(!document.hidden);
  document.addEventListener("visibilitychange", onLook);
  onCleanup(() => document.removeEventListener("visibilitychange", onLook));

  const path = createMemo(() => props.place.view?.view);
  // Another program, the same one approved again, or the page looked at again, is another try.
  createEffect(on([path, () => props.place.changed, looked], () => setDown(null), { defer: true }));
  // Its code was reloaded (Development mode): the new drawing takes the old one's place.
  onCleanup(
    onExtensionReloaded((id) => {
      if (id !== props.place.id) return;
      setAttempt((n) => n + 1);
      setDown(null);
    }),
  );
  const why = (): Down | null => (props.place.changed ? "changed" : down());
  const words = () => {
    const t = props.place.title;
    return why() === "changed" ? `${t} changed, so its drawing is off until you approve it.` : why() === "stopped" ? `${t}'s drawing was stopped.` : drawingFailed(t);
  };
  const height = () => ({ height: viewHeightCss(props.place.view?.height ?? 0, props.areas) });
  /** One frame per program, try and look at the page. */
  const running = createMemo(() => (looked() && !why() && path() ? `${attempt()} ${path()}` : null));

  return (
    <Show when={listTopViewSupported() && props.place.view}>
      <Show
        when={!why()}
        fallback={
          <p class="list-top-view-down">
            <span>{words()}</span>
            <Show when={why() !== "changed"}>
              <button
                type="button"
                class="button button-sm button-ghost"
                onClick={() => {
                  setAttempt((n) => n + 1);
                  setDown(null);
                }}
              >
                Reload
              </button>
            </Show>
          </p>
        }
      >
        {/* Its height stands while the frame loads or is away, so the list below never jumps. */}
        <Show when={running()} keyed fallback={<div class="list-top-view" style={height()} />}>
          {(_) => <Area {...props} style={height()} onDown={setDown} />}
        </Show>
      </Show>
    </Show>
  );
}

function Area(props: ListTopViewProps & { style: { height: string }; onDown(d: Down): void }) {
  let shell!: HTMLIFrameElement;
  let box: CardBoxHost | undefined;
  let shellReady = false;
  let code: string | null = null;
  const id = props.place.id;
  const { view, label } = props.place.view!;
  const title = props.place.title;
  const abort = new AbortController();
  const gate = createPressGate();
  const limit = createCallLimit();
  let ran = -Infinity;
  let busy = false;
  let grabs: number[] = [];
  const [ask, setAsk] = createSignal<((yes: boolean) => void) | null>(null);

  const gone = () => abort.signal.aborted;
  const fail = (reason: string, how: Down = "failed") => {
    if (gone()) return;
    // The extension's own words go to whoever builds it, never onto Sova's page.
    console.warn(`[${id}] the drawing at the top of the session list: ${reason}`);
    props.onDown(how);
  };
  const flood = () => fail("it sent far too many messages", "stopped");
  // Plain JSON, never the page's store proxies (they can't cross into the box).
  const told = () => JSON.parse(JSON.stringify({ data: props.place.view?.data ?? null, choices: props.place.choices })) as { data: unknown; choices: Record<string, string> };
  const start = () => {
    if (code !== null && shellReady) box?.load(code, { ...untrack(told), theme: themeNow().theme });
  };

  /** The first action of a drawing's asks, once: the yes is this extension's drawing's alone, kept by Sova. */
  const allowed = async (): Promise<boolean> => {
    if (await getDrawingRuns(id)) return true;
    if (gone()) return false;
    const yes = await new Promise<boolean>((resolve) => setAsk(() => resolve));
    setAsk(null);
    if (!gone()) box?.focus();
    if (yes) await setDrawingRuns(id, true);
    return yes;
  };
  const run = async (command: string): Promise<ViewRefusal | null> => {
    if (busy || performance.now() - ran < VIEW_RUN_AGAIN_MS) return "busy";
    busy = true;
    try {
      if (!(await allowed()) || gone()) return "declined";
      ran = performance.now();
      const end = await props.run(command);
      return end.ok ? null : (end.reason ?? "failed");
    } catch (err) {
      toast(`Nothing ran: ${err instanceof Error ? err.message : String(err)}`);
      return "failed";
    } finally {
      busy = false;
    }
  };
  const act = async (a: ViewAct): Promise<ViewRefusal | null> => {
    if (a.do === "run") return run(a.command);
    if (a.do === "choose") return props.choose(a.control, a.option) ? null : "unknown";
    location.hash = a.href;
    return null;
  };
  const onApi = async (msg: unknown, active: boolean) => {
    const pace = limit();
    if (pace === "stop") return flood();
    const call = readViewCall(msg, props.place);
    if (!call) return;
    const reason = pace === "over" ? "too-many" : "reason" in call ? call.reason : gate.take(active) ? await act(call.act) : "press";
    if (!gone()) box?.send(reason ? { re: call.id, ok: false, reason } : { re: call.id, ok: true });
  };

  onMount(() => {
    const opened = (box = openCardBox(shell, {
      onReady() {
        shellReady = true;
        start();
      },
      onError(message) {
        if (!message.startsWith(REFUSED)) fail(message);
        else if (limit() === "stop") flood();
        else console.warn(`[${id}] its drawing didn't handle this: ${message}`);
      },
      onPress: gate.pressed,
      onFocusTaken() {
        const t = performance.now();
        grabs = [...grabs.filter((g) => t - g < VIEW_FOCUS_MS), t];
        if (grabs.length >= VIEW_FOCUS_STOP) fail("it kept taking the keyboard focus", "stopped");
      },
      onApi: (msg, active) => void onApi(msg, active),
    }));
    // The person went on to something else on the page: a press kept from before no longer counts.
    const elsewhere = ["pointerdown", "keydown", "click"] as const;
    for (const type of elsewhere) addEventListener(type, gate.elsewhere, true);
    onCleanup(() => {
      abort.abort();
      ask()?.(false);
      for (const type of elsewhere) removeEventListener(type, gate.elsewhere, true);
      opened.dispose();
    });
    getListTopView(id, view, abort.signal).then(
      (r) => {
        if (gone()) return;
        if (!r.ok) return fail(r.error, r.hash === "changed" ? "changed" : "failed");
        code = r.code;
        start();
      },
      (err) => fail(err instanceof Error ? err.message : String(err)),
    );
  });
  // A new answer or a choice made anywhere: the drawing hears it, without a reload.
  createEffect(
    on(
      () => JSON.stringify(told()),
      (now) => box?.send({ push: "update", ...(JSON.parse(now) as ReturnType<typeof told>) }),
      { defer: true },
    ),
  );

  return (
    <>
      <div class="list-top-view" style={props.style}>
        <iframe
          ref={(el) => {
            wallFrame(el);
            shell = el;
          }}
          class="card-view-box"
          title={`${label} (${title})`}
        />
      </div>
      <Show when={ask()}>
        {(answer) => (
          <div
            class="banner banner-warn banner-compact list-top-view-ask"
            role="group"
            aria-label={`Let ${title} run its own actions from its drawing?`}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              e.stopPropagation();
              answer()(false);
            }}
          >
            <div class="banner-main">
              <p class="banner-title">Let {title} run its own actions from its drawing?</p>
              <p class="banner-body">A press in the drawing can then start them without asking again. You can take this back on {title}'s page.</p>
            </div>
            <div class="banner-action">
              <button ref={(el) => queueMicrotask(() => el.focus())} type="button" class="button button-sm button-primary" onClick={() => answer()(true)}>
                Allow
              </button>
              <button type="button" class="button button-sm button-ghost" onClick={() => answer()(false)}>
                Not Now
              </button>
            </div>
          </div>
        )}
      </Show>
    </>
  );
}
