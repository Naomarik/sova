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
import { tildePath } from "../lib/format";
import { copyText, home } from "../lib/ui-state";
import { ButtonRow } from "./form/button-row";
import { PageView, type FormWords } from "./form/page";
import { StatusPanel } from "./form/status-panel";
import { StoredIn } from "./form/stored-in";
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

/** The overall reading's word and its consequence, built from the sources only; when the form read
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
          <div role="status">
            <StatusPanel icon={r().tone === "success" ? "check-circle" : "alert-circle"} tone={r().tone === "success" ? "success" : "warn"} title={r().word} meta={r().text} />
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
          <div class="form-list search-local">
            <div class="form-row form-row-short">
              <div class="form-row-text" role="status" aria-live="polite">
                <span class="search-local-line">{localLine(local())}</span>
              </div>
              <div class="form-row-control">
                <Chip tone={localChip(local()).tone} word={localChip(local()).word} part={`search.local-service#${localPart(local())}`} testid="search-local-chip" />
              </div>
              <Show when={canRetry(local())}>
                <div class="form-actions search-retry" data-item={props.source.action.error() ? "search.start#failed" : undefined}>
                  <ButtonRow action={props.source.action} size="sm" />
                </div>
              </Show>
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
        <div class="form-list search-local" data-item={`search.engine#${enginePart(it().local)}`}>
          <div class="form-row form-row-short">
            <div class="form-row-text">
              <span class="field-label" data-item="search.engine">
                {SEARCH["search.engine"].label}
              </span>
              <span class="form-row-hint">{engineLine(it().local)}</span>
            </div>
          </div>
        </div>
      )}
    </Show>
  );
}

/** Under the service: the counts line (sources and helpers only). */
function Foot(props: { source: SearchViewSource }) {
  const info = () => props.source.info();
  return (
    <Show when={info()}>
      {(it) => (
        <p class="search-tally" data-testid="search-tally">
          {tallyLine(it())}
        </p>
      )}
    </Show>
  );
}

/** One fact row of Sources or Helper programs: name and meta left, status chip right, the reason under. The
 * heading (title and live count) is the kit's titled section, `settings-search-<section>-title`. */
function FactList(props: { titleId: string; part: string; children: JSX.Element }) {
  return (
    <div data-item={`${props.part}#list`}>
      <ul class="form-list search-facts" data-item={props.part} aria-labelledby={props.titleId}>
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
              <li class="form-row form-row-short">
                <div class="form-row-text">
                  <span class="form-row-label">{s.label}</span>
                  <span class="form-row-hint">{s.role}</span>
                  <Show when={!s.available ? s.why : undefined}>{(why) => <span class="form-row-hint">{why()}</span>}</Show>
                </div>
                <div class="form-row-control">
                  <Chip tone={sourceChip(s).tone} word={sourceChip(s).word} />
                </div>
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
              <li class="form-row form-row-short">
                <div class="form-row-text">
                  <span class="form-row-label text-mono">{h.name}</span>
                  <span class="form-row-hint">Reads {h.reads}</span>
                </div>
                <div class="form-row-control">
                  <Chip tone={helperChip(h).tone} word={helperChip(h).word} />
                </div>
              </li>
            )}
          </For>
        </FactList>
      )}
    </Show>
  );
}

/** Stored in: the settings file's path, home shortened, and Copy Path (J-150), the page's last line. */
function FileLine(props: { source: SearchViewSource }) {
  return <Show when={props.source.info()}>{(it) => <StoredIn screen="search" path={tildePath(it().file, home())} canCopy onCopy={props.source.copy} />}</Show>;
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
    "stored-in": () => <FileLine source={source} />,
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
