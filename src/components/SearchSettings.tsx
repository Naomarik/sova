import { For, Show, type JSX } from "solid-js";
import type { SearchSettingsInfo } from "../../shared/protocol";
import { SEARCH } from "../../shared/settings/search";
import { getSearchSettings } from "../lib/api";
import { createSearchScreen, type SearchViewSource } from "../lib/search-screen";
import {
  canRetry,
  engineLine,
  enginePart,
  helperChip,
  localChip,
  localLine,
  localPart,
  overallReading,
  sourceChip,
  tallyLine,
  type ChipTone,
} from "../lib/search-settings";
import { pageTransport, solidCells } from "../lib/settings-kit/solid";
import { PAGE } from "../lib/settings-pages/search";
import { copyText } from "../lib/ui-state";
import { ButtonRow } from "./form/button-row";
import { PageView, type FormWords } from "./form/page";
import { Banner } from "./ui";
import "./SearchSettings.css";

/** The words Search's form failures are said in. */
export const SEARCH_WORDS: FormWords = { readFailed: "Couldn't read the search settings." };

const chipClass = (tone: ChipTone) => `chip${tone === "neutral" ? "" : ` chip-${tone}`}`;

function Chip(props: { tone: ChipTone; word: string; part?: string; testid?: string }) {
  return (
    <span class={chipClass(props.tone)} data-item={props.part} data-testid={props.testid}>
      <i class="chip-dot" aria-hidden="true" />
      {props.word}
    </span>
  );
}

/** J's summary box: the overall reading word and its consequence, built from the sources only; when the form read
 * but the poll failed, the reason it has no standing to draw. */
function SummaryText(props: { source: SearchViewSource }) {
  const reading = () => {
    const info = props.source.info();
    return info ? overallReading(info) : null;
  };
  const readError = () => (props.source.info() ? null : (props.source.readError?.() ?? null));
  return (
    <>
      <Show when={readError()}>
        {(why) => (
          <div data-testid="search-read-error">
            <Banner tone="error" title={SEARCH_WORDS.readFailed} body={why()} />
          </div>
        )}
      </Show>
      <Show when={reading()}>
        {(r) => (
          <div class="search-summary-text">
            <p class={`status-word tone-${r().tone}`} role="status">
              <i class="chip-dot" aria-hidden="true" />
              {r().word}
            </p>
            <p class="summary-text">{r().text}</p>
          </div>
        )}
      </Show>
    </>
  );
}

/** The local service's own labelled state chip and line, and the switch's failure line. */
function LocalState(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => {
        const local = () => it().local;
        return (
          <div class="search-local-state">
            <div class="search-local-status" role="status" aria-live="polite">
              <Chip tone={localChip(local()).tone} word={localChip(local()).word} part={`search.local-service#${localPart(local())}`} testid="search-local-chip" />
              <span class="search-local-line">{localLine(local())}</span>
            </div>
          </div>
        );
      }}
    </Show>
  );
}

/** The container engine fact row, its value marked with the state it shows (not checked, none, or found). */
function Engine(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <div class="field row-fact search-engine" data-item={`search.engine#${enginePart(it().local)}`}>
          <span class="field-label" data-item="search.engine">
            {SEARCH["search.engine"].label}
          </span>
          <span class="fact-value">{engineLine(it().local)}</span>
        </div>
      )}
    </Show>
  );
}

/** The summary box's foot: the counts line (sources and helpers only) and Try Again when the service can't start. */
function Foot(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <div class="search-summary-foot">
          <span class="search-tally" data-testid="search-tally">
            {tallyLine(it())}
          </span>
          <Show when={canRetry(it().local)}>
            <Show when={props.source.action.error()} fallback={<ButtonRow action={props.source.action} />}>
              <div class="search-try-again" data-item="search.start#failed">
                <ButtonRow action={props.source.action} />
              </div>
            </Show>
          </Show>
        </div>
      )}
    </Show>
  );
}

/** One fact row of Sources or Helper programs: name and meta left, status chip right, the reason under. The
 * heading (title and live count) is the kit's titled section, `settings-search-<section>-title`. */
