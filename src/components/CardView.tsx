import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from "solid-js";
import { checkViewData } from "../../shared/card-schema";
import { needsUpdatingText, TOOLKIT_VERSION, trustAskBody, type CardInfo } from "../../shared/transcript-cards";
import { cardDataErrorText } from "../../shared/view-cards";
import { ApiError, getCardView, runSessionCardCommand, setCardTrust } from "../lib/api";
import { CARD_BOX_UNSUPPORTED, cardBoxSupported } from "../lib/card-box";
import { openCardBox, themeNow, wallFrame, type CardBoxHost } from "../lib/card-box-host";
import "../data-cards.css";
import type { CardControls } from "../lib/card-controls";
import { answerViewCall, boxHeight } from "../lib/card-view-host";
import { CardErrorBox } from "./TranscriptKind";
import { Icon } from "./ui";

/**
 * A card that draws its author's own view, in a sealed box (§chat.transcript-cards/sealed-box): the
 * shell frame in the card's place, the view's built code from the chat's own checkout
 * (§chat.transcript-cards/building), its calls answered for this card only
 * (§chat.transcript-cards/view-api, lib/card-view-host.ts), and redrawn on every save with its
 * data, answer and state kept, because they are Sova's (§chat.transcript-cards/redraw). A view
 * that doesn't build, fails to load, throws, was built for another toolkit, gets data that doesn't
 * fit its shape, or can't be walled off in this browser draws the card's error box with Reload;
 * nothing else in the chat notices.
 */

