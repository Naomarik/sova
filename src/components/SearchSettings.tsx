import { createSignal, For, onCleanup, Show } from "solid-js";
import type { SearchSettingsInfo } from "../../shared/protocol";
import { getSearchSettings, setSearchLocalService, startSearchLocalService } from "../lib/api";
import { createPoll } from "../lib/poll";
import { canRetry, engineLine, LOCAL_HINT, LOCAL_LABEL, localChip, localLine, SEARCH_INTRO, SEARCH_TITLE, settling, type ChipTone } from "../lib/search-settings";
import { announce, toast } from "../lib/ui-state";
import { Toggle } from "./form";
import { Banner } from "./ui";
import "./SearchSettings.css";

/** How often the tab reads again while nothing moves, and while Sova builds or starts the service. */
const SEARCH_POLL_MS = 5000;
const SETTLING_MS = 1500;

const chipClass = (tone: ChipTone) => `chip${tone === "neutral" ? "" : ` chip-${tone}`}`;

function Chip(props: { tone: ChipTone; word: string; testid?: string }) {
  return (
    <span class={chipClass(props.tone)} data-testid={props.testid}>
      <i class="chip-dot" />
      {props.word}
    </span>
  );
}

/**
 * Settings → Search (§app.web-search/settings): the local search service's switch and state, the
 * container engine, the search sources and the helper programs Read uses. The switch saves at once.
 * The tab reads its standing when it opens, every 5 s, and every 1.5 s while the service builds or starts.
 */
export function SearchSettingsSection() {
  const poll = createPoll<SearchSettingsInfo>(getSearchSettings, SEARCH_POLL_MS);
  const [saving, setSaving] = createSignal(false);

  // Look again soon while Sova is working on the service. A timer, not an effect on the data: an
  // answer that didn't change (still starting) changes no field, so an effect would never fire again.
  const fast = setInterval(() => {
    if (!document.hidden && settling(poll.data())) poll.refetch();
  }, SETTLING_MS);
  onCleanup(() => clearInterval(fast));

  const flip = (on: boolean, el: HTMLInputElement) => {
    if (saving()) {
      el.checked = !on;
      return;
    }
    setSaving(true);
    setSearchLocalService(on)
      .then((next) => {
        poll.set(next);
        announce(on ? "Local search service on." : "Local search service off.");
      })
      .catch((err: Error) => {
        el.checked = !on;
        toast(`Couldn't turn the local search service ${on ? "on" : "off"}. ${err.message}`);
      })
      .finally(() => setSaving(false));
  };

  const retry = () => {
    setSaving(true);
    startSearchLocalService()
      .then((next) => poll.set(next))
      .catch((err: Error) => toast(`Couldn't start the local search service. ${err.message}`))
      .finally(() => setSaving(false));
  };

  return (
    <section class="settings-delegate search-settings" aria-labelledby="settings-search-title">
      <h3 class="settings-type-title" id="settings-search-title">
        {SEARCH_TITLE}
      </h3>
      <p class="settings-intro">{SEARCH_INTRO}</p>
      <Show when={poll.error() && !poll.data()}>
        <Banner tone="error" title="Couldn't read the search settings." body={poll.error()!} />
      </Show>
      <Show when={poll.data()}>
        {(d) => (
          <>
            <div class="search-local" data-testid="search-local">
              <Toggle switch class="settings-field" label={LOCAL_LABEL} hint={LOCAL_HINT} checked={d().settings.localService} disabled={saving()} onChange={flip} />
              <div class="search-local-state" role="status" aria-live="polite">
                <Chip {...localChip(d().local)} testid="search-local-chip" />
                <span class="search-local-line">{localLine(d().local)}</span>
              </div>
              <Show when={canRetry(d().local)}>
                <div>
                  <button type="button" class="button button-sm" disabled={saving()} onClick={retry}>
                    Try Again
                  </button>
                </div>
              </Show>
              <p class="search-engine">
                <span class="search-term">Container engine</span>
                <span data-testid="search-engine">{engineLine(d().local)}</span>
              </p>
            </div>

            <h4 class="search-subtitle" id="settings-search-sources">
              Sources
            </h4>
            <ul class="list search-list" aria-labelledby="settings-search-sources" data-testid="search-sources">
              <For each={d().sources}>
                {(s) => (
                  <li class="list-row">
                    <div class="list-main">
                      <p class="list-title">{s.label}</p>
                      <p class="list-meta">
                        {s.role}
                        <Show when={!s.available && s.why}> · {s.why}</Show>
                      </p>
                    </div>
                    <Chip tone={s.available ? "success" : "neutral"} word={s.available ? "Available" : "Not available"} />
                  </li>
                )}
              </For>
            </ul>

            <h4 class="search-subtitle" id="settings-search-helpers">
              Helper programs
            </h4>
            <ul class="list search-list" aria-labelledby="settings-search-helpers" data-testid="search-helpers">
              <For each={d().helpers}>
                {(h) => (
                  <li class="list-row">
                    <div class="list-main">
                      <p class="list-title text-mono">{h.name}</p>
                      <p class="list-meta">Reads {h.reads}</p>
                    </div>
                    <Chip tone={h.found ? "success" : "neutral"} word={h.found ? "Found" : "Not found"} />
                  </li>
                )}
              </For>
            </ul>
            <p class="field-hint">
              Saved in <span class="text-mono">{d().file}</span>
            </p>
          </>
        )}
      </Show>
    </section>
  );
}