function FactList(props: { titleId: string; part: string; children: JSX.Element }) {
  return (
    <div data-item={`${props.part}#list`}>
      <ul class="search-facts" data-item={props.part} aria-labelledby={props.titleId}>
        {props.children}
      </ul>
    </div>
  );
}

function Sources(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <FactList titleId="settings-search-sources-title" part="search.sources">
          <For each={it().sources}>
            {(s) => (
              <li class="fact-row">
                <div class="fact-main">
                  <p class="fact-name">{s.label}</p>
                  <p class="fact-meta">{s.role}</p>
                </div>
                <Chip tone={sourceChip(s).tone} word={sourceChip(s).word} />
                <Show when={!s.available ? s.why : undefined}>{(why) => <p class="fact-why">{why()}</p>}</Show>
              </li>
            )}
          </For>
        </FactList>
      )}
    </Show>
  );
}

function Helpers(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <FactList titleId="settings-search-helpers-title" part="search.helpers">
          <For each={it().helpers}>
            {(h) => (
              <li class="fact-row">
                <div class="fact-main">
                  <p class="fact-name text-mono">{h.name}</p>
                  <p class="fact-meta">Reads {h.reads}</p>
                </div>
                <Chip tone={helperChip(h).tone} word={helperChip(h).word} />
              </li>
            )}
          </For>
        </FactList>
      )}
    </Show>
  );
}

/** Copy Path: copies the settings file path (J-150); the screen's toast says it was copied. */
function CopyPath(props: { path: string; copy: (text: string) => Promise<boolean> }) {
  return (
    <button type="button" class="button button-sm button-ghost search-copy-path" data-local="Copy Path" onClick={() => void props.copy(props.path)}>
      Copy Path
    </button>
  );
}

/** Stored in: the settings file path the screen shows, with Copy Path beside it (J-150). The heading is the
 * kit's titled section (item 59), so Find a setting lists it and its focus id is the kit's. */
function StoredIn(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <div class="search-stored-in" data-item="frame:search#stored-in">
          <span class="search-path text-mono">{it().file}</span>
          <CopyPath path={it().file} copy={props.source.copy} />
        </div>
      )}
    </Show>
  );
}

/** A titled section's live count (" · 4"); an ellipsis before the first answer, when there is nothing to count yet. */
function countSuffix(source: SearchViewSource, count: (info: SearchSettingsInfo) => number): string {
  const info = source.info();
  return info ? ` · ${count(info)}` : " · …";
}

/** The screen's own parts that save nothing, by the page's view names, over one source of standing. */
export function makeSearchViews(source: SearchViewSource): Readonly<Record<string, () => JSX.Element>> {
  return {
    summary: () => <SummaryText source={source} />,
    "sources-title": () => countSuffix(source, (info) => info.sources.length),
    "helpers-title": () => countSuffix(source, (info) => info.helpers.length),
    "local-state": () => <LocalState source={source} />,
    engine: () => <Engine source={source} />,
    foot: () => <Foot source={source} />,
    sources: () => <Sources source={source} />,
    helpers: () => <Helpers source={source} />,
    "stored-in": () => <StoredIn source={source} />,
  };
}

/**
 * Settings → Search (§app.web-search/settings): how chats search the web and read links on this computer. Drawn by
 * the Settings kit from its page (src/lib/settings-pages/search.ts) over its one immediate form
 * (src/lib/settings-forms/search.ts), with the screen's own views for the overall reading, the local service's
 * state, the container engine, the sources, the helpers and the stored-in path. The tab reads its standing when it
 * opens, every 5 s, and every 1.5 s while the service builds, starts or checks; the last good standing is kept on
 * errors. The switch saves at once; Try Again acts at once.
 */
export function SearchSettings() {
  const { form, source } = createSearchScreen({
    fetcher: getSearchSettings,
    transport: pageTransport,
    cells: solidCells,
    copy: (text) => copyText(text, "Path copied."),
  });
  const views = makeSearchViews(source);

  return (
    <div class="search-screen">
      <PageView page={PAGE} forms={[form]} words={SEARCH_WORDS} views={views} />
    </div>
  );
}
