import { createEffect, createResource, createSignal, For, onCleanup, Show } from "solid-js";
import { ANTIGRAVITY_PROVIDER, type AntigravityInfo } from "../../shared/antigravity";
import { checkAntigravity, getAntigravity } from "../lib/api";
import {
  ANTIGRAVITY_INTRO,
  antigravityChip,
  antigravityFacts,
  antigravityLine,
  bucketLabel,
  bucketReset,
  checkButton,
  checkedText,
  usageError,
  usageMeta,
  usedPct,
} from "../lib/antigravity-account";
import { loadModels, modelList } from "../lib/models";
import { Banner, Chip } from "./ui";
import { RetryButton, sentence } from "./WorkerSlotRow";
import { backgroundReads } from "../lib/request-gate";

const message = (err: unknown) => sentence(err instanceof Error ? err.message : String(err));

/** A line whose `command` parts (between backticks) are code. */
function Words(props: { text: string }) {
  return (
    <For each={props.text.split("`")}>
      {(part, i) => (i() % 2 === 1 ? <code>{part}</code> : <>{part}</>)}
    </For>
  );
}

/**
 * Settings → Accounts → Antigravity (§app/antigravity-provider), listed while Settings → Experimental's switch is on:
 * what Google's agy program answered about itself (installed, new enough, signed in) with Check Again, which starts
 * agy and asks it (no model call), then the plan's usage limits from agy's own usage command, with their time. Sova
 * never reads the sign-in, so there is no Sign In here: agy is signed in from the terminal.
 */
export function AntigravityAccountSection(props: { onInfo?: (info: AntigravityInfo) => void }) {
  const [info, { mutate, refetch }] = createResource(async () => {
    const i = await getAntigravity();
    props.onInfo?.(i);
    return i;
  });
  const loaded = () => (info.error ? undefined : info());
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  void loadModels().catch(() => {});
  const modelCount = () => (modelList() ?? []).filter((m) => m.provider === ANTIGRAVITY_PROVIDER).length;

  // A check the server runs that this tab didn't start: read again until it's over (never stuck on Checking…).
  createEffect(() => {
    const wait = checkButton(loaded(), busy()).rereadInMs;
    if (wait === null) return;
    // A follow-up read the server is already working for: a background read, gated once.
    const timer = setTimeout(() => void backgroundReads.run(async () => refetch()), wait);
    onCleanup(() => clearTimeout(timer));
  });

  const check = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await checkAntigravity();
      mutate(next);
      props.onInfo?.(next);
      // A new sign-in or catalog changes what the model menu lists.
      void loadModels().catch(() => {});
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class="settings-delegate accounts-settings" aria-labelledby="settings-antigravity-title" data-testid="antigravity-account">
      <div class="settings-type-head">
        <h3 class="settings-type-title" id="settings-antigravity-title">
          Antigravity
        </h3>
      </div>
      <p class="settings-intro">{ANTIGRAVITY_INTRO}</p>

      <Show when={info.error}>
        <Banner tone="error" title="Couldn't read Antigravity's status." body={message(info.error)} action={<RetryButton label="Try Again" onClick={() => void refetch()} />} />
      </Show>

      <Show when={loaded()}>
        {(i) => {
          const chip = () => antigravityChip(i().status);
          const line = () => antigravityLine(i().status);
          const button = () => checkButton(i(), busy());
          const checking = () => button().checking;
          return (
            <>
              <ol class="accounts-logins">
                <li class="accounts-login" data-login="antigravity">
                  <div class="accounts-login-text">
                    <span class="accounts-login-name">Google's Antigravity program</span>
                    <Show when={antigravityFacts(i().status, modelCount()).length}>
                      <span class="accounts-login-fact">{antigravityFacts(i().status, modelCount()).join(" · ")}</span>
                    </Show>
                    <Show when={line()}>
                      {(l) => (
                        <span class="accounts-login-fact">
                          <Words text={l()} />
                        </span>
                      )}
                    </Show>
                    <Show when={checkedText(i().status)}>{(t) => <span class="accounts-login-fact">{t()}</span>}</Show>
                  </div>
                  <span class="accounts-login-chips">
                    <Chip tone={chip().tone}>{chip().text}</Chip>
                  </span>
                  <div class="accounts-login-actions">
                    <button type="button" class="button button-sm" aria-busy={checking()} aria-disabled={checking()} onClick={() => !checking() && void check()}>
                      {button().label}
                    </button>
                  </div>
                </li>
              </ol>
              <Show when={error()}>{(e) => <p class="field-error">{e()}</p>}</Show>

              <Show when={i().usage && (i().usage!.groups.length > 0 || i().usage!.error)}>
                <section class="antigravity-usage" aria-labelledby="settings-antigravity-usage">
                  <h4 class="settings-type-title" id="settings-antigravity-usage">
                    Usage limits
                  </h4>
                  <For each={i().usage!.groups}>
                    {(g) => (
                      <div class="antigravity-usage-group" role="group" aria-label={g.name}>
                        <p class="accounts-login-name">{g.name}</p>
                        <Show when={g.models}>{(m) => <p class="accounts-login-fact">{m()}</p>}</Show>
                        <For each={g.buckets}>
                          {(b) => {
                            const pct = () => usedPct(b);
                            return (
                              <div class="meter">
                                <p class="meter-head">
                                  <span class="meter-label">{bucketLabel(b)}</span>
                                  <span class="meter-value">
                                    {pct()}%<span class="meter-of"> used</span>
                                  </span>
                                </p>
                                <div class="meter-track" aria-hidden="true">
                                  <span class={`meter-fill${pct() >= 100 ? " meter-fill-error" : pct() >= 80 ? " meter-fill-warn" : ""}`} style={{ "--meter-pct": `${Math.min(100, pct())}%` }} />
                                </div>
                                <Show when={bucketReset(b)}>{(r) => <p class="meter-context" title={b.resetsAt}>{r()}</p>}</Show>
                              </div>
                            );
                          }}
                        </For>
                      </div>
                    )}
                  </For>
                  <Show when={usageError(i())}>{(e) => <p class="field-hint">{e()}</p>}</Show>
                  <Show when={usageMeta(i())}>{(m) => <p class="field-hint">{m()}</p>}</Show>
                </section>
              </Show>
            </>
          );
        }}
      </Show>
    </section>
  );
}