export default function CardView(props: { card: CardInfo; ctx: CardControls }) {
  let shell: HTMLIFrameElement | undefined;
  let box: CardBoxHost | undefined;
  const [attempt, setAttempt] = createSignal(0);
  const [boxError, setBoxError] = createSignal<string | null>(null);
  const [code, setCode] = createSignal<{ hash: string; code: string } | null>(null);
  const [drawn, setDrawn] = createSignal<number | null>(null);
  const [asked, setAsked] = createSignal<number | null>(null);
  const [trustAsk, setTrustAsk] = createSignal<{ owner: string; name: string; decide(on: boolean): void } | null>(null);
  let shellReady = false;

  /** What stops the view before it is loaded: the browser, the toolkit version, the data's shape. */
  const before = createMemo((): string | null => {
    attempt();
    if (!cardBoxSupported(globalThis.HTMLIFrameElement?.prototype)) return CARD_BOX_UNSUPPORTED;
    const built = props.card.view?.toolkit ?? 0;
    if (built !== TOOLKIT_VERSION) return needsUpdatingText(built);
    const decl = props.ctx.type(props.card.type);
    if (decl?.data !== undefined) {
      const c = checkViewData(decl.data, props.card.data);
      if (!c.ok) return `its data doesn't fit: ${cardDataErrorText(c.error)}`;
    }
    return null;
  });
  const error = () => before() ?? boxError();
  const reserve = () => props.card.view?.height ?? 160;
  const height = () => boxHeight(asked() ?? drawn() ?? reserve());

  /** What the view is told: plain JSON, never the page's store proxies (they can't cross into the box). */
  const init = () => JSON.parse(JSON.stringify(initOf()));
  const initOf = () => {
    const c = props.card;
    const a = c.answer;
    const s = props.ctx.session();
    return {
      card: {
        id: c.id,
        type: c.type,
        title: c.title,
        data: c.data,
        status: c.state,
        mode: c.answerMode,
        answer: a ? { text: a.text, value: "view" in a.value ? ((a.value.view as { value?: unknown })?.value ?? null) : a.value, by: a.by, at: a.at } : null,
      },
      state: props.ctx.viewState(c.id),
      session: { id: s.id, title: s.title, canAct: props.ctx.canAct() },
      theme: themeNow().theme,
    };
  };

  const draw = () => {
    const c = code();
    if (!c || !shellReady || before()) return;
    setBoxError(null);
    box?.load(c.code, init());
  };

  // The view's code: built now, then again on every save, until the card goes away.
  const abort = new AbortController();
  onCleanup(() => abort.abort());
  const follow = async () => {
    let have: string | null = null;
    while (!abort.signal.aborted) {
      try {
        const r = await getCardView(props.ctx.session().path, props.card.type, have, have !== null, abort.signal);
        if (r.hash === have) continue;
        have = r.hash;
        if (r.ok) {
          setCode({ hash: r.hash, code: r.code });
          draw();
        } else {
          setCode(null);
          setBoxError(r.error);
          if (r.outdated) return;
        }
      } catch {
        if (abort.signal.aborted) return;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };

  const run = async (command: string, params: unknown) => {
    const path = props.ctx.session().path;
    try {
      return await runSessionCardCommand(path, props.card.id, command, params);
    } catch (err) {
      const trust = err instanceof ApiError ? (err.body as { needsTrust?: { owner?: unknown; name?: unknown } } | undefined)?.needsTrust : undefined;
      if (!trust || typeof trust.owner !== "string" || typeof trust.name !== "string") throw err;
      const owner = trust.owner;
      // The card asks once (§chat.transcript-cards/trust): Trust runs it, Not Now runs nothing.
      const yes = await new Promise<boolean>((resolve) => setTrustAsk({ owner, name: trust.name as string, decide: resolve }));
      setTrustAsk(null);
      if (!yes) throw err;
      await setCardTrust(owner, true);
      return await runSessionCardCommand(path, props.card.id, command, params);
    }
  };

  onMount(() => {
    if (!shell) return;
    const opened = (box = openCardBox(shell, {
      onReady() {
        shellReady = true;
        draw();
      },
      onHeight: setDrawn,
      onError: setBoxError,
      onApi: (msg) =>
        void answerViewCall(msg, {
          card: () => props.card,
          canAct: () => props.ctx.canAct(),
          setState: (v) => props.ctx.setViewState(props.card.id, v),
          stage: (t) => props.ctx.stage(t, true),
          answerNow: (v) => props.ctx.answerNow(props.card, v),
          pick: (v, text) => props.ctx.pick(props.card, { value: v, text }),
          run,
          resize: (h) => setAsked(h),
        }).then((reply) => reply && box?.send(reply)),
    }));
    onCleanup(opened.dispose);
    if (!before()) void follow();
  });

  // A new revision of its data, an answer given anywhere, its state, whether it can act: the view hears it.
  createEffect(
    on(
      () => [props.card.data, props.card.answer, props.card.state, props.ctx.viewState(props.card.id), props.ctx.canAct()],
      () => {
        if (shellReady && code()) box?.send({ push: "update", init: init() });
      },
      { defer: true },
    ),
  );

  const reload = () => {
    setAttempt((n) => n + 1);
    setBoxError(null);
    if (before()) return;
    if (code()) draw();
    else void getCardView(props.ctx.session().path, props.card.type).then((r) => (r.ok ? (setCode({ hash: r.hash, code: r.code }), draw()) : setBoxError(r.error)));
  };

  return (
    <div class="card-view">
      <Show when={error()}>{(why) => <CardErrorBox why={why().trim().replace(/\.$/, "")} reload={reload} />}</Show>
      <iframe
        ref={(el) => {
          wallFrame(el);
          shell = el;
        }}
        class="card-view-box"
        title={`${props.card.title} (card view)`}
        style={{ height: `${height()}px`, display: error() ? "none" : "block" }}
      />
      <Show when={trustAsk()}>
        {(a) => (
          <div class="banner banner-warn transcript-card-trust" role="group" aria-label={`Trust ${a().name}'s cards`}>
            <Icon name="attention" class="banner-icon" />
            <div class="banner-main">
              <p class="banner-title">Let {a().name}'s cards use Sova's commands for you?</p>
              <p class="banner-body">{trustAskBody(a().owner, true)}</p>
            </div>
            <div class="banner-action">
              <button type="button" class="button button-sm button-primary" onClick={() => a().decide(true)}>
                Trust {a().name}'s Cards
              </button>
              <button type="button" class="button button-sm button-ghost" onClick={() => a().decide(false)}>
                Not Now
              </button>
            </div>
          </div>
        )}
      </Show>
    </div>
  );
}
